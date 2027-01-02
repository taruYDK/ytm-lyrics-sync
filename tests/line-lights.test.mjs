import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const motion = read('src/content/player-motion.js');
const panes = read('src/content/lyrics-panes.js');
const findKey = panes.slice(panes.indexOf('function lyricsFindKey'), panes.indexOf('let lyricsFindPressed'));

// A line as text nodes ([text, whether it is a reading or 和訳]); every letter is 10px wide.
function lettersFor(parts, query) {
  let x = 0;
  const nodes = parts.map(([data, apart]) => {
    const node = {data, x, parentElement: {closest: () => (apart ? {} : null)}};
    x += apart ? 0 : data.length * 10;
    return node;
  });
  const context = vm.createContext({
    NodeFilter: {SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1},
    document: {
      createTreeWalker(row, show, accept) {
        const left = nodes.filter(node => accept(node) === 1);
        return {nextNode: () => left.shift() || null};
      },
      createRange() {
        let from, to;
        return {
          setStart: (node, at) => (from = node.x + at * 10),
          setEnd: (node, at) => (to = node.x + at * 10),
          getBoundingClientRect: () => ({left: from, right: to})
        };
      }
    }
  });
  vm.runInContext(`${findKey}\n${motion}`, context);
  const letters = vm.runInContext(`foundLetters({}, lyricsFindKey(${JSON.stringify(query)}))`, context);
  return Array.from(letters, ({letter, box}) => `${letter}${box.left}`).join(' ');
}

test('歌詞の中を探す: the light is on the words themselves, whatever the readings and splits', () => {
  const line = [
    ['夜', false],
    ['よ', true],
    ['明', false],
    ['あ', true],
    ['けの街', false],
    ['夜明けの訳', true]
  ];
  assert.equal(lettersFor(line, '夜明け'), '夜0 明10 け20', 'over two words, not the reading or 和訳');
  assert.equal(lettersFor(line, 'よ'), '', 'a reading is not the text');
  assert.equal(
    lettersFor([['Light and LIGHT', false]], 'light'),
    'L0 i10 g20 h30 t40 L100 I110 G120 H130 T140',
    'each place, any case'
  );
  assert.equal(lettersFor([['㌔ライト', false]], 'ロラ'), '㌔0 ラ10', 'one letter compared as two');
});

test('歌詞の中を探す: only a pressed result lights its words, and a line pressed itself flashes', () => {
  const lines = read('src/content/lyrics-lines.js');
  assert.match(panes, /lyricsFindPressed = key; listEl\?\.children\[index\]\?\.click\(\); lyricsFindPressed = '';/);
  assert.match(
    lines,
    /if \(!lyricsFindPressed \|\| !lightFoundWord\(visibleRow, lyricsFindPressed\)\) flashSeekLine\(visibleRow\);/
  );
});

test('歌い出しで押して合わせる: a ring on the line it was put to; neither without motion', () => {
  assert.match(
    read('src/content/timing-offset.js'),
    /rippleTimedLine\(listEl\?\.children\[STATE\.lines\.indexOf\(best\.line\)\]\);/
  );
  const context = vm.createContext({playerFeedbackEnabled: () => false});
  vm.runInContext(motion, context);
  vm.runInContext('playerFeedbackEnabled = () => false', context);
  const row = {append: () => assert.fail('nothing is added')};
  context.row = row;
  assert.equal(vm.runInContext("rippleTimedLine(row); lightFoundWord(row, 'a')", context), false);
});
