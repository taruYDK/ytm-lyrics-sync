// Used by package.cjs on the stylesheets of the package (extension/styles stays as written).
// A selector such as `html.a :is(.b, .c)` is tried by the browser on every part of the page: it can
// only look a rule up by its last id, class or tag, and a list has none. Written out as
// `html.a .b, html.a .c` it is tried only where it can fit. On YouTube Music that was most of the time
// each style calculation took. The meaning and the strength (specificity) stay exactly the same:
// a list counts as strong as its strongest part, so the weaker ones are filled up with `:not(#_)`,
// `:not(._)` or `:not(_)`, which always fit.
const MOST = 64;

// The next place after a string or an escape that starts here, or the same place.
function skipQuoted(text, at) {
  if (text[at] === '\\') return at + 2;
  if (text[at] !== '"' && text[at] !== "'") return at;
  const quote = text[at];
  let i = at + 1;
  while (i < text.length && text[i] !== quote) i += text[i] === '\\' ? 2 : 1;
  return i + 1;
}
// Calls visit(character, place) for what is outside brackets and strings; true from it stops.
function walk(text, visit) {
  let depth = 0;
  for (let i = 0; i < text.length;) {
    const next = skipQuoted(text, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (!depth && visit(text[i], i)) return;
    if (text[i] === '(' || text[i] === '[') depth++;
    else if (text[i] === ')' || text[i] === ']') depth--;
    i++;
  }
}
function split(text, separators) {
  const parts = [];
  let start = 0;
  walk(text, (char, at) => {
    if (!separators.includes(char)) return;
    parts.push(text.slice(start, at));
    start = at + 1;
  });
  parts.push(text.slice(start));
  return parts.map(part => part.trim()).filter(Boolean);
}
function closing(text, open) {
  let depth = 0;
  for (let i = open; i < text.length;) {
    const next = skipQuoted(text, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (text[i] === '(' || text[i] === '[') depth++;
    else if (text[i] === ')' || text[i] === ']') {
      if (!--depth) return i;
    }
    i++;
  }
  throw Error('Unclosed bracket: ' + text);
}
const strongest = list =>
  list.reduce((best, one) => {
    const at = one.findIndex((count, i) => count !== best[i]);
    return at >= 0 && one[at] > best[at] ? one : best;
  });

// [ids, classes, tags]
function specificity(selector) {
  const total = [0, 0, 0];
  for (let i = 0; i < selector.length;) {
    if (selector[i] === '[') {
      total[1]++;
      i = closing(selector, i) + 1;
      continue;
    }
    const name = /^(::?|[#.])?[a-zA-Z_-][\w-]*/.exec(selector.slice(i));
    if (!name) {
      i++;
      continue;
    }
    i += name[0].length;
    const inside = selector[i] === '(' ? selector.slice(i + 1, closing(selector, i)) : null;
    if (inside !== null) i += inside.length + 2;
    const kind = name[1] || '';
    if (kind === '#') total[0]++;
    else if (kind === '.') total[1]++;
    else if (kind !== ':') total[2]++;
    else if (/^:(is|not|has)$/.test(name[0]))
      strongest(split(inside, ',').map(specificity)).forEach((count, k) => (total[k] += count));
    else if (/^:(before|after)$/.test(name[0])) total[2]++;
    else if (name[0] !== ':where') {
      if (inside && / of /.test(inside)) throw Error('Not handled: ' + selector);
      total[1]++;
    }
  }
  return total;
}
const fill = ([ids, classes, tags]) => ':not(#_)'.repeat(ids) + ':not(._)'.repeat(classes) + ':not(_)'.repeat(tags);

// One selector → the list it stands for.
function openSelector(selector) {
  const waiting = [selector.replace(/\s+/g, ' ').trim()];
  const done = [];
  while (waiting.length) {
    const text = waiting.shift();
    let found = null;
    let start = 0; // of the part (between spaces, >, + and ~) the list is in
    walk(text, (char, at) => {
      if (/[\s>+~]/.test(char)) start = at + 1;
      const name = /^:(is|where)\(/.exec(text.slice(at, at + 7));
      if (!name) return false;
      const open = at + name[0].length - 1;
      const end = closing(text, open);
      const list = split(text.slice(open + 1, end), ',');
      const where = name[1] === 'where';
      // (A lone :where(…) is looked up by what is in it.)
      if ((where && list.length < 2) || list.length + waiting.length + done.length > MOST) return false;
      found = {at, end, list, where, start};
      return true;
    });
    if (!found) {
      done.push(text);
      continue;
    }
    const {at, end, list, where} = found;
    const before = text.slice(0, at);
    const after = text.slice(end + 1);
    const strengths = list.map(specificity);
    const target = where ? [0, 0, 0] : strongest(strengths);
    waiting.unshift(
      ...list.map((one, i) => {
        const missing = target.map((count, k) => count - strengths[i][k]);
        const single = split(one, ' >+~').length === 1;
        const tagAfterPart = /^[a-zA-Z*]/.test(one) && at > found.start;
        const plain = !where && missing.every(count => count >= 0) && (single ? !tagAfterPart : !before.trim());
        return plain ? before + one + fill(missing) + after : before + ':where(' + one + ')' + fill(target) + after;
      })
    );
  }
  return done;
}

function openStyles(css) {
  // What is before a selector (spaces, comments), then the selector up to its brace.
  return css.replace(/((?:\/\*[\s\S]*?\*\/|\s)*)((?:\/\*[\s\S]*?\*\/|[^{};])+?)\{/g, (whole, before, raw) => {
    const selector = raw.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (selector.startsWith('@') || !/:(is|where)\(/.test(selector)) return whole;
    return before + split(selector, ',').flatMap(openSelector).join(',\n') + ' {';
  });
}

module.exports = {openStyles, openSelector, specificity, split};
