import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function page({video = true, enabled = true} = {}) {
  const on = {};
  const frame = {append: el => (el.parentElement = frame)};
  const context = vm.createContext({
    STATE: {enabled},
    practiceFullscreen: null,
    opened: 0,
    openPracticeFullscreen: () => context.opened++,
    window: {addEventListener: (type, fn) => (on[type] ||= []).push(fn)},
    document: {
      querySelector: () => (video ? frame : null),
      createElement: () => ({setAttribute() {}, remove() {}})
    }
  });
  vm.runInContext(`${read('src/content/video-corner.js')}\nstartVideoCorner(); keepVideoCorner();`, context);
  const button = vm.runInContext('videoCornerButton', context);
  const fire = (type, ...path) => {
    const given = type === 'mousedown' && path[0]?.detail ? path.shift() : {};
    const event = {
      button: 0,
      composedPath: () => path,
      preventDefault() {},
      stopImmediatePropagation: () => (event.stopped = true),
      target: {},
      ...given
    };
    for (const fn of on[type] || []) if (!event.stopped) fn(event);
    return Boolean(event.stopped);
  };
  return {context, frame, button, fire};
}

test('the video: a press stays YouTube Music’s, a double click opens the fullscreen lyrics', () => {
  const {context, frame, fire} = page();
  assert.equal(fire('click', {}, frame), false);
  assert.equal(context.opened, 0);
  assert.equal(fire('dblclick', {}, frame), true);
  assert.equal(context.opened, 1);
  assert.equal(fire('dblclick', {}), false, 'elsewhere on the page');
});

test('its corner button opens them with one press, and the video under it hears nothing', () => {
  const {context, frame, button, fire} = page();
  assert.equal(button.parentElement, frame);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    assert.equal(fire(type, button, frame), true, type);
  }
  assert.equal(context.opened, 1);
  // The second press of a quick double one comes while they are open.
  context.practiceFullscreen = {};
  fire('click', button, frame);
  fire('dblclick', button, frame);
  assert.equal(context.opened, 1);
});

test('no button for a cover, nor with the extension off', () => {
  assert.equal(page({video: false}).button, null);
  assert.equal(page({enabled: false}).button, null);
});

test('a double press on the video, the cover or the fullscreen lyrics selects no text', () => {
  const {fire} = page();
  const press = (detail, inside) => {
    let stopped = false;
    const target = {closest: selector => (selector === 'input' ? inside === 'input' : inside) || null};
    fire('mousedown', {detail, target, preventDefault: () => (stopped = true)});
    return stopped;
  };
  assert.equal(press(2, true), true);
  assert.equal(press(1, true), false, 'a single press is left alone');
  assert.equal(press(2, false), false, 'elsewhere on the page');
  assert.equal(press(2, 'input'), false, 'a word in a text box can still be chosen');
});

test('a press on the video waits a moment for a second one: a double click does not stop the video', () => {
  const {context, frame, fire} = page();
  let later = null;
  let sent = 0;
  const target = {isConnected: true, closest: () => null, dispatchEvent: () => sent++};
  const press = (detail, on = target) => {
    let stopped = false;
    const event = {button: 0, isTrusted: true, detail, target: on, composedPath: () => [on, frame]};
    context.holdVideoPress({...event, stopImmediatePropagation: () => (stopped = true)});
    return stopped;
  };
  Object.assign(context, {setTimeout: f => ((later = f), 1), clearTimeout: () => (later = null), MouseEvent: class {}});
  assert.equal(press(1), true);
  later();
  assert.equal(sent, 1, 'one press: sent on after the wait');
  assert.equal(press(2), false, 'a second one after the wait goes through and starts the video again');
  press(1);
  assert.equal(press(2), true);
  assert.equal(later, null, 'a double click: neither press reaches YouTube Music');
  assert.equal(sent, 1);
  assert.equal(press(1, {closest: () => true}), false, 'a button over the video');
  assert.equal(fire('click', {}, frame), false);
});
