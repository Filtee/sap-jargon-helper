// SAP Jargon Helper — background service worker
//
// Handles the right-click context menu, calls the LLM API, and orchestrates
// messages between the content script and storage. Owns the prompts, the
// provider abstraction (Hyperspace / OpenAI / Anthropic / custom) and the
// session cache keyed by term+lang+level.

// NOTE: keep this in sync with the copy in options.js (used as the textarea
// prefill / reset default). Any change here must be mirrored there.
const DEFAULT_PROMPT =
  'You are a SAP knowledge assistant helping a user quickly understand a term they encountered at work.\n\n' +
  '{context}\n' +
  'Term to explain: "{term}"\n\n' +
  'Respond in {lang}. Answer in EXACTLY this format, one field per line, no extras, no code fences:\n' +
  'FULL: <full expansion of the acronym, or "-" if not an acronym>\n' +
  'NAME: <the native/translated name of the concept in {lang}, or "-" if same as term>\n' +
  'EXPLANATION: <2-3 sentence plain explanation, no greetings>\n' +
  'If "{term}" is not SAP-related, put "-" in FULL and NAME, and say so plainly in EXPLANATION.';

const FOLLOWUP_PROMPT =
  'You previously explained "{term}" in {lang} like this:\n' +
  '---\n{previous}\n---\n' +
  'The user wants MORE detail. In {lang}, provide 3-5 additional sentences that include a concrete\n' +
  'example, common use cases, and how it relates to nearby SAP concepts. Do NOT repeat what was\n' +
  'already said. Plain prose, no headings, no code fences.';

const HYPERSPACE_BASE_URL = 'http://localhost:6655/anthropic/v1';
const HYPERSPACE_MODEL    = 'claude-sonnet-latest';

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.create({
    id: 'explain-sap-term',
    title: chrome.i18n.getMessage('contextMenuTitle'),
    contexts: ['selection'],
  });

  if (reason === 'install') {
    const uiLang = chrome.i18n.getUILanguage() || '';
    const lang = uiLang.startsWith('zh') ? '中文'
               : uiLang.startsWith('ja') ? '日本語'
               : uiLang.startsWith('de') ? 'Deutsch'
               : uiLang.startsWith('fr') ? 'Français'
               : uiLang.startsWith('es') ? 'Español'
               : uiLang.startsWith('pt') ? 'Português'
               : 'English';
    chrome.storage.sync.set({ explainLang: lang });
  }
});

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'PING' });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content_script.js'] });
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content_style.css'] });
  }
}

// -- Config resolution --------------------------------------------------------

async function loadConfig() {
  return chrome.storage.sync.get([
    'apiKey', 'baseUrl', 'model', 'explainLang', 'promptTemplate', 'provider',
    'hyperspaceApiKey', 'hyperspaceAuthToken',
  ]);
}

// Resolve the effective request config (headers, url, model) from stored settings.
// Returns null if credentials are missing — caller should trigger onboarding.
function resolveRequestConfig(config) {
  const provider = config.provider || 'hyperspace';

  if (provider === 'hyperspace') {
    const authToken = (config.hyperspaceAuthToken || '').trim();
    if (!authToken) return null;
    return {
      provider: 'hyperspace',
      baseUrl:  (config.baseUrl || HYPERSPACE_BASE_URL).replace(/\/$/, ''),
      model:    config.model || HYPERSPACE_MODEL,
      headers: {
        'Authorization':      `Bearer ${authToken}`,
        'anthropic-version':  '2023-06-01',
        'content-type':       'application/json',
      },
    };
  }

  if (provider === 'anthropic') {
    if (!config.apiKey) return null;
    return {
      provider: 'anthropic',
      baseUrl:  (config.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, ''),
      model:    config.model || 'claude-haiku-4-5-20251001',
      headers: {
        'x-api-key':          config.apiKey,
        'Authorization':      `Bearer ${config.apiKey}`,
        'anthropic-version':  '2023-06-01',
        'content-type':       'application/json',
      },
    };
  }

  // openai-compatible (openai / deepseek / custom)
  if (!config.apiKey) return null;
  return {
    provider: 'openai',
    baseUrl:  (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, ''),
    model:    config.model || 'gpt-4o-mini',
    headers: {
      'Authorization': `Bearer ${config.apiKey}`,
      'Content-Type':  'application/json',
    },
  };
}

// -- LLM call -----------------------------------------------------------------

async function callLLM({ requestConfig, systemPrompt, userText }) {
  const { provider, baseUrl, model, headers } = requestConfig;
  const anthropicShape = provider === 'hyperspace' || provider === 'anthropic';

  const url = anthropicShape ? `${baseUrl}/messages` : `${baseUrl}/chat/completions`;
  const body = anthropicShape
    ? { model, max_tokens: 512, system: systemPrompt, messages: [{ role: 'user', content: userText }] }
    : { model, messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: userText },
      ] };

  const res = await fetch(url, {
    method:  'POST',
    headers,
    body:    JSON.stringify(body),
    signal:  AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  return anthropicShape
    ? (data.content?.[0]?.text ?? '(no content returned)')
    : (data.choices?.[0]?.message?.content ?? '(no content returned)');
}

// -- Response parsing ---------------------------------------------------------

// Parse the FULL/NAME/EXPLANATION structured response.
// Falls back to putting the whole raw text into `explanation` when the model
// ignores the format.
function parseStructuredAnswer(raw) {
  const text = (raw || '').trim();
  // Strip common markdown decorations LLMs love to add around labels.
  const norm = text.replace(/^[\s>*_#-]*\**\s*(FULL|NAME|EXPLANATION)\s*\**\s*[:：]/gim,
                            '$1:');

  const matchLine = (label) => {
    // Single-line fields (FULL / NAME): capture up to the next newline.
    const re = new RegExp(`^\\s*${label}\\s*[:：]\\s*(.+?)\\s*$`, 'im');
    const m = norm.match(re);
    return m ? m[1].trim() : '';
  };

  const full = matchLine('FULL');
  const name = matchLine('NAME');

  // Explanation runs from EXPLANATION: until either the next known label
  // (defensive) or end-of-string. Note: greedy [\s\S]+ + trailing anchor
  // matters — non-greedy + /m$ would stop at the first line break.
  let explanation = '';
  const explMatch = norm.match(/EXPLANATION\s*[:：]\s*([\s\S]+)$/i);
  if (explMatch) {
    explanation = explMatch[1]
      .replace(/^\s*(FULL|NAME)\s*[:：][\s\S]*$/im, '')  // rare: labels re-appear later
      .trim();
  }

  if (full || name || explanation) {
    return {
      full:        full === '-' ? '' : full,
      name:        name === '-' ? '' : name,
      explanation: explanation || text,
    };
  }
  // Nothing matched — total fallback.
  return { full: '', name: '', explanation: text };
}

// -- Prompt building ----------------------------------------------------------

function buildInitialPrompt(config, term, lang, contextBlock) {
  const tmpl = config.promptTemplate || DEFAULT_PROMPT;
  return tmpl
    .replace(/\{lang\}/g, lang)
    .replace(/\{term\}/g, term)
    .replace(/\{context\}/g, contextBlock || '');
}

// Grab the paragraph surrounding the user's selection (max 300 chars), so we
// can inject it into the prompt as {context}. Runs in the target tab.
async function collectPageContext(tabId) {
  try {
    const [{ result: paragraph } = {}] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (maxLen) => {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return '';
        let el = sel.getRangeAt(0).commonAncestorContainer;
        while (el && el.nodeType !== 1) el = el.parentElement;
        while (el && !['P', 'LI', 'TD', 'DIV', 'SECTION', 'ARTICLE'].includes(el.tagName)) {
          el = el.parentElement;
        }
        const text = el ? (el.innerText || el.textContent || '') : '';
        return text.replace(/\s+/g, ' ').trim().slice(0, maxLen);
      },
      args: [300],
    });
    return paragraph || '';
  } catch {
    return '';
  }
}

function buildContextBlock({ url, title, paragraph }) {
  const parts = [];
  if (url)       parts.push(`Page URL: ${url}`);
  if (title)     parts.push(`Page title: ${title}`);
  if (paragraph) parts.push(`Surrounding text: "${paragraph}"`);
  return parts.length
    ? 'Context from the page where the user selected the term:\n' + parts.join('\n')
    : '';
}

function buildFollowupPrompt(term, lang, previous) {
  return FOLLOWUP_PROMPT
    .replace(/\{lang\}/g, lang)
    .replace(/\{term\}/g, term)
    .replace(/\{previous\}/g, previous || '(no previous answer)');
}

// -- Cache --------------------------------------------------------------------

function cacheKey(term, lang, level) {
  return `explain:${term}:${lang}:L${level}`;
}

async function getCached(key) {
  const bag = await chrome.storage.session.get(key);
  return bag[key];
}

async function setCached(key, value) {
  await chrome.storage.session.set({ [key]: value });
}

// -- Flow: initial explanation ------------------------------------------------

async function explainTerm({ tabId, term, lang, level = 1, previousAnswer = null, nested = false, parentTerm = null }) {
  const config = await loadConfig();
  const requestConfig = resolveRequestConfig(config);

  // Not configured. Nested lookups don't own onboarding UI — bail silently
  // when unconfigured (the parent popup must have been configured to exist).
  if (!requestConfig) {
    if (nested) return;
    const provider = config.provider || 'hyperspace';
    if (provider === 'hyperspace') {
      chrome.tabs.sendMessage(tabId, { action: 'SHOW_ONBOARDING', term });
    } else {
      chrome.tabs.sendMessage(tabId, {
        action: 'SHOW_ERROR',
        term,
        error: 'API key not set for the current provider. Open Settings ⚙ to configure.',
      });
    }
    return;
  }

  const effectiveLang = lang || config.explainLang || 'English';
  const key = cacheKey(term, effectiveLang, level);

  // Message set differs for nested lookups so the popup can route to its
  // sub-panel instead of replacing the whole card.
  const msgLoading     = nested ? 'SHOW_NESTED_LOADING'     : (level === 1 ? 'SHOW_LOADING'     : 'APPEND_LOADING');
  const msgResult      = nested ? 'SHOW_NESTED_EXPLANATION' : (level === 1 ? 'SHOW_EXPLANATION' : 'APPEND_EXPLANATION');
  const msgError       = nested ? 'SHOW_NESTED_ERROR'       : 'SHOW_ERROR';

  // Cache hit — respond immediately (nested reuses the L1 cache of that term,
  // so opening the same sub-term twice is free).
  const cached = await getCached(key);
  if (cached) {
    if (nested) {
      chrome.tabs.sendMessage(tabId, {
        action: msgResult, term, parentTerm, lang: effectiveLang, ...cached,
      });
    } else if (level === 1) {
      chrome.tabs.sendMessage(tabId, {
        action: msgResult, term, lang: effectiveLang, level, ...cached,
      });
    } else {
      chrome.tabs.sendMessage(tabId, {
        action: msgResult, term, lang: effectiveLang, level, explanation: cached.explanation,
      });
    }
    return;
  }

  // Loading state.
  if (nested) {
    chrome.tabs.sendMessage(tabId, { action: msgLoading, term, parentTerm, lang: effectiveLang });
  } else if (level === 1) {
    chrome.tabs.sendMessage(tabId, { action: msgLoading, term, lang: effectiveLang });
  } else {
    chrome.tabs.sendMessage(tabId, { action: msgLoading, term, lang: effectiveLang, level });
  }

  // Nested lookups intentionally skip page-context injection — the child
  // term is meaningful on its own, and dragging the page's context can
  // pollute the answer (e.g. "ALE" gets explained inside a BoM context).
  let systemPrompt;
  if (nested || level === 1) {
    let contextBlock = '';
    if (!nested) {
      const tab       = await chrome.tabs.get(tabId).catch(() => ({}));
      const paragraph = await collectPageContext(tabId);
      contextBlock = buildContextBlock({
        url:       tab.url,
        title:     tab.title,
        paragraph,
      });
    }
    systemPrompt = buildInitialPrompt(config, term, effectiveLang, contextBlock);
  } else {
    systemPrompt = buildFollowupPrompt(term, effectiveLang, previousAnswer);
  }

  try {
    const raw = await callLLM({ requestConfig, systemPrompt, userText: term });
    console.log(`[SAP Jargon] raw LLM response (level=${level}, nested=${nested}):\n`, raw);

    if (nested || level === 1) {
      const parsed = parseStructuredAnswer(raw);
      console.log('[SAP Jargon] parsed:', parsed);
      await setCached(key, parsed);
      chrome.tabs.sendMessage(tabId, {
        action: msgResult,
        term,
        parentTerm: nested ? parentTerm : undefined,
        lang: effectiveLang,
        level: nested ? undefined : level,
        ...parsed,
      });
    } else {
      const explanation = raw.trim();
      await setCached(key, { explanation });
      chrome.tabs.sendMessage(tabId, {
        action: msgResult, term, lang: effectiveLang, level, explanation,
      });
    }
  } catch (err) {
    chrome.tabs.sendMessage(tabId, {
      action: msgError,
      term,
      parentTerm: nested ? parentTerm : undefined,
      level: nested ? undefined : level,
      error: err.message,
    });
  }
}

// -- Wiring: context menu -----------------------------------------------------

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'explain-sap-term' || !tab?.id) return;
  await ensureContentScript(tab.id);
  const term = (info.selectionText || '').trim();
  if (!term) return;
  const { explainLang } = await chrome.storage.sync.get('explainLang');
  await explainTerm({ tabId: tab.id, term, lang: explainLang || 'English', level: 1 });
});

// -- Wiring: messages from content script -------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender?.tab?.id;

  if (msg.action === 'EXPLAIN_TERM' && tabId) {
    // Language switch inside the popup — persist the new default lang.
    if (msg.persistLang && msg.lang) {
      chrome.storage.sync.set({ explainLang: msg.lang });
    }
    explainTerm({ tabId, term: msg.term, lang: msg.lang, level: 1 });
    return false;
  }

  if (msg.action === 'EXPLAIN_MORE' && tabId) {
    explainTerm({
      tabId,
      term:           msg.term,
      lang:           msg.lang,
      level:          msg.level,
      previousAnswer: msg.previousAnswer,
    });
    return false;
  }

  // Sub-lookup triggered by selecting a word inside the popup itself
  // (via the chip in main content, or auto-triggered from the nested panel).
  // The result goes into the nested panel, not the main body.
  if (msg.action === 'EXPLAIN_NESTED' && tabId) {
    explainTerm({
      tabId,
      term:       msg.term,
      lang:       msg.lang,
      level:      1,
      nested:     true,
      parentTerm: msg.parentTerm,
    });
    return false;
  }

  if (msg.action === 'SAVE_CREDENTIALS' && tabId) {
    // Save credentials, then immediately kick off the pending term explanation.
    (async () => {
      await chrome.storage.sync.set({
        provider:            'hyperspace',
        hyperspaceApiKey:    (msg.apiKey    || '').trim(),
        hyperspaceAuthToken: (msg.authToken || '').trim(),
      });
      const { explainLang } = await chrome.storage.sync.get('explainLang');
      if (msg.term) {
        await explainTerm({
          tabId,
          term:  msg.term,
          lang:  msg.lang || explainLang || 'English',
          level: 1,
        });
      }
      sendResponse({ ok: true });
    })();
    return true; // async response
  }

  if (msg.action === 'OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    return false;
  }

  return false;
});
