import { createState, saveClipping, editClipping, removeClipping, searchClippings, exportMarkdown } from '../extension/lib/model.mjs';

const $ = id => document.getElementById(id);
const source = 'https://fate788.github.io/personal-blog/demos/clippings/index.html';
const storageKey = 'page-clippings.demo.v1';
let state = createState();
let active = null;
let pointerQuote = '';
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

function currentSelection() {
  const selection = window.getSelection();
  const article = $('article');
  if (!selection?.rangeCount || selection.isCollapsed) return '';
  const range = selection.getRangeAt(0);
  if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) return '';
  return selection.toString().trim();
}

function render() {
  const list = searchClippings(state, { query: $('search').value });
  $('count').textContent = list.length + ' 条摘录';
  $('export').disabled = !list.length;
  const body = $('clippings');
  if (!list.length) {
    body.replaceChildren(text('p', state.items.length ? '没有找到对应摘录。' : '保存一段文字试试。', 'empty'));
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

$('example').addEventListener('click', () => {
  const target = $('first-quote');
  const range = document.createRange();
  range.selectNodeContents(target);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  status('已选中示例句。');
});
const capture = $('capture');
// The button can collapse the visible selection as it receives pointer focus.
capture.addEventListener('pointerdown', () => { pointerQuote = currentSelection(); });
capture.addEventListener('pointercancel', () => { pointerQuote = ''; });
capture.addEventListener('click', event => {
  const selectedQuote = event.detail > 0 ? pointerQuote || currentSelection() : currentSelection();
  pointerQuote = '';
  if (!selectedQuote) {
    status('请先选中练习文章中的文字，或点「选中示例句」。');
    return;
  }
  try {
    const id = globalThis.crypto?.randomUUID?.() ?? 'demo-' + Date.now() + Math.random().toString(16).slice(2);
    const result = saveClipping(state, { title: $('article-title').textContent, url: source, quote: selectedQuote }, { id });
    state = result.state;
    persist();
    $('search').value = '';
    render();
    status(result.outcome === 'duplicate' ? '这段已经摘录过，已保留原记录。' : '已保存原文与来源。点击摘录可补写笔记。');
  } catch (error) {
    status(error.message);
  }
});
$('search').addEventListener('input',render);
$('clippings').addEventListener('click', event => {
  const button = event.target.closest('[data-item]');
  if (!button) return;
  active = state.items.find(item => item.id === button.dataset.item);
  if (!active) return;
  $('edit-quote').textContent = active.quote;
  $('note').value = active.note;
  $('tags').value = active.tags.join('，');
  $('editor').showModal();
});
$('cancel').addEventListener('click', () => $('editor').close());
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
  status('已移除摘录。');
});
$('export').addEventListener('click', () => {
  const markdown = exportMarkdown(searchClippings(state,{ query:$('search').value }));
  const url = URL.createObjectURL(new Blob([markdown], { type:'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = '摘页-阅读摘录.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  status('已导出当前搜索结果。');
});
render();
