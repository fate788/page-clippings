import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const KEY = 'page-clippings.state';
const EXTENSION = 'abcdefghijabcdefghijabcdefghijkl';
const URL = 'https://reading.example/article?issue=2#one';
const popup = { id: EXTENSION, url: 'chrome-extension://' + EXTENSION + '/popup.html' };
const library = { id: EXTENSION, url: 'chrome-extension://' + EXTENSION + '/library.html' };
const file = new globalThis.URL('../extension/background.mjs', import.meta.url);
let run = 0;

async function runtime(options = {}) {
  const control = {
    activeTab: { id: 3, title: '阅读', url: URL },
    injected: { title: '阅读', url: URL, quote: '编辑手记' },
    stored: {},
    badges: [],
    scripts: [],
  };
  const handlers = {};
  const browser = {
    runtime: {
      id: EXTENSION,
      onInstalled: { addListener(callback) { handlers.install = callback; } },
      onMessage: { addListener(callback) { handlers.message = callback; } },
    },
    contextMenus: {
      removeAll(callback) { callback(); },
      create(item, callback) { control.menu = item; callback(); },
      onClicked: { addListener(callback) { handlers.menu = callback; } },
    },
    commands: { onCommand: { addListener(callback) { handlers.command = callback; } } },
    tabs: { async query(query) { assert.deepEqual(query, { active: true, currentWindow: true }); return [control.activeTab]; } },
    scripting: {
      async executeScript(script) {
        control.scripts.push(script);
        if (options.executeDocument) return [{ result: script.func(...script.args) }];
        return [{ result: control.injected }];
      },
    },
    action: {
      async setBadgeText({ text }) { control.badges.push(text); },
      async setBadgeBackgroundColor() {},
      async setTitle() {},
    },
    storage: {
      local: {
        async get(key) { return { [key]: structuredClone(control.stored[key]) }; },
        async set(record) {
          await delay(5);
          Object.assign(control.stored, structuredClone(record));
        },
      },
    },
  };
  globalThis.chrome = browser;
  const url = new globalThis.URL(file);
  url.searchParams.set('test', String(run++));
  await import(url.href);
  return {
    control, handlers,
    send(message, sender = popup) {
      return new Promise(resolve => {
        assert.equal(handlers.message(message, sender, resolve), true);
      });
    },
    async waitForBadges(count) {
      for (let attempt = 0; control.badges.length < count && attempt < 40; attempt++) await delay(5);
      assert.equal(control.badges.length, count);
    },
  };
}

describe('browser extension worker', () => {
  it('constrains the extension to explicit browser interactions and creates a selection-only menu', async () => {
    const { readFile } = await import('node:fs/promises');
    const manifest = JSON.parse(await readFile(new globalThis.URL('../extension/manifest.json', import.meta.url), 'utf8'));
    assert.equal(manifest.manifest_version, 3);
    assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'contextMenus', 'storage']);
    for (const key of ['content_scripts', 'host_permissions', 'externally_connectable']) assert.equal(manifest[key], undefined);
    const test = await runtime();
    test.handlers.install();
    assert.deepEqual(test.control.menu.contexts, ['selection']);
    assert.deepEqual(test.control.menu.documentUrlPatterns, ['http://*/*', 'https://*/*']);
  });

  it('reads the active top page; skips browser URLs and rejects a changed page', async () => {
    const test = await runtime();
    const reply = await test.send({ type: 'capture' });
    assert.equal(reply.ok, true);
    assert.equal(reply.draft.quote, '编辑手记');
    assert.equal(reply.draft.url, URL);
    assert.deepEqual(test.control.scripts[0].target, { tabId: 3, frameIds: [0] });
    assert.equal(test.control.scripts[0].world, 'ISOLATED');

    test.control.injected.url = 'https://reading.example/a-different-page';
    assert.equal((await test.send({ type: 'capture' })).code, 'page_changed');

    test.control.activeTab.url = 'chrome://settings/';
    assert.equal((await test.send({ type: 'capture' })).code, 'unsupported_page');
    assert.equal(test.control.scripts.length, 2);
  });

  it('skips editable content and preserves complete Unicode characters at the clip limit', async () => {
    const old = { Node: globalThis.Node, window: globalThis.window, document: globalThis.document };
    try {
      globalThis.Node = { ELEMENT_NODE: 1 };
      const textarea = { nodeType: 1, closest: () => textarea, isContentEditable: false };
      const anchor = { nodeType: 1, closest: () => null, isContentEditable: false };
      const selection = {
        anchorNode: anchor, focusNode: anchor, rangeCount: 1, isCollapsed: false,
        toString: () => '🍊'.repeat(5001),
        getRangeAt: () => ({ intersectsNode: element => element === textarea }),
      };
      globalThis.document = {
        designMode: 'off',
        title: '阅读',
        activeElement: anchor,
        querySelectorAll: () => [textarea],
      };
      globalThis.window = { getSelection: () => selection, location: { href: URL } };

      const test = await runtime({ executeDocument: true });
      assert.equal((await test.send({ type: 'capture' })).draft.quote, '');

      globalThis.document.querySelectorAll = () => [];
      const reply = await test.send({ type: 'capture' });
      assert.equal(reply.ok, true);
      assert.equal(reply.truncated, true);
      assert.equal([...reply.draft.quote].length, 5000);
      assert.equal(reply.draft.quote.at(-1), '\uDF4A');
    } finally {
      for (const [name, value] of Object.entries(old)) {
        if (value === undefined) delete globalThis[name];
        else globalThis[name] = value;
      }
    }
  });

  it('serializes saves, disables duplicate writes and changes notes without altering sources', async () => {
    const test = await runtime();
    const capture = await test.send({ type: 'capture' });
    const message = { type: 'save', draft: capture.draft };
    const replies = await Promise.all([
      test.send({ ...message, draft: { ...capture.draft, quote: '补充文字' } }),
      test.send(message),
      test.send(message),
      test.send({ type: 'list' }, library),
    ]);
    assert.equal(replies[0].created, true);
    assert.equal(replies[1].created, true);
    assert.equal(replies[2].created, false);
    assert.equal(replies[1].record.id, replies[2].record.id);
    assert.equal(replies[3].records.length, 2);
    assert.equal(test.control.stored[KEY].items.length, 2);

    const id = replies[1].record.id;
    const saved = await test.send({ type: 'update', id, changes: { note: '课业素材', tags: '摘录, 待用' } }, library);
    assert.equal(saved.record.note, '课业素材');
    assert.deepEqual(saved.record.tags, ['摘录', '待用']);
    assert.equal(saved.record.url, URL);
    const removed = await test.send({ type: 'remove', id }, library);
    assert.equal(removed.record.id, id);
    assert.equal((await test.send({ type: 'list' }, library)).records.length, 1);
  });

  it('only accepts message requests from the popup or library', async () => {
    const test = await runtime();
    let responseSent = false;
    const respond = () => { responseSent = true; };
    for (const sender of [
      { id: EXTENSION, url: URL },
      { id: EXTENSION, url: 'chrome-extension://' + EXTENSION + '/other.html' },
      { id: 'other', url: popup.url },
      undefined,
    ]) {
      assert.equal(test.handlers.message({ type: 'list' }, sender, respond), false);
    }
    assert.equal(responseSent, false);
    assert.equal((await test.send({ type: 'reset' }, library)).code, 'invalid_request');
  });

  it('saves only a valid top-frame context-menu selection or explicit keyboard shortcut', async () => {
    const test = await runtime();
    test.handlers.install();
    const tab = test.control.activeTab;
    const info = {
      menuItemId: test.control.menu.id, editable: false, frameId: 0,
      pageUrl: tab.url, selectionText: '显式选中文本',
    };
    test.handlers.menu({ ...info, editable: true }, tab);
    test.handlers.menu({ ...info, frameId: 5 }, tab);
    test.handlers.menu({ ...info, pageUrl: 'file:///private.txt' }, tab);
    test.handlers.menu({ ...info, selectionText: '   ' }, tab);
    assert.equal((await test.send({ type: 'list' })).records.length, 0);

    test.handlers.menu({ ...info, frameUrl: tab.url }, tab);
    await test.waitForBadges(1);
    assert.equal((await test.send({ type: 'list' })).records[0].quote, info.selectionText);
    assert.equal(test.control.scripts.length, 0);

    test.handlers.command('capture-selection', tab);
    await test.waitForBadges(2);
    assert.equal((await test.send({ type: 'list' })).records.length, 2);
    assert.equal(test.control.scripts.length, 1);

    test.control.injected.quote = '';
    test.handlers.command('capture-selection', tab);
    await test.waitForBadges(3);
    assert.equal((await test.send({ type: 'list' })).records.length, 2);
    assert.equal(test.control.badges[2], '!');
  });
});
