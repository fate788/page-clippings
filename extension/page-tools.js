(() => {
  'use strict';

  const key = Symbol.for('zha-ye.page-tools');
  if (globalThis[key]) return { url: location.href };
  globalThis[key] = true;

  let mode = null;
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    :host {
      all: initial !important;
      display: block !important;
      position: fixed !important;
      inset: 0 !important;
      z-index: 2147483647 !important;
      pointer-events: none !important;
      color: #382729 !important;
      font: 13px/1.35 "Microsoft YaHei", "PingFang SC", system-ui, sans-serif !important;
      direction: ltr !important;
      writing-mode: horizontal-tb !important;
      color-scheme: light !important;
    }
    [hidden] { display: none !important; }
    .mode, .save {
      display: flex; align-items: center; gap: 7px;
      position: fixed; pointer-events: auto;
      border: 1px solid #dbc5b5; border-radius: 10px;
      background: #fffbf2; color: #553437; box-shadow: 0 5px 15px #39252229;
      padding: 5px 7px; box-sizing: border-box; font: inherit;
    }
    .mode { right: max(12px, env(safe-area-inset-right)); bottom: max(12px, env(safe-area-inset-bottom)); }
    .mode-label { padding-left: 3px; white-space: nowrap; font-weight: 600; }
    button { appearance: none; border: 0; border-radius: 6px; cursor: pointer; font: inherit; }
    button:focus-visible { outline: 2px solid #906052; outline-offset: 2px; }
    #close-inline-mode { background: #eee4d7; color: #5d4840; padding: 3px 6px; }
    #close-inline-mode:hover { background: #e9dccc; }
    #save-inline { background: #59383e; color: #fff8ec; padding: 5px 9px; white-space: nowrap; }
    #save-inline:hover { background: #47262e; }
    #save-inline:disabled { opacity: .72; cursor: default; }
    #inline-status { color: #426354; font-weight: 600; }
    #inline-status[data-error] { color: #943e48; }
    #inline-status:empty { display: none; }
  `);

  function control(tag, id, text = '') {
    const element = document.createElement(tag);
    element.id = id;
    element.textContent = text;
    if (tag === 'button') element.type = 'button';
    return element;
  }

  function isEditable(node) {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return Boolean(element?.isContentEditable || element?.closest('input, textarea, select'));
  }

  function readingRange(selection) {
    if (!selection?.rangeCount || selection.isCollapsed || document.designMode.toLowerCase() === 'on'
        || isEditable(document.activeElement) || isEditable(selection.anchorNode) || isEditable(selection.focusNode)) return null;
    const range = selection.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const overlap = common.querySelectorAll?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
    if (overlap && Array.from(overlap).some(element => range.intersectsNode(element))) return null;
    return range;
  }

  function nearby(range, maxContext) {
    const start = range.startContainer;
    const end = range.endContainer;
    const left = start.nodeType === Node.TEXT_NODE
      ? start.data.slice(Math.max(0, range.startOffset - 2 * maxContext), range.startOffset) : '';
    const right = end.nodeType === Node.TEXT_NODE
      ? end.data.slice(range.endOffset, range.endOffset + 2 * maxContext) : '';
    return {
      prefix: [...left.replace(/^[\uDC00-\uDFFF]/u, '').trimEnd()].slice(-maxContext).join(''),
      suffix: [...right.replace(/[\uD800-\uDBFF]$/u, '').trimStart()].slice(0, maxContext).join(''),
    };
  }

  function selected(current) {
    const selection = getSelection();
    const range = readingRange(selection);
    if (!range || !range.toString().trim()) return null;
    const quote = range.toString().trim();
    const chars = [...quote.slice(0, 2 * (current.maximum + 1)).replace(/[\uD800-\uDBFF]$/u, '')];
    const truncated = chars.length > current.maximum;
    const context = truncated ? {} : nearby(range, current.maxContext);
    return {
      quote: chars.slice(0, current.maximum).join(''),
      truncated,
      title: document.title.slice(0, 600),
      url: location.href,
      range,
      ...context,
    };
  }

  function place(current) {
    const toolbar = current.toolbar;
    const bounds = current.selection?.range.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height || bounds.bottom < 0 || bounds.top > innerHeight
        || bounds.right < 0 || bounds.left > innerWidth) {
      toolbar.hidden = true;
      return;
    }
    toolbar.hidden = false;
    const padding = 8;
    const gap = 7;
    const left = Math.max(padding, Math.min(bounds.left, innerWidth - toolbar.offsetWidth - padding));
    const above = bounds.top - toolbar.offsetHeight - gap;
    const top = above >= padding ? above : Math.max(padding, Math.min(bounds.bottom + gap, innerHeight - toolbar.offsetHeight - padding));
    toolbar.style.left = Math.round(left) + 'px';
    toolbar.style.top = Math.round(top) + 'px';
  }

  function stop() {
    if (!mode) return;
    mode.events.abort();
    if (mode.animation) cancelAnimationFrame(mode.animation);
    mode.host.remove();
    mode = null;
  }

  function update(current) {
    if (mode !== current) return;
    if (location.href !== current.url) {
      stop();
      return;
    }
    if (current.saving) return;
    if (!current.host.isConnected) {
      stop();
      return;
    }
    const next = selected(current);
    if (!next) {
      // Keep a user's captured range while they move keyboard focus to the save button.
      if (current.shadow.activeElement === current.saveButton) return;
      current.selection = null;
      current.toolbar.hidden = true;
      return;
    }
    if (!current.selection || current.selection.quote !== next.quote) {
      setStatus(current, '');
      current.saveButton.textContent = '保存引用';
    }
    current.selection = next;
    place(current);
  }

  function schedule(current) {
    if (current.animation) return;
    current.animation = requestAnimationFrame(() => {
      current.animation = 0;
      update(current);
    });
  }

  function setStatus(current, text, error = false) {
    current.status.textContent = text;
    current.status.toggleAttribute('data-error', error);
  }

  async function saveSelection(event, current) {
    if (!event.isTrusted || current.saving || location.href !== current.url) return;
    const draft = selected(current);
    if (!draft) {
      setStatus(current, '请重新选中文字。', true);
      return;
    }
    current.selection = draft;
    current.saving = true;
    current.saveButton.disabled = true;
    setStatus(current, '');
    const { quote, prefix, suffix, title, url, truncated } = draft;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'save-inline', token: current.token, quote, prefix, suffix, title, url });
      if (!response?.ok) throw new Error(response?.error || '保存失败，请重新开启摘页。');
      setStatus(current, response.created ? (truncated ? '已保存前 ' + current.maximum + ' 字' : '已保存') : '已经收录');
    } catch (error) {
      setStatus(current, error.message || '保存失败，请重试。', true);
    } finally {
      current.saving = false;
      current.saveButton.disabled = false;
      if (mode === current) place(current);
    }
  }

  function start({ token, url, maximum, maxContext }) {
    if (location.href !== url || !document.documentElement) return false;
    if (mode && mode.url === url && mode.host.isConnected) {
      mode.token = token;
      update(mode);
      return true;
    }
    stop();

    // The host is visible to the browser and accessible from Playwright; app markup stays in its own shadow.
    const host = document.createElement('zha-ye-page-tools');
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.adoptedStyleSheets = [styles];
    const indicator = control('div', 'inline-mode');
    indicator.className = 'mode';
    const label = control('span', 'inline-mode-label', '摘页已开启');
    label.className = 'mode-label';
    const close = control('button', 'close-inline-mode', '关闭');
    close.setAttribute('aria-label', '关闭网页摘录');
    indicator.append(label, close);

    const toolbar = control('div', 'inline-toolbar');
    toolbar.className = 'save';
    toolbar.hidden = true;
    const saveButton = control('button', 'save-inline', '保存引用');
    const status = control('span', 'inline-status');
    status.setAttribute('role', 'status');
    toolbar.append(saveButton, status);
    shadow.append(toolbar, indicator);
    document.documentElement.append(host);

    const events = new AbortController();
    const current = { token, url, maximum, maxContext, events, host, shadow, toolbar, saveButton, status };
    mode = current;
    const options = { signal: events.signal };
    const refresh = () => schedule(current);
    document.addEventListener('selectionchange', refresh, options);
    document.addEventListener('focusin', refresh, options);
    window.addEventListener('resize', refresh, options);
    window.addEventListener('scroll', refresh, { ...options, capture: true, passive: true });
    window.addEventListener('pagehide', stop, options);
    // Same-document history changes are a different article on many websites.
    window.addEventListener('hashchange', refresh, options);
    window.addEventListener('popstate', refresh, options);
    globalThis.navigation?.addEventListener('currententrychange', refresh, options);
    saveButton.addEventListener('mousedown', event => event.preventDefault(), options);
    saveButton.addEventListener('click', event => { void saveSelection(event, current); }, options);
    close.addEventListener('click', event => { if (event.isTrusted) stop(); }, options);
    refresh();
    return true;
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab !== undefined || message?.type !== 'start-page-tools') return false;
    respond({ started: start(message) });
    return false;
  });
  return { url: location.href };
})();
