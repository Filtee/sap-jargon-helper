(() => {
  let hostEl = null;

  function renderMarkdown(text) {
    // Escape HTML first to prevent XSS
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    return escaped
      // Code blocks ```...```
      .replace(/```[\w]*\n?([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
      // Inline code `...`
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      // Bold **...**
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      // Italic *...*
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      // Unordered list lines: - item
      .replace(/^[ \t]*[-*] (.+)$/gm, '<li>$1</li>')
      .replace(/(<li>.*<\/li>)/gs, '<ul>$1</ul>')
      // Newlines → <br> (outside pre blocks)
      .replace(/\n/g, '<br>');
  }

  const POPUP_STYLES = `
    *, *::before, *::after { box-sizing: border-box; }

    .popup {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.08);
      min-width: 260px;
      max-width: 420px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      color: #1a202c;
      overflow: hidden;
    }

    .popup--error {
      border-color: #fbd38d;
    }

    .popup__header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px 8px;
      border-bottom: 1px solid #f0f0f0;
      background: #f8faff;
    }

    .popup--error .popup__header {
      background: #fffbf0;
      border-bottom-color: #fbd38d;
    }

    .popup__icon {
      font-size: 13px;
      margin-right: 5px;
    }

    .popup__title {
      flex: 1;
      font-weight: 600;
      font-size: 13px;
      color: #0070f3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .popup--error .popup__title {
      color: #c05621;
    }

    .popup__close {
      all: unset;
      cursor: pointer;
      width: 22px;
      height: 22px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      font-size: 15px;
      color: #a0aec0;
      flex-shrink: 0;
      margin-left: 6px;
      transition: background 0.15s, color 0.15s;
    }

    .popup__close:hover {
      background: #edf2f7;
      color: #4a5568;
    }

    .popup__body {
      padding: 10px 12px 12px;
      line-height: 1.65;
      white-space: pre-wrap;
      word-break: break-word;
      color: #2d3748;
      font-size: 13.5px;
    }

    .popup__body--loading {
      color: #718096;
      font-style: italic;
    }

    code {
      background: #f0f4ff;
      color: #3451b2;
      padding: 1px 5px;
      border-radius: 3px;
      font-family: 'Consolas', 'Menlo', monospace;
      font-size: 12.5px;
    }

    pre {
      background: #f6f8fa;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 8px 10px;
      overflow-x: auto;
      margin: 6px 0;
    }

    pre code {
      background: none;
      padding: 0;
      color: #24292e;
      font-size: 12px;
    }

    ul {
      margin: 4px 0;
      padding-left: 18px;
    }

    li {
      margin: 2px 0;
      line-height: 1.5;
    }

    strong { font-weight: 600; }
    em { font-style: italic; }
  `;

  function removePopup() {
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
    document.removeEventListener('mousedown', onOutsideClick);
  }

  function createPopup({ term, body, isError, isLoading }) {
    removePopup();

    hostEl = document.createElement('div');
    const shadow = hostEl.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = POPUP_STYLES;

    const wrapper = document.createElement('div');
    wrapper.className = 'popup' + (isError ? ' popup--error' : '');

    const header = document.createElement('div');
    header.className = 'popup__header';

    const titleRow = document.createElement('span');
    titleRow.className = 'popup__title';

    const icon = document.createElement('span');
    icon.className = 'popup__icon';
    icon.textContent = isError ? '⚠' : 'ⓘ';

    const titleText = document.createElement('span');
    titleText.textContent = term || '';

    titleRow.appendChild(icon);
    titleRow.appendChild(titleText);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'popup__close';
    closeBtn.title = 'Close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', removePopup);

    header.appendChild(titleRow);
    header.appendChild(closeBtn);

    const content = document.createElement('div');
    content.className = 'popup__body' + (isLoading ? ' popup__body--loading' : '');
    content.innerHTML = isLoading ? body : renderMarkdown(body);

    wrapper.appendChild(header);
    wrapper.appendChild(content);
    shadow.appendChild(styleEl);
    shadow.appendChild(wrapper);

    document.body.appendChild(hostEl);

    const sel = window.getSelection();
    let top = 200, left = 200;
    if (sel && sel.rangeCount > 0) {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      top = rect.bottom + window.scrollY + 8;
      left = Math.min(rect.left + window.scrollX, window.innerWidth - 440);
    }
    hostEl.style.cssText = `
      all: initial;
      position: absolute;
      top: ${top}px;
      left: ${left}px;
      z-index: 2147483647;
    `;

    document.addEventListener('mousedown', onOutsideClick);
  }

  function onOutsideClick(e) {
    if (hostEl && !hostEl.contains(e.target)) {
      removePopup();
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === 'PING') {
      sendResponse({ ok: true });
      return;
    }
    if (msg.action === 'SHOW_LOADING') {
      createPopup({
        term: msg.term,
        body: chrome.i18n.getMessage('popupLoading') || 'Looking up…',
        isLoading: true,
      });
    } else if (msg.action === 'SHOW_EXPLANATION') {
      createPopup({ term: msg.term, body: msg.explanation });
    } else if (msg.action === 'SHOW_ERROR') {
      createPopup({
        term: 'Error',
        body: msg.error || chrome.i18n.getMessage('popupError'),
        isError: true,
      });
    }
  });
})();
