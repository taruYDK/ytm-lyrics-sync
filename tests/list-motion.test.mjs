import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const source = read('src/content/list-motion.js');

// Rows 50px high in a list seen from 100 to 400; places: where the songs were at the press.
function shuffle(names, places, again = false) {
  const moved = {};
  const songs = names.map((key, i) => ({
    key,
    row: {
      closest: () => ({getBoundingClientRect: () => ({top: 100, bottom: 400})}),
      getBoundingClientRect: () => ({top: 100 + i * 50, bottom: 150 + i * 50, height: 50}),
      animate(frames) {
        moved[key] = `${frames[0].transform} ${frames[0].opacity}`;
        return {cancel: () => (moved.cancelled = (moved.cancelled || 0) + 1)};
      }
    }
  }));
  const context = vm.createContext({innerHeight: 1000, songs, places: new Map(Object.entries(places))});
  vm.runInContext(`${source}\nmoveShuffledRows(songs, places)`, context);
  if (again) vm.runInContext('moveShuffledRows(songs, places)', context);
  return moved;
}

test('シャッフル: the rows in sight come from where their songs were, the others stay still', () => {
  const moved = shuffle(['c', 'b', 'a', 'far', 'above', 'new', 'x', 'y', 'z'], {
    ...{a: 100, b: 150, c: 200, far: 900, above: -500, x: 300, y: 350, z: 100}
  });
  assert.equal(moved.c, 'translateY(100px) 1');
  assert.equal(moved.b, undefined, 'a song that kept its place does not move');
  assert.equal(moved.a, 'translateY(-100px) 1');
  // From out of sight: from the edge of the list at that side, faint at first.
  assert.equal(moved.far, 'translateY(150px) 0.3');
  assert.equal(moved.above, 'translateY(-160px) 0.3');
  assert.equal(moved.new, 'translateY(50px) 0.3');
  assert.equal(moved.z, undefined, 'a row under the list is left alone');
});

test('shuffled again on the way: the slides before are ended first, so the rows are measured where they stand', () => {
  assert.equal(shuffle(['b', 'a'], {a: 100, b: 150}, true).cancelled, 2);
});

test('the same song twice in the list is two songs', () => {
  const row = name => ({
    closest: () => null,
    querySelector: part => ({textContent: part === '.song-title' ? name : ''})
  });
  const context = vm.createContext({fullscreenQueueItems: () => ['夜', '朝', '夜'].map(row)});
  const keys = vm.runInContext(`${source}\nqueueSongs().map(song => song.key)`, context);
  assert.equal(new Set(keys).size, 3);
});

test('the tabs: from the side of the pressed one; only for a press, and with motion on', () => {
  const run = (pressed, allowed = true) => {
    let press;
    let shown = 'QUEUE';
    const slides = [];
    const frames = [];
    class Element {}
    const tabs = [0, 1, 2].map(i =>
      Object.assign(new Element(), {
        getAttribute: () => String(i === 0),
        classList: {contains: () => false},
        closest: selector => (selector.includes('tp-yt-paper-tab') && !selector.includes('tabs') ? tabs[i] : list)
      })
    );
    const list = {querySelectorAll: () => tabs};
    const box = {animate() {}, getAttribute: () => shown};
    const part = {checkVisibility: () => true, parentElement: box, animate: f => slides.push(f[0].transform)};
    box.children = [part];
    const context = vm.createContext({
      Element,
      STATE: {},
      performance: {now: () => 5000},
      linePress: {at: pressed ? 4990 : 0},
      externalLyricsOpen: false,
      externalLyricsTab: null,
      playerFeedbackEnabled: () => allowed,
      requestAnimationFrame: f => frames.push(f),
      document: {
        addEventListener: (type, f) => type === 'click' && (press = f),
        querySelector: selector => (selector.includes('ytmusic-tab-renderer') ? box : null)
      }
    });
    vm.runInContext(`${source}\nstartListMotion()`, context);
    tabs[2].closest = selector => (/shuffle/.test(selector) ? null : selector.includes('tabs') ? list : tabs[2]);
    press({target: tabs[2]});
    frames.shift()?.(); // not changed yet: nothing moves
    const early = slides.length;
    shown = 'RELATED';
    frames.shift()?.();
    return `${early} ${slides}`;
  };
  assert.equal(run(true), '0 translateX(36px)');
  assert.equal(run(false), '0 ', 'a tab the extension opens by itself');
  assert.equal(run(true, false), '0 ', '画面のアニメーション off');
});

test('the background spreads from the artwork, and not when it is to stay still', () => {
  const ambient = read('src/apple-shell/ambient.js');
  const part = ambient.slice(ambient.indexOf('const REVEAL_MS'), ambient.indexOf('function ambientTick('));
  const run = (still, view = null) => {
    const layer = {classList: {add() {}, remove() {}}, isConnected: true};
    const cover = {getBoundingClientRect: () => ({left: 100, top: 200, width: 200, height: 200})};
    const body = {};
    const context = vm.createContext({
      ...{layer, innerWidth: 1000, innerHeight: 600, ui: {art: cover}, performance: {now: () => 0}},
      between: (low, value, high) => Math.max(low, Math.min(high, value)),
      ambientStill: () => still,
      layoutEl: () => null,
      requestAnimationFrame() {},
      document: {body, hidden: false, getElementById: () => view}
    });
    vm.runInContext(`${part}\nrevealAmbient(layer, document.body)`, context);
    return layer.ambientReveal && `${layer.ambientReveal.x} ${layer.ambientReveal.y} ${layer.ambientReveal.share}`;
  };
  assert.equal(run(false), '0.2 0.5 0');
  assert.equal(run(true), undefined);
  assert.equal(run(false, {inert: false}), undefined, 'under the fullscreen lyrics');
});

test('和訳 comes a moment after its line, only with motion on', () => {
  const css = read('extension/styles/extra-motion.css');
  const at = css.indexOf('ytmls-meaning-in 760ms');
  const rule = css.slice(css.lastIndexOf('@media', at), at);
  assert.match(rule, /prefers-reduced-motion: no-preference/);
  assert.match(rule, /:not\(\.ytmls-extra-motion-disabled\)/);
  assert.match(rule, /\.ytmls-line\.ytmls-active, #ytmls-fullscreen \.ytmls-full-line\.active/);
  assert.match(css, /@keyframes ytmls-meaning-in \{\s*30% \{\s*opacity: 0\.42;\s*transform: translateY\(3px\)/);
});

test('a picture in a row has no shadow: a row that scrolls sideways would cut it off', () => {
  const css = read('extension/styles/apple-shell.css');
  const at = css.indexOf(
    'html.ytmls-am ytmusic-two-row-item-renderer :is(ytmusic-thumbnail-renderer, .image-wrapper) {'
  );
  assert.match(css.slice(at, css.indexOf('}', at)), /box-shadow: none;/);
});

test('Alt+Tab to another window is not choosing a button by keys: no white ring on the way back', () => {
  const page = read('extension/page/space-playback.js');
  const part = page.slice(page.indexOf('let keyboardFocus'), page.indexOf('// One setting'));
  const on = {};
  const marks = new Set();
  const classList = {add: name => marks.add(name), remove: name => marks.delete(name)};
  const window = {addEventListener: (type, fn) => (on[type] = fn)};
  vm.runInNewContext(part, {window, document: {documentElement: {classList}}});
  on.pointerdown();
  for (const held of ['altKey', 'ctrlKey', 'metaKey']) on.keydown({key: 'Tab', [held]: true});
  assert.equal(marks.has('ytmls-pointer-focus'), true);
  on.keydown({key: 'Tab', shiftKey: true});
  assert.equal(marks.has('ytmls-pointer-focus'), false, 'Tab itself still shows where it is');
});
