import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
test('theme attribute and OS events bypass throttle and coalesce per frame', () => {
  let callback;
  let mediaCallback;
  let reads = 0;
  const frames = [];
  const observed = [];
  const root = {dataset: {}, hasAttribute: () => false, getAttribute: () => null};
  let bg = 'rgb(0,0,0)';
  const context = vm.createContext({
    ytmPart: () => null,
    document: {documentElement: root, body: root, querySelector: () => null},
    performance: {now: () => 100},
    getComputedStyle: () => {
      reads++;
      return {backgroundColor: bg};
    },
    MutationObserver: class {
      constructor(cb) {
        callback = cb;
      }
      observe(el, options) {
        observed.push(options);
      }
    },
    matchMedia: () => ({matches: false, addEventListener: (_, cb) => (mediaCallback = cb)}),
    requestAnimationFrame: cb => frames.push(cb)
  });
  vm.runInContext(fs.readFileSync(new URL('../src/content/theme.js', import.meta.url), 'utf8'), context);
  context.updateLyricsTheme();
  assert.equal(root.dataset.ytmlsTheme, 'dark');
  const before = reads;
  context.updateLyricsTheme();
  assert.equal(reads, before);
  bg = 'rgb(255,255,255)';
  callback();
  callback();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(root.dataset.ytmlsTheme, 'light');
  bg = 'rgb(0,0,0)';
  mediaCallback();
  frames.shift()();
  assert.equal(root.dataset.ytmlsTheme, 'dark');
  assert(!observed[0].attributeFilter.includes('data-ytmls-theme'));
});

test("the extension's own variables on the page are no change of theme", () => {
  const source = fs.readFileSync(new URL('../src/content/theme.js', import.meta.url), 'utf8');
  const ownStyle = vm.runInNewContext(`${source.match(/const ownStyle = [\s\S]*?;\n(?=const)/)[0]};ownStyle`);
  assert.equal(
    ownStyle('--ytmls-am-top: 64px; --mg-aurora-1: 1 2 3; --look-side: 0px; color: red;'),
    ownStyle('--mg-aurora-1: 9 9 9; color: red;')
  );
  assert.notEqual(ownStyle('color: red;'), ownStyle('color: blue;'));
});
