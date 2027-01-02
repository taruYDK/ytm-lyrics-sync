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

// Rows 50px high in a list seen from 100 to 400, before and after one song came or went.
function edited(before, now) {
  const moved = [];
  const stood = [...before].map((name, i) => ({name, top: 100 + i * 50}));
  const songs = [...now].map((name, i) => ({
    name,
    row: {
      closest: () => ({getBoundingClientRect: () => ({top: 100, bottom: 400})}),
      getBoundingClientRect: () => ({top: 100 + i * 50, bottom: 150 + i * 50}),
      animate: frames => moved.push(name + i + (frames[0].opacity === 0 ? ' new' : frames[0].transform.slice(10)))
    }
  }));
  const context = vm.createContext({innerHeight: 1000, songs, stood});
  vm.runInContext(`${source}\nmoveEditedRows(songs, null, stood)`, context);
  return moved.join();
}
test('a song taken out: those below it come up; one put in: they make room and it fades in', () => {
  assert.equal(edited('abcd', 'acd'), 'c1(50px),d2(50px)');
  assert.equal(edited('abcd', 'abxcd'), 'x2 new,c3(-50px),d4(-50px)');
  assert.equal(edited('abcd', 'adbcd'), 'd1 new,b2(-50px),c3(-50px),d4(-50px)', 'the same song twice');
  assert.equal(edited('abcd', 'abcdx'), 'x4 new');
  assert.equal(edited('abcd', 'wxyz'), '', 'another list altogether');
  assert.equal(edited('abcdefgh', 'abcdefghx'), '', 'under the part in sight');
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
    tabs[2].closest = selector =>
      /shuffle|menu-popup/.test(selector) ? null : selector.includes('tabs') ? list : tabs[2];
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

test('pictures fade in on a page just opened, until it is scrolled; not those the site began with', () => {
  const run = (marked, waiting) => {
    const on = {};
    const classes = new Set();
    const timers = [];
    const context = vm.createContext({
      setTimeout: f => timers.push(f),
      addEventListener: (type, f) => (on[type] = f),
      document: {
        documentElement: {classList: {add: name => classes.add(name), remove: name => classes.delete(name)}},
        addEventListener: (type, f) => (on[type] = f),
        querySelector: () => marked,
        querySelectorAll: () => waiting.map(complete => ({complete}))
      }
    });
    vm.runInContext(`${read('src/content/picture-arrive.js')}\nstartPictureArrive()`, context);
    return {on, classes, later: timers.length};
  };
  const {on, classes, later} = run(true, [false]);
  assert.equal(later + classes.size, 0);
  on['ytmls-page-changed']();
  assert.equal(classes.has('ytmls-pictures-arrive'), true);
  on.wheel();
  assert.equal(classes.size, 0);
  assert.equal(run(true, [true]).later, 1, 'one on the screen without its mark: asked again later');
  assert.equal(run(null, []).later, 1);
  const css = read('extension/styles/extra-motion.css');
  const rule = css.slice(css.indexOf('/* Pictures on'));
  assert.match(rule, /prefers-reduced-motion: no-preference/);
  assert.equal(rule.match(/\.ytmls-pictures-arrive:not\(\.ytmls-extra-motion-disabled\)/g).length, 2);
  assert.match(rule, /yt-img-shadow:not\(\[loaded\]\)\s*> img \{\s*opacity: 0;/);
});

test('lyrics crossfade: for another song, or a candidate just pressed; not when drawn again', () => {
  const lines = read('src/content/lyrics-lines.js');
  const part = lines.slice(lines.indexOf('function crossfadeLyrics'), lines.indexOf('// In place of lyrics'));
  const run = (before, now, chosen, motion = true) => {
    let faded = false;
    const context = vm.createContext({
      ...{lyricsMotionTrack: before, lyricsChosen: chosen, playerFeedbackEnabled: () => motion, setTimeout() {}},
      listEl: {
        ...{scrollTop: 0, querySelector: () => true, getBoundingClientRect: () => ({}), addEventListener() {}},
        classList: {contains: () => false, add: () => (faded = true)}
      }
    });
    vm.runInContext(`${part}\ncrossfadeLyrics('${now}')`, context);
    assert.equal(context.lyricsChosen, false, 'for this drawing only');
    return faded;
  };
  assert.equal(run('a', 'b', false), true);
  assert.equal(run('a', 'a', true), true);
  assert.equal(run('a', 'a', false), false);
  assert.equal(run('a', 'a', true, false), false, '画面のアニメーション off');
  assert.match(read('src/content/lyrics-candidates.js'), /justChosenCandidateId = candidateId;\s*lyricsChosen = true;/);
});

test('a song held to move it: as wide as its row also when it has a video, on a solid ground, and the lyrics wait', () => {
  const css = read('extension/styles/music-glass.css');
  assert.match(
    css,
    /#contents > ytmusic-playlist-panel-video-wrapper-renderer:not\(\[hidden\]\)\s*\{\s*display: block;/
  );
  const held = css.slice(css.indexOf('/* And a solid ground'));
  assert.match(
    held,
    /^[^{]*body\s*> :is\([^{]*:not\(#_\) \{[^}]*background-color: color-mix\([^;]*#1d1a21\) !important;/
  );
  const open = read('src/content/auto-open.js');
  const part = open.slice(
    open.indexOf('const HELD_SONG'),
    open.indexOf('  const activeVideoId', open.indexOf('const HELD_SONG'))
  );
  const STATE = {enabled: true, autoLyricsOnIdle: true, lyricsAutoOpenArmedAt: 1, lastUserInteractionAt: 0};
  const document = {querySelector: selector => /body > :is\(ytmusic-player-queue-item/.test(selector)};
  const context = vm.createContext({
    STATE,
    document,
    isNextContentViewActive: () => true,
    performance: {now: () => 9000}
  });
  vm.runInContext(`${part}}\ntryAutoOpenLyricsTab()`, context);
  assert.equal(STATE.lastUserInteractionAt, 9000);
});
