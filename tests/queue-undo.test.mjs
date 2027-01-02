// 次のコンテンツから消した曲を「元に戻す」（queue-undo.js、player-bridge.js）
import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The part of player-bridge.js, with a queue that works as YouTube Music's does.
function bridge(names, {automix = [], selected = 0, casting = false} = {}) {
  const song = (name, index) => ({
    playlistPanelVideoRenderer: {
      title: {runs: [{text: name}]},
      selected: false,
      navigationEndpoint: {watchEndpoint: {videoId: name, index}}
    }
  });
  const items = names.map(song);
  if (items[selected]) items[selected].playlistPanelVideoRenderer.selected = true;
  const state = {
    castConnectionState: casting ? 'CONNECTED' : 'DISCONNECTED',
    queue: {items, automixItems: automix.map((name, i) => song(name, 100 + i)), nextQueueItemId: 200}
  };
  const q = state.queue;
  const dispatch = ({type, payload}) => {
    if (type === 'ADD_ITEMS') q.items = q.items.toSpliced(payload.index, 0, ...payload.items);
    else if (type === 'REPLACE_AUTOMIX_ITEMS') q.automixItems = payload.automixItems;
    else throw new Error(type);
  };
  class Queue {
    store = {getState: () => state, dispatch};
    removeItem(name) {
      const gone = list => list.filter(item => item.playlistPanelVideoRenderer.title.runs[0].text !== name);
      q.items = gone(q.items);
      q.automixItems = gone(q.automixItems);
    }
  }
  const queue = new Queue();
  const posted = [];
  let click = null;
  const js = read('extension/page/player-bridge.js');
  const part = js.slice(
    js.indexOf('let removals = [];'),
    js.indexOf("// The queue's songs (the Mac-style Up Next panel)")
  );
  const c = vm.createContext({
    enabled: true,
    document: {querySelector: () => ({queue})},
    listen: {call: (_target, _type, run) => (click = run)},
    post: message => posted.push(message)
  });
  vm.runInContext(part, c);
  const press = () => click({target: {closest: () => ({})}});
  press();
  const show = list => list.map(item => item.playlistPanelVideoRenderer.title.runs[0].text).join('');
  return {
    queue,
    context: c,
    posted,
    press,
    state,
    undo: payload => c.undoRemoval(payload),
    songs: () => show(q.items),
    automix: () => show(q.automixItems),
    playing: () => show(q.items.filter(item => item.playlistPanelVideoRenderer.selected))
  };
}

test('元に戻す: a removed song comes back to its place, several in a row all do', () => {
  const b = bridge(['A', 'B', 'C', 'D', 'E']);
  b.press(); // taken hold of once only
  b.queue.removeItem('C');
  assert.deepEqual(JSON.parse(JSON.stringify(b.posted)), [{type: 'queue-removed', payload: {title: 'C'}}]);
  b.undo({});
  assert.equal(b.songs(), 'ABCDE');
  for (const name of ['B', 'C', 'A', 'E']) b.queue.removeItem(name);
  assert.equal(b.songs(), 'D');
  b.undo({});
  assert.equal(b.songs(), 'ABCDE');
  b.undo({});
  assert.equal(b.songs(), 'ABCDE', 'once only');
});

test('元に戻す: after a shuffle beside its neighbour; into another list, or after the offer is over, not at all', () => {
  const b = bridge(['A', 'B', 'C', 'D']);
  b.queue.removeItem('C');
  b.state.queue.items.reverse(); // D B A
  b.undo({});
  assert.equal(b.songs(), 'DBCA');
  b.queue.removeItem('C');
  b.state.queue.items = bridge(['X', 'Y']).state.queue.items;
  b.undo({}); // (its songs have the numbers 0 and 1 too)
  assert.equal(b.songs(), 'XY');
  const late = bridge(['A', 'B', 'C']);
  late.queue.removeItem('B');
  late.undo({forget: true});
  late.undo({});
  assert.equal(late.songs(), 'AC');
});

test('元に戻す: the song that was playing comes back as one that is not; the autoplay songs too', () => {
  const b = bridge(['A', 'B', 'C'], {selected: 1, automix: ['x', 'y', 'z']});
  b.queue.removeItem('B');
  b.undo({});
  assert.equal(b.songs(), 'ABC');
  assert.equal(b.playing(), '');
  b.queue.removeItem('y');
  b.undo({});
  assert.equal(b.automix(), 'xyz');
  assert.equal(b.songs(), 'ABC');
});

test('元に戻す: a song removed while the extension is off is not kept', () => {
  const b = bridge(['A', 'B', 'C']);
  b.context.enabled = false;
  b.queue.removeItem('A');
  b.context.enabled = true;
  b.queue.removeItem('C');
  b.undo({});
  assert.equal(b.songs(), 'BC');
  assert.equal(b.posted.length, 1);
});

test('元に戻す: not offered on another device, nor when the last song went', () => {
  const cast = bridge(['A', 'B'], {casting: true});
  cast.queue.removeItem('B');
  assert.equal(cast.posted.length, 0);
  const one = bridge(['A']);
  one.queue.removeItem('A');
  assert.equal(one.posted.length, 0);
});

test('元に戻す: the note names the song, counts several, waits under the pointer and goes by itself', () => {
  const shown = [];
  const sent = [];
  let heard = null;
  let timers = new Map();
  let id = 0;
  const marks = new Set();
  const element = () => ({
    on: {},
    style: {},
    kids: [],
    setAttribute() {},
    addEventListener(type, run) {
      this.on[type] = run;
    },
    append(...kids) {
      this.kids.push(...kids);
    },
    remove() {
      shown.splice(shown.indexOf(this), 1);
    }
  });
  const c = vm.createContext({
    STATE: {enabled: true},
    setTimeout: run => (timers.set(++id, run), id),
    clearTimeout: key => timers.delete(key),
    ytmlsBridge: {listen: run => (heard = run), send: message => sent.push(message)},
    watchQueue: () => {},
    moveEditedRows: () => {},
    document: {
      createElement: element,
      querySelector: () => null,
      body: {append: note => shown.push(note)},
      documentElement: {classList: {add: name => marks.add(name), remove: name => marks.delete(name)}}
    }
  });
  vm.runInContext(read('src/content/queue-undo.js'), c);
  const words = () => shown.map(note => note.kids[0].textContent).join();
  heard({type: 'queue-removed', payload: {title: '夜明け'}});
  assert.equal(words(), '「夜明け」を削除しました');
  heard({type: 'queue-removed', payload: {title: '朝'}});
  assert.equal(words(), '2曲を削除しました');
  assert.equal(timers.size, 1);
  shown[0].on.pointerenter();
  assert.equal(timers.size, 0);
  shown[0].on.pointerleave();
  [...timers.values()][0]();
  assert.equal(shown.length, 0);
  assert.equal(marks.size, 0);
  assert.equal(sent.at(-1).payload.forget, true);
  heard({type: 'queue-removed', payload: {title: '夜'}});
  assert.equal(words(), '「夜」を削除しました', 'counted anew');
  shown[0].kids[1].on.click();
  assert.equal(shown.length, 0);
  assert.equal(sent.at(-1).payload.forget, undefined);
});

test('the wheel changes the volume over the speaker as well as the slider; turned down while muted stays muted', () => {
  const js = read('src/apple-shell/controls.js');
  const wheel = js.slice(js.indexOf("wrap.addEventListener(\n    'wheel'"));
  const run = vm.runInNewContext(
    `(getVolume, setVolume, tip, hovering) => ${wheel.slice(wheel.indexOf('event => {'), wheel.indexOf('{passive: false}')).trim().replace(/,$/, '')}`
  );
  const turned = (volume, muted, deltaY) => {
    let to = null;
    run(
      () => ({volume, muted}),
      value => (to = value),
      () => {},
      false
    )({deltaY, preventDefault() {}});
    return to;
  };
  assert.equal(turned(50, false, -100), 54);
  assert.equal(turned(50, false, 100), 46);
  assert.equal(turned(50, true, 100), null);
  assert.equal(turned(50, true, -100), 54);
  assert.equal(turned(50, false, 0), null, 'a sideways wheel');
});
