import { createState, saveClipping, editClipping, removeClipping, searchClippings, exportMarkdown } from '../extension/lib/model.mjs';
import { locateQuote, quoteContext } from '../extension/lib/locator.mjs';

const $ = id => document.getElementById(id);
const source = 'https://fate788.github.io/personal-blog/demos/clippings/index.html';
const storageKey = 'page-clippings.demo.v1';
const capture = $('capture');
let state = createState();
let active = null;
let pending = null;
let pointerDraft = null;
let fallbackParagraph = null;
let highlightTimer;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  if (saved?.version === 1 && Array.isArray(saved.items)) state = saved;
} catch {}

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
}

function status(message) {
  $('status').textContent = message;
}

function text(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function articleText() {
  const entries = [];
  let value = '';
  for (const paragraph of $('article').querySelectorAll('h3,p')) {
    if (value) value += '\n';
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const start = value.length;
      value += node.data;
      entries.push({ node, start, end: value.length });
    }
  }
  return { entries, value };
}

function readSelection() {
  const selection = document.getSelection();
  const article = $('article');
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) return null;
  const quote = selection.toString().trim();
  if (!quote) return null;
  const rect = range.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const { value, entries } = articleText();
  const covered = entries.filter(entry => range.intersectsNode(entry.node));
  const first = covered.at(0);
  const last = covered.at(-1);
  const position = first && first.start + (first.node === range.startContainer ? range.startOffset : 0);
  const end = last && (last.node === range.endContainer ? last.start + range.endOffset : last.end);
  return { rect, quote, ...quoteContext(value, position, end) };
}

function placeCapture(draft) {
  const { rect } = draft;
  capture.hidden = false;
  const width = capture.offsetWidth;
  const y = rect.top > 49 ? rect.top - 43 : rect.bottom + 7;
  capture.style.left = Math.max(10, Math.min(rect.left, innerWidth - width - 10)) + scrollX + 'px';
  capture.style.top = Math.max(6, y) + scrollY + 'px';
}

function updateSelection() {
  if (pointerDraft) return;
  pending = readSelection();
  if (pending && !$('editor').open) placeCapture(pending);
  else capture.hidden = true;
}

function clearHighlight() {
  globalThis.CSS?.highlights?.delete('clippings-source');
  fallbackParagraph?.classList.remove('located-fallback');
  fallbackParagraph = null;
}

function scrollToSource(item) {
  const { entries, value } = articleText();
  const result = locateQuote(value, item);
  $('editor').close();
  clearHighlight();
  if (result.status !== 'found') {
    status(result.status === 'ambiguous' ? '文章中出现了多个相同片段，无法确认原位置。' : '原文有变化，请按小节重新核对。');
    return;
  }
  const first = entries.find(entry => entry.start <= result.start && result.start < entry.end);
  const last = entries.find(entry => entry.start < result.end && result.end <= entry.end);
  if (!first || !last) {
    status('原文位置暂时不可用。');
    return;
  }
  const range = document.createRange();
  range.setStart(first.node, result.start - first.start);
  range.setEnd(last.node, result.end - last.start);
  const paragraph = first.node.parentElement.closest('p,h3');
  paragraph.tabIndex = -1;
  paragraph.focus({preventScroll:true});
  paragraph.scrollIntoView({block:'center'});
  if (globalThis.CSS?.highlights && typeof globalThis.Highlight === 'function') {
    CSS.highlights.set('clippings-source', new Highlight(range));
  } else {
    paragraph.classList.add('located-fallback');
    fallbackParagraph = paragraph;
  }
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(clearHighlight, 6000);
  status('已定位并高亮这条引用。');
}

function render() {
  const list = searchClippings(state, { query: $('search').value });
  $('count').textContent = list.length + ' 条引用';
  $('export').disabled = !list.length;
  const body = $('clippings');
  if (!list.length) {
    body.replaceChildren(text('p', state.items.length ? '没有符合条件的引用。' : '这里会显示保存的原文和笔记。', 'empty'));
    return;
  }
  const rows = list.map(item => {
    const button = text('button', '', 'clip');
    button.type = 'button';
    button.dataset.item = item.id;
    const quote = item.quote.length > 90 ? item.quote.slice(0,90) + '…' : item.quote;
    button.append(text('strong', quote || item.title), text('small', item.title + (item.tags.length ? ' · ' + item.tags.join(' / ') : '')));
    if (item.note) button.append(text('span', item.note, 'clip-note'));
    return button;
  });
  body.replaceChildren(...rows);
}

function saveSelection(draft) {
  if (!draft) return;
  try {
    const id = globalThis.crypto?.randomUUID?.() ?? 'demo-' + Date.now() + Math.random().toString(16).slice(2);
    const { quote, prefix, suffix, position } = draft;
    const result = saveClipping(state, { title: $('article-title').textContent, url: source, quote, prefix, suffix, position }, { id });
    state = result.state;
    persist();
    $('search').value = '';
    render();
    status(result.outcome === 'duplicate' ? '这段原文已有引用。' : '已保存原文与出处。打开引用可定位原文或补写笔记。');
    document.querySelector('[data-item="' + CSS.escape(result.item.id) + '"]')?.focus({preventScroll:true});
  } catch (error) {
    status(error.message);
  }
  pending = null;
  capture.hidden = true;
  document.getSelection()?.removeAllRanges();
}

$('example').addEventListener('click', () => {
  const range = document.createRange();
  range.selectNodeContents($('first-quote'));
  const selection = document.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  updateSelection();
  if (pending) capture.focus({preventScroll:true});
  status('已选中一条规则，可在原文旁保存。');
});
document.addEventListener('selectionchange', updateSelection);
document.addEventListener('pointerup', event => {
  if (event.target !== capture) pointerDraft = null;
  updateSelection();
});
document.addEventListener('keyup', updateSelection);
window.addEventListener('resize', updateSelection);
document.addEventListener('pointerdown', event => {
  if (event.target !== capture && document.activeElement === capture) capture.blur();
});
capture.addEventListener('blur', () => {
  queueMicrotask(() => {
    if (!pointerDraft && !readSelection()) {
      pending = null;
      capture.hidden = true;
    }
  });
});
capture.addEventListener('pointerdown', event => {
  pointerDraft = readSelection();
  if (event.pointerType === 'mouse') event.preventDefault();
});
document.addEventListener('pointercancel', () => {
  pointerDraft = null;
  updateSelection();
});
capture.addEventListener('click', () => {
  const draft = pointerDraft ?? readSelection();
  pointerDraft = null;
  saveSelection(draft);
});
capture.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    pending = null;
    capture.hidden = true;
    document.getSelection()?.removeAllRanges();
    $('example').focus();
  }
});

$('search').addEventListener('input', render);
$('clippings').addEventListener('click', event => {
  const button = event.target.closest('[data-item]');
  if (!button) return;
  active = state.items.find(item => item.id === button.dataset.item);
  if (!active) return;
  capture.hidden = true;
  $('edit-quote').textContent = active.quote;
  $('note').value = active.note;
  $('tags').value = active.tags.join('，');
  $('editor').showModal();
});
$('cancel').addEventListener('click', () => $('editor').close());
$('locate').addEventListener('click', () => { if (active) scrollToSource(active); });
$('edit-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!active) return;
  try {
    state = editClipping(state, active.id, { note: $('note').value, tags: $('tags').value.split(/[，,]/u) }).state;
    persist();
    $('editor').close();
    render();
    status('笔记和标签已保存。');
  } catch (error) {
    status(error.message);
  }
});
$('delete').addEventListener('click', () => {
  if (!active) return;
  state = removeClipping(state, active.id).state;
  persist();
  $('editor').close();
  render();
  status('已移除引用。');
});
$('export').addEventListener('click', () => {
  const markdown = exportMarkdown(searchClippings(state, { query: $('search').value }));
  const url = URL.createObjectURL(new Blob([markdown], {type:'text/markdown;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = '摘页-参考引用.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  status('含原文、出处和笔记的 Markdown 已导出。');
});
render();
