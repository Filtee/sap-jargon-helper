// SAP Jargon Helper — options page
//
// Reads/writes settings in chrome.storage.sync. The UI is centered around a
// small set of presets — Hyperspace is the recommended path and only needs
// two credentials; the generic path (OpenAI / Anthropic / DeepSeek / Custom)
// remains available for power users.

// NOTE: keep this in sync with the copy in service_worker.js (used as the
// runtime fallback). Any change here must be mirrored there.
const DEFAULT_PROMPT =
  'You are a SAP knowledge assistant helping a user quickly understand a term they encountered at work.\n\n' +
  '{context}\n' +
  'Term to explain: "{term}"\n\n' +
  'Respond in {lang}. Answer in EXACTLY this format, one field per line, no extras, no code fences:\n' +
  'FULL: <full expansion of the acronym, or "-" if not an acronym>\n' +
  'NAME: <the native/translated name of the concept in {lang}, or "-" if same as term>\n' +
  'EXPLANATION: <2-3 sentence plain explanation, no greetings>\n' +
  'If "{term}" is not SAP-related, put "-" in FULL and NAME, and say so plainly in EXPLANATION.';

const HYPERSPACE_DEFAULTS = {
  baseUrl: 'http://localhost:6655/anthropic/v1',
  model:   'claude-sonnet-latest',
};

const PROVIDERS = {
  hyperspace: { providerKey: 'hyperspace', hidesGeneric: true  },
  openai:     { providerKey: 'openai',    hidesGeneric: false, baseUrl: 'https://api.openai.com/v1',    model: 'gpt-4o-mini' },
  anthropic:  { providerKey: 'anthropic', hidesGeneric: false, baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-4-5-20251001' },
  deepseek:   { providerKey: 'openai',    hidesGeneric: false, baseUrl: 'https://api.deepseek.com/v1',  model: 'deepseek-chat' },
  custom:     { providerKey: 'openai',    hidesGeneric: false, baseUrl: '',                              model: '' },
};

function $(id) { return document.getElementById(id); }

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18n);
    if (msg) el.textContent = msg;
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18nPlaceholder);
    if (msg) el.placeholder = msg;
  });
}

async function loadSettings() {
  const d = await chrome.storage.sync.get([
    'apiKey', 'baseUrl', 'model', 'explainLang', 'promptTemplate', 'provider',
    'hyperspaceApiKey', 'hyperspaceAuthToken',
  ]);

  $('hyperspaceApiKey').value    = d.hyperspaceApiKey    || '';
  $('hyperspaceAuthToken').value = d.hyperspaceAuthToken || '';
  $('apiKey').value              = d.apiKey              || '';
  $('baseUrl').value             = d.baseUrl             || '';
  $('model').value               = d.model               || '';
  $('provider').value            = d.provider            || 'hyperspace';
  $('explainLang').value         = d.explainLang         || 'English';
  $('promptTemplate').value      = d.promptTemplate      || DEFAULT_PROMPT;
  $('baseUrlHs').value           = d.baseUrl             || '';
  $('modelHs').value             = d.model               || '';

  // Show the right section for the stored provider.
  const isHyperspace = (d.provider || 'hyperspace') === 'hyperspace';
  showPreset(isHyperspace ? 'hyperspace' : (d.provider || 'openai'), { skipDefaults: true });
}

// Persist settings. Hyperspace preset only writes its own fields; other presets
// write into the generic apiKey/baseUrl/model triple.
async function saveSettings() {
  const provider = $('provider').value;
  const patch = {
    provider,
    explainLang:    $('explainLang').value,
    promptTemplate: $('promptTemplate').value,
  };

  if (provider === 'hyperspace') {
    patch.hyperspaceApiKey    = $('hyperspaceApiKey').value.trim();
    patch.hyperspaceAuthToken = $('hyperspaceAuthToken').value.trim();
    patch.baseUrl             = $('baseUrlHs').value.trim();
    patch.model               = $('modelHs').value.trim();
  } else {
    patch.apiKey  = $('apiKey').value.trim();
    patch.baseUrl = $('baseUrl').value.trim();
    patch.model   = $('model').value.trim();
  }

  await chrome.storage.sync.set(patch);

  const status = $('status');
  status.textContent = chrome.i18n.getMessage('optionsSaved') || 'Saved';
  setTimeout(() => { status.textContent = ''; }, 2000);
}

// Toggle Hyperspace / generic sections and fill defaults.
function showPreset(presetKey, opts = {}) {
  const p = PROVIDERS[presetKey];
  if (!p) return;

  document.querySelectorAll('.preset-btn').forEach((b) => {
    b.classList.toggle('preset-btn--active', b.dataset.provider === presetKey);
  });

  $('hyperspace-section').classList.toggle('section--hidden', !p.hidesGeneric);
  $('generic-section').classList.toggle('section--hidden',  p.hidesGeneric);

  $('provider').value = p.providerKey;

  if (opts.skipDefaults) return;

  if (presetKey === 'hyperspace') {
    // Prefill advanced overrides with the Hyperspace defaults if empty.
    if (!$('baseUrlHs').value) $('baseUrlHs').value = HYPERSPACE_DEFAULTS.baseUrl;
    if (!$('modelHs').value)   $('modelHs').value   = HYPERSPACE_DEFAULTS.model;
  } else {
    if (p.baseUrl) $('baseUrl').value = p.baseUrl;
    if (p.model)   $('model').value   = p.model;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  applyI18n();
  loadSettings();

  $('save').addEventListener('click', saveSettings);

  $('resetPrompt').addEventListener('click', () => {
    $('promptTemplate').value = DEFAULT_PROMPT;
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => showPreset(btn.dataset.provider));
  });
});
