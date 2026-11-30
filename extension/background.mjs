import {
  ClippingError, LIMITS, createState, editClipping, normalizeDraft, removeClipping, saveClipping,
} from './lib/model.mjs';

const STORAGE_KEY = 'page-clippings.state';
const TOOL_PREFIX = 'page-clippings.page-tools.';
const MENU_ID = 'save-page-selection';
const COMMAND = 'capture-selection';
const UNSUPPORTED = '此页面暂时无法读取。请在普通网页选中文字后重新打开摘页。';
const UI_PAGES = new Set(['/popup.html', '/library.html']);

class CaptureError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// All writes go through this worker. Reads wait for earlier mutations in the same queue.
let queue = Promise.resolve();
function enqueue(operation) {
  const result = queue.then(operation);
  queue = result.catch(() => {});
  return result;
}

async function getState() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const state = stored[STORAGE_KEY];
  if (state === undefined) return createState();
  if (state?.version !== 1 || !Array.isArray(state.items)) {
    throw new CaptureError('storage_format', '本地摘录格式不受支持，当前记录已保留。');
  }
  return state;
}

function write(operation, message) {
  return enqueue(async () => {
    const before = await getState();
    const result = operation(before);
    if (result.state !== before) await chrome.storage.local.set({ [STORAGE_KEY]: result.state });
    return message(result);
  });
}

function isWebPage(input) {
  try {
    const url = new URL(input);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

function clipLength(value, maximum) {
  let count = 0;
  let end = 0;
  for (const character of value) {
    if (count++ === maximum) break;
    end += character.length;
  }
  return { value: value.slice(0, end), truncated: end !== value.length };
}

function clipDraft(raw) {
  return normalizeDraft({
    title: clipLength(String(raw.title ?? '').trim(), LIMITS.title).value,
    url: raw.url,
    quote: clipLength(String(raw.quote ?? '').trim(), LIMITS.quote).value,
    prefix: raw.prefix,
    suffix: raw.suffix,
  });
}

// Chromium serializes this function before running it in the tab's isolated world.
// Dependencies and UI state stay outside the page.
function readActivePage(maximum) {
  const selection = window.getSelection();
  function isEditable(node) {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return Boolean(element?.isContentEditable || element?.closest('input, textarea, select'));
  }

  const blocked = document.designMode.toLowerCase() === 'on'
    || isEditable(document.activeElement)
    || isEditable(selection?.anchorNode)
    || isEditable(selection?.focusNode);
  let quote = '';
  if (!blocked && selection?.rangeCount && !selection.isCollapsed) {
    const editables = document.querySelectorAll('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
    let spansEditable = false;
    for (let index = 0; index < selection.rangeCount && !spansEditable; index++) {
      const range = selection.getRangeAt(index);
      spansEditable = Array.from(editables).some(element => range.intersectsNode(element));
    }
    if (!spansEditable) quote = selection.toString().trim();
  }
  // Twice the character limit plus a complete code point preserves truncation detection.
  const cutoff = 2 * (maximum + 1);
  return {
    title: document.title.slice(0, 600),
    url: window.location.href,
    quote: quote.slice(0, cutoff).replace(/[\uD800-\uDBFF]$/u, ''),
  };
}

async function captureActiveTab(tab) {
  if (!Number.isInteger(tab?.id) || !isWebPage(tab.url)) {
    throw new CaptureError('unsupported_page', UNSUPPORTED);
  }
  let result;
  try {
    const values = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      world: 'ISOLATED',
      func: readActivePage,
      args: [LIMITS.quote],
    });
    result = values[0]?.result;
  } catch {
    throw new CaptureError('unsupported_page', UNSUPPORTED);
  }

  // Do not attribute captured text to an earlier navigation of this tab.
  if (!result || result.url !== tab.url || !isWebPage(result.url)) {
    throw new CaptureError('page_changed', '网页刚刚切换，请重新读取当前页面。');
  }
  return { draft: clipDraft(result), truncated: clipLength(result.quote, LIMITS.quote).truncated };
}

function save(draft) {
  return write(
    state => saveClipping(state, draft),
    result => ({ record: result.item, created: result.outcome === 'saved' }),
  );
}

function clipSource(info, tab) {
  if (info.menuItemId !== MENU_ID || info.editable || info.frameId > 0) return null;
  const url = info.pageUrl ?? tab?.url;
  if (!isWebPage(url) || (info.frameUrl && info.frameUrl !== url) || !info.selectionText?.trim()) return null;
  return clipDraft({ title: tab?.url === url ? tab.title : '', url, quote: info.selectionText });
}

async function acknowledge(tabId, badge, title) {
  if (!Number.isInteger(tabId)) return;
  // A closing tab can make either status decoration unavailable without losing data.
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: badge }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: badge === '!' ? '#93394b' : '#426b5b' }),
    chrome.action.setTitle({ tabId, title: '摘页 · ' + title }),
  ]);
}

async function saveDirect(tab, getDraft) {
  try {
    const draft = await getDraft();
    if (!draft) return;
    if (!draft.quote) {
      await acknowledge(tab?.id, '!', '请先选中一段网页文字');
      return;
    }
    const result = await save(draft);
    await acknowledge(tab?.id, '✓', result.created ? '已保存摘录' : '这段文字已收录');
  } catch {
    await acknowledge(tab?.id, '!', '无法保存当前选区');
  }
}

function canHandle(sender) {
  if (sender?.id !== chrome.runtime.id) return false;
  try {
    const url = new URL(sender.url);
    return url.protocol === 'chrome-extension:' && url.hostname === chrome.runtime.id && UI_PAGES.has(url.pathname);
  } catch {
    return false;
  }
}

function inlineSender(sender) {
  return sender?.id === chrome.runtime.id && sender.frameId === 0
    && Number.isInteger(sender.tab?.id) && typeof sender.documentId === 'string'
    && isWebPage(sender.url) && (!sender.origin || sender.origin === new URL(sender.url).origin)
    && (!sender.tab.url || sender.tab.url === sender.url)
    && (!sender.documentLifecycle || sender.documentLifecycle === 'active');
}

async function verifyInline(message, sender) {
  if (message.url !== sender.url || typeof message.token !== 'string' || message.token.length !== 36
      || typeof message.quote !== 'string' || !message.quote.trim() || message.quote.length > 2 * LIMITS.quote) {
    throw new CaptureError('invalid_selection', '当前选区已失效，请重新选择文字。');
  }
  return enqueue(async () => {
    const key = TOOL_PREFIX + sender.tab.id;
    const permit = (await chrome.storage.session.get(key))[key];
    if (!permit || permit.url !== sender.url || permit.documentId !== sender.documentId || permit.token !== message.token) {
      throw new CaptureError('page_tools_disabled', '请先在当前网页开启摘录。');
    }
    const before = await getState();
    const result = saveClipping(before, clipDraft({ ...message, url: sender.url }));
    if (result.state !== before) await chrome.storage.local.set({ [STORAGE_KEY]: result.state });
    return { record: result.item, created: result.outcome === 'saved' };
  });
}

function enablePageTools() {
  return enqueue(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!Number.isInteger(tab?.id) || !isWebPage(tab.url)) {
      throw new CaptureError('unsupported_page', UNSUPPORTED);
    }
    let document;
    try {
      [document] = await chrome.scripting.executeScript({
        target: { tabId: tab.id, frameIds: [0] },
        world: 'ISOLATED',
        files: ['page-tools.js'],
      });
    } catch {
      throw new CaptureError('unsupported_page', UNSUPPORTED);
    }
    if (!document?.documentId || document.result?.url !== tab.url) {
      throw new CaptureError('page_changed', '网页刚刚切换，请在当前页面重新开启。');
    }
    const key = TOOL_PREFIX + tab.id;
    const token = crypto.randomUUID();
    const permit = { token, url: tab.url, documentId: document.documentId };
    await chrome.storage.session.set({ [key]: permit });
    try {
      const reply = await chrome.tabs.sendMessage(tab.id, {
        type: 'start-page-tools', token, url: tab.url, maximum: LIMITS.quote, maxContext: LIMITS.context ?? 120,
      }, { documentId: permit.documentId });
      if (!reply?.started) throw new Error('Page tool did not start');
    } catch {
      await chrome.storage.session.remove(key);
      throw new CaptureError('page_changed', '网页刚刚切换，请在当前页面重新开启。');
    }
    return {};
  });
}

async function process(message) {
  switch (message?.type) {
    case 'capture': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return captureActiveTab(tab);
    }
    case 'enable-page-tools':
      return enablePageTools();
    case 'save':
      return save(message.draft);
    case 'list':
      return enqueue(async () => ({ records: (await getState()).items }));
    case 'update':
      return write(state => editClipping(state, message.id, message.changes), result => ({ record: result.item }));
    case 'remove':
      return write(state => removeClipping(state, message.id), result => ({ record: result.item }));
    default:
      throw new CaptureError('invalid_request', '摘页无法识别这项操作。');
  }
}

function responseError(error) {
  if (error instanceof ClippingError || error instanceof CaptureError) {
    return { ok: false, error: error.message, code: error.code };
  }
  return { ok: false, error: '暂时无法完成操作，请重试。', code: 'browser_error' };
}

function installMenu() {
  chrome.contextMenus.removeAll(() => {
    if (chrome.runtime.lastError) return;
    chrome.contextMenus.create({
      id: MENU_ID,
      title: '保存选中文字到摘页',
      contexts: ['selection'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
    }, () => {
      // Reading lastError also suppresses Chromium's unchecked error log.
      void chrome.runtime.lastError;
    });
  });
}

chrome.runtime.onInstalled.addListener(installMenu);
chrome.contextMenus.onClicked.addListener((info, tab) => {
  void saveDirect(tab, () => clipSource(info, tab));
});
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== COMMAND) return;
  void saveDirect(tab, async () => (await captureActiveTab(tab)).draft);
});
chrome.tabs.onRemoved.addListener(tabId => {
  void enqueue(() => chrome.storage.session.remove(TOOL_PREFIX + tabId)).catch(() => {});
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const inline = message?.type === 'save-inline';
  if (inline ? !inlineSender(sender) : !canHandle(sender)) return false;
  const operation = inline ? verifyInline(message, sender) : process(message);
  Promise.resolve(operation).then(data => respond({ ok: true, ...data }), error => respond(responseError(error)));
  return true;
});
