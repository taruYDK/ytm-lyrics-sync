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
  assert.equal(shown({style: 'fit'}), false, '横長のまま: no video behind the lyrics');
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
    /function waitForPicture\(page, player\) \{\s*if \(!root\.classList\.contains\('ytmls-fullscreen-open'\)\) return false;/,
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
