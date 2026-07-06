const DEFAULT_PROMPT =
  'You are a SAP knowledge assistant. The user encountered a SAP term at work and needs a quick explanation.\n' +
  'Explain "{term}" in {lang}. Keep it to 2-3 sentences. No greetings, answer directly.\n' +
  'If "{term}" is not a SAP term, say so honestly.';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'explain-sap-term',
    title: chrome.i18n.getMessage('contextMenuTitle'),
    contexts: ['selection'],
  });
});

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'PING' });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content_script.js'] });
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content_style.css'] });
  }
}

async function callLLM({ baseUrl, apiKey, model, systemPrompt, term, provider }) {

  if (provider === 'anthropic') {
    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 512,
        system: systemPrompt,
        messages: [{ role: 'user', content: term }],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json();
    return data.content?.[0]?.text || '(no content returned)';
  }

  // OpenAI-compatible (default)
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: term },
      ],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '(no content returned)';
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'explain-sap-term') return;

  await ensureContentScript(tab.id);

  const selectedText = (info.selectionText || '').trim();

  if (!selectedText) return;

  const config = await chrome.storage.sync.get([
    'apiKey', 'baseUrl', 'model', 'explainLang', 'promptTemplate', 'provider',
  ]);

  const apiKey = config.apiKey || '';
  const baseUrl = (config.baseUrl || 'http://localhost:6655/anthropic/v1').replace(/\/$/, '');
  const model = config.model || 'claude-sonnet-latest';
  const lang = config.explainLang || 'English';
  const promptTemplate = config.promptTemplate || DEFAULT_PROMPT;
  const provider = config.provider || 'anthropic';

  if (!apiKey) {
    chrome.tabs.sendMessage(tab.id, {
      action: 'SHOW_ERROR',
      error: 'API Key not set. Please open the extension Options page.',
    });
    return;
  }

  const cacheKey = `explain:${selectedText}:${lang}`;
  const cached = await chrome.storage.session.get(cacheKey);
  if (cached[cacheKey]) {
    chrome.tabs.sendMessage(tab.id, {
      action: 'SHOW_EXPLANATION',
      term: selectedText,
      explanation: cached[cacheKey],
      lang,
    });
    return;
  }

  chrome.tabs.sendMessage(tab.id, { action: 'SHOW_LOADING', term: selectedText });

  const systemPrompt = promptTemplate
    .replace(/\{lang\}/g, lang)
    .replace(/\{term\}/g, selectedText);

  try {
    const explanation = await callLLM({ baseUrl, apiKey, model, systemPrompt, term: selectedText, provider });
    console.log('[SAP Jargon] raw LLM response:\n', explanation);
    await chrome.storage.session.set({ [cacheKey]: explanation });
    chrome.tabs.sendMessage(tab.id, { action: 'SHOW_EXPLANATION', term: selectedText, explanation, lang });
  } catch (err) {
    chrome.tabs.sendMessage(tab.id, { action: 'SHOW_ERROR', error: err.message });
  }
});
