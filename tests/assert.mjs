// node:assert/strict, with match and doesNotMatch that read what the code says rather than how it is laid out:
// line breaks, spaces that mean nothing, quote style, one declaration or several, optional brackets and leading zeros do not count.
// A pattern is tried on the text as it is and on the text with its layout taken out. match needs one of the
// two; doesNotMatch needs neither, so a new layout cannot make a "must not be there" check pass by accident.
import assert from 'node:assert/strict';

// A space stays only between two words, or before a character that would change a selector (a :b, a #b, a .b).
const squeeze = text =>
  text
    .replace(/(^|[^\w.])0\.(?=\d)/g, '$1.')
    .replaceAll('"', "'")
    .replace(/\s+/g, ' ')
    .replace(/; ?(?:const|let) (?=[\w$]+ ?=)/g, ',')
    .replace(/(?<![\w$)\]%]) | (?![\w$#:.[*\-])/g, '')
    .replace(/(^|[^\w$)\]])\(([\w$]+)\)=>/g, '$1$2=>')
    .replace(/,(?=[)\]}])/g, '')
    .replace(/;(?=\})/g, '');

// With every space and every line of comment gone: a second chance for match only.
const compact = text => squeeze(text.replace(/^\s*\/\/.*$/gm, '')).replace(/ /g, '');
const compactPattern = re => {
  const {source, flags} = squeezePattern(re);
  return new RegExp(source.replace(/ \?|\\b/g, ''), flags);
};

// And with the braces and semicolons gone: "if (a) b();" and "if (a) { b(); }" say the same.
const bare = text => compact(text).replace(/[{};]/g, '');
const barePattern = re => {
  const {source, flags} = compactPattern(re);
  if (/\[[^\]]*[{};][^\]]*\]/.test(source)) return null; // "up to the next }" needs them
  return new RegExp(source.replace(/\\[{}][*+?]?|;[*+?]?/g, ''), flags);
};

// The same for a pattern. Its character classes stay as they are.
const squeezePattern = re => {
  const parts = re.source.match(/\[(?:\\.|[^\]\\])*\]|\\.|[^]/g);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const count = parts[i + 1];
    if (/^(?:\\s|\\n| )$/.test(part)) {
      if (/^[*+?]$/.test(count)) i++;
      if (parts[i + 1] === '?') i++;
      if (!out.endsWith(' ?')) out += ' ?';
    } else if ((part === '[^\\n]' || part === '.') && /^[*+]$/.test(count)) {
      // Without line breaks "the rest of the line" has no end: it becomes "the next few hundred characters".
      out += `[^]{${count === '*' ? 0 : 1},300}`;
      i++;
    } else {
      out += part === '"' || part === '\\"' ? "'" : part;
    }
  }
  out = out
    .replace(/(?:;(?: \?)?|\b)(?:const|let) \?(?=[\w$]+(?: \?)?=)/g, '(?:;?(?:const|let) ?|, ?)')
    .replace(/\\\(([\w$]+)\\\) \?=>/g, '$1 ?=>')
    .replace(/(^|[^\w.\\])0\\\.(?=\d)/g, '$1\\.')
    .replace(/;(?=(?: \?)?(?:\\\}|$))/g, ';?');
  return new RegExp(out, re.flags.replace(/[gy]/g, ''));
};

// A repeated group of whole lines means nothing without line breaks: such a pattern is only tried as it is.
const readsWholeLines = re => /\[\^\\n\][*+][\s\S]*\)[*+]/.test(re.source);

const cached = make => {
  const made = new Map();
  return text => made.get(text) ?? made.set(text, make(text)).get(text);
};
export const withoutLayout = cached(squeeze);
export const withoutSpaces = cached(compact);
const withoutBraces = cached(bare);

const found = (text, re) => {
  if (new RegExp(re.source, re.flags.replace(/[gy]/g, '')).test(text)) return true;
  return !readsWholeLines(re) && squeezePattern(re).test(withoutLayout(text));
};
const foundCompact = (text, re) => {
  if (readsWholeLines(re)) return false;
  return compactPattern(re).test(withoutSpaces(text)) || Boolean(barePattern(re)?.test(withoutBraces(text)));
};

// How often a piece of code is in a text, whatever the layout of either.
export const countCode = (text, piece) => withoutSpaces(text).split(withoutSpaces(piece).replace(/;$/, '')).length - 1;
export const hasCode = (text, piece) => countCode(text, piece) > 0;

const layoutFree = Object.assign((...args) => assert(...args), assert);
layoutFree.match = (text, re, message) => {
  if (typeof text !== 'string' || !(found(text, re) || foundCompact(text, re))) assert.match(text, re, message);
};
layoutFree.doesNotMatch = (text, re, message) => {
  if (typeof text === 'string' && found(text, re)) assert.fail(message || `Found ${re}`);
};
export default layoutFree;
