import { element, message, sourceHost, syncChanges } from './view.mjs';

const $ = id => document.getElementById(id);
let current = null;
let request = 0;
let loading = false;
let saving = false;
let saved = false;
let truncated = false;
let enabling = false;

function say(copy, error = false) {
  const status = $('popup-status');
  status.textContent = copy;
  status.dataset.kind = error ? 'error' : 'info';
}

async function openLibrary(id = '') {
  const fragment = id ? '#clip/' + encodeURIComponent(id) : '';
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('library.html') + fragment });
    window.close();
  } catch {
    say('无法打开摘录库，请重试。', true);
  }
}

function renderDraft() {
  const available = Boolean(current);
  $('capture-button').disabled = !available || loading || saving || saved || enabling;
  $('reload-selection').disabled = loading || saving || enabling;
  $('enable-page-tools').disabled = !available || loading || saving || enabling;
  $('capture-button').textContent = available && !current.quote ? '仅保存网页链接' : '保存当前选区';
  $('current-title').textContent = current?.title || (loading ? '正在读取当前页面' : '当前页面无法读取');
  $('current-domain').hidden = !available;
  $('current-domain').textContent = available ? sourceHost(current.url) : '';
  $('selection-help').hidden = !available;
  $('selection-limit').hidden = !available || !truncated;
  $('current-quote').hidden = !current?.quote;
  $('current-quote').textContent = current?.quote || '';
}

async function loadDraft() {
  if (saving || enabling) return;
  const pending = ++request;
  loading = true;
  current = null;
  saved = false;
  truncated = false;
  say('');
  renderDraft();
  try {
    const result = await message({ type: 'capture' });
    if (pending === request) {
      current = result.draft;
      truncated = result.truncated;
    }
  } catch (error) {
    if (pending === request) say(error.message, true);
  } finally {
    if (pending === request) {
      loading = false;
      renderDraft();
    }
  }
}

async function saveDraft() {
  if (!current || loading || saving || saved || enabling) return;
  saving = true;
  say('');
  renderDraft();
  try {
    const { created } = await message({ type: 'save', draft: current });
    saved = true;
    say(created ? '已保存到引用库。' : '引用库中已收录这条内容。');
    await loadRecent();
  } catch (error) {
    say(error.message, true);
  } finally {
    saving = false;
    renderDraft();
  }
}

async function enablePageTools() {
  if (!current || loading || saving || enabling) return;
  enabling = true;
  say('');
  renderDraft();
  try {
    await message({ type: 'enable-page-tools' });
    say('已在当前网页开启。选中文字后，点「保存引用」。');
    window.setTimeout(() => window.close(), 750);
  } catch (error) {
    enabling = false;
    say(error.message, true);
    renderDraft();
  }
}

async function loadRecent() {
  const root = $('recent-list');
  try {
    const { records } = await message({ type: 'list' });
    $('recent-count').textContent = records.length + ' 条';
    const links = records.slice(0, 3).map(item => {
      const button = element('button', 'recent-link');
      button.type = 'button';
      const hint = element('span', '', '↗');
      hint.setAttribute('aria-hidden', 'true');
      button.append(element('span', '', item.title || sourceHost(item.url)), hint);
      button.addEventListener('click', () => openLibrary(item.id));
      return button;
    });
    root.replaceChildren(...(links.length ? links : [element('p', 'recent-empty', '还没有摘录。')]));
  } catch {
    root.replaceChildren(element('p', 'recent-empty', '暂时无法读取引用库。'));
  }
}

$('open-library').addEventListener('click', () => openLibrary());
$('capture-button').addEventListener('click', saveDraft);
$('enable-page-tools').addEventListener('click', enablePageTools);
$('reload-selection').addEventListener('click', loadDraft);
syncChanges(loadRecent);
void loadDraft();
void loadRecent();
