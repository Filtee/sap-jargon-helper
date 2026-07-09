// SAP Jargon Helper — content script
//
// Owns the on-page popup: a Shadow-DOM-isolated card with three regions
//   1. header:  term title + close button
//   2. body:    structured explanation (FULL / NAME / EXPLANATION) + followup blocks
//   3. toolbar: language switcher, "more detail" button, settings button
// Also renders the first-run onboarding form (API key + auth token) in-place.

(() => {
  const SUPPORTED_LANGS = [
    '中文', 'English', '日本語', 'Deutsch', 'Français', 'Español', 'Português',
  ];

  // Inline SVG icons. All 16×16, use currentColor, so a single .popup__icon-btn
  // rule controls size + color and every icon lines up pixel-perfect. Avoids
  // emoji glyphs (🌐 / ⚙) whose visual size varies by platform.
  const ICONS = {
    globe:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/>' +
      '<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>' +
      '</svg>',
    gear:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="3"/>' +
      '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' +
      '</svg>',
    close:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>' +
      '</svg>',
  };

  // Tiny markdown -> HTML converter for LLM output. HTML-escapes first so the
  // final assignment via innerHTML is safe from arbitrary tags in the model
  // response. Handles fenced code, inline code, bold/italic, and dash/asterisk
  // bullets — matches what the previous popup supported (commit c930ed4).
  function renderMarkdown(text) {
    const escaped = String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    return escaped
      .replace(/```[\w]*\n?([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/((?:^[ \t]*[-*] .+$\n?)+)/gm, (block) => {
        const items = block.replace(/^[ \t]*[-*] (.+)$/gm, '<li>$1</li>');
        return '<ul>' + items + '</ul>';
      })
      .replace(/\n/g, '<br>');
  }

  const POPUP_STYLES = `
    *, *::before, *::after { box-sizing: border-box; }

    .popup {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.08);
      width: min(440px, calc(100vw - 24px));
      max-height: calc(100vh - 24px);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
      font-size: 14px;
      color: #1a202c;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      animation: pop-in 120ms ease-out;
    }

    /* Narrow screens (phones, split-screen tablets) — nudge type up so it's
       legible even at the shrunken width, and let the popup use more of the
       viewport height since there's less horizontal room to compensate with. */
    @media (max-width: 600px) {
      .popup {
        font-size: 15px;
        max-height: calc(100vh - 12px);
      }
      .popup__body { font-size: 14.5px; }
    }

    @keyframes pop-in {
      from { opacity: 0; transform: translateY(-4px); }
      to   { opacity: 1; transform: translateY(0); }
    }

    .popup--error { border-color: #fbd38d; }

    .popup__header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px 8px;
      border-bottom: 1px solid #f0f0f0;
      background: #f8faff;
      flex-shrink: 0;
      cursor: move;
      touch-action: none;    /* let pointer events drive drag on touch devices */
      user-select: none;
    }
    .popup__header--dragging { cursor: grabbing; }
    .popup--error .popup__header {
      background: #fffbf0;
      border-bottom-color: #fbd38d;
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
    .popup--error .popup__title { color: #c05621; }

    /* -- Right-side icon cluster: language / settings / close -- */
    .popup__actions {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .popup__icon-btn {
      all: unset;
      cursor: pointer;
      box-sizing: border-box;
      width: 26px; height: 26px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      color: #718096;
      transition: background 0.15s, color 0.15s;
    }
    .popup__icon-btn:hover {
      background: #edf2f7;
      color: #2d3748;
    }
    .popup__icon-btn > svg {
      display: block;
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    .popup__icon-btn--close { color: #a0aec0; }

    /* -- Language dropdown menu --
       Rendered at the shadow-root level with position: fixed and coordinates
       computed from the lang button's client rect. This escapes the popup's
       overflow:hidden clipping and the body's scroll container, so the menu
       never gets truncated even when the popup card is short. */
    .popup__menu {
      position: fixed;
      min-width: 130px;
      max-height: min(320px, 80vh);
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      box-shadow: 0 6px 20px rgba(0,0,0,0.12);
      padding: 4px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .popup__menu-item {
      all: unset;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 5px;
      font-size: 13px;
      color: #2d3748;
    }
    .popup__menu-item:hover { background: #f0f4ff; }
    .popup__menu-item--active { color: #0070f3; font-weight: 600; }
    .popup__menu-check {
      display: inline-block;
      width: 12px;
      color: #0070f3;
      font-size: 11px;
      flex-shrink: 0;
    }

    .popup__body {
      padding: 10px 12px 12px;
      line-height: 1.65;
      color: #2d3748;
      font-size: 13.5px;
      max-height: 60vh;
      overflow-y: auto;
    }
    .popup__body--loading {
      color: #718096;
      font-style: italic;
    }

    .field {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: baseline;
      margin-bottom: 4px;
      font-size: 13px;
    }
    .field__label {
      color: #718096;
      font-weight: 600;
      flex-shrink: 0;
    }
    .field__value {
      color: #1a202c;
      word-break: break-word;
    }

    .popup__names {
      padding-bottom: 10px;
      margin-bottom: 10px;
      border-bottom: 1px solid #eef2f7;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .popup__explanation {
      word-break: break-word;
    }
    .popup__explanation--after-names {
      margin-top: 2px;
    }

    .popup__followup {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px dashed #e2e8f0;
      word-break: break-word;
      color: #2d3748;
    }
    .popup__followup--loading {
      color: #718096;
      font-style: italic;
      white-space: pre-wrap;
    }

    /* -- Nested lookup: renders a self-contained sub-explanation below the
       main body when the user asks about a term found inside the answer.
       Distinct look: thicker top border + slight tint so it reads as a
       "child card", not as more of the main answer. */
    .popup__nested {
      margin-top: 12px;
      padding: 10px 10px 12px;
      background: #f8fbff;
      border: 1px solid #dbe8ff;
      border-radius: 8px;
      position: relative;
    }
    .popup__nested-header {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 8px;
      padding-right: 20px; /* room for close button */
      font-size: 13px;
      font-weight: 600;
      color: #0070f3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .popup__nested-arrow {
      color: #a0aec0;
      font-size: 12px;
      flex-shrink: 0;
    }
    .popup__nested-close {
      all: unset;
      position: absolute;
      top: 6px; right: 6px;
      width: 20px; height: 20px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      color: #a0aec0;
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    }
    .popup__nested-close:hover { background: #edf2f7; color: #4a5568; }
    .popup__nested-close > svg { display: block; width: 12px; height: 12px; }
    .popup__nested-body {
      font-size: 13px;
      color: #2d3748;
      word-break: break-word;
    }
    .popup__nested-body--loading {
      color: #718096;
      font-style: italic;
    }
    .popup__nested-body--error {
      color: #c05621;
    }
    .popup__nested .popup__names {
      padding-bottom: 8px;
      margin-bottom: 8px;
      border-bottom-color: #dbe8ff;
    }

    /* -- Floating "Explain" chip that follows text selection inside the
       main body. Positioned via fixed coords so it can escape .popup's
       overflow:hidden clipping. */
    .popup__chip {
      position: fixed;
      z-index: 2147483647;
      padding: 4px 10px;
      background: #0070f3;
      color: #fff;
      border: none;
      border-radius: 14px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0,112,243,0.35);
      display: inline-flex;
      align-items: center;
      gap: 4px;
      max-width: 260px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      animation: chip-in 100ms ease-out;
    }
    @keyframes chip-in {
      from { opacity: 0; transform: translateY(2px) scale(0.96); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .popup__chip:hover { background: #005ecb; }

    /* -- Markdown elements inside .popup__explanation / .popup__followup -- */
    .popup__explanation code, .popup__followup code, .popup__nested-body code {
      background: #f0f4ff;
      color: #3451b2;
      padding: 1px 5px;
      border-radius: 3px;
      font-family: 'SFMono-Regular', 'Consolas', 'Menlo', monospace;
      font-size: 12.5px;
    }
    .popup__explanation pre, .popup__followup pre, .popup__nested-body pre {
      background: #f6f8fa;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 8px 10px;
      overflow-x: auto;
      margin: 6px 0;
    }
    .popup__explanation pre code, .popup__followup pre code, .popup__nested-body pre code {
      background: none;
      padding: 0;
      color: #24292e;
      font-size: 12px;
    }
    .popup__explanation ul, .popup__followup ul, .popup__nested-body ul {
      margin: 4px 0;
      padding-left: 18px;
    }
    .popup__explanation li, .popup__followup li, .popup__nested-body li {
      margin: 2px 0;
      line-height: 1.5;
    }
    .popup__explanation strong, .popup__followup strong, .popup__nested-body strong { font-weight: 600; }
    .popup__explanation em, .popup__followup em, .popup__nested-body em { font-style: italic; }

    .popup__toolbar {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 8px 10px;
      border-top: 1px solid #f0f0f0;
      background: #fafbfc;
      flex-shrink: 0;
    }
    .popup__btn {
      all: unset;
      cursor: pointer;
      font-size: 12px;
      padding: 5px 12px;
      border-radius: 5px;
      background: #eef4ff;
      color: #0070f3;
      border: 1px solid #d6e4ff;
      transition: background 0.15s;
    }
    .popup__btn:hover { background: #dbe8ff; }
    .popup__btn:disabled { opacity: 0.5; cursor: default; }

    /* -- Onboarding -- */
    .onboarding__hint {
      color: #4a5568;
      font-size: 12.5px;
      margin-bottom: 12px;
      line-height: 1.5;
    }
    .onboarding__field { margin-bottom: 10px; }
    .onboarding__label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: #4a5568;
      margin-bottom: 4px;
    }
    .onboarding__input {
      width: 100%;
      padding: 6px 8px;
      border: 1px solid #d0d7e2;
      border-radius: 5px;
      font-size: 13px;
      font-family: 'SFMono-Regular', 'Consolas', monospace;
      color: #1a202c;
      background: #fff;
    }
    .onboarding__input:focus {
      outline: none;
      border-color: #0070f3;
      box-shadow: 0 0 0 2px rgba(0,112,243,0.15);
    }
    .onboarding__primary {
      all: unset;
      display: block;
      width: 100%;
      text-align: center;
      cursor: pointer;
      padding: 8px 12px;
      background: #0070f3;
      color: #fff;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 600;
      margin-top: 4px;
      transition: background 0.15s;
    }
    .onboarding__primary:hover { background: #005ecb; }
    .onboarding__primary:disabled { background: #a0aec0; cursor: default; }
    .onboarding__advanced {
      display: block;
      margin-top: 10px;
      text-align: center;
      color: #718096;
      font-size: 12px;
      cursor: pointer;
      text-decoration: none;
    }
    .onboarding__advanced:hover { color: #0070f3; text-decoration: underline; }
    .onboarding__error {
      color: #c53030;
      font-size: 12px;
      margin-top: 6px;
      min-height: 16px;
    }
  `;

  // -- Popup state ------------------------------------------------------------

  // Single global popup instance. The popup owns its Shadow DOM host and a
  // reactive state object; UI helpers below read/write this state.
  const state = {
    hostEl:    null,
    shadow:    null,
    term:      '',
    lang:      'English',
    level:     1,           // current highest level rendered (1 = base, 2+ = followups)
    baseAnswer: '',         // captured base explanation, used as "previous" for followups
    followupAnswers: [],    // extra text blocks for level>1
    pinnedPos: null,        // {top, left} — set on drag, persisted across sessions
    nestedTerm: null,       // the sub-term currently shown in the nested panel
    chipEl:     null,       // floating "Explain X" chip element (in document, not shadow)
    chipTerm:   '',         // the text the chip is currently offering to explain
  };

  function i18n(key, fallback) {
    return chrome.i18n.getMessage(key) || fallback || key;
  }

  const LABEL_FULL = {
    '中文': '全称', '日本語': '正式名称', 'Deutsch': 'Vollform',
    'Français': 'Forme complète', 'Español': 'Forma completa', 'Português': 'Forma completa',
  };
  function labelFull(lang) {
    return LABEL_FULL[lang] || 'Full';
  }

  const UI_STRINGS = {
    loading:      { '中文': '查询中...', '日本語': '検索中...', 'Deutsch': 'Lädt...', 'Français': 'Chargement...', 'Español': 'Cargando...', 'Português': 'Carregando...' },
    moreDetail:   { '中文': '更详细', '日本語': 'もっと詳しく', 'Deutsch': 'Mehr Details', 'Français': 'Plus de détails', 'Español': 'Más detalle', 'Português': 'Mais detalhes' },
    moreLoading:  { '中文': '正在生成更详细的解释...', '日本語': '詳細を取得中...', 'Deutsch': 'Lädt mehr Details...', 'Français': 'Chargement...', 'Español': 'Cargando más...', 'Português': 'Carregando...' },
    explain:      { '中文': '解释', '日本語': '説明', 'Deutsch': 'Erklären', 'Français': 'Expliquer', 'Español': 'Explicar', 'Português': 'Explicar' },
  };
  function uiStr(key, lang) {
    return (UI_STRINGS[key] && UI_STRINGS[key][lang]) || {
      loading: 'Looking up...', moreDetail: 'More detail',
      moreLoading: 'Getting more detail...', explain: 'Explain',
    }[key];
  }

  // Tear down the popup. Note: state.pinnedPos is intentionally NOT cleared
  // here — the drag position is persisted per user preference (chrome.storage
  // .local) and applies to every subsequent popup until they drag it again.
  function removePopup() {
    if (state.hostEl) {
      state.hostEl.remove();
      state.hostEl = null;
      state.shadow = null;
    }
    hideChip();
    state.nestedTerm = null;
    document.removeEventListener('mousedown', onOutsideClick);
  }

  function onOutsideClick(e) {
    // NOTE: our shadow is closed. composedPath() called from a listener
    // attached OUTSIDE the shadow (i.e. here on document) retargets to the
    // host — we cannot inspect any inner element (menu, buttons) from here.
    // So the only useful question at this level is "did the click land inside
    // the host at all?". Menu close-on-outside-menu-click is handled by the
    // menu item / lang-button handlers themselves.
    if (state.hostEl && !e.composedPath().includes(state.hostEl)) {
      removePopup();
    }
  }

  function positionPopup(hostEl) {
    // If the user has pinned a position by dragging, honor it exactly. We use
    // position: fixed here so the popup keeps its VISUAL spot regardless of
    // page scroll — the user's mental model is "top-right corner", not "at
    // absolute pixel Y=800 on this page".
    if (state.pinnedPos) {
      const { top, left } = state.pinnedPos;
      // Clamp in case the viewport shrank since the position was saved.
      const w = 440, h = 200; // rough — will re-clamp in clampPopupIntoViewport
      const clampedLeft = Math.max(6, Math.min(left, window.innerWidth  - w - 6));
      const clampedTop  = Math.max(6, Math.min(top,  window.innerHeight - h - 6));
      applyPinnedPosition(hostEl, clampedTop, clampedLeft);
      return;
    }

    const sel = window.getSelection();
    let top = 200, left = 200;
    if (sel && sel.rangeCount > 0) {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width || rect.height) {
        top  = rect.bottom + window.scrollY + 8;
        left = rect.left   + window.scrollX;
      }
    }

    // Clamp inside the visible viewport. Use the actual popup size after it's
    // in the DOM; before that we can only guess from the CSS max width.
    const guessW = Math.min(440, window.innerWidth - 24);
    const guessH = 200;
    const maxLeft = window.scrollX + window.innerWidth  - guessW - 8;
    const maxTop  = window.scrollY + window.innerHeight - guessH - 8;
    left = Math.max(window.scrollX + 8, Math.min(left, maxLeft));
    top  = Math.max(window.scrollY + 8, Math.min(top,  maxTop));

    applyHostPosition(hostEl, top, left);
  }

  // Absolute-positioned host, coordinates are page-relative (scroll-inclusive).
  // Used for the initial popup that anchors to the selection.
  function applyHostPosition(hostEl, top, left) {
    hostEl.style.cssText = `
      all: initial;
      position: absolute;
      top: ${top}px;
      left: ${left}px;
      z-index: 2147483647;
    `;
  }

  // Fixed-positioned host, coordinates are viewport-relative. Used after the
  // user drags — the popup stays where they put it visually, ignoring scroll.
  function applyPinnedPosition(hostEl, top, left) {
    hostEl.style.cssText = `
      all: initial;
      position: fixed;
      top: ${top}px;
      left: ${left}px;
      z-index: 2147483647;
    `;
  }

  // Make `handle` a drag handle for the popup: pointerdown starts a drag,
  // pointermove translates the host, pointerup commits the pinned position.
  // Uses Pointer Events so touch works. maxWidth/maxHeight cached at drag
  // start avoid layout re-reads on every move.
  function attachDrag(handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      // Never start a drag when the user is trying to click a header icon.
      if (e.target.closest && e.target.closest('.popup__icon-btn')) return;
      if (!state.hostEl) return;

      const hostRect = state.hostEl.getBoundingClientRect();
      // Drag operates entirely in viewport coordinates — the popup switches
      // to position: fixed for the duration and stays fixed after commit.
      const startTop  = hostRect.top;
      const startLeft = hostRect.left;
      const startX = e.clientX;
      const startY = e.clientY;
      const w = hostRect.width;
      const h = hostRect.height;

      handle.classList.add('popup__header--dragging');
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();

      const onMove = (ev) => {
        let newLeft = startLeft + (ev.clientX - startX);
        let newTop  = startTop  + (ev.clientY - startY);

        // Clamp inside the viewport (viewport-relative math).
        const maxLeft = window.innerWidth  - w - 6;
        const maxTop  = window.innerHeight - h - 6;
        newLeft = Math.max(6, Math.min(newLeft, maxLeft));
        newTop  = Math.max(6, Math.min(newTop,  maxTop));

        applyPinnedPosition(state.hostEl, newTop, newLeft);
      };
      const onUp = (ev) => {
        handle.classList.remove('popup__header--dragging');
        try { handle.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
        handle.removeEventListener('pointermove',  onMove);
        handle.removeEventListener('pointerup',    onUp);
        handle.removeEventListener('pointercancel',onUp);

        // Persist the final position. Stored as viewport-relative coords —
        // a pinned popup is meant to keep its VISUAL spot regardless of page
        // or scroll, so applyHostPosition renders it with position: fixed.
        const finalRect = state.hostEl.getBoundingClientRect();
        state.pinnedPos = {
          top:  finalRect.top,
          left: finalRect.left,
        };
        chrome.storage.local.set({ pinnedPos: state.pinnedPos }).catch(() => {});
      };

      handle.addEventListener('pointermove',   onMove);
      handle.addEventListener('pointerup',     onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  // -- Nested lookup (chip + sub-panel) ---------------------------------------

  // Trimmed selection text, bounded so we don't offer to explain a whole
  // paragraph. Returns '' when the selection is empty, cross-element, or
  // outside the sensible term-length range.
  function currentSelectionInShadow() {
    if (!state.shadow) return { text: '', rect: null };
    const sel = state.shadow.getSelection && state.shadow.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return { text: '', rect: null };
    const text = (sel.toString() || '').trim();
    if (!text) return { text: '', rect: null };
    if (text.length < 1 || text.length > 60) return { text: '', rect: null };
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return { text: '', rect: null };
    return { text, rect };
  }

  function hideChip() {
    if (state.chipEl) {
      state.chipEl.remove();
      state.chipEl = null;
      state.chipTerm = '';
    }
  }

  // Show/refresh the floating "Explain X" chip anchored above a selection
  // rect. The chip lives in document.body (not the shadow) so it can float
  // over anything and use position:fixed with pixel-accurate coords.
  function showChip(term, rect) {
    if (!state.chipEl) {
      state.chipEl = document.createElement('button');
      state.chipEl.type = 'button';
      state.chipEl.className = 'sap-jargon-chip';
      // Inline styles — this element is in the LIGHT DOM, not the shadow.
      state.chipEl.style.cssText = `
        all: initial;
        position: fixed;
        z-index: 2147483647;
        padding: 4px 10px;
        background: #0070f3;
        color: #fff;
        border: none;
        border-radius: 14px;
        font: 500 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(0,112,243,0.35);
        max-width: 260px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      `;
      // mousedown, not click — the browser clears the selection on the next
      // mousedown after we position ourselves, so we need to fire before
      // that clearing runs. preventDefault keeps the selection intact for
      // any UX/debug visibility (harmless if it clears afterwards).
      state.chipEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const t = state.chipTerm;
        hideChip();
        if (!t) return;
        state.nestedTerm = t;
        renderNestedPanel(t);
        chrome.runtime.sendMessage({
          action:     'EXPLAIN_NESTED',
          term:       t,
          parentTerm: state.term,
          lang:       state.lang,
        });
      });
      document.body.appendChild(state.chipEl);
    }
    state.chipTerm = term;
    state.chipEl.textContent = `🔍 ${uiStr('explain', state.lang)} "${term}"`;

    // Prefer above the selection; if there's no room, drop below.
    const w = state.chipEl.offsetWidth  || 100;
    const h = state.chipEl.offsetHeight || 26;
    const gap = 6;
    let top  = rect.top - h - gap;
    if (top < 4) top = rect.bottom + gap;
    let left = rect.left + (rect.width / 2) - (w / 2);
    left = Math.max(4, Math.min(left, window.innerWidth - w - 4));
    state.chipEl.style.top  = `${top}px`;
    state.chipEl.style.left = `${left}px`;
  }

  // Wire an element (main body's explanation/followup) so that a text
  // selection inside it surfaces the chip. Nested body has its own probe
  // that skips the chip and triggers directly.
  function attachLookupProbe(el) {
    const onChange = () => {
      // Ignore any selection during onboarding/error popups.
      if (!state.shadow) return;
      const { text, rect } = currentSelectionInShadow();
      if (!text) { hideChip(); return; }
      // Don't offer to look up the same term the popup is currently showing.
      if (text === state.term) { hideChip(); return; }
      showChip(text, rect);
    };
    el.addEventListener('mouseup', onChange);
    el.addEventListener('keyup',   onChange);
    el.addEventListener('dblclick', onChange);
  }

  // Nested-panel probe: any selection inside the nested panel triggers a
  // sub-lookup that REPLACES the panel contents. No chip — the panel is
  // itself the "click here to dig deeper" surface.
  function attachNestedProbe(el) {
    const onChange = () => {
      const { text } = currentSelectionInShadow();
      if (!text) return;
      if (text === state.nestedTerm) return; // already showing
      if (text === state.term)       return; // don't recurse to the parent
      state.nestedTerm = text;
      hideChip();
      renderNestedPanel(text);
      chrome.runtime.sendMessage({
        action:     'EXPLAIN_NESTED',
        term:       text,
        parentTerm: state.term,
        lang:       state.lang,
      });
    };
    // Slight delay via requestAnimationFrame lets the browser finalize the
    // selection (dblclick fires before the range is set on some engines).
    const handler = () => requestAnimationFrame(onChange);
    el.addEventListener('mouseup',  handler);
    el.addEventListener('keyup',    handler);
    el.addEventListener('dblclick', handler);
  }

  // Insert (or replace) the nested sub-panel at the bottom of the main body.
  // `state` describes what to render: 'loading' | 'result' | 'error'.
  function renderNestedPanel(term, { status = 'loading', full = '', name = '', explanation = '', error = '' } = {}) {
    if (!state.shadow) return;
    const body = state.shadow.querySelector('[data-role="body"]');
    if (!body) return;

    // Replace existing panel if any.
    let panel = body.querySelector('[data-role="nested"]');
    if (panel) panel.remove();

    panel = document.createElement('div');
    panel.className = 'popup__nested';
    panel.dataset.role = 'nested';

    // Header: ↳ arrow + term + close.
    const header = document.createElement('div');
    header.className = 'popup__nested-header';
    const arrow = document.createElement('span');
    arrow.className = 'popup__nested-arrow';
    arrow.textContent = '↳';
    const label = document.createElement('span');
    label.textContent = term;
    header.appendChild(arrow);
    header.appendChild(label);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'popup__nested-close';
    closeBtn.type = 'button';
    closeBtn.title = i18n('nestedCloseTitle', 'Close');
    closeBtn.setAttribute('aria-label', i18n('nestedCloseTitle', 'Close'));
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', () => {
      state.nestedTerm = null;
      panel.remove();
    });

    panel.appendChild(header);
    panel.appendChild(closeBtn);

    const content = document.createElement('div');
    content.className = 'popup__nested-body';
    content.dataset.role = 'nested-body';

    if (status === 'loading') {
      content.classList.add('popup__nested-body--loading');
      content.textContent = uiStr('loading', state.lang);
    } else if (status === 'error') {
      content.classList.add('popup__nested-body--error');
      content.textContent = error || i18n('popupError', 'Error');
    } else {
      // structured result
      const hasNames = !!full;
      if (hasNames) {
        const names = document.createElement('div');
        names.className = 'popup__names';
        const mkRow = (labelText, value) => {
          if (!value) return null;
          const row = document.createElement('div');
          row.className = 'field';
          const lbl = document.createElement('span');
          lbl.className = 'field__label';
          lbl.textContent = labelText + ':';
          const val = document.createElement('span');
          val.className = 'field__value';
          val.textContent = value;
          row.appendChild(lbl);
          row.appendChild(val);
          return row;
        };
        const fullRow = mkRow(labelFull(state.lang), full);
        if (fullRow) names.appendChild(fullRow);
        content.appendChild(names);
      }
      const exp = document.createElement('div');
      exp.innerHTML = renderMarkdown(explanation || '');
      content.appendChild(exp);
    }

    panel.appendChild(content);
    body.appendChild(panel);

    // Nested content is itself lookup-able: selecting a word inside it
    // triggers another sub-lookup that replaces this panel.
    if (status === 'result') attachNestedProbe(content);

    // Scroll into view so the user actually sees the new panel.
    panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Build a fresh popup shell every time. Reusing across requests sounds
  // efficient but leaks stale state (level, followups, position after scroll)
  // and dwarfs the DOM cost; rebuilding is simpler and correct.
  function ensureShell({ isError, mode }) {
    removePopup();

    state.hostEl = document.createElement('div');
    state.hostEl.id = 'sap-jargon-host';
    state.shadow = state.hostEl.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = POPUP_STYLES;

    const wrapper = document.createElement('div');
    wrapper.className = 'popup' + (isError ? ' popup--error' : '');
    wrapper.dataset.mode = mode || 'explain';

    state.shadow.appendChild(styleEl);
    state.shadow.appendChild(wrapper);
    document.body.appendChild(state.hostEl);
    positionPopup(state.hostEl);

    // Close the language dropdown when the user clicks anywhere inside the
    // popup that isn't the dropdown itself. Must be attached INSIDE the
    // shadow — a document-level listener retargets and loses the real target.
    // The lang button and menu items call e.stopPropagation() so their
    // handlers run first and this listener never sees those clicks.
    wrapper.addEventListener('mousedown', (e) => {
      const menu = state.shadow.querySelector('[data-role="lang-menu"]');
      if (menu && !menu.contains(e.target)) menu.remove();
    });

    // After the caller fills in body/toolbar and layout settles, do a real
    // clamp using measured dimensions. Runs for both anchored and pinned
    // popups — pinnedPos was saved with the previous viewport, so a smaller
    // viewport now can still push it off-screen.
    requestAnimationFrame(() => clampPopupIntoViewport());

    setTimeout(() => document.addEventListener('mousedown', onOutsideClick), 0);
    return { shadow: state.shadow, wrapper };
  }

  // After the popup is in the DOM we know its real size — pull it back inside
  // the viewport if any edge escapes. Handles both anchored (absolute /
  // page-coord) and pinned (fixed / viewport-coord) popups.
  function clampPopupIntoViewport() {
    if (!state.hostEl) return;
    const rect = state.hostEl.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    if (!w || !h) return;

    if (state.pinnedPos) {
      // Viewport-relative clamp for fixed positioning.
      let top  = rect.top;
      let left = rect.left;
      const clampedLeft = Math.max(6, Math.min(left, window.innerWidth  - w - 6));
      const clampedTop  = Math.max(6, Math.min(top,  window.innerHeight - h - 6));
      if (clampedLeft !== left || clampedTop !== top) {
        applyPinnedPosition(state.hostEl, clampedTop, clampedLeft);
        state.pinnedPos = { top: clampedTop, left: clampedLeft };
      }
      return;
    }

    // Absolute / page-coord clamp for anchored popup.
    let top  = rect.top  + window.scrollY;
    let left = rect.left + window.scrollX;

    const minLeft = window.scrollX + 6;
    const minTop  = window.scrollY + 6;
    const maxLeft = window.scrollX + window.innerWidth  - w - 6;
    const maxTop  = window.scrollY + window.innerHeight - h - 6;

    const clampedLeft = Math.max(minLeft, Math.min(left, maxLeft));
    const clampedTop  = Math.max(minTop,  Math.min(top,  maxTop));
    if (clampedLeft !== left || clampedTop !== top) {
      applyHostPosition(state.hostEl, clampedTop, clampedLeft);
    }
  }

  // -- Renderers --------------------------------------------------------------

  // Close any open language dropdown menu. Called on outside click and after selection.
  function closeLangMenu() {
    if (!state.shadow) return;
    const menu = state.shadow.querySelector('[data-role="lang-menu"]');
    if (menu) menu.remove();
  }

  function toggleLangMenu(anchorBtn) {
    if (!state.shadow) return;
    const existing = state.shadow.querySelector('[data-role="lang-menu"]');
    if (existing) { existing.remove(); return; }

    const menu = document.createElement('div');
    menu.className = 'popup__menu';
    menu.dataset.role = 'lang-menu';

    SUPPORTED_LANGS.forEach((lg) => {
      const item = document.createElement('button');
      item.className = 'popup__menu-item' + (lg === state.lang ? ' popup__menu-item--active' : '');
      item.type = 'button';

      const check = document.createElement('span');
      check.className = 'popup__menu-check';
      check.textContent = lg === state.lang ? '✓' : '';

      const label = document.createElement('span');
      label.textContent = lg;

      item.appendChild(check);
      item.appendChild(label);
      // Use mousedown, not click: menu items live under a wrapper-level
      // mousedown handler that removes the menu when a click lands outside
      // it. If we listened for click here, the menu would already be gone
      // (or the target detached) by the time click fires. stopPropagation
      // keeps the wrapper handler from closing the menu before we run.
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeLangMenu();
        if (lg === state.lang) return;
        state.lang  = lg;
        state.level = 1;
        state.baseAnswer = '';
        state.followupAnswers = [];
        chrome.runtime.sendMessage({
          action:      'EXPLAIN_TERM',
          term:        state.term,
          lang:        state.lang,
          persistLang: true,
        });
      });
      menu.appendChild(item);
    });

    // Render at the shadow-root level (not inside the header) so the menu
    // isn't clipped by .popup's overflow:hidden or .popup__body's scroll
    // container. Use position:fixed anchored to the button's viewport rect.
    state.shadow.appendChild(menu);

    const rect      = anchorBtn.getBoundingClientRect();
    const menuWidth = menu.offsetWidth  || 140;
    const menuHeight= menu.offsetHeight || 200;
    const gap       = 6;

    // Prefer opening below the button; flip above if there isn't room.
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight + gap && rect.top > spaceBelow;
    const top  = openUpward
      ? Math.max(4, rect.top - gap - menuHeight)
      : Math.min(window.innerHeight - menuHeight - 4, rect.bottom + gap);

    // Right-align to the button, but clamp so we stay on-screen on the left.
    const left = Math.max(4, Math.min(window.innerWidth - menuWidth - 4,
                                       rect.right - menuWidth));
    menu.style.top  = `${top}px`;
    menu.style.left = `${left}px`;

    // If the user scrolls or resizes while the menu is open, the fixed-coord
    // math is no longer accurate. Simplest correct behavior: close.
    const dismiss = () => closeLangMenu();
    window.addEventListener('scroll',  dismiss, { once: true, capture: true });
    window.addEventListener('resize',  dismiss, { once: true });
  }

  function renderHeader(wrapper, { term, isError }) {
    const header = document.createElement('div');
    header.className = 'popup__header';

    const title = document.createElement('span');
    title.className = 'popup__title';
    title.textContent = term || '';

    // Right-side icon cluster: 🌐 language, ⚙ settings, × close.
    // Onboarding / error headers keep the same layout minus the language menu.
    const actions = document.createElement('div');
    actions.className = 'popup__actions';

    if (!isError && wrapper.dataset.mode !== 'onboarding') {
      const langBtn = document.createElement('button');
      langBtn.className = 'popup__icon-btn';
      langBtn.type = 'button';
      langBtn.title = i18n('popupLangLabel', 'Language');
      langBtn.setAttribute('aria-label', i18n('popupLangLabel', 'Language'));
      langBtn.innerHTML = ICONS.globe;
      // mousedown (not click) mirrors the menu-item handlers so the toggle
      // fires before the wrapper-level "close-on-outside-menu" mousedown.
      langBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleLangMenu(langBtn);
      });
      actions.appendChild(langBtn);
    }

    const setBtn = document.createElement('button');
    setBtn.className = 'popup__icon-btn';
    setBtn.type = 'button';
    setBtn.title = i18n('popupSettings', 'Settings');
    setBtn.setAttribute('aria-label', i18n('popupSettings', 'Settings'));
    setBtn.innerHTML = ICONS.gear;
    setBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS' });
    });
    actions.appendChild(setBtn);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'popup__icon-btn popup__icon-btn--close';
    closeBtn.type = 'button';
    closeBtn.title = i18n('popupClose', 'Close');
    closeBtn.setAttribute('aria-label', i18n('popupClose', 'Close'));
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', removePopup);
    actions.appendChild(closeBtn);

    header.appendChild(title);
    header.appendChild(actions);
    wrapper.appendChild(header);

    // Header doubles as the drag handle. Onboarding/error keep the same
    // behavior — dragging a modal is a common expectation. The handler
    // ignores clicks that land on any .popup__icon-btn.
    attachDrag(header);
  }

  function renderLoading(wrapper) {
    const body = document.createElement('div');
    body.className = 'popup__body popup__body--loading';
    body.dataset.role = 'body';
    body.textContent = uiStr('loading', state.lang);
    wrapper.appendChild(body);
  }

  function renderStructuredBody(wrapper, { full, name, explanation }) {
    const body = document.createElement('div');
    body.className = 'popup__body';
    body.dataset.role = 'body';

    const hasNames = !!full;

    // Names group (full expansion) — sits at the top, tight.
    if (hasNames) {
      const names = document.createElement('div');
      names.className = 'popup__names';

      if (full) {
        const row = document.createElement('div');
        row.className = 'field';
        const label = document.createElement('span');
        label.className = 'field__label';
        label.textContent = labelFull(state.lang) + ':';
        const value = document.createElement('span');
        value.className = 'field__value';
        value.textContent = full;
        row.appendChild(label);
        row.appendChild(value);
        names.appendChild(row);
      }

      body.appendChild(names);
    }

    const exp = document.createElement('div');
    // When we have a names group above, add a visual gap + separator so the
    // explanation reads as a distinct paragraph rather than a run-on.
    exp.className = 'popup__explanation' + (hasNames ? ' popup__explanation--after-names' : '');
    // Explanation is trusted-only-after-escaping (see renderMarkdown), never
    // raw user input. LLM may return **bold**, `code`, - list items etc.
    exp.innerHTML = renderMarkdown(explanation || '');
    attachLookupProbe(exp);
    body.appendChild(exp);

    wrapper.appendChild(body);
  }

  function renderToolbar(wrapper) {
    const bar = document.createElement('div');
    bar.className = 'popup__toolbar';
    bar.dataset.role = 'toolbar';

    const moreBtn = document.createElement('button');
    moreBtn.className = 'popup__btn';
    moreBtn.dataset.role = 'more';
    moreBtn.type = 'button';
    moreBtn.textContent = '🔍 ' + uiStr('moreDetail', state.lang);
    moreBtn.addEventListener('click', () => {
      if (moreBtn.disabled) return;
      moreBtn.disabled = true;
      const nextLevel = state.level + 1;
      chrome.runtime.sendMessage({
        action:         'EXPLAIN_MORE',
        term:           state.term,
        lang:           state.lang,
        level:          nextLevel,
        previousAnswer: state.baseAnswer || '',
      });
      state.level = nextLevel;
    });
    bar.appendChild(moreBtn);

    wrapper.appendChild(bar);
  }

  // Add or update a followup block at `level`. If placeholder=true, shows loading text.
  function appendFollowup(wrapper, level, text, placeholder) {
    const body = wrapper.querySelector('[data-role="body"]');
    if (!body) return;

    let block = body.querySelector(`[data-followup-level="${level}"]`);
    const isNew = !block;
    if (!block) {
      block = document.createElement('div');
      block.className = 'popup__followup';
      block.dataset.followupLevel = String(level);
      body.appendChild(block);
    }
    // Placeholder text (loading / error prefix) is our own string, render as
    // plain text; the real followup content is markdown from the LLM.
    if (placeholder) {
      block.textContent = text || '';
    } else {
      block.innerHTML = renderMarkdown(text || '');
    }
    block.classList.toggle('popup__followup--loading', !!placeholder);

    // Followups are lookup-able too — attach the probe once, after the first
    // real (non-placeholder) render.
    if (isNew && !placeholder) attachLookupProbe(block);
    if (!isNew && !placeholder && !block.dataset.probed) {
      attachLookupProbe(block);
      block.dataset.probed = '1';
    }

    // Scroll new block into view.
    block.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function reenableMoreButton() {
    if (!state.shadow) return;
    const btn = state.shadow.querySelector('[data-role="more"]');
    if (btn) btn.disabled = false;
  }

  // -- Public render entry points --------------------------------------------

  function showLoading({ term, lang }) {
    state.term  = term || '';
    state.lang  = lang || state.lang;
    state.level = 1;
    state.baseAnswer = '';
    state.followupAnswers = [];
    state.nestedTerm = null;
    hideChip();

    const { wrapper } = ensureShell({ mode: 'explain' });
    renderHeader(wrapper, { term });
    renderLoading(wrapper);
    renderToolbar(wrapper);
  }

  function showExplanation({ term, lang, full, name, explanation }) {
    state.term  = term || '';
    state.lang  = lang || state.lang;
    state.level = 1;
    state.baseAnswer = explanation || '';
    state.followupAnswers = [];
    state.nestedTerm = null;
    hideChip();

    const { wrapper } = ensureShell({ mode: 'explain' });
    renderHeader(wrapper, { term });
    renderStructuredBody(wrapper, { full, name, explanation });
    renderToolbar(wrapper);
  }

  function appendLoading({ level }) {
    if (!state.shadow) return;
    const wrapper = state.shadow.querySelector('.popup');
    if (!wrapper) return;
    appendFollowup(wrapper, level, uiStr('moreLoading', state.lang), true);
  }

  function appendExplanation({ level, explanation }) {
    if (!state.shadow) return;
    const wrapper = state.shadow.querySelector('.popup');
    if (!wrapper) return;
    appendFollowup(wrapper, level, explanation, false);
    state.followupAnswers[level] = explanation;
    reenableMoreButton();
  }

  function showError({ term, level, error }) {
    // Error during a followup: replace the placeholder with the error text,
    // keep the base answer intact.
    if (level && level > 1 && state.shadow) {
      const wrapper = state.shadow.querySelector('.popup');
      if (wrapper) {
        appendFollowup(wrapper, level, '⚠ ' + (error || i18n('popupError', 'Error')), false);
        reenableMoreButton();
        return;
      }
    }
    // Initial error: fresh popup.
    const displayTerm = term || 'Error';
    state.term = displayTerm;
    const { wrapper } = ensureShell({ isError: true, mode: 'explain' });
    renderHeader(wrapper, { term: displayTerm, isError: true });

    const body = document.createElement('div');
    body.className = 'popup__body';
    body.textContent = error || i18n('popupError', 'Failed to get explanation');
    wrapper.appendChild(body);

    renderToolbar(wrapper);
  }

  // -- Onboarding ------------------------------------------------------------

  function renderOnboarding({ term }) {
    state.term = term || '';

    const { wrapper } = ensureShell({ mode: 'onboarding' });
    renderHeader(wrapper, { term: i18n('onboardingTitle', 'First-time setup') });

    const body = document.createElement('div');
    body.className = 'popup__body';

    const hint = document.createElement('div');
    hint.className = 'onboarding__hint';
    hint.textContent = i18n('onboardingHint', 'Copy the API Key from your HAI desktop app panel.');
    body.appendChild(hint);

    const mkField = (labelKey, labelFallback, type) => {
      const field = document.createElement('div');
      field.className = 'onboarding__field';
      const label = document.createElement('label');
      label.className = 'onboarding__label';
      label.textContent = i18n(labelKey, labelFallback);
      const input = document.createElement('input');
      input.className = 'onboarding__input';
      input.type = type;
      input.autocomplete = 'off';
      input.spellcheck = false;
      field.appendChild(label);
      field.appendChild(input);
      body.appendChild(field);
      return input;
    };

    const tokenInput = mkField('onboardingAuthToken', 'HAI API Key', 'password');

    const err = document.createElement('div');
    err.className = 'onboarding__error';
    body.appendChild(err);

    const saveBtn = document.createElement('button');
    saveBtn.className = 'onboarding__primary';
    const saveLabel = term
      ? `${i18n('onboardingSaveExplain', 'Save & Explain')} "${term}"`
      : i18n('onboardingSaveExplain', 'Save & Explain');
    saveBtn.textContent = saveLabel;
    saveBtn.addEventListener('click', async () => {
      const authToken = tokenInput.value.trim();
      if (!authToken) {
        err.textContent = i18n('onboardingMissing', 'API Key is required.');
        return;
      }
      err.textContent = '';
      saveBtn.disabled = true;
      saveBtn.textContent = i18n('onboardingSaving', 'Saving...');
      try {
        await chrome.runtime.sendMessage({
          action:    'SAVE_CREDENTIALS',
          apiKey:    '',
          authToken,
          term:      state.term,
          lang:      state.lang,
        });
        // Service worker will follow up with SHOW_LOADING / SHOW_EXPLANATION.
      } catch (e) {
        err.textContent = e?.message || 'Save failed';
        saveBtn.disabled = false;
        saveBtn.textContent = saveLabel;
      }
    });
    body.appendChild(saveBtn);

    const advanced = document.createElement('a');
    advanced.className = 'onboarding__advanced';
    advanced.textContent = i18n('onboardingAdvanced', 'Advanced settings →');
    advanced.href = '#';
    advanced.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS' });
    });
    body.appendChild(advanced);

    wrapper.appendChild(body);
    keyInput.focus();
  }

  // -- Message routing --------------------------------------------------------

  // Load the persisted pinned position eagerly so the very first popup on
  // this tab already uses it. .catch to survive extension contexts where
  // storage.local is unavailable (edge cases like incognito on certain
  // policies).
  chrome.storage.local.get('pinnedPos').then(({ pinnedPos }) => {
    if (pinnedPos && typeof pinnedPos.top === 'number' && typeof pinnedPos.left === 'number') {
      state.pinnedPos = pinnedPos;
    }
  }).catch(() => {});

  // Keep in sync when the user drags in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.pinnedPos) return;
    state.pinnedPos = changes.pinnedPos.newValue || null;
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg.action) {
      case 'PING':
        sendResponse({ ok: true });
        return;
      case 'SHOW_LOADING':
        showLoading(msg);
        break;
      case 'SHOW_EXPLANATION':
        showExplanation(msg);
        break;
      case 'APPEND_LOADING':
        appendLoading(msg);
        break;
      case 'APPEND_EXPLANATION':
        appendExplanation(msg);
        break;
      case 'SHOW_ERROR':
        showError(msg);
        break;
      case 'SHOW_ONBOARDING':
        renderOnboarding(msg);
        break;
      case 'SHOW_NESTED_LOADING':
        // Stale response (user moved on to another sub-term) — drop it.
        if (msg.term !== state.nestedTerm) break;
        renderNestedPanel(msg.term, { status: 'loading' });
        break;
      case 'SHOW_NESTED_EXPLANATION':
        if (msg.term !== state.nestedTerm) break;
        renderNestedPanel(msg.term, {
          status:      'result',
          full:        msg.full,
          name:        msg.name,
          explanation: msg.explanation,
        });
        break;
      case 'SHOW_NESTED_ERROR':
        if (msg.term !== state.nestedTerm) break;
        renderNestedPanel(msg.term, { status: 'error', error: msg.error });
        break;
    }
  });
})();
