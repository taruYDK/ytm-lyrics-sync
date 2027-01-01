import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

function setup() {
  const classes = new Set(['ytmls-am-page-open']);
  const events = {};
  const page = {now: 10000, inUse: null, lyricsShown: true, media: {paused: false}};
  const context = vm.createContext({
    performance: {now: () => page.now},
    STATE: {enabled: true, quietPage: true, lines: [{}]},
    getVideoElement: () => page.media,
    fullscreenNowControls: () => null,
    isLyricsViewVisible: () => page.lyricsShown,
    document: {
      documentElement: {
        classList: {contains: n => classes.has(n), add: n => classes.add(n), remove: n => classes.delete(n)}
      },
      querySelector: () => page.inUse,
      addEventListener: (type, run) => (events[type] = run)
    }
  });
  vm.runInContext(read('src/content/page-quiet.js'), context);
  const after = ms => {
    page.now += ms;
    context.keepPageQuiet();
    return classes.has('ytmls-page-quiet');
  };
  events.pointermove({clientX: 1, clientY: 1});
  return {page, classes, events, context, after, quiet: () => classes.has('ytmls-page-quiet')};
}

test('the page left alone while a song plays: only the lyrics stay, and any touch brings the rest back', () => {
  const {events, after, quiet} = setup();
  assert.equal(after(3000), false);
  assert.equal(after(1500), true);
  events.pointermove({clientX: 1, clientY: 1});
  assert.equal(quiet(), true, 'a move without moving is the browser’s own');
  events.pointermove({clientX: 2, clientY: 1});
  assert.equal(quiet(), false);
  assert.equal(after(300), false);
  assert.equal(after(5000), true);
  events.keydown({});
  assert.equal(quiet(), false);
});

test('not while paused, without lyrics, on another tab, with a menu open, in fullscreen or turned off', () => {
  for (const change of [
    s => (s.page.media = {paused: true}),
    s => (s.context.STATE.lines = []),
    s => (s.page.lyricsShown = false),
    s => (s.page.inUse = {}),
    s => s.classes.add('ytmls-fullscreen-open'),
    s => s.classes.delete('ytmls-am-page-open'),
    s => (s.context.STATE.quietPage = false)
  ]) {
    const s = setup();
    change(s);
    assert.equal(s.after(9000), false, String(change));
  }
});

test('stopped in the middle of a song: the buttons are back at once, not after the wait between songs', () => {
  const {page, after} = setup();
  assert.equal(after(5000), true);
  page.media = {paused: true, currentTime: 0, duration: 200};
  assert.equal(after(300), true, 'the next song about to start');
  page.media = {paused: true, currentTime: 199.8, duration: 200};
  assert.equal(after(300), true, 'the song’s end');
  page.media = {paused: true, currentTime: 60, duration: 200};
  assert.equal(after(300), false);
});

test('between two songs the buttons do not blink in; off in the settings they are back at once', () => {
  const {context, after} = setup();
  assert.equal(after(5000), true);
  context.STATE.lines = [];
  assert.equal(after(1200), true);
  assert.equal(after(2000), false, 'a song without lyrics');
  context.STATE.lines = [{}];
  assert.equal(after(5000), true);
  context.STATE.quietPage = false;
  assert.equal(after(300), false);
});

test('fullscreen: お気に入り beside the title, and the next song in the bar too', () => {
  const now = read('src/content/fullscreen-now.js');
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(now, /'aria-label': 'お気に入り（高評価）'/);
  assert.match(read('src/apple-shell/controls.js'), /hasLike: [^\n]+\n\s*isLiked,\n\s*toggleLike,/);
  // Not twice at the end of a song, where the card under the lyrics shows it.
  assert.match(
    now,
    /querySelector\(':scope > \.ytmls-outro-next:not\(\.is-leaving\)'\) \? '' : fullscreenNextSong\(\)/
  );
  // Beside the star, the title of a song without lyrics stays in the middle.
  assert.match(
    css,
    /\[data-no-lyrics='true'\]:is\(\[data-look='title'\], \[data-look='card'\]\) \.ytmls-full-head \{[^}]*justify-content: center;/
  );
  // YouTube Music's own menus count as in use.
  assert.match(read('src/content/page-quiet.js'), /tp-yt-iron-dropdown[^\n]*ytmusic-multi-page-menu-renderer/);
  assert.match(css, /\[data-look='bar'\] \.ytmls-full-next \{ grid-column: 1; grid-row: 1; justify-self: end;/);
});
