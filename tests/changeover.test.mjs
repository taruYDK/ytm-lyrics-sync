// 切り替わる瞬間：曲が替わる時、ボタンを押した時、再生画面を開け閉めする時の見え方
import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to));

function classes(...names) {
  const set = new Set(names);
  return {add: name => set.add(name), remove: name => set.delete(name), contains: name => set.has(name)};
}

test('new lyrics are not seen before they rise', () => {
  const js = read('src/content/player-motion.js');
  const frames = [];
  const c = vm.createContext({
    playerFeedbackEnabled: () => c.motion,
    motion: true,
    requestAnimationFrame: f => frames.push(f)
  });
  vm.runInContext(between(js, 'function staggerLyricsIn', '// The sheen is its own'), c);
  const risen = [];
  const line = top => ({
    classList: classes('ytmls-line'),
    getBoundingClientRect: () => ({top, bottom: top + 40}),
    animate: () => risen.push(top)
  });
  const list = {
    classList: classes(),
    isConnected: true,
    children: [line(0), line(50), line(900)],
    getBoundingClientRect: () => ({top: 0, bottom: 400, height: 400})
  };
  const frame = () => frames.splice(0).forEach(f => f());
  c.staggerLyricsIn(list);
  assert.ok(list.classList.contains('ytmls-arriving'), 'hidden from the first frame');
  frame();
  // Another song in the meantime: only the last one shows them.
  c.staggerLyricsIn(list);
  frame();
  assert.ok(list.classList.contains('ytmls-arriving'));
  assert.deepEqual(risen, []);
  frame();
  assert.ok(!list.classList.contains('ytmls-arriving'));
  assert.deepEqual(risen, [0, 50]);
  // Motion turned off while they waited: they simply show.
  c.staggerLyricsIn(list);
  c.motion = false;
  frame();
  frame();
  assert.ok(!list.classList.contains('ytmls-arriving'));
  c.staggerLyricsIn(list);
  assert.ok(!list.classList.contains('ytmls-arriving'), 'never hidden without motion');
  assert.match(read('extension/styles/lyrics-motion.css'), /\.ytmls-arriving > \.ytmls-line \{ visibility: hidden; \}/);
});

test("fullscreen: the last song's lyrics keep their look until they leave", () => {
  const js = read('src/content/practice-fullscreen-lyrics.js');
  const lines = [{}, {}];
  const box = {renderedLines: lines, renderedVideoId: 'A', fullList: {isConnected: true, children: []}};
  const marked = [];
  const c = vm.createContext({
    STATE: {enabled: true, lines, displayedVideoId: 'A', currentIndex: 1},
    practiceFullscreen: box,
    practiceFullIndex: 0,
    playing: 'A',
    between: false,
    listEl: null,
    performance: {now: () => 0},
    practiceVideoId: () => c.playing,
    practiceCurrent: () => true,
    markFullscreen() {},
    markFullscreenView() {},
    markFullscreenLines: (_, before, index) => marked.push(index),
    clearLeftLineFills() {},
    ytmlsAppleControls: {betweenSongs: () => c.between}
  });
  vm.runInContext(between(js, 'function syncPracticeFullscreenTracking', '// Written only when it changes'), c);
  const follow = () => {
    marked.length = 0;
    c.syncPracticeFullscreenTracking();
    return marked[0];
  };
  assert.equal(follow(), 1);
  // 次へ: 0:00 before the next song is known.
  c.between = true;
  c.STATE.currentIndex = -1;
  assert.equal(follow(), undefined, 'the lines do not all light up');
  // The next song's lyrics are here, not drawn in this view yet.
  Object.assign(c.STATE, {lines: [{}], displayedVideoId: 'B', currentIndex: 0});
  c.playing = 'B';
  assert.equal(follow(), undefined, "the old lines do not follow the new song's");
  Object.assign(box, {renderedLines: c.STATE.lines, renderedVideoId: 'B'});
  assert.equal(follow(), 0);
  // Back to the start of the same song: no line is sung there.
  c.between = false;
  c.STATE.currentIndex = -1;
  assert.equal(follow(), -1);
});

test('between two songs: right after an end or a skip only', () => {
  const js = read('src/apple-shell/now-playing.js');
  const c = vm.createContext({video: {paused: true, ended: true}, now: 10000, performance: {now: () => c.now}});
  vm.runInContext(
    `${between(js, 'let betweenAt', 'function updatePlayState')};globalThis.skip = () => (skipAt = performance.now());`,
    c
  );
  assert.equal(c.betweenSongs(), false);
  c.noteStill('pause');
  assert.equal(c.betweenSongs(), true, 'it ended');
  c.now += 1600;
  assert.equal(c.betweenSongs(), false);
  c.skip();
  assert.equal(c.betweenSongs(), true);
  c.now += 500;
  assert.equal(c.betweenSongs(), false, '前へ started the same song again');
  assert.match(read('src/apple-shell/controls.js'), /songPlaying,\s*betweenSongs,/);
});

test("the title, the artwork and 次の曲 change with YouTube Music's own bar", () => {
  const js = read('src/apple-shell/now-playing.js');
  const seen = [];
  const bar = {'.title': {}, '.byline': {}, img: {}};
  const watchers = [];
  const c = vm.createContext({
    root: {dataset: {ytmlsPlayerLook: 'cards'}},
    playerBar: () => ({querySelector: selector => bar[selector] || bar.img}),
    updateNowPlaying: () => seen.push('title'),
    updateUpNext: look => seen.push(look),
    setTimeout: f => f(),
    MutationObserver: class {
      constructor(call) {
        Object.assign(this, {call, on: []});
        watchers.push(this);
      }
      observe(el) {
        this.on.push(el);
      }
      disconnect() {
        this.on = [];
      }
    }
  });
  vm.runInContext(between(js, 'let barWatch', '// 次の曲をのぞく'), c);
  c.watchBar();
  c.watchBar();
  assert.equal(watchers.length, 1, 'once for the same bar');
  assert.deepEqual(watchers[0].on, Object.values(bar));
  watchers[0].call();
  assert.deepEqual(seen, ['title', 'cards', 'cards']);
  bar['.title'] = {};
  c.watchBar();
  assert.equal(watchers.length, 2);
  assert.deepEqual(watchers[0].on, []);
  assert.match(read('src/apple-shell/page.js'), /\{bindVideo, updateNowPlaying, watchBar\}/);
  // The queue still on the last song: read again the next time, not 3 s later.
  assert.match(read('src/apple-shell/player-looks.js'), /if \(next\?\.title === song\) upNextAt = -Infinity;/);
});

test('fullscreen buttons: at once, and 前へ／次へ slide as in the toolbar', () => {
  const js = read('src/content/fullscreen-now.js');
  assert.match(
    js,
    /for \(const wait of \[0, 160, 900\]\) setTimeout\(\(\) => updateFullscreenNowPlaying\(box, true\), wait\);/
  );
  assert.match(js, /swapIcon\?\.\(button, name, name\);\s*pressFullscreenTransport\(name\);/);
  for (const name of ['prev', 'next']) assert.match(js, new RegExp(`addSkip\\('${name}'`));
  assert.match(
    read('src/apple-shell/controls.js'),
    /swapIcon: \(button, name, from\) => swapIcon\(button, ICONS\[name\], from\)/
  );
});

test('no edges or dots left over while something changes', () => {
  const css = read('extension/styles/apple-shell.css');
  // The melted artwork and the video over the whole window are not made smaller with the page.
  const still = css.slice(css.indexOf('/* The artwork melted into the window (溶かす)'));
  assert.match(
    still.slice(0, 900),
    /:is\(\[data-ytmls-look='blend'\], \.ytmls-am-video-full\)[^{]*\{ transform: none !important; \}/
  );
  // 消音: the line is gone past its end, with its round tip.
  const [, dash, gap] = css.match(/\.ytmls-slash \{[^}]*stroke-dasharray: ([\d.]+) ([\d.]+);/).map(Number);
  const offset = Number(css.match(/\.ytmls-slash \{[^}]*stroke-dashoffset: ([\d.]+);/)[1]);
  assert.ok(offset > dash && dash + gap - offset > 1, 'nothing of it on the line, nor of the next dash');
  // 動画 → 曲: the shade shrinks with the picture.
  assert.match(css, /\.ytmls-am-video-layer > div::after \{/);
  assert.match(read('src/apple-shell/video.js'), /picture\.animate\(\s*\[\s*\{scale: 1,/);
  // 取得済み・ほかの候補を検索中: only when it takes a while.
  assert.match(
    read('extension/styles/style.css'),
    /\.ytmls-fetch-status\[data-more='true'\] \{ animation: ytmls-status-late 0\.25s ease 0\.8s backwards; \}/
  );
});
