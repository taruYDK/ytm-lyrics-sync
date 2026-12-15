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
  assert.ok(practice.indexOf("if (animate === false || !playerFeedbackEnabled()) { box.coverFlight?.cancel(); finish(); return; }") < practice.indexOf(' flyPracticeCover(box,false);'));
  assert.match(read('src/content/helpful-ui.js'), /function restartReturnCountdown\(ring, ms\)/);
});

function outroContext({repeat = 'NONE', prefetched = null, next = {videoId: 'NEXTNEXT001', title: '次の曲', artist: 'B', art: 'https://i.ytimg.com/x.jpg'}} = {}) {
  const appended = [];
  const el = () => {
    const node = {children: [], classList: new Set(), dataset: {}, hidden: false, textContent: '', isConnected: true,
      setAttribute() {}, append(...kids) { node.children.push(...kids); }, get firstChild() { return node.children[0]; }};
    node.classList.add = node.classList.add.bind(node.classList);
    node.classList.contains = node.classList.has.bind(node.classList);
    return node;
  };
  const host = {isConnected: true, querySelector: () => null, append: card => appended.push(card)};
  const context = {
    STATE: {enabled: true, lyricsOutro: true, lastTrackKey: 'k'},
    document: {createElement: el, querySelector: s => s === 'ytmusic-player-bar' ? {getAttribute: n => n === 'repeat-mode' ? repeat : null, querySelector: () => null} : null, querySelectorAll: () => []},
    panelEl: host, practiceFullscreen: null, requestAnimationFrame() {}, setTimeout,
    nextQueueSong: () => next, requestQueueIds: async () => [], readPrefetchedLyrics: id => id === next?.videoId ? prefetched : null,
  };
  vm.runInNewContext(read('src/content/outro-next.js'), context);
  return {context, appended};
}

test('outro next: a card with the next song and the first line of its looked-up-ahead lyrics', async () => {
  const {context, appended} = outroContext({prefetched: {lines: [{text: ' '}, {text: 'はじまりの  歌'}]}});
  await context.showOutroNext(true);
  assert.equal(appended.length, 1);
  const text = appended[0].children[1];
  assert.equal(text.children[1].textContent, '次の曲 — B');
  assert.equal(text.children[2].textContent, '「はじまりの 歌」');
  assert.equal(appended[0].children[0].src, 'https://i.ytimg.com/x.jpg');
});

test('outro next: nothing with 1 曲リピート, no next song, or once the outro has ended', async () => {
  assert.equal((await (async () => { const o = outroContext({repeat: 'ONE'}); await o.context.showOutroNext(true); return o.appended.length; })()), 0);
  assert.equal((await (async () => { const o = outroContext({next: null}); await o.context.showOutroNext(true); return o.appended.length; })()), 0);
  const o = outroContext();
  o.context.STATE.lyricsOutro = false;
  await o.context.showOutroNext(true);
  assert.equal(o.appended.length, 0);
  // Without lyrics looked up ahead: the title only, no empty quote line.
  const plain = outroContext();
  await plain.context.showOutroNext(true);
  assert.equal(plain.appended[0].children[1].children[2].hidden, true);
});

test('outro next: its own setting (on at first, kept in backups); off shows no card', async () => {
  const ext = file => read('extension/' + file);
  assert.match(ext('popup.html'), /id="outroNextSongToggle"[^>]*checked/);
  assert.match(ext('popup.js'), /outroNextSong: outroNextSongToggle\.checked/);
  assert.match(ext('backup.js'), /"outroNextSong"/);
  assert.match(ext('backup-validation.js'), /'outroNextSong'/);
  assert.match(read('src/content/settings.js'), /STATE\.outroNextSong = data\.outroNextSong !== false/);
  const o = outroContext();
  o.context.STATE.outroNextSong = false;
  await o.context.showOutroNext(true);
  assert.equal(o.appended.length, 0);
});

test('outro dim: only with animations on and no reduced motion', () => {
  const css = read('extension/lyrics-motion.css');
  const at = css.indexOf('/* 5. The outro');
  const block = css.slice(at, css.indexOf('/* 6. ', at));
  assert.match(block, /@media \(prefers-reduced-motion: no-preference\) \{\n  html:not\(\.ytmls-extra-motion-disabled\) #ytmls-panel/);
  assert.doesNotMatch(block.replace(/html:not\(\.ytmls-extra-motion-disabled\) #ytmls-(panel|fullscreen)/g, ''), /#ytmls-(panel|fullscreen)#/);
});
