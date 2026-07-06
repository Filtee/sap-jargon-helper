const DEFAULT_PROMPT =
  'You are a SAP knowledge assistant helping a user quickly understand a term they encountered at work.\n\n' +
  '{context}\n' +
  'Term to explain: "{term}"\n\n' +
  'Respond in {lang}. Be concise (2–3 sentences), no greetings, answer directly.\n' +
  'If "{term}" is not a SAP-related term, say so briefly.';

const PROVIDERS = {
  openai:    { baseUrl: 'https://api.openai.com/v1',    model: 'gpt-4o-mini',                provider: 'openai' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-4-5-20251001',  provider: 'anthropic' },
  deepseek:  { baseUrl: 'https://api.deepseek.com/v1',  model: 'deepseek-chat',              provider: 'openai' },
  custom:    { baseUrl: '',                              model: '',                           provider: 'openai' },
};

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18n);
    if (msg) el.textContent = msg;
  });
}

async function loadSettings() {
  const data = await chrome.storage.sync.get([
    'apiKey', 'baseUrl', 'model', 'explainLang', 'promptTemplate', 'provider',
  ]);
  document.getElementById('apiKey').value = data.apiKey || '';
  document.getElementById('baseUrl').value = data.baseUrl || 'http://localhost:6655/anthropic/v1';
  document.getElementById('model').value = data.model || 'claude-sonnet-latest';
  document.getElementById('provider').value = data.provider || 'anthropic';
  document.getElementById('explainLang').value = data.explainLang || 'English';
  document.getElementById('promptTemplate').value = data.promptTemplate || DEFAULT_PROMPT;
  checkPrompt();
}

function checkPrompt() {
  const val = document.getElementById('promptTemplate').value;
  const warn = document.getElementById('promptWarn');
  warn.style.display = val.includes('{lang}') ? 'none' : 'block';
}

async function saveSettings() {
  await chrome.storage.sync.set({
    apiKey:         document.getElementById('apiKey').value.trim(),
    baseUrl:        document.getElementById('baseUrl').value.trim(),
    model:          document.getElementById('model').value.trim(),
    provider:       document.getElementById('provider').value,
    explainLang:    document.getElementById('explainLang').value,
    promptTemplate: document.getElementById('promptTemplate').value,
  });

  const status = document.getElementById('status');
  status.textContent = chrome.i18n.getMessage('optionsSaved') || 'Saved';
  setTimeout(() => { status.textContent = ''; }, 2000);
}

function applyPreset(presetKey) {
  const p = PROVIDERS[presetKey];
  if (!p) return;
  if (p.baseUrl) document.getElementById('baseUrl').value = p.baseUrl;
  if (p.model)   document.getElementById('model').value   = p.model;
  document.getElementById('provider').value = p.provider;
}

document.addEventListener('DOMContentLoaded', () => {
  applyI18n();
  loadSettings();

  document.getElementById('save').addEventListener('click', saveSettings);
  document.getElementById('promptTemplate').addEventListener('input', checkPrompt);
  document.getElementById('resetPrompt').addEventListener('click', () => {
    document.getElementById('promptTemplate').value = DEFAULT_PROMPT;
    checkPrompt();
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.provider));
  });
});
