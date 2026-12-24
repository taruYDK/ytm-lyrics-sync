import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The page's switch as YouTube Music has it: 曲 and 動画, and which one is on.
function setup({style = 'full', width = 1440, open = true, showAvToggle, mode = 'ATV', noVideo = false} = {}) {
  const side = name => ({name, classList: {contains: c => c === `${name}-button`}});
  const buttons = {'.song-button': side('song'), '.video-button': side('video')};
  const toggle = {querySelector: selector => buttons[selector]};
  const context = vm.createContext({
    STATE: {showAvToggle},
    innerWidth: width,
    document: {
      documentElement: {
        dataset: {ytmlsVideoStyle: style},
        classList: {contains: name => name === 'ytmls-am-page-open' && open}
      }
    },
    ytmPart: () => ({querySelector: () => toggle}),
    practiceFullscreen: null
  });
  const glass = read('src/content/glass-segment.js');
  const start = glass.indexOf('// Neither side can be changed to.');
  vm.runInContext(glass.slice(start, glass.indexOf('// 「曲／動画」ボタン hidden', start)), context);
  context.ytmAvSelected = button => (button.name === 'song') === (mode === 'ATV');
  context.ytmAvDisabled = (_, button) => noVideo && button.name === 'video';
  vm.runInContext(read('src/content/fullscreen-video.js'), context);
  return {context, toggle};
}

test('fullscreen 曲／動画: only where a press would change what is behind the lyrics', () => {
  const shown = options => {
    const {context, toggle} = setup(options);
    return context.fullscreenAvToggle() === toggle;
  };
  assert.equal(shown(), true);
  assert.equal(shown({mode: 'OMV'}), true);
  assert.equal(shown({style: 'fit'}), true, 'a frame on the page: the video is behind the lyrics all the same');
  assert.equal(shown({width: 900}), false, 'a narrow window neither');
  assert.equal(shown({open: false}), false, 'the Now Playing page is closed');
  assert.equal(shown({showAvToggle: false}), false, 'hidden by its setting');
  assert.equal(shown({noVideo: true}), false, 'a song without a video');
  assert.equal(shown({noVideo: true, mode: 'OMV'}), true, 'but the way back to the song stays');
});

test('fullscreen video: the page changes over as before when no view is open', () => {
  const {context} = setup();
  assert.equal(context.ytmlsFullscreenVideoChange(true, null), null);
  const video = read('src/apple-shell/video.js');
  // Its own soft change in the view; the page's growing and shrinking only outside it.
  assert.match(video, /if \(wasFull && !inView\) shrinkVideo\(page, player\);/);
  assert.match(video, /if \(!wasFull && !inView\) growVideo\(page, player\);/);
  assert.match(
    video,
    /root\.classList\.contains\('ytmls-fullscreen-open'\)\) \{[^}]*?if \(next && waitForPicture\(page, player\)\) return;/,
    'only the view waits'
  );
});

test('fullscreen 歌詞 off: lyrics, next-song card and their shade go; only over the video', () => {
  const css = read('extension/styles/apple-shell.css');
  const rule = css.match(/([^{}]*\[data-lyrics-off='true'\]\s*>\s*:is\([^{}]*)\{([^}]*)\}/);
  for (const part of ['.ytmls-full-list', '.ytmls-outro-next', '.ytmls-full-shade-lyrics']) {
    assert.ok(rule[1].includes(part), part);
  }
  assert.match(rule[1], /html\.ytmls-am-video-full\.ytmls-am-page-open/);
  assert.match(rule[2], /visibility: hidden/, 'nothing left to press or to reach with Tab');
  // Its state hangs on the view, so the next opening starts with the lyrics.
  assert.doesNotMatch(read('extension/shared/settings-schema.js'), /lyricsOff/);
});

test('fullscreen over the video: one shade at a time, as the view opens, closes and changes over', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  // The page's own shade goes and comes back softly with the view (it went in one frame: bright, then double).
  assert.match(css, /ytmusic-player\[video-mode\]::after \{ transition: opacity 0\.2s ease; \}/);
  assert.match(
    css,
    /ytmls-fullscreen-open ytmusic-player-page #main-panel > ytmusic-player\[video-mode\]::after \{ opacity: 0; \}/
  );
  // The copy of the video takes the shades as they are (歌詞 off: none), not always the full one.
  assert.match(read('src/content/fullscreen-video.js'), /same\.style\.opacity = getComputedStyle\(shade\)\.opacity;/);
  // A press that led to nothing is too old for a later song: its picture is not used (takeVideoPress).
  assert.doesNotMatch(read('src/apple-shell/video.js'), /videoPress\?\.still/);
});

test('fullscreen: Tab goes round inside the view, over what can be seen', () => {
  const source = read('src/content/practice-fullscreen.js');
  const stop = (name, seen = true, tabIndex = 0) => ({
    name,
    tabIndex,
    checkVisibility: () => seen,
    focus: () => (context.document.activeElement = all.find(el => el.name === name))
  });
  const all = [
    stop('menu'),
    stop('row', false),
    stop('close'),
    stop('option', true, -1),
    stop('lyrics'),
    stop('back', false)
  ];
  let handler;
  const box = {querySelectorAll: () => all, addEventListener: (_, fn) => (handler = fn)};
  const context = vm.createContext({document: {activeElement: null}});
  const start = source.indexOf('function bindFullscreenKeys');
  vm.runInContext(source.slice(start, source.indexOf('\n}\n', start) + 3), context);
  context.bindFullscreenKeys(box);
  const press = (from, shiftKey = false) => {
    context.document.activeElement = from;
    let stopped = false;
    handler({key: 'Tab', shiftKey, preventDefault: () => (stopped = true)});
    return stopped ? context.document.activeElement.name : 'browser';
  };
  assert.equal(press(all[4]), 'menu');
  assert.equal(press(all[0], true), 'lyrics');
  assert.equal(press(box, true), 'lyrics');
  assert.equal(press(all[0]), 'browser', 'in between the browser moves on by itself');
});

test('曲／動画 over the whole-window video: away while the mouse rests, back as it moves', () => {
  const source = read('src/apple-shell/video.js');
  const marks = new Set();
  const state = {hover: false, focus: false, full: true};
  let now = 0;
  let due = null;
  const handlers = {};
  const toggle = {
    hasAttribute: name => marks.has(name),
    setAttribute: name => marks.add(name),
    removeAttribute: name => marks.delete(name),
    matches: () => state.hover,
    querySelector: () => state.focus
  };
  const context = vm.createContext({
    performance: {now: () => now},
    root: {classList: {contains: name => name === 'ytmls-am-video-full' && state.full}},
    document: {
      querySelector: q => (q.includes('[data-') && !marks.size ? null : toggle),
      addEventListener: (type, fn) => (handlers[type] = fn)
    },
    clearTimeout: () => (due = null),
    setTimeout: fn => (due = fn)
  });
  const start = source.indexOf('let avRestTimer');
  vm.runInContext(source.slice(start, source.indexOf('// Every element between the player', start)), context);
  const rest = () => {
    now += 2500;
    due();
    return marks.has('data-ytmls-rest');
  };
  handlers.pointermove({pointerType: 'mouse'});
  assert.equal(rest(), true);
  now += 1000;
  handlers.pointermove({pointerType: 'mouse'});
  assert.equal(marks.size, 0, 'the mouse moves: back');
  state.hover = true;
  assert.equal(rest(), false, 'not from under the pointer');
  state.hover = false;
  state.focus = true;
  assert.equal(rest(), false, 'nor while chosen with the keyboard');
  state.focus = false;
  // A finger where it is hidden: only after its tap, which would press it otherwise.
  assert.equal(rest(), true);
  now += 1000;
  due = null;
  handlers.pointerdown({pointerType: 'touch'});
  assert.equal(marks.size, 1, 'still hidden during the tap');
  handlers.pointerup({pointerType: 'touch'});
  assert.equal(marks.size, 1);
  due();
  assert.equal(marks.size, 0, 'then it is there');
  state.full = false;
  assert.equal(rest(), false, 'only over the video');
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /html\.ytmls-am\.ytmls-am-video-full [^{]*ytmusic-av-toggle\[data-ytmls-rest\] \{ opacity: 0 !important; \}/
  );
  assert.match(css, /ytmusic-av-toggle\[data-ytmls-rest\] \.av-toggle \{ pointer-events: none; \}/);
});

test("fullscreen 曲／動画: the look and the glass bead of the page's own switch", () => {
  const css = read('extension/styles/liquid-glass.css');
  // One set of rules for the two: the ground, the buttons, the bead, and the bead while dragged.
  for (const part of ['', ' > button', ' > .ytmls-seg-thumb', "[data-lens='true'] > .ytmls-seg-thumb"]) {
    assert.ok(css.includes(`,\n#ytmls-fullscreen .ytmls-full-av${part} {`), part);
  }
  // The lifted drop is on the root: above the view (style.css: 2147483640).
  assert.match(css, /html\.ytmls-fullscreen-open > \.ytmls-seg-lens \{\s*z-index: 2147483647;/);
  assert.match(read('src/content/fullscreen-video.js'), /attachGlassSegment\(sides, \{[^}]*signal:/);
  // A view is made at each opening: what its bead listens to on the window ends with it.
  assert.match(read('src/content/practice-fullscreen.js'), /box\.videoButtonsGone\?\.abort\(\);/);
  const segment = read('src/content/glass-segment.js');
  assert.equal(segment.match(/window\.addEventListener\('(?:scroll|resize)'[^;]*signal: opts\.signal/g).length, 2);
});

test("曲／動画: the bead has the capsule's 3px on every side, the letters are in its middle", () => {
  const css = read('extension/styles/liquid-glass.css');
  const rule = selector => css.slice(css.indexOf(`\n${selector} {`)).split('}')[0];
  assert.match(rule('#ytmls-fullscreen .ytmls-full-av'), /padding: 3px !important;/);
  assert.match(rule('#ytmls-fullscreen .ytmls-full-av > .ytmls-seg-thumb'), /top: 3px;\s*bottom: 3px;/);
  const lyrics = read('extension/styles/apple-shell.css').split('\n.ytmls-full-lyrics-switch {')[1].split('}')[0];
  for (const letters of [rule('#ytmls-fullscreen .ytmls-full-av > button'), lyrics]) {
    assert.match(letters, /font-family: Roboto,/);
    assert.match(letters, /line-height: 1\b/);
  }
});

test('fullscreen: three forms of the controls to choose from, the same with the artwork and over the video, clear of the lyrics', () => {
  const schema = read('extension/shared/settings-schema.js');
  const looks = schema.match(/fullscreenVideoLook: choice\(\[([^\]]*)\], 'bar'\)/)[1].match(/\w+/g);
  assert.deepEqual(looks, ['bar', 'card', 'title']);
  const html = read('extension/popup/popup.html').split('<select id="fullscreenVideoLook" data-segmented>')[1];
  assert.deepEqual(
    [...html.split('</select>')[0].matchAll(/value="(\w+)"/g)].map(([, value]) => value),
    looks
  );
  // A change is taken over by the open view (this runs all the time while it is open).
  assert.match(read('src/content/state.js'), /'fullscreenVideoLook'/);
  assert.match(
    read('src/content/fullscreen-now.js').split('function updateFullscreenNowPlaying(')[1],
    /setDataIfNew\(box, 'look', STATE\.fullscreenVideoLook \|\| 'bar'\);/
  );
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  // Not only over the video (html.ytmls-am-video-full): one place for both, so they cannot drift apart.
  for (const look of looks) {
    assert.ok(css.includes(` html #ytmls-fullscreen.ytmls-full-mac[data-look='${look}'] .ytmls-full-now {`));
  }
  // The artwork stands above the form's box: the box, and the buttons in it, are where they are over the video.
  assert.match(css, /\[data-look\] \.ytmls-full-head > \.ytmls-full-cover \{ position: absolute;/);
  // 歌詞 is there only over the video: before the switch, which so stays where it was pressed.
  const buttons = read('src/content/fullscreen-video.js');
  assert.ok(buttons.indexOf("add(row, '歌詞'") < buttons.indexOf('row.append(sides)'));
  // Under the bar and the wide line there are lyrics: they end above, and reach down again with the controls gone.
  for (const look of ['bar', 'title']) {
    assert.match(
      css,
      new RegExp(
        String.raw`\[data-look='${look}'\]:not\(\.ytmls-full-idle\) > \.ytmls-full-list \{ --ytmls-full-end: \d+px; \}`
      )
    );
  }
  // The blur over the moving picture costs something: gone with the controls, not only seen through.
  assert.match(css, /\.ytmls-full-idle \.ytmls-full-now::before \{ opacity: 0; visibility: hidden;/);
});

test('letters in the middle at any zoom: the times and YouTube Music’s own switch and tabs are cut to the letters', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  const part = css
    .slice(css.indexOf('@supports (text-box: trim-both cap alphabetic) {'))
    .split('/* 曲／動画 and 歌詞')[0];
  // The view's own buttons are moved by ink-center.js; both at once put neighbours a pixel apart.
  for (const name of ['.ytmls-full-av', '.ytmls-full-lyrics-switch', '.ytmls-full-group']) {
    assert.ok(!part.includes(name), name);
  }
  assert.match(
    part,
    /ytmls-full-progress-times > span \{ display: block; line-height: 1; text-box: trim-both cap alphabetic;/
  );
  assert.match(part, /:is\(\.song-button, \.video-button\):not\(#_\) \{ display: inline-block !important;/);
  assert.match(part, /'tab-content'\]\) \{ display: block !important;/);
  // YouTube Music's own label is a flex box with its text in the middle: as a block it needs this, or the
  // words stand at the left (the stand-in page is made the same way, so it shows there too).
  assert.match(part, /'tab-content'\]\) \{[^}]*text-align: center;/);
  assert.match(read('scripts/preview/stand-in.mjs'), /\.tab-content\{display:flex;[^}]*justify-content:center/);
  // The bar's rows: whole, even heights, so nothing in it lies on half a pixel.
  const [title, artist] = [
    /head h1 \{ font-size: 16px;[^}]*line-height: (\d+)px/,
    /line-height: (\d+)px; text-overflow/
  ].map(pattern => Number(css.slice(css.indexOf(".ytmls-full-mac[data-look='bar']")).match(pattern)[1]));
  assert.equal((title + 2 + artist) % 2, 0);
});

test('the video: in a frame on the page, over the window in fullscreen; いつも is a choice of its own', () => {
  const settings = vm.runInNewContext(`${read('extension/shared/settings-schema.js')};globalThis.YTMLSSettings`);
  // The value up to 3.8.6 is not taken over (the page and the fullscreen looked the same with it), but a
  // backup that holds it can still be restored.
  assert.notEqual(settings.valid('videoStyle', 'full'), false);
  assert.equal(settings.valid('videoStyle', 'wide'), false);
  assert.match(read('extension/shared/settings-schema.js'), /videoStyle: \{ \.\.\.choice\(\['fit', 'both'\], 'fit'\)/);
  assert.match(read('src/content/lyrics-panel.js'), /STATE\.videoStyle === 'both' \? 'full' : 'fit'/);
  const js = read('src/content/practice-fullscreen.js');
  assert.match(
    js,
    /box\.remove\(\);\s*globalThis\.ytmlsFullscreenVideoSync\?\.\(\);\s*if \(waiting\) fadeInPageOverVideo\(\);/
  );
  assert.match(js, /globalThis\.ytmlsFullscreenVideoSync\?\.\(\);[\s\S]{0,140}refreshPracticeFullscreen\(\);/);
});
