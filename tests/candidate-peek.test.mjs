import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');

// The song is put to the lyrics by one second here (タイミング調整).
const context = vm.createContext({
  editableLineText: line => line.text,
  playbackTimeForLyricsTime: time => time + 1
});
vm.runInContext(read('src/content/candidate-peek.js'), context);
const peek = (result, now) => {
  const {texts, current} = context.candidatePeekLines(result, now, 100);
  return `${texts.join()} ${current}`;
};
const lines = [
  {time: 10, text: 'a'},
  {time: 20, text: 'b'},
  {time: 25, text: ' '},
  {time: 30, text: 'c'},
  {time: 40, text: 'd'}
];

test('歌詞候補の中身: the line it would be at now and the next two, with the timing as set', () => {
  const result = {syncLevel: 'line', lines};
  assert.equal(peek(result, 0), 'a,b,c -1', 'before the singing: the first ones, none lit');
  assert.equal(peek(result, 20.5), 'a,b,c 0');
  assert.equal(peek(result, 21), 'b,c,d 0');
  assert.equal(peek(result, 27), 'b,c,d 0', 'an empty line is not shown: the one before it stays');
  assert.equal(peek(result, 99), 'b,c,d 2', 'at the end the last three stay');
});
test('歌詞候補の中身: no times, few lines, or nothing', () => {
  assert.equal(peek({syncLevel: 'none', lines}, 50), 'a,b,c -1');
  assert.equal(peek({syncLevel: 'line', lines: lines.slice(0, 1)}, 50), 'a 0');
  assert.equal(peek({}, 50), ' -1');
});
test('歌詞候補の中身: it takes no room and no presses, and goes when the pane does', () => {
  const css = read('extension/styles/liquid-glass.css');
  assert.match(css, /\.ytmls-candidate-peek \{[^}]*height: 0;[^}]*pointer-events: none;/);
  // (--mg-aurora-2 is three numbers: without rgb() the card had no ground at all.)
  assert.match(css, /rgb\(var\(--mg-aurora-2, 29 26 33\)\) 24%, #1d1a21\)/);
  assert.match(read('src/content/lyrics-candidates.js'), /mode !== 'candidates' && [^\n]*hideCandidatePeek\(\)/);
});
test('歌詞候補: one without times says 同期なし, not 同期なし同期', () => {
  assert.match(
    read('src/content/lyrics-candidates.js'),
    /textContent: `\$\{timed \? `\$\{syncLevelShortLabel\(result\.syncLevel\)\}同期` : '同期なし'\} • /
  );
});
test('歌詞候補の中身: the lines go up by one with the song, the one sung fades away; still with motion off', () => {
  const run = motion => {
    const moved = [];
    const line = name => ({
      remove() {},
      animate(frames) {
        moved.push(`${name}:${frames[0].transform || frames[1].transform}`);
        return {finished: {then() {}}};
      }
    });
    const card = {children: [line('b'), line('c')], append() {}};
    const own = vm.createContext({card, playerFeedbackEnabled: () => motion, panelPart: () => line('a')});
    vm.runInContext(`${read('src/content/candidate-peek.js')}\nrollCandidatePeek(card, 'a')`, own);
    return moved.join();
  };
  assert.equal(run(true), 'b:translateY(100%),c:translateY(100%),a:translateY(-60%)');
  assert.equal(run(false), '');
});
