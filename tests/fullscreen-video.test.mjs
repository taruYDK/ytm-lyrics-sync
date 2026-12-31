import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The page's switch as YouTube Music has it: 曲 and 動画, and which one is on.
function setup({width = 1440, open = true, showAvToggle, mode = 'ATV', noVideo = false} = {}) {
  const side = name => ({name, classList: {contains: c => c === `${name}-button`}});
  const buttons = {'.song-button': side('song'), '.video-button': side('video')};
  const toggle = {querySelector: selector => buttons[selector]};
  const context = vm.createContext({
    STATE: {showAvToggle},
    innerWidth: width,
    document: {
      documentElement: {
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
  assert.equal(shown({width: 900}), false, 'a narrow window neither');
  assert.equal(shown({open: false}), false, 'the Now Playing page is closed');
  assert.equal(shown({showAvToggle: false}), false, 'hidden by its setting');
  assert.equal(shown({noVideo: true}), false, 'a song without a video');
  assert.equal(shown({noVideo: true, mode: 'OMV'}), true, 'but the way back to the song stays');
});

test('fullscreen video: the soft change is the view’s own; the page only changes over', () => {
  const {context} = setup();
  assert.equal(context.ytmlsFullscreenVideoChange(true, null), null);
  const video = read('src/apple-shell/video.js');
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
  // Only the view has shades: the page has none of its own under them.
  assert.doesNotMatch(css, /ytmusic-player\[video-mode\][^{]*::after/);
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
  const box = {
    querySelectorAll: () => all,
    contains: el => el === box || all.includes(el),
    addEventListener: (_, fn) => (handler = fn)
  };
  const context = vm.createContext({document: {activeElement: null}});
  const start = source.indexOf('function bindFullscreenKeys');
  vm.runInContext(source.slice(start, source.indexOf("// The song's artwork shown on the page now")), context);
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
  assert.equal(press(null), 'menu', 'nothing chosen: into the view, not the page behind it');
});

test('fullscreen: Escape closes it also when the button pressed last has gone, or its menu is on its way out', () => {
  const source = read('src/content/practice-fullscreen.js');
  const body = {};
  const inside = {};
  const run = ({target = body, menu = null, inert = false, settings = null} = {}) => {
    const did = [];
    const box = {inert, moreMenu: menu, contains: el => el === inside, querySelectorAll: () => []};
    const context = vm.createContext({
      practiceFullscreen: box,
      settingsOverlayEl: settings,
      document: {activeElement: target},
      closeMoreMenu: () => did.push('menu'),
      closePracticeFullscreen: () => did.push('view')
    });
    const start = source.indexOf('function bindFullscreenKeys');
    vm.runInContext(source.slice(start, source.indexOf("// The song's artwork shown on the page now")), context);
    context.strayFullscreenKey({key: 'Escape', target, stopPropagation() {}});
    return did.join();
  };
  const menu = closing => ({open: true, dataset: closing ? {closing: 'true'} : {}, querySelector: () => null});
  assert.equal(run(), 'view');
  assert.equal(run({menu: menu(false)}), 'menu');
  assert.equal(run({menu: menu(true)}), 'view');
  assert.equal(run({target: inside}), '', "the view's own keys are its own listener's");
  assert.equal(run({settings: {}}), '', 'the settings over it are closed first');
  assert.equal(run({inert: true}), '');
  // Listened for only while the view is open.
  assert.match(source, /window\.addEventListener\('keydown', strayFullscreenKey, true\);/);
  assert.match(source, /window\.removeEventListener\('keydown', strayFullscreenKey, true\);/);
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
        String.raw`\[data-look='${look}'\]:not\(\.ytmls-full-idle\) > \.ytmls-full-list \{ --ytmls-full-end: calc\(\d+px \+ var\(--ytmls-full-big, 0px\)\); \}`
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

test('the video: in a frame on the page, over the window in fullscreen, moving between the two', () => {
  const js = read('src/content/practice-fullscreen.js');
  assert.match(
    js,
    /box\.remove\(\);\s*globalThis\.ytmlsFullscreenVideoSync\?\.\(\);\s*if \(waiting\) fadeInPageOverVideo\(\);/
  );
  assert.match(js, /globalThis\.ytmlsFullscreenVideoSync\?\.\(\);[\s\S]{0,140}refreshPracticeFullscreen\(\);/);
});

test('動画の形：左だけ: a frame before the lyrics, clear of the controls; the whole window without the lyrics', () => {
  const source = read('src/apple-shell/video.js');
  const code = source.slice(source.indexOf('let videoAt = null;'), source.indexOf('function fitVideo'));
  const at = Number(read('src/apple-shell/player-looks.js').match(/const LYRICS_AT = ([\d.]+);/)[1]);
  const place = (width, height, {choice = 'left', look = 'bar', lyricsOff} = {}) =>
    vm.runInNewContext(`${code}; fullscreenVideoAt()`, {
      LYRICS_AT: at,
      innerWidth: width,
      innerHeight: height,
      root: {dataset: {ytmlsVideoPlace: choice}},
      document: {getElementById: () => ({dataset: {look, lyricsOff}})}
    });
  for (const [width, height] of [
    [980, 560],
    [1100, 900],
    [1912, 994],
    [2560, 1300]
  ]) {
    for (const [look, foot] of [
      ['bar', 130],
      ['card', 260],
      ['title', 290]
    ]) {
      const p = place(width, height, {look});
      const name = `${width}x${height} ${look}`;
      assert.ok(p.side && p.left >= 0.029 * width && p.left + p.width <= (at - 0.029) * width, name);
      assert.ok(p.top >= 56 && p.top + p.height <= height - foot, name);
      assert.ok(Math.abs(p.height - (p.width * 9) / 16) <= 1, name);
    }
  }
  const whole = {side: false, left: 0, top: 0, width: 1440, height: 810};
  assert.deepEqual({...place(1440, 810, {choice: 'full'})}, whole);
  assert.deepEqual({...place(1440, 810, {lyricsOff: 'true'})}, whole, '歌詞 off');
  assert.equal(place(960, 810).side, false, 'no room beside the lyrics');
  // Its place is not measured while it glides (it stood 18px too low for a moment).
  assert.match(
    source,
    /if \(videoGlide\?\.playState === 'running'\) \{\s*if \(atBefore\?\.side === videoAt\.side\) return;/
  );
  // The moving background is seen around it, so it does not rest there.
  assert.match(read('src/apple-shell/ambient.js'), /!root\.classList\.contains\('ytmls-am-video-side'\)/);
  const options = read('extension/popup/popup.html').split('<select id="fullscreenVideoPlace" data-segmented>')[1];
  assert.deepEqual(
    [...options.split('</select>')[0].matchAll(/value="(\w+)"/g)].map(([, value]) => value),
    ['full', 'left']
  );
});
