import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');

function trackingContext(lines) {
  const panelEl = {dataset: {}};
  const context = {STATE: {lines, lyricsOutro: false}, panelEl, performance, requestAnimationFrame() {}, cancelAnimationFrame() {}};
  vm.runInNewContext(read('src/content/tracking.js'), context);
  return context;
}

test('outro: dims only after the last sung line has ended; an empty end marker does not count', () => {
  const lines = [
    {time: 10, end: 14, text: 'first'},
    {time: 14, end: 20, text: 'last'},
    {time: 20, end: null, text: ''},
  ];
  const c = trackingContext(lines);
  assert.equal(c.lyricsOutroReached(0, 12), false);
  assert.equal(c.lyricsOutroReached(1, 19), false);
  assert.equal(c.lyricsOutroReached(1, 20.5), true);
  assert.equal(c.lyricsOutroReached(2, 20.1), true);
  // A last line with no end: five seconds after it starts.
  const open = trackingContext([{time: 3, end: null, text: 'only'}]);
  assert.equal(open.lyricsOutroReached(0, 7), false);
  assert.equal(open.lyricsOutroReached(0, 8.5), true);
  c.setLyricsOutro(true);
  assert.equal(c.panelEl.dataset.outro, 'true');
  assert.equal(c.STATE.lyricsOutro, true);
});

test('long word: marked with its hold time from 0.9 seconds, unmarked otherwise', () => {
  const c = trackingContext([]);
  const props = {}, classes = new Set();
  const el = {
    classList: {contains: n => classes.has(n), toggle: (n, on) => { if (on) classes.add(n); else classes.delete(n); }},
    style: {getPropertyValue: n => props[n] || '', setProperty: (n, v) => { props[n] = v; }, removeProperty: n => { delete props[n]; }},
  };
  c.markLongWord(el, 2.6);
  assert.ok(classes.has('ytmls-word-long'));
  assert.equal(props['--ytmls-word-hold'], '2.60s');
  c.markLongWord(el, 9);
  assert.equal(props['--ytmls-word-hold'], '4.00s');
  c.markLongWord(el, .4);
  assert.ok(!classes.has('ytmls-word-long'));
  assert.equal(props['--ytmls-word-hold'], undefined);
});

test('new motions are wired in and stay still without animations', () => {
  const css = read('extension/lyrics-motion.css');
  assert.match(css, /\.ytmls-word-long\.ytmls-word-current:not\(\.ytmls-word-sung\)/);
  assert.match(css, /html\.ytmls-extra-motion-disabled \.ytmls-return-ring \{ display: none; \}/);
  assert.match(css, /\[data-outro="true"\]/);
  const motion = read('src/content/player-motion.js');
  assert.match(motion, /function staggerLyricsIn\(scroller\) \{\n    if \(!scroller \|\| typeof requestAnimationFrame !== 'function' \|\| !playerFeedbackEnabled\(\)\) return;/);
  const practice = read('src/content/practice.js');
  assert.match(practice, /if\(playerFeedbackEnabled\(\)\)\{flyPracticeCover\(box,true\);/);
  assert.match(practice, / flyPracticeCover\(box,false\);\n box\.animate/);
  // The close path without animation returns before the flight.
  assert.ok(practice.indexOf("if (animate === false || !playerFeedbackEnabled()) { finish(); return; }") < practice.indexOf(' flyPracticeCover(box,false);'));
  assert.match(read('src/content/helpful-ui.js'), /function restartReturnCountdown\(ring, ms\)/);
});
