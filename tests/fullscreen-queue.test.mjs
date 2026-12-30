import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('全画面の次のコンテンツ: Escape closes the list first, the page’s own ▶ plays the song', () => {
  const view = read('src/content/practice-fullscreen.js');
  assert.match(view, /if \(box\.queue\) \{ closeFullscreenQueue\(box\); return; \} closePracticeFullscreen\(\);/);
  const queue = read('src/content/fullscreen-queue.js');
  assert.match(queue, /song\.item\.querySelector\('ytmusic-play-button-renderer'\)\?\.click\(\)/);
  assert.match(queue, /if \(signature === queue\.signature\) return;/, 'not made anew every second');
  assert.match(read('extension/styles/style.css'), /\.ytmls-full-queue-list \{[^}]*scrollbar-width: none;/);
  assert.match(queue, /glassMorph\(panel, box\.queueButton\);/, 'grows out of its button, as the menus do');
  assert.match(
    queue,
    /if \(playerFeedbackEnabled\(\)\) cascadeFullscreenQueue\(list\);/,
    '画面のアニメーション off: at once'
  );
  assert.match(queue, /item => !item\.closest\('#counterpart-renderer'\)/);
});

test('背景の明るさ: darker and brighter, but a light cover gets no brighter', () => {
  const source = read('src/apple-shell/ambient.js');
  const part = source.slice(
    source.indexOf('function ambientVeil('),
    source.indexOf("document.addEventListener('ytmls-backdrop-light'")
  );
  const root = {dataset: {}};
  const context = vm.createContext({root, AMBIENT_TONE: {veil: 0.28}});
  vm.runInContext(part, context);
  const veil = (choice, light) => {
    root.dataset.ytmlsBackdrop = choice;
    return context.ambientVeil({ambientVeil: 0.28, ambientLight: light});
  };
  assert.equal(Math.round(veil('normal', 0.2) * 100), 28);
  assert.ok(veil('dim', 0.2) > 0.55);
  assert.ok(veil('bright', 0.2) < 0.1);
  assert.equal(Math.round(veil('bright', 0.5) * 100), 28, 'white text stays readable');
  root.dataset.ytmlsBackdrop = 'bright';
  assert.ok(context.ambientShownLight({ambientVeil: 0.28, ambientLight: 0.4}) <= 0.441);
});
