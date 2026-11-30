const SPACE = /\s/u;
const CONTEXT_LIMIT = 120;

function normalizedText(text) {
  return text.replace(/\s+/gu, ' ').trim();
}

// Preserve each non-space UTF-16 unit and map the collapsed runs back to the input.
function normalizedWithOffsets(text) {
  const parts = [];
  const starts = [];
  const ends = [];
  for (let index = 0; index < text.length;) {
    const start = index++;
    if (SPACE.test(text[start])) {
      while (index < text.length && SPACE.test(text[index])) index++;
      if (!parts.length || index === text.length) continue;
      parts.push(' ');
    } else {
      parts.push(text[start]);
    }
    starts.push(start);
    ends.push(index);
  }
  return { value: parts.join(''), starts, ends };
}

function agreesBefore(text, start, prefix) {
  if (!prefix) return false;
  const end = start - (text[start - 1] === ' ' ? 1 : 0);
  return end >= prefix.length && text.startsWith(prefix, end - prefix.length);
}

function agreesAfter(text, end, suffix) {
  if (!suffix) return false;
  const start = end + (text[end] === ' ' ? 1 : 0);
  return text.startsWith(suffix, start);
}

export function locateQuote(text, record) {
  if (typeof text !== 'string' || typeof record?.quote !== 'string') return { status: 'missing' };
  const needle = normalizedText(record.quote);
  if (!needle) return { status: 'missing' };
  const prefix = normalizedText(typeof record.prefix === 'string' ? record.prefix : '');
  const suffix = normalizedText(typeof record.suffix === 'string' ? record.suffix : '');
  const haystack = normalizedWithOffsets(text);
  let total = 0;
  let bestScore = -1;
  let matchesAtBest = 0;
  let bestIndex = -1;

  // Source position is deliberately not a tiebreaker. Editors can move or copy text.
  for (let start = haystack.value.indexOf(needle); start !== -1; start = haystack.value.indexOf(needle, start + 1)) {
    total++;
    const end = start + needle.length;
    const score = Number(agreesBefore(haystack.value, start, prefix)) + Number(agreesAfter(haystack.value, end, suffix));
    if (score > bestScore) {
      bestScore = score;
      matchesAtBest = 1;
      bestIndex = start;
    } else if (score === bestScore) {
      matchesAtBest++;
    }
  }

  if (!total) return { status: 'missing' };
  if (matchesAtBest !== 1) return { status: 'ambiguous' };
  // If the only occurrence contradicts all saved context, the original may have gone away.
  if ((prefix || suffix) && bestScore === 0) return { status: 'missing' };
  return {
    status: 'found',
    start: haystack.starts[bestIndex],
    end: haystack.ends[bestIndex + needle.length - 1],
  };
}

export function quoteContext(text, start, end) {
  if (typeof text !== 'string' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || end <= start || end > text.length) return {};
  return {
    position: start,
    prefix: [...text.slice(0, start).trimEnd()].slice(-CONTEXT_LIMIT).join('').trimStart(),
    suffix: [...text.slice(end).trimStart()].slice(0, CONTEXT_LIMIT).join('').trimEnd(),
  };
}
