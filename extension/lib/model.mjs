export const LIMITS = Object.freeze({ title: 300, url: 4096, quote: 5000, note: 2000, tags: 12, tag: 32, context: 120 });

export class ClippingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ClippingError';
    this.code = code;
  }
}

export function createState() {
  return { version: 1, items: [] };
}

function asText(value, label, limit) {
  if (typeof value !== 'string') throw new ClippingError('invalid_text', label + '须为文本。');
  const text = value.replace(/\r\n?/gu, '\n').trim();
  if ([...text].length > limit) {
    throw new ClippingError('too_long', label + '不能超过 ' + limit + ' 字。');
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) {
    throw new ClippingError('invalid_text', label + '包含不支持的控制字符。');
  }
  return text;
}

function normalizeUrl(value) {
  const candidate = asText(value, '网页地址', LIMITS.url);
  if (/[\t\n]/u.test(candidate)) throw new ClippingError('invalid_url', '网页地址无效。');
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new ClippingError('invalid_url', '网页地址无效。');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new ClippingError('invalid_url', '只支持普通的 HTTP 或 HTTPS 网页地址。');
  }
  // An internationalized URL can expand during serialization.
  return asText(url.href, '网页地址', LIMITS.url);
}

function searchKey(value) {
  return value.normalize('NFKC').toLowerCase();
}

function normalizeTags(value) {
  const list = typeof value === 'string' ? value.split(/[,，、\n]/u) : value;
  if (!Array.isArray(list)) throw new ClippingError('invalid_tags', '标签须以逗号分隔。');
  const tags = new Map();
  for (const raw of list) {
    const tag = asText(raw, '标签', LIMITS.tag);
    if (!tag) continue;
    if (/[\t\n]/u.test(tag)) throw new ClippingError('invalid_tags', '请将每个标签写在同一行。');
    const key = searchKey(tag);
    if (!tags.has(key)) tags.set(key, tag);
    if (tags.size > LIMITS.tags) {
      throw new ClippingError('too_many_tags', '最多保留 ' + LIMITS.tags + ' 个标签。');
    }
  }
  return [...tags.values()];
}

export function normalizeDraft(input) {
  if (!input || typeof input !== 'object') throw new ClippingError('invalid_input', '没有可保存的网页摘录。');
  const url = normalizeUrl(input.url);
  const title = asText(input.title ?? '', '标题', LIMITS.title).replace(/[\t\n]+/gu, ' ');
  return {
    title: title || new URL(url).hostname,
    url,
    quote: asText(input.quote ?? '', '摘录', LIMITS.quote),
    note: asText(input.note ?? '', '笔记', LIMITS.note),
    tags: normalizeTags(input.tags ?? []),
    ...normalizeAnchor(input),
  };
}

function normalizeAnchor(input) {
  const anchor = {};
  for (const field of ['prefix', 'suffix']) {
    if (input[field] === undefined || input[field] === null) continue;
    const value = asText(input[field], '定位上下文', LIMITS.context);
    if (value) anchor[field] = value;
  }
  if (input.position !== undefined && input.position !== null) {
    if (!Number.isSafeInteger(input.position) || input.position < 0) {
      throw new ClippingError('invalid_position', '摘录位置无效。');
    }
    anchor.position = input.position;
  }
  return anchor;
}

function createdAt(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new ClippingError('invalid_date', '保存日期无效。');
  return date.toISOString();
}

export function saveClipping(state, input, { id = globalThis.crypto.randomUUID(), now = Date.now() } = {}) {
  const draft = normalizeDraft(input);
  const existing = state.items.find(item => item.url === draft.url && item.quote === draft.quote);
  if (existing) {
    // Re-capturing a legacy excerpt can add context without replacing its notes.
    if (!existing.prefix && !existing.suffix && (draft.prefix || draft.suffix)) {
      const item = { ...existing, ...normalizeAnchor(draft) };
      const items = state.items.map(saved => saved.id === existing.id ? item : saved);
      return { state: { ...state, items }, item, outcome: 'duplicate' };
    }
    return { state, item: existing, outcome: 'duplicate' };
  }

  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/u.test(id) || state.items.some(item => item.id === id)) {
    throw new ClippingError('invalid_id', '摘录编号无效或已存在。');
  }
  const item = { id, ...draft, createdAt: createdAt(now) };
  return { state: { ...state, items: [item, ...state.items] }, item, outcome: 'saved' };
}

function itemIndex(state, id) {
  const index = state.items.findIndex(item => item.id === id);
  if (index < 0) throw new ClippingError('not_found', '这条摘录已经移除。');
  return index;
}

export function editClipping(state, id, changes) {
  const index = itemIndex(state, id);
  const current = state.items[index];
  const item = {
    ...current,
    note: changes.note === undefined ? current.note : asText(changes.note, '笔记', LIMITS.note),
    tags: changes.tags === undefined ? current.tags : normalizeTags(changes.tags),
  };
  const items = state.items.slice();
  items[index] = item;
  return { state: { ...state, items }, item };
}

export function removeClipping(state, id) {
  const index = itemIndex(state, id);
  const items = state.items.slice();
  const [item] = items.splice(index, 1);
  return { state: { ...state, items }, item };
}

export function searchClippings(state, { query = '', tag = '' } = {}) {
  const terms = searchKey(query.trim()).split(/\s+/u).filter(Boolean);
  const selectedTag = searchKey(tag.trim());
  return state.items.filter(item => {
    const tags = item.tags.map(searchKey);
    if (selectedTag && !tags.includes(selectedTag)) return false;
    if (!terms.length) return true;
    const text = searchKey([item.title, item.url, item.quote, item.note, ...item.tags].join('\n'));
    return terms.every(term => text.includes(term));
  });
}

// Escape CommonMark punctuation so page content cannot produce new markup or links.
function markdownText(value) {
  return value.replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/gu, character => '\\' + character);
}

function asQuote(value) {
  return value.split('\n').map(line => '> ' + markdownText(line)).join('\n');
}

export function formatCitation(item) {
  const url = normalizeUrl(item.url).replace(/&/gu, '&amp;');
  const lines = [
    '## ' + markdownText(item.title.replace(/[\r\n\t]+/gu, ' ')),
    '[打开原网页](<' + url + '>)',
    '保存于 ' + createdAt(item.createdAt).slice(0, 10) + ' UTC',
  ];
  if (item.quote) lines.push(asQuote(item.quote));
  if (item.note) lines.push('**笔记**\n\n' + asQuote(item.note));
  if (item.tags.length) lines.push('标签 ' + item.tags.map(markdownText).join(' · '));
  return lines.join('\n\n');
}

export function exportMarkdown(items) {
  return ['# 摘页', ...items.map(formatCitation)].join('\n\n') + '\n';
}

function fragmentTerm(value) {
  const text = value.replace(/\s+/gu, ' ').trim().replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
  return encodeURIComponent(text).replace(/-/gu, '%2D');
}

export function textFragmentUrl(record) {
  if (!record?.quote || (!record.prefix && !record.suffix)) return null;
  try {
    const url = normalizeUrl(record.url);
    const quote = fragmentTerm(asText(record.quote, '摘录', LIMITS.quote));
    const prefix = fragmentTerm(asText(record.prefix ?? '', '定位上下文', LIMITS.context));
    const suffix = fragmentTerm(asText(record.suffix ?? '', '定位上下文', LIMITS.context));
    if (!quote || (!prefix && !suffix)) return null;
    // Keep an ordinary heading fragment, replacing any existing text directive.
    const base = url.split('#', 1)[0];
    const hash = (new URL(url).hash.slice(1).split(':~:', 1)[0]);
    const directive = [prefix && prefix + '-', quote, suffix && '-' + suffix].filter(Boolean).join(',');
    const location = base + '#' + hash + ':~:text=' + directive;
    return location.length <= 2048 ? location : null;
  } catch {
    return null;
  }
}
