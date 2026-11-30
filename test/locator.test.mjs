import assert from 'node:assert/strict';
import test from 'node:test';
import { locateQuote, quoteContext } from '../extension/lib/locator.mjs';
import { createState, saveClipping, formatCitation, exportMarkdown, textFragmentUrl } from '../extension/lib/model.mjs';

test('locates exact content and returns UTF-16 offsets covering unchanged copy', () => {
  const text = '\r\n前一段。  🐈 猫咪知道\n怎么回家。  下一段。\r\n';
  const start = text.indexOf('🐈');
  const end = text.indexOf('  下一段');
  const matcher = { quote: '🐈 猫咪知道 怎么回家。', ...quoteContext(text, start, end) };
  assert.deepEqual(locateQuote(text, matcher), { status: 'found', start, end });
  assert.equal(text.slice(start, end), '🐈 猫咪知道\n怎么回家。');
});

test('uses matching neighbors after reordering and does not guess among equal copies', () => {
  const chosen = '用于周五的安排';
  const first = '本周一不会采用：' + chosen + '；等待核实。';
  const second = '提交前复核：' + chosen + '；按照共识执行。';
  const initial = first + '\n' + second;
  const start = initial.lastIndexOf(chosen);
  const hint = { quote: chosen, ...quoteContext(initial, start, start + chosen.length), prefix: '提交前复核：' };
  const reordered = second + '\n\n' + first;
  assert.equal(locateQuote(reordered, hint).start, reordered.indexOf(chosen));
  assert.deepEqual(locateQuote(initial, { quote: chosen, position: start }), { status: 'ambiguous' });
  assert.deepEqual(locateQuote(second + '\n' + second, hint), { status: 'ambiguous' });
});

test('missing text or unique text with wholly replaced anchor remains unconfirmed', () => {
  const original = '标记甲后紧接这段话，标记乙。';
  const quote = '紧接这段话';
  const start = original.indexOf(quote);
  const item = { quote, ...quoteContext(original, start, start + quote.length) };
  assert.deepEqual(locateQuote(original.replace(quote, '删除引文'), item), { status: 'missing' });
  assert.deepEqual(locateQuote('独立新段：紧接这段话。', item), { status: 'missing' });
  assert.deepEqual(locateQuote('正文。\n文字。\n', { quote: '  ' }), { status: 'missing' });
  assert.deepEqual(locateQuote('单段旧资料', { quote: '旧资料' }), { status: 'found', start: 2, end: 5 });
});

test('old state is readable and an identical capture adds context once without replacing notes', () => {
  const draft = { title: '计划', url: 'https://example.com/post?q=1#read', quote: '保留这段文字', note: '原始想法', tags: ['论文'] };
  const before = saveClipping(createState(), draft, { id: 'before' });
  assert.ok(!Object.hasOwn(before.item, 'prefix'));
  const result = saveClipping(JSON.parse(JSON.stringify(before.state)), {
    ...draft, note: '勿写入', tags: ['替换'], prefix: ' 处于前方 ', suffix: ' 随后 ', position: 13,
  });
  assert.equal(result.outcome, 'duplicate');
  assert.deepEqual(result.item, { ...before.item, prefix: '处于前方', suffix: '随后', position: 13 });
  const second = saveClipping(result.state, { ...draft, prefix: '更早出现', suffix: '更晚出现', position: 1 });
  assert.equal(second.state, result.state);
  assert.throws(() => saveClipping(createState(), { ...draft, position: -1 }), { code: 'invalid_position' });
  assert.throws(() => saveClipping(createState(), { ...draft, prefix: '猫'.repeat(121) }), { code: 'too_long' });
  assert.equal(formatCitation(result.item), formatCitation(before.item));
  assert.equal(exportMarkdown([result.item]), '# 摘页\n\n' + formatCitation(result.item) + '\n');
});

test('native link retains the original heading and escapes text directive delimiters', () => {
  const item = {
    url: 'https://example.com/read?x=1#chapter:~:text=old',
    quote: '书, 写 - 浮', prefix: '小说-第一章,', suffix: '& 点评',
  };
  const link = textFragmentUrl(item);
  const encode = term => encodeURIComponent(term).replace(/-/gu, '%2D');
  assert.equal(link, 'https://example.com/read?x=1#chapter:~:text='
    + encode(item.prefix) + '-,' + encode(item.quote) + ',-' + encode(item.suffix));
  assert.equal(item.url, 'https://example.com/read?x=1#chapter:~:text=old');
  assert.equal(textFragmentUrl({ ...item, url: 'javascript:alert(1)' }), null);
  assert.equal(textFragmentUrl({ ...item, prefix: undefined, suffix: undefined }), null);
  assert.equal(textFragmentUrl({ ...item, quote: '长'.repeat(1200) }), null);
});
