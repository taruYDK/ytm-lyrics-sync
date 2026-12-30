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
  assert.match(
    queue,
    /if \(!playerFeedbackEnabled\(\)\) return; panel\.animate\(/,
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

test('全画面の次のコンテンツ: comes when the pointer rests at the right edge, goes when it leaves', () => {
  const on = {};
  let timers = [];
  const calls = [];
  const box = {
    inert: false,
    append() {},
    addEventListener: (type, fn) => (on[type] = fn)
  };
  const handle = {dataset: {}, setAttribute() {}, addEventListener() {}};
  const context = vm.createContext({
    innerWidth: 1000,
    practiceFullscreen: box,
    fullscreenPart: () => handle,
    document: {querySelectorAll: () => [{closest: () => null}]},
    setTimeout: fn => timers.push(fn),
    clearTimeout: id => id && (timers[id - 1] = null)
  });
  vm.runInContext(read('src/content/fullscreen-queue.js'), context);
  context.openFullscreenQueue = () => {
    calls.push('open');
    box.queue = {panel: {offsetLeft: 586, querySelector: () => null}};
  };
  context.closeFullscreenQueue = () => {
    calls.push('close');
    box.queue = null;
    box.queueRests = true;
  };
  const move = (x, y = 400, more = {}) => on.pointermove({clientX: x, clientY: y, movementX: 0, buttons: 0, ...more});
  const wait = () => {
    const due = timers;
    timers = [];
    for (const fn of due) fn?.();
  };
  context.addFullscreenQueue(box);
  move(940);
  assert.equal(handle.dataset.near, 'true', 'near: the handle');
  move(998, 30);
  wait();
  move(998, 400, {buttons: 1});
  wait();
  move(998, 400, {movementX: 40});
  on.pointerleave();
  wait();
  assert.deepEqual(calls, [], 'beside 閉じる, dragging, or on the way to another screen: not');
  move(998);
  wait();
  assert.deepEqual(calls, ['open']);
  move(700);
  wait();
  assert.deepEqual(calls, ['open'], 'on the list: stays');
  move(300);
  move(700);
  wait();
  assert.deepEqual(calls, ['open'], 'back at once: stays');
  move(300);
  wait();
  assert.deepEqual(calls, ['open', 'close']);
  move(998);
  move(999);
  wait();
  assert.equal(calls.length, 2, 'closed with the pointer at the edge: not back at once');
  move(900);
  move(998);
  wait();
  on.pointerleave();
  assert.deepEqual(calls, ['open', 'close', 'open', 'close'], 'out of the window: goes');
});

test('自動再生のスイッチ: glass while held, no round shade, and it can be slid', () => {
  const on = {};
  const root = {classList: {contains: name => name === 'ytmls-am', toggle() {}}};
  const late = [];
  let checked = true;
  let clicks = 0;
  const props = {};
  const el = {
    closest: selector => (selector.includes('.autoplay tp-yt-paper-toggle-button') ? el : null),
    hasAttribute: () => checked,
    querySelector: () => null,
    matches: () => false,
    click() {
      clicks++;
      checked = !checked;
    },
    classList: {toggle() {}, contains: () => false},
    style: {setProperty: (k, v) => (props[k] = v), removeProperty: k => delete props[k]}
  };
  vm.runInNewContext(read('extension/shared/switch-lens.js'), {
    document: {documentElement: root, addEventListener: (type, fn) => (on[type] ||= []).push(fn)},
    matchMedia: () => ({matches: false}),
    setTimeout: fn => late.push(fn),
    clearTimeout() {}
  });
  const fire = (type, clientX) => {
    for (const fn of on[type]) fn({type, clientX, button: 0, target: el, timeStamp: 0});
  };
  const drag = to => {
    fire('pointerdown', 100);
    fire('pointermove', to);
    const x = props['--page-switch-x'];
    fire('pointerup', to);
    late.splice(0).forEach(fn => fn());
    return x;
  };
  assert.equal(drag(104), undefined, 'a press that slipped a little is left to the page');
  assert.equal(clicks, 0);
  assert.equal(drag(60), '0px');
  assert.equal(checked, false);
  assert.equal(drag(110), '10px');
  assert.equal(checked, true);
  assert.equal(drag(94 - 3), '7px');
  assert.equal(checked, false);
  assert.deepEqual(props, {}, 'handed back to the usual rules');
  const css = read('extension/styles/apple-shell.css');
  assert.match(css, /~ \.autoplay tp-yt-paper-toggle-button tp-yt-paper-ripple \{ visibility: hidden !important;/);
  assert.match(css, /tp-yt-paper-toggle-button\.is-lens #toggleButton:not\(#_\) \{/);
});
