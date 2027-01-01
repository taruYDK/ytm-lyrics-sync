import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function element(name) {
  const el = {
    name,
    kids: [],
    isConnected: true,
    style: {
      removeProperty(key) {
        delete this[key];
      },
      setProperty(key, value) {
        this[key] = value;
      }
    },
    classes: new Set(),
    setAttribute() {},
    append(kid) {
      this.kids.push(kid);
      this.firstElementChild ||= kid;
      kid.parentElement = this;
    },
    remove() {
      this.parentElement.kids = this.parentElement.kids.filter(kid => kid !== this);
    },
    matches: () => false,
    getBoundingClientRect: () => ({left: 100, top: 100, width: 400, height: 400})
  };
  el.classList = {add: c => el.classes.add(c), remove: c => el.classes.delete(c)};
  return el;
}

test('the large cover leans towards the pointer, and lies as before once the mouse has left', () => {
  const host = element('player');
  const cover = element('cover');
  host.append(cover);
  let frames = [];
  let clock = 1000;
  let motion = true;
  const context = vm.createContext({
    practiceFullscreen: null,
    practiceCoverAt: event => (event.over ? cover : null),
    playerFeedbackEnabled: () => motion,
    document: {createElement: element},
    requestAnimationFrame: run => frames.push(run),
    cancelAnimationFrame: () => (frames = [])
  });
  vm.runInContext(read('src/content/cover-tilt.js'), context);
  const settle = () => {
    let n = 0;
    while (frames.length) {
      assert.ok(++n < 200, 'it comes to rest: no frames while the mouse is still');
      frames.splice(0).forEach(run => run((clock += 16.7)));
    }
  };
  const move = (clientX, clientY, more) =>
    context.moveCoverTilt({
      pointerType: 'mouse',
      buttons: 0,
      over: true,
      target: {closest: () => host},
      clientX,
      clientY,
      ...more
    });
  move(500, 300);
  settle();
  const [x, y, , angle] = cover.style.rotate.split(' ');
  assert.ok(Math.abs(Number(x)) < 0.001 && Number(y) === 1, 'at the right edge: about the upright axis');
  assert.ok(parseFloat(angle) > 3 && parseFloat(angle) <= 7, 'a little');
  assert.equal(cover.kids.length, 1, 'one light');
  assert.ok(host.classes.has('ytmls-cover-tilting'));
  move(900, 300, {over: false});
  settle();
  assert.equal(cover.style.rotate, undefined);
  assert.equal(cover.kids.length, 0);
  assert.equal(host.classes.size, 0);
  // Not by touch, while dragging, or with 画面のアニメーション off.
  move(500, 300, {pointerType: 'touch'});
  move(500, 300, {buttons: 1});
  motion = false;
  move(500, 300);
  assert.equal(frames.length, 0);
  assert.equal(cover.kids.length, 0);
  // Pressed: it lies down in a moment; pressed before it began to lean, there is nothing to do.
  motion = true;
  const played = [];
  cover.animate = from => {
    played.push(from[0].rotate);
    return {finished: {then: done => done()}};
  };
  move(500, 300);
  frames = [];
  context.straightenCoverTilt();
  settle();
  assert.deepEqual(played, []);
  move(500, 300);
  settle();
  const light = cover.kids[0];
  light.animate = () => {};
  const leaning = cover.style.rotate;
  context.straightenCoverTilt();
  assert.equal(cover.style.rotate, undefined, 'measured as it lies');
  settle();
  assert.deepEqual(played, [leaning]);
  assert.equal(cover.kids.length, 0);
  assert.equal(host.classes.size, 0);
  // Measured for the way to and from the fullscreen view as it lies.
  assert.match(
    read('src/content/practice-fullscreen.js'),
    /function practiceCoverSource\(\) \{[^\n]*\n[^\n]*straightenCoverTilt\(\)/
  );
});

test('the melted cover of the fullscreen view slides a few pixels after the mouse, and back when the view closes', () => {
  const cover = element('cover');
  const melt = element('melt');
  melt.append(cover);
  melt.querySelector = () => cover;
  const box = {melt, inert: false, contains: target => target.inside, querySelector: () => cover};
  let frames = [];
  let clock = 1000;
  let motion = true;
  const context = vm.createContext({
    practiceFullscreen: box,
    innerWidth: 1000,
    innerHeight: 1000,
    practiceCoverAt: () => null,
    playerFeedbackEnabled: () => motion,
    requestAnimationFrame: run => frames.push(run),
    cancelAnimationFrame: () => (frames = [])
  });
  vm.runInContext(read('src/content/cover-tilt.js'), context);
  const settle = () => {
    for (let n = 0; frames.length; n++) {
      assert.ok(n < 300, 'it comes to rest');
      frames.splice(0).forEach(run => run((clock += 16.7)));
    }
  };
  const move = (clientX, clientY) =>
    context.moveCoverTilt({
      pointerType: 'mouse',
      buttons: 0,
      target: {inside: true, closest: () => null},
      clientX,
      clientY
    });
  move(1000, 500);
  settle();
  const [x, y] = melt.style['--drift'].split(' ').map(parseFloat);
  const larger = (Number(melt.style['--drift-size']) - 1) * 50;
  assert.ok(x < 0 && Math.abs(y) < 0.01, 'away from the mouse, as something behind the window');
  assert.ok(Math.abs(x) < larger, 'its edges stay outside');
  assert.ok(melt.classes.has('ytmls-cover-drifting'));
  box.inert = true;
  context.leaveCoverTilt();
  settle();
  assert.equal(melt.style['--drift'], undefined);
  assert.equal(melt.classes.size, 0);
  box.inert = false;
  motion = false;
  move(1000, 500);
  assert.equal(frames.length, 0, 'not with 画面のアニメーション off');
});

test("an album's colour: its colourful parts, dark enough for white text; none for a cover without colour", () => {
  const context = vm.createContext({});
  vm.runInContext(read('src/apple-shell/page-tint.js'), context);
  const pixels = (...colors) => colors.flatMap(color => [...color, 255]);
  const luminance = rgb => {
    const [r, g, b] = rgb.split(' ').map(c => {
      const v = Number(c) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const color of [
    [255, 255, 0],
    [0, 255, 255],
    [255, 60, 60],
    [250, 200, 210]
  ]) {
    const rgb = context.tintColor(pixels(color, [255, 255, 255], [0, 0, 0]));
    assert.ok(1.05 / (luminance(rgb) + 0.05) > 7, `${color} → ${rgb}`);
  }
  const red = context
    .tintColor(pixels([200, 20, 20], [120, 120, 120], [240, 240, 240]))
    .split(' ')
    .map(Number);
  assert.ok(red[0] > red[1] * 4, 'not greyed by the rest of the picture');
  assert.equal(context.tintColor(pixels([20, 20, 20], [128, 128, 128], [250, 250, 250])), '');
  const css = read('extension/styles/apple-shell.css');
  assert.match(css, /html:is\(\.ytmls-am-page-open, \.ytmls-am-scrolled\) \.ytmls-am-tint \{\s*opacity: 0;/);
});
