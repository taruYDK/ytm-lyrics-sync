// 間違えて次へを押したときに元の所から続ける（skip-back.js）と、長いリストの「今の曲へ」（to-current.js）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

function bench() {
  let now = 100_000;
  let timer = null;
  const seeks = [];
  const c = vm.createContext({
    STATE: {enabled: true},
    performance: {now: () => now},
    setInterval: run => ((timer = run), 1),
    clearInterval: () => (timer = null),
    advertisementIsOn: () => false,
    getFreshPlayerSnapshot: () => c.snap,
    requestPlayerSeek: (id, time) => seeks.push([id, time]),
    resumeTrackingAfterLyricsSeek: () => seeks.push('follow')
  });
  vm.runInContext(read('src/content/skip-back.js'), c);
  const play = (videoId, currentTime, duration = 200) =>
    (c.snap = {videoId, title: `曲${videoId}`, currentTime, duration});
  return {c, seeks, play, pass: ms => (now += ms), step: () => timer?.(), running: () => Boolean(timer)};
}

test('次へ by mistake, 前へ soon after: on from where it was', () => {
  const b = bench();
  b.play('A', 62);
  b.c.ytmlsNoteSkip();
  b.play('B', 2);
  assert.equal(b.c.ytmlsSkipBackPlace('曲A'), 62);
  assert.equal(b.c.ytmlsSkipBackPlace('曲Z'), 0, 'not for another song before it');
  b.pass(3000);
  b.c.ytmlsSkipBack();
  b.step();
  assert.deepEqual(b.seeks, [], 'not while the other song is still on');
  b.play('A', 0);
  b.step();
  b.step();
  assert.deepEqual(b.seeks, [['A', 62]]);
  b.pass(600);
  b.step();
  assert.equal(b.seeks.length, 2, 'not heard: asked again');
  b.play('A', 62.3);
  b.step();
  assert.equal(b.seeks.at(-1), 'follow');
  assert.equal(b.running(), false);
});

test('over five seconds into the next song one press is enough; after ten it is an ordinary 前へ', () => {
  const b = bench();
  b.play('A', 62);
  b.c.ytmlsNoteSkip();
  b.play('B', 7);
  b.pass(7000);
  b.c.ytmlsSkipBack();
  assert.deepEqual(b.seeks, [['B', 0]], 'from its start YouTube Music goes back a song');
  const late = bench();
  late.play('A', 62);
  late.c.ytmlsNoteSkip();
  late.play('B', 11);
  late.pass(10_500);
  late.c.ytmlsSkipBack();
  assert.deepEqual(late.seeks, []);
  assert.equal(late.running(), false);
});

test('pressed on through several songs: the one listened to is kept; a song hardly begun is not', () => {
  const b = bench();
  b.play('A', 62);
  b.c.ytmlsNoteSkip();
  b.play('B', 1);
  b.c.ytmlsNoteSkip();
  b.play('C', 1);
  b.c.ytmlsSkipBack();
  b.play('B', 0);
  b.step();
  assert.deepEqual(b.seeks, []);
  assert.equal(b.running(), false);
  b.c.ytmlsSkipBack();
  b.play('A', 0);
  b.step();
  assert.deepEqual(b.seeks, [['A', 62]]);
  const start = bench();
  start.play('A', 3);
  start.c.ytmlsNoteSkip();
  assert.equal(start.c.ytmlsSkipBackPlace('曲A'), 0);
});

test('the buttons, keys and fullscreen all tell of a skip (one place: transport)', () => {
  const js = read('src/apple-shell/controls.js');
  assert.match(js, /ytmlsSkipBack\?\.\(\);\s*return pressChanging\(barButton\('prev'\)/);
  assert.match(js, /ytmlsNoteSkip\?\.\(\);\s*return pressChanging\(barButton\('next'\)/);
});

test('今の曲へ: on the lists only, found by the mark or the address, and not the hidden video version', () => {
  const marks = {open: true, lyrics: false, full: false, path: '/watch'};
  const queue = {localName: 'ytmusic-player-queue'};
  const browse = {localName: 'ytmusic-browse-response'};
  const c = vm.createContext({
    STATE: {enabled: true},
    addEventListener() {},
    location: {
      get pathname() {
        return marks.path;
      }
    },
    document: {
      documentElement: {classList: {contains: () => marks.full}},
      querySelector: () => ({
        hasAttribute: () => marks.open,
        querySelector: selector => (selector.includes('queue') ? queue : browse)
      })
    },
    isLyricsViewVisible: () => marks.lyrics,
    getAuthoritativeVideoId: () => 'abcdefghijk'
  });
  vm.runInContext(read('src/content/to-current.js'), c);
  assert.equal(c.toCurrentList(), queue);
  marks.lyrics = true;
  assert.equal(c.toCurrentList(), null, 'the lyrics are looked at');
  marks.open = false;
  marks.path = '/playlist';
  assert.equal(c.toCurrentList(), browse);
  marks.path = '/browse/MPREb_x';
  assert.equal(c.toCurrentList(), browse);
  marks.path = '/';
  assert.equal(c.toCurrentList(), null, 'not on the home page');
  marks.path = '/playlist';
  marks.full = true;
  assert.equal(c.toCurrentList(), null);

  const song = hidden => ({closest: () => (hidden ? {} : null), hidden});
  const shown = song(false);
  queue.querySelectorAll = () => [song(true), shown];
  assert.equal(c.toCurrentRow(queue), shown);
  const row = {};
  browse.querySelector = selector => (selector.includes('watch?v=abcdefghijk') ? {closest: () => row} : null);
  assert.equal(c.toCurrentRow(browse), row);
});

test('今の曲へ: nothing runs while the list scrolls, and it stays still with motion off', () => {
  const js = read('src/content/to-current.js');
  assert.match(js, /new IntersectionObserver/);
  assert.doesNotMatch(js, /'scroll'|'wheel'|requestAnimationFrame/);
  assert.match(js, /new MutationObserver\(\(\) => watchToCurrent\(null\)\)/, 'gone as the page opens over it');
  assert.match(js, /playerFeedbackEnabled\(\) \? 'smooth' : 'instant'/);
  assert.match(
    read('extension/styles/liquid-glass.css'),
    /ytmls-extra-motion-disabled \.ytmls-to-current \{\s*transition: none;/
  );
});
