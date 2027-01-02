// English readings are Japanese approximations of dictionary phonemes, not IPA.
export function englishPhonesToKana(phonemes) {
  const phones = String(phonemes || '')
    .trim()
    .split(/\s+/)
    .map(p => p.replace(/[012]$/, ''));
  const vowels = {
    AA: ['a', ''],
    AE: ['a', ''],
    AH: ['a', ''],
    AO: ['o', ''],
    AW: ['a', 'ウ'],
    AY: ['a', 'イ'],
    EH: ['e', ''],
    ER: ['a', 'ー'],
    EY: ['e', 'イ'],
    IH: ['i', ''],
    IY: ['i', 'ー'],
    OW: ['o', 'ー'],
    OY: ['o', 'イ'],
    UH: ['u', ''],
    UW: ['u', 'ー']
  };
  const rows = {
    '': ['ア', 'イ', 'ウ', 'エ', 'オ'],
    B: ['バ', 'ビ', 'ブ', 'ベ', 'ボ'],
    CH: ['チャ', 'チ', 'チュ', 'チェ', 'チョ'],
    D: ['ダ', 'ディ', 'ドゥ', 'デ', 'ド'],
    DH: ['ザ', 'ジ', 'ズ', 'ゼ', 'ゾ'],
    F: ['ファ', 'フィ', 'フ', 'フェ', 'フォ'],
    G: ['ガ', 'ギ', 'グ', 'ゲ', 'ゴ'],
    HH: ['ハ', 'ヒ', 'フ', 'ヘ', 'ホ'],
    JH: ['ジャ', 'ジ', 'ジュ', 'ジェ', 'ジョ'],
    K: ['カ', 'キ', 'ク', 'ケ', 'コ'],
    L: ['ラ', 'リ', 'ル', 'レ', 'ロ'],
    M: ['マ', 'ミ', 'ム', 'メ', 'モ'],
    N: ['ナ', 'ニ', 'ヌ', 'ネ', 'ノ'],
    P: ['パ', 'ピ', 'プ', 'ペ', 'ポ'],
    R: ['ラ', 'リ', 'ル', 'レ', 'ロ'],
    S: ['サ', 'スィ', 'ス', 'セ', 'ソ'],
    SH: ['シャ', 'シ', 'シュ', 'シェ', 'ショ'],
    T: ['タ', 'ティ', 'トゥ', 'テ', 'ト'],
    TH: ['サ', 'シ', 'ス', 'セ', 'ソ'],
    V: ['ヴァ', 'ヴィ', 'ヴ', 'ヴェ', 'ヴォ'],
    W: ['ワ', 'ウィ', 'ウ', 'ウェ', 'ウォ'],
    Y: ['ヤ', 'イ', 'ユ', 'イェ', 'ヨ'],
    Z: ['ザ', 'ズィ', 'ズ', 'ゼ', 'ゾ'],
    ZH: ['ジャ', 'ジ', 'ジュ', 'ジェ', 'ジョ']
  };
  const codas = {
    B: 'ブ',
    CH: 'チ',
    D: 'ド',
    DH: 'ズ',
    F: 'フ',
    G: 'グ',
    HH: '',
    JH: 'ジ',
    K: 'ク',
    L: 'ル',
    M: 'ム',
    N: 'ン',
    NG: 'ング',
    P: 'プ',
    R: 'ー',
    S: 'ス',
    SH: 'シュ',
    T: 'ト',
    TH: 'ス',
    V: 'ヴ',
    W: 'ウ',
    Y: 'イ',
    Z: 'ズ',
    ZH: 'ジュ'
  };
  let out = '';
  for (let i = 0; i < phones.length; i++) {
    const phone = phones[i];
    if (phone === 'N' && phones[i + 1] === 'G' && !vowels[phones[i + 2]]) {
      out += 'ング';
      i++;
      continue;
    }
    if (
      rows[phone] &&
      phones[i + 1] === 'Y' &&
      vowels[phones[i + 2]] &&
      ['B', 'P', 'M', 'K', 'G', 'N', 'HH', 'R', 'L'].includes(phone)
    ) {
      const [v, tail] = vowels[phones[i + 2]];
      const small = {a: 'ャ', i: 'ィ', u: 'ュ', e: 'ェ', o: 'ョ'};
      out += rows[phone][1] + small[v] + tail;
      i += 2;
      continue;
    }
    if (rows[phone] && vowels[phones[i + 1]]) {
      const [v, tail] = vowels[phones[++i]];
      out += rows[phone]['aiueo'.indexOf(v)] + tail;
      continue;
    }
    if (vowels[phone]) {
      const [v, tail] = vowels[phone];
      out += rows['']['aiueo'.indexOf(v)] + tail;
    } else if (Object.prototype.hasOwnProperty.call(codas, phone)) {
      out += codas[phone];
    } else {
      return '';
    } // Never guess unknown phone codes.
  }
  return out.replace(/ーー+/g, 'ー');
}

export function toReadingHiragana(text) {
  return String(text || '').replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

export function japaneseReadingRanges(text, tokens) {
  const ranges = [];
  let cursor = 0;
  for (const token of tokens) {
    const surface = String(token.surface_form || '');
    if (!surface) continue;
    const start = text.indexOf(surface, cursor);
    if (start < 0) continue;
    cursor = start + surface.length;
    if (!/[\p{Script=Han}々〆ヶ]/u.test(surface) || !token.reading || token.reading === '*') continue;
    let base = surface;
    let reading = toReadingHiragana(token.reading);
    let offset = start;
    // Keep matching kana outside ruby, e.g. 歩く -> 歩(ある)く.
    while (base && reading && /^[ぁ-ゖァ-ヶー]/u.test(base) && toReadingHiragana(base[0]) === reading[0]) {
      base = base.slice(1);
      reading = reading.slice(1);
      offset++;
    }
    while (base && reading && /[ぁ-ゖァ-ヶー]$/u.test(base) && toReadingHiragana(base.at(-1)) === reading.at(-1)) {
      base = base.slice(0, -1);
      reading = reading.slice(0, -1);
    }
    if (base && reading) ranges.push({start: offset, end: offset + base.length, reading});
  }
  return ranges;
}

// Japanese written in Latin letters: "Sonna no zettai". Its words are not English ones (no, to, sore, ame).
const LATIN_WORDS = /[A-ZĀĪŪĒŌ]+(?:['’][A-ZĀĪŪĒŌ]+)*/gi;
const LONG_VOWELS = {ā: 'aa', ī: 'ii', ū: 'uu', ē: 'ee', ō: 'ou'};
const ROMAJI_WORD =
  /^(?:(?:ch|sh|ts|dz|[kgnhbpmrjszt]y|[kgsztdnhbpmyrwjf])?[aiueo]|n(?![aiueo])|n'|([kstpgdbz])(?=\1)|t(?=ch)|s(?=sh)|m(?=[bmp]))+$/;
const latinKey = word =>
  word
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/[āīūēō]/g, long => LONG_VOWELS[long]);
// The lines of a song that are written so. Only where nearly all of its words that are not English read as
// Japanese (those of Italian or Portuguese do not); a line of English there (I love you) stays English.
export function romajiLines(texts, dictionary) {
  const japanese = word => ROMAJI_WORD.test(word);
  const unknown = word => word.length > 2 && !Object.prototype.hasOwnProperty.call(dictionary, word);
  const lines = texts.map(text => [text, Array.from(String(text).matchAll(LATIN_WORDS), match => latinKey(match[0]))]);
  const others = [...new Set(lines.flatMap(line => line[1]))].filter(unknown);
  const sure = others.filter(japanese).length;
  if (sure < 4 || sure < others.length * 0.8) return new Set();
  const isRomaji = line => {
    const read = line.filter(japanese);
    return read.length === line.length || (read.length * 2 >= line.length && read.some(unknown));
  };
  return new Set(lines.filter(([, line]) => line.length && isRomaji(line)).map(([text]) => text));
}

// "zettai" → ぜったい. Empty: it cannot be read so.
const ROMAJI_ROWS = {
  '': 'あいうえお',
  k: 'かきくけこ',
  g: 'がぎぐげご',
  s: 'さしすせそ',
  z: 'ざじずぜぞ',
  t: 'たちつてと',
  d: 'だぢづでど',
  n: 'なにぬねの',
  h: 'はひふへほ',
  b: 'ばびぶべぼ',
  p: 'ぱぴぷぺぽ',
  m: 'まみむめも',
  r: 'らりるれろ',
  y: ['や', 'い', 'ゆ', 'いぇ', 'よ'],
  w: ['わ', 'うぃ', 'う', 'うぇ', 'を'],
  f: ['ふぁ', 'ふぃ', 'ふ', 'ふぇ', 'ふぉ'],
  j: ['じゃ', 'じ', 'じゅ', 'じぇ', 'じょ'],
  ch: ['ちゃ', 'ち', 'ちゅ', 'ちぇ', 'ちょ'],
  sh: ['しゃ', 'し', 'しゅ', 'しぇ', 'しょ'],
  ts: ['つぁ', 'つぃ', 'つ', 'つぇ', 'つぉ'],
  dz: ['づぁ', 'ぢ', 'づ', 'づぇ', 'づぉ']
};
const SMALL_Y = ['ゃ', 'ぃ', 'ゅ', 'ぇ', 'ょ'];
export function romajiToHiragana(word) {
  const key = latinKey(word);
  if (!ROMAJI_WORD.test(key)) return '';
  const parts = key.matchAll(/(ch|sh|ts|dz|[kgnhbpmrjszt]y|[kgsztdnhbpmyrwjf])?([aiueo])|n'?|m(?=[bmp])|[kstpgdbz]/g);
  return Array.from(parts, ([part, start = '', vowel]) => {
    if (!vowel) return /^[nm]/.test(part) ? 'ん' : 'っ';
    const at = 'aiueo'.indexOf(vowel);
    if (start === 'jy') return ROMAJI_ROWS.j[at];
    if (start.length === 2 && start[1] === 'y') return ROMAJI_ROWS[start[0]][1] + SMALL_Y[at];
    return ROMAJI_ROWS[start][at];
  }).join('');
}
// English words that could be read as Japanese too. Among Japanese words (kimi to) they are Japanese; a line
// of nothing else (Take me home), or one with other English in it, leaves them as they are.
const ENGLISH_TOO = new Set(
  (
    'a again age ago amen an are ate bake base bike bite bone bake bone boo bye came cane care chase choose cope date ' +
    'dare dawn demo den do done dose dude fade fake fame fan fate fin fine fire fun game gate gave gone goose gun hate ' +
    'he here hero hide him hire home hope hose human hurt i in into june june kite kiss made make man mate maybe me ' +
    'mean men mere mine mono moon more name nine no noise none noon nose note on one open oh pain pen phone pine poke ' +
    'rain rare rate ride rise rose run sake same sane see she shine shone shoe shoot shore side sin site so some son ' +
    'soon store sun sure take tame tan tape ten then time to tone too tune use wake wage wan we wide win wine wipe ' +
    'wise woman women wore yen you zone zoo moan pane bane bean ban bun bon kin ken pan pin pun don dine dune ' +
    'gain join main nun noun teen tease tease these those pose posse moose gene genie'
  ).split(' ')
);
const PARTICLES = new Set(['no', 'to', 'demo', 'i', 'so']);
// romaji: the line is one of romajiLines: its Japanese words are read in hiragana, the rest as English.
export function englishReadingRanges(text, dictionary, romaji = false) {
  const ranges = [];
  const words = Array.from(text.matchAll(LATIN_WORDS), match => ({match, key: latinKey(match[0])}));
  const japanese = ({key}) => ROMAJI_WORD.test(key);
  const sure = word => japanese(word) && !ENGLISH_TOO.has(word.key);
  const allJapanese = romaji && words.every(japanese) && words.some(sure);
  for (const [index, word] of words.entries()) {
    const {match, key} = word;
    const end = match.index + match[0].length;
    // Half a word, its other letters written otherwise (caf of café).
    if (/\p{Script=Latin}/u.test((text[match.index - 1] || '') + (text[end] || ''))) continue;
    if (romaji && japanese(word)) {
      const after = index > 0 && PARTICLES.has(key) && sure(words[index - 1]);
      if (allJapanese || sure(word) || after) {
        ranges.push({start: match.index, end, reading: romajiToHiragana(key)});
      }
      continue;
    }
    const reading = Object.prototype.hasOwnProperty.call(dictionary, key) ? dictionary[key] : '';
    if (typeof reading === 'string' && reading) {
      ranges.push({start: match.index, end: match.index + match[0].length, reading});
    }
  }
  return ranges;
}

// Project a reading onto a timed fragment without altering the fragment or timing.
export function readingPartsForFragment(text, offset, ranges) {
  const parts = [];
  let cursor = 0;
  for (const range of ranges) {
    const start = Math.max(offset, range.start);
    const end = Math.min(offset + text.length, range.end);
    if (start >= end) continue;
    const localStart = start - offset;
    const localEnd = end - offset;
    if (localStart > cursor) parts.push({text: text.slice(cursor, localStart), reading: ''});
    const mora = range.reading.match(/.[ぁぃぅぇぉゃゅょァィゥェォャュョ]?/gu) || [];
    const from = Math.floor(((start - range.start) * mora.length) / (range.end - range.start));
    const to = Math.floor(((end - range.start) * mora.length) / (range.end - range.start));
    parts.push({text: text.slice(localStart, localEnd), reading: mora.slice(from, to).join('')});
    cursor = localEnd;
  }
  if (cursor < text.length) parts.push({text: text.slice(cursor), reading: ''});
  return parts;
}
export function mergeManualReadings(
  text,
  automatic,
  entries,
  ja = true,
  en = true,
  lineIndex = undefined,
  occurrence = undefined
) {
  const manual = (Array.isArray(entries) ? entries : []).filter(
    r =>
      r &&
      r.text === text &&
      (r.occurrence !== undefined
        ? r.occurrence === occurrence
        : r.lineIndex === undefined || r.lineIndex === lineIndex) &&
      Number.isInteger(r.start) &&
      Number.isInteger(r.end) &&
      r.start >= 0 &&
      r.end > r.start &&
      r.end <= text.length &&
      typeof r.reading === 'string' &&
      r.reading.length <= 1000 &&
      (r.start === 0 && r.end === text.length && r.lineIndex !== undefined
        ? ja || en
        : /[\p{Script=Han}々〆ヶ]/u.test(text.slice(r.start, r.end))
          ? ja
          : en)
  );
  const selected = [];
  for (const range of manual) {
    for (let i = selected.length - 1; i >= 0; i--) {
      if (selected[i].start < range.end && selected[i].end > range.start) selected.splice(i, 1);
    }
    selected.push(range);
  }
  return [...automatic.filter(a => !selected.some(m => m.start < a.end && m.end > a.start)), ...selected].sort(
    (a, b) => a.start - b.start
  );
}

// Keep line editing simple, but align its ruby to the written words at display time.
export function layoutManualLineReadings(text, ranges, ja = true, en = true, automatic = []) {
  return (
    ranges
      .flatMap(range => {
        if (range.lineIndex === undefined || range.start !== 0 || range.end !== text.length || !range.reading) {
          return [range];
        }
        const tokens = Array.from(
          text.matchAll(/[\p{Script=Han}々〆ヶ]+|[A-Za-z]+(?:['’][A-Za-z]+)*|[^\p{Script=Han}々〆ヶA-Za-z]+/gu),
          m => ({
            text: m[0],
            start: m.index,
            end: m.index + m[0].length,
            variable: /[\p{Script=Han}々〆ヶA-Za-z]/u.test(m[0])
          })
        );
        const normalized = toReadingHiragana(range.reading);
        const failed = new Set();
        let budget = 10000;
        function align(index, offset) {
          if (--budget < 0) return null;
          if (index === tokens.length) return offset === normalized.length ? [] : null;
          const key = index + ':' + offset;
          if (failed.has(key)) return null;
          const token = tokens[index];
          if (!token.variable) {
            const anchor = toReadingHiragana(token.text);
            if (normalized.startsWith(anchor, offset)) {
              const rest = align(index + 1, offset + anchor.length);
              if (rest) return rest;
            }
          } else {
            // Literal unknown English and dictionary matches provide boundaries before adjacent kanji.
            const known = automatic.find(r => r.start === token.start && r.end === token.end)?.reading;
            const hints = [token.text, known].filter(Boolean);
            for (const hint of hints) {
              if (normalized.startsWith(toReadingHiragana(hint), offset)) {
                const end = offset + hint.length;
                const rest = align(index + 1, end);
                if (rest) {
                  return [{start: token.start, end: token.end, reading: range.reading.slice(offset, end)}, ...rest];
                }
              }
            }
            const last = index === tokens.length - 1;
            for (let end = last ? normalized.length : offset + 1; end <= normalized.length; end++) {
              const rest = align(index + 1, end);
              if (rest) {
                return [{start: token.start, end: token.end, reading: range.reading.slice(offset, end)}, ...rest];
              }
            }
          }
          failed.add(key);
          return null;
        }
        const aligned = tokens.length < 150 ? align(0, 0) : null;
        if (aligned) return aligned;
        // Unaligned: give the whole entered reading to the words that can carry ruby (kanji, and
        // English when its readings are shown), by length. Kana, spaces and punctuation get none,
        // so nothing lands on the wrong characters and no part of the reading is dropped.
        const mora = range.reading.match(/.[ぁぃぅぇぉゃゅょァィゥェォャュョ]?/gu) || [];
        const carriers = tokens.filter(t => t.variable && (/[\p{Script=Han}々〆ヶ]/u.test(t.text) ? ja : en));
        if (!carriers.length) return [{start: 0, end: text.length, reading: range.reading, whole: true}];
        const total = carriers.reduce((n, t) => n + t.text.length, 0);
        let used = 0;
        let from = 0;
        return carriers.map((t, i) => {
          used += t.text.length;
          const to = i === carriers.length - 1 ? mora.length : Math.round((used * mora.length) / total);
          const part = {start: t.start, end: t.end, reading: mora.slice(from, to).join(''), whole: true};
          from = to;
          return part;
        });
      })
      .map(r => ({...r, reading: r.reading === text.slice(r.start, r.end) ? '' : r.reading}))
      // Fallback parts were already chosen for what is shown; keep them as they are.
      .filter(r =>
        r.whole
          ? (delete r.whole, true)
          : /[\p{Script=Han}々〆ヶぁ-ゖァ-ヶ]/u.test(text.slice(r.start, r.end))
            ? ja
            : en
      )
  );
}

// ---------- Readings for every song ----------
// A corrected word, not a line: {text: '宇宙', start: 0, end: 2, reading: 'そら'}. It is used where the word
// stands by itself, not as a part of another one (行 in 行動, 翔 in 翔ぶ).
const READING_KANJI = /[\p{Script=Han}々〆ヶ]/u;

// Where the dictionary's words lie in the text.
function tokenSpans(text, tokens) {
  const spans = [];
  let cursor = 0;
  for (const token of tokens || []) {
    const surface = String(token.surface_form || '');
    const start = surface ? text.indexOf(surface, cursor) : -1;
    if (start < 0) continue;
    cursor = start + surface.length;
    spans.push({start, end: cursor});
  }
  return spans;
}
function sharedWordFits(text, start, end, spans) {
  const before = text[start - 1] || '';
  const after = text[end] || '';
  const word = text.slice(start, end);
  if (!READING_KANJI.test(word)) return !/[A-Za-z'’]/.test(before) && !/[A-Za-z]/.test(after);
  if (spans.some(span => span.start === start) && spans.some(span => span.end === end)) return true;
  // Split another way there (a name): two kanji or more with no other kanji beside them are the word still.
  return (word.match(/[\p{Script=Han}々〆ヶ]/gu) || []).length > 1 && !READING_KANJI.test(before + after);
}
// The automatic readings with those words' own in their place. tokens: the dictionary's words of the text;
// without them (furigana off) only the English words are looked for.
export function applySharedReadings(text, automatic, entries, tokens, en = true) {
  const spans = tokenSpans(text, tokens);
  const lower = text.toLowerCase();
  const taken = [];
  const ranges = [];
  // The longer word first: 宇宙船 before 宇宙.
  for (const {text: word, reading} of [...(entries || [])].sort((a, b) => b.text.length - a.text.length)) {
    const kanji = READING_KANJI.test(word);
    if (!word || (kanji ? !tokens : !en)) continue;
    const find = word.toLowerCase();
    for (let start = lower.indexOf(find); start >= 0; start = lower.indexOf(find, start + 1)) {
      const end = start + word.length;
      if (taken.some(other => other.start < end && other.end > start)) continue;
      if (!sharedWordFits(text, start, end, spans)) continue;
      taken.push({start, end});
      const line = {lineIndex: 0, start: 0, end: word.length, reading};
      for (const part of layoutManualLineReadings(word, [line])) {
        ranges.push({start: start + part.start, end: start + part.end, reading: part.reading});
      }
    }
  }
  if (!ranges.length) return automatic;
  const kept = automatic.filter(range => !taken.some(word => word.start < range.end && word.end > range.start));
  return [...kept, ...ranges].sort((a, b) => a.start - b.start);
}
// Which of the words are used in the text.
export function sharedReadingsIn(text, entries, tokens) {
  const spans = tokenSpans(text, tokens);
  const lower = text.toLowerCase();
  return (entries || []).filter(({text: word}) => {
    const find = word.toLowerCase();
    for (let start = lower.indexOf(find); start >= 0; start = lower.indexOf(find, start + 1)) {
      if (sharedWordFits(text, start, start + word.length, spans)) return true;
    }
    return false;
  });
}
// The words a line's new reading changes, each with the kana the dictionary counts to it (行く, not 行).
// null: the reading does not follow the line (its own kana were changed too), so it has no words.
export function wordsOfNewReading(text, reading, automatic, tokens) {
  const line = {lineIndex: 0, start: 0, end: text.length, reading};
  const laid = layoutManualLineReadings(text, [line], true, true, automatic);
  const read = (ranges, start, end) => {
    let out = '';
    let at = start;
    for (const range of ranges) {
      if (range.start < start || range.end > end) continue;
      out += text.slice(at, range.start) + (range.reading || text.slice(range.start, range.end));
      at = range.end;
    }
    return out + text.slice(at, end);
  };
  if (toReadingHiragana(read(laid, 0, text.length)) !== toReadingHiragana(reading)) return null;
  const spans = tokenSpans(text, tokens);
  const words = [];
  for (const range of laid) {
    let {start, end} = range;
    for (const span of spans) {
      if (span.start < end && span.end > start) {
        start = Math.min(start, span.start);
        end = Math.max(end, span.end);
      }
    }
    if (read(laid, start, end) === read(automatic, start, end)) continue;
    // The words at either end that keep their reading are left out: 宇宙 of 宇宙旅行.
    let now = read(laid, start, end);
    const inside = spans.filter(span => span.start >= start && span.end <= end);
    while (inside.length > 1) {
      const last = inside.at(-1);
      const old = read(automatic, last.start, last.end);
      if (now.length <= old.length || !now.endsWith(old)) break;
      inside.pop();
      now = now.slice(0, -old.length);
      end = last.start;
    }
    while (inside.length > 1) {
      const old = read(automatic, inside[0].start, inside[0].end);
      if (now.length <= old.length || !now.startsWith(old)) break;
      start = inside.shift().end;
      now = now.slice(old.length);
    }
    const word = text.slice(start, end);
    if (!words.some(other => other.text === word)) words.push({text: word, start: 0, end: word.length, reading: now});
  }
  return words;
}

export function readingSegmentProgressCss(start, end, length) {
  if (!(length > 0) || !(end > start)) return '0%';
  return `clamp(0%, calc((var(--ytmls-word-progress, 0%) - ${(start / length) * 100}%) * ${length / (end - start)}), 100%)`;
}
