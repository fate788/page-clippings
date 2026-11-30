import { exportMarkdown, formatCitation, searchClippings, textFragmentUrl } from './lib/model.mjs';
import { element, message, sourceHost, sourceUrl, syncChanges } from './view.mjs';

const $ = id => document.getElementById(id);
const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeStyle: 'short' });
const tagKey = value => value.normalize('NFKC').toLowerCase();
const drafts = new Map();
let records = [];
let activeId = '';
let tag = '';
let refreshId = 0;
let busy = false;
let deleteId = '';

function status(copy = '', error = false) {
  const region = $('library-status');
  region.textContent = copy;
  region.dataset.kind = error ? 'error' : 'info';
}

function displayDate(value, formatter) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : formatter.format(date);
}

function linkedId() {
  const hash = window.location.hash.slice(1);
  if (!hash.startsWith('clip/')) return '';
  try {
    return decodeURIComponent(hash.slice(5));
  } catch {
    return '';
  }
}

function selectId(value) {
  activeId = value;
  const fragment = value ? '#clip/' + encodeURIComponent(value) : '';
  if (window.location.hash !== fragment) window.history.replaceState(null, '', window.location.pathname + window.location.search + fragment);
}

function activeRecord() {
  return records.find(record => record.id === activeId);
}

function visibleRecords() {
  return searchClippings({ version: 1, items: records }, { query: $('search').value, tag });
}

function renderTags() {
  const totals = new Map();
  for (const record of records) {
    for (const label of record.tags) {
      const key = tagKey(label);
      const current = totals.get(key);
      totals.set(key, { label: current?.label ?? label, count: (current?.count ?? 0) + 1 });
    }
  }
  if (tag && !totals.has(tag)) tag = '';
  const toButton = ([key, { label, count }]) => {
    const button = element('button', 'tag-button');
    button.type = 'button';
    button.dataset.tag = key;
    button.title = label;
    button.setAttribute('aria-pressed', String(tag === key));
    button.append(element('span', '', label), element('span', '', count));
    return button;
  };
  const all = ['', { label: '全部摘录', count: records.length }];
  const options = [...totals].sort((a, b) => a[1].label.localeCompare(b[1].label, 'zh-CN'));
  $('tag-filter').replaceChildren(...[all, ...options].map(toButton));
}

function renderList(matches) {
  const items = matches.map(record => {
    const button = element('button', 'clipping');
    button.type = 'button';
    button.dataset.open = record.id;
    button.setAttribute('aria-current', String(record.id === activeId));
    const details = [sourceHost(record.url), displayDate(record.createdAt, shortDate), ...record.tags].filter(Boolean);
    button.append(element('strong', '', record.title), element('span', 'clipping-summary', record.quote || '网页链接'),
      element('span', 'clipping-meta', details.join(' · ')));
    return button;
  });
  $('match-count').textContent = matches.length + ' 条摘录';
  $('clippings').replaceChildren(...(items.length ? items : [element('p', 'list-empty', records.length ? '没有匹配的摘录。' : '还没有摘录。')]));
}

function setField(field, value) {
  if (field.value !== value) field.value = value;
}

function renderRecord(record, matchedCount) {
  $('record-content').hidden = !record;
  $('empty-detail').hidden = Boolean(record);
  if (!record) {
    const hasRecords = records.length > 0;
    $('empty-title').textContent = hasRecords && !matchedCount ? '没有找到摘录' : '引用库还没有资料';
    $('empty-copy').textContent = hasRecords && !matchedCount
      ? '换个关键词，或选择「全部摘录」。'
      : '在网页打开摘页，点「在网页内摘录」。选中文字后，就能在选区旁保存引用。';
    return;
  }
  $('record-title').textContent = record.title;
  $('record-time').textContent = displayDate(record.createdAt, fullDate);
  const source = $('record-source');
  const url = sourceUrl(record.url);
  source.hidden = !url;
  if (url) {
    source.href = url.href;
    source.title = url.href;
    source.textContent = '打开原网页 · ' + sourceHost(record.url) + ' ↗';
  } else source.removeAttribute('href');
  const location = $('locate-source');
  const fragment = textFragmentUrl(record);
  location.hidden = !fragment;
  if (fragment) location.href = fragment;
  else location.removeAttribute('href');
  $('record-quote').hidden = !record.quote;
  $('record-quote').textContent = record.quote;
  const draft = drafts.get(record.id);
  setField($('record-note'), draft?.note ?? record.note);
  setField($('record-tags'), draft?.tags ?? record.tags.join(', '));
  $('record-note').disabled = busy;
  $('record-tags').disabled = busy;
  $('save-detail').disabled = busy || !draft;
  $('delete-record').disabled = busy;
}

function render({ soft = false } = {}) {
  const focused = document.activeElement;
  if (!soft) renderTags();
  const matches = visibleRecords();
  const active = activeRecord();
  if (!active || (!drafts.has(activeId) && !matches.some(item => item.id === activeId))) {
    selectId(matches[0]?.id || '');
  }
  renderList(matches);
  renderRecord(activeRecord(), matches.length);
  $('export-markdown').disabled = !matches.length;
  if (focused?.dataset?.open) {
    $('clippings').querySelector('[data-open="' + CSS.escape(focused.dataset.open) + '"]')?.focus({ preventScroll: true });
  } else if (focused?.dataset?.tag !== undefined && !soft) {
    $('tag-filter').querySelector('[data-tag="' + CSS.escape(focused.dataset.tag) + '"]')?.focus({ preventScroll: true });
  }
}

async function load() {
  const request = ++refreshId;
  try {
    const response = await message({ type: 'list' });
    if (request !== refreshId) return;
    records = response.records;
    const exists = new Set(records.map(record => record.id));
    for (const id of drafts.keys()) {
      if (!exists.has(id)) drafts.delete(id);
    }
    if (!activeId) activeId = linkedId();
    render();
  } catch (error) {
    if (request === refreshId) status(error.message, true);
  }
}

function editDraft() {
  const record = activeRecord();
  if (!record || busy) return;
  const note = $('record-note').value;
  const tags = $('record-tags').value;
  const change = {};
  if (note !== record.note) change.note = note;
  if (tags !== record.tags.join(', ')) change.tags = tags;
  if (Object.keys(change).length) drafts.set(record.id, change);
  else drafts.delete(record.id);
  $('save-detail').disabled = !drafts.has(record.id);
  status();
}

async function save(event) {
  event.preventDefault();
  const id = activeId;
  const draft = drafts.get(id);
  if (!draft || busy) return;
  busy = true;
  renderRecord(activeRecord(), visibleRecords().length);
  try {
    const { record } = await message({ type: 'update', id, changes: draft });
    records = records.map(item => item.id === id ? record : item);
    drafts.delete(id);
    status('已保存笔记和标签。');
    await load();
  } catch (error) {
    status(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

async function deleteRecord(id) {
  if (!id || busy) return;
  busy = true;
  renderRecord(activeRecord(), visibleRecords().length);
  try {
    await message({ type: 'remove', id });
    records = records.filter(record => record.id !== id);
    drafts.delete(id);
    status('已删除这条摘录。');
    render();
    await load();
  } catch (error) {
    status(error.message, true);
  } finally {
    busy = false;
    render();
    $('search').focus({ preventScroll: true });
  }
}

function exportVisible() {
  const matches = visibleRecords();
  if (!matches.length) return;
  try {
    const document = exportMarkdown(matches);
    const url = URL.createObjectURL(new Blob([document], { type: 'text/markdown;charset=utf-8' }));
    const anchor = element('a');
    anchor.href = url;
    anchor.download = '摘页-' + new Date().toISOString().slice(0, 10) + '.md';
    $('main').append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status('已导出当前筛选的 ' + matches.length + ' 条摘录。');
  } catch (error) {
    status(error.message || '导出失败，请重试。', true);
  }
}

async function copyCitation() {
  const record = activeRecord();
  if (!record) return;
  let citation;
  try {
    citation = formatCitation(record);
  } catch {
    status('无法生成这条引用。', true);
    return;
  }
  try {
    await navigator.clipboard.writeText(citation);
    status('Markdown 引用已复制。');
  } catch {
    const output = $('citation-text');
    const dialog = $('citation-dialog');
    output.value = citation;
    dialog.showModal();
    output.focus();
    output.select();
  }
}

$('search').addEventListener('input', () => render({ soft: true }));
$('tag-filter').addEventListener('click', event => {
  const option = event.target.closest('[data-tag]');
  if (option) {
    tag = option.dataset.tag;
    render();
  }
});
$('clippings').addEventListener('click', event => {
  const row = event.target.closest('[data-open]');
  if (!row || busy) return;
  selectId(row.dataset.open);
  status();
  render({ soft: true });
  if (matchMedia('(max-width: 580px)').matches) $('record-title').scrollIntoView({ block: 'nearest' });
});
$('detail-form').addEventListener('input', editDraft);
$('detail-form').addEventListener('submit', save);
$('export-markdown').addEventListener('click', exportVisible);
$('copy-citation').addEventListener('click', copyCitation);
$('delete-record').addEventListener('click', () => {
  if (busy || !activeId) return;
  deleteId = activeId;
  $('delete-dialog').returnValue = '';
  $('delete-dialog').showModal();
});
$('delete-dialog').addEventListener('close', event => {
  const id = deleteId;
  deleteId = '';
  if (event.target.returnValue === 'delete') void deleteRecord(id);
});
window.addEventListener('hashchange', () => {
  if (!linkedId()) return;
  activeId = linkedId();
  $('search').value = '';
  tag = '';
  render();
});
syncChanges(load);
void load();
