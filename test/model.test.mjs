import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ClippingError, LIMITS, createState, normalizeDraft, saveClipping, editClipping, removeClipping,
  searchClippings, exportMarkdown,
} from '../extension/lib/model.mjs';

const page = {
  title: '设计文档',
  url: 'https://example.com/report?lang=zh#scope',
  quote: '区分页面抓取与手动采集。',
  note: '接着补充设计原则。',
  tags: ['工作', 'DESIGN'],
};

const ids = (id) => ({ id, now: '2026-11-30T08:00:00Z' });
const rejectsWith = code => error => error instanceof ClippingError && error.code === code;

test('a page can contain multiple excerpts and an exact repeat keeps the first saved note', () => {
  const fresh = createState();
  const first = saveClipping(fresh, page, ids('first'));
  assert.equal(first.outcome, 'saved');
  assert.deepEqual(fresh.items, []);
  assert.equal(first.item.createdAt, '2026-11-30T08:00:00.000Z');

  const repeated = saveClipping(first.state, { ...page, note: '不同备注' }, ids('second'));
  assert.equal(repeated.outcome, 'duplicate');
  assert.equal(repeated.state, first.state);
  assert.equal(repeated.item.note, page.note);
  const next = saveClipping(first.state, { ...page, quote: '新的段落。' }, ids('third'));
  assert.deepEqual(next.state.items.map(item => item.id), ['third', 'first']);
  assert.equal(next.state.items[0].url, page.url);
});

test('page bookmarks and site fragment selection preserve a usable full URL', () => {
  const draft = normalizeDraft({ title: '', url: 'HTTPS://EXAMPLE.COM:443/notes?a=1#today' });
  assert.deepEqual(draft, { title: 'example.com', url: 'https://example.com/notes?a=1#today', quote: '', note: '', tags: [] });
  assert.equal(saveClipping(createState(), draft, ids('page')).item.quote, '');
  for (const bad of ['file:///secret', 'chrome://settings', 'javascript:alert(1)', 'https://alice:password@example.com', 'https://ex\nample.com']) {
    assert.throws(() => normalizeDraft({ url: bad }), rejectsWith('invalid_url'));
  }
});

test('localized tags dedupe case-insensitively and field limits count Unicode characters', () => {
  const item = normalizeDraft({
    ...page, tags: '项目， WEB 、ｗｅｂ，项目\n英语', quote: '𠮷'.repeat(LIMITS.quote),
  });
  assert.deepEqual(item.tags, ['项目', 'WEB', '英语']);
  assert.equal([...item.quote].length, LIMITS.quote);
  assert.throws(() => normalizeDraft({ ...page, quote: item.quote + '多' }), rejectsWith('too_long'));
  assert.throws(() => normalizeDraft({ ...page, tags: Array.from({ length: 13 }, (_, i) => String(i)) }), rejectsWith('too_many_tags'));
  assert.throws(() => normalizeDraft({ ...page, note: 'a\u0000b' }), rejectsWith('invalid_text'));
});

test('search covers content, notes, source, tags, and filters by exact selected tag', () => {
  const first = saveClipping(createState(), page, ids('first'));
  const next = saveClipping(first.state, { ...page, quote: '保留待查证事项。', note: '这个后来完成', tags: ['工作', '研究'] }, ids('second'));
  assert.deepEqual(searchClippings(next.state, { query: 'ＥＸＡＭＰＬＥ 研究', tag: '工作' }).map(item => item.id), ['second']);
  assert.deepEqual(searchClippings(next.state, { query: '设计文档 补充', tag: 'design' }).map(item => item.id), ['first']);
  assert.deepEqual(searchClippings(next.state, { tag: '设' }), []);
  assert.deepEqual(searchClippings(next.state).map(item => item.id), ['second', 'first']);
});

test('editing metadata preserves capture identity and removal affects only the chosen entry', () => {
  const saved = saveClipping(createState(), page, ids('first'));
  const edit = editClipping(saved.state, 'first', { note: '修改笔记。', tags: '复习，课程' });
  assert.equal(edit.item.id, saved.item.id);
  assert.equal(edit.item.url, page.url);
  assert.equal(edit.item.quote, page.quote);
  assert.equal(edit.item.createdAt, saved.item.createdAt);
  assert.equal(saved.item.note, page.note);
  assert.deepEqual(edit.item.tags, ['复习', '课程']);
  assert.deepEqual(removeClipping(edit.state, 'first').state.items, []);
  assert.throws(() => editClipping(edit.state, 'other', {}), rejectsWith('not_found'));
});

test('Markdown copies safe HTTP source links and quotes markup as literal content', () => {
  const item = saveClipping(createState(), {
    ...page, title: '# 标题\n## 假标题',
    quote: '<img src=x onerror=alert(1)>\n[链接](javascript:alert(1))',
    note: '> [x] fake\n\n---',
    tags: ['<em>'],
    url: 'https://example.com/?one=1&amp;two=2#notes',
  }, ids('first')).item;
  const md = exportMarkdown([item]);
  assert.match(md, /^# 摘页\n\n## \\# 标题 \\#\\# 假标题/u);
  assert.ok(md.includes('[打开原网页](<https://example.com/?one=1&amp;amp;two=2#notes>)'));
  assert.ok(md.includes('> \\<img src\\=x onerror\\=alert\\(1\\)\\>'));
  assert.ok(md.includes('> \\[链接\\]\\(javascript\\:alert\\(1\\)\\)'));
  assert.ok(md.includes('> \\> \\[x\\] fake\n> \n> \\-\\-\\-'));
  assert.doesNotMatch(md, /(?<!\\)<img/u);
  assert.ok(!md.includes('](javascript:'));
  assert.ok(md.endsWith('\n'));
});
