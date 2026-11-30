import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../src/content/interlude-dots.js', import.meta.url), 'utf8');
function context(lines) {
  const c = vm.createContext({STATE: {lines, hasSync: true, interludeDots: true}});
  vm.runInContext(code, c);
  return c;
}
function row() {
  const classes = new Set(), props = {};
  return {classes, props, classList: {add: (...n) => n.forEach(x => classes.add(x)), remove: (...n) => n.forEach(x => classes.delete(x))}, style: {setProperty: (k, v) => { props[k] = v; }}};
}
const gapsOf = c => JSON.parse(JSON.stringify(vm.runInContext('interludeGaps()', c)));

test('interlude gaps: before the singing, after a line with a long break, and empty lines', () => {
  const c = context([
    {time: 12, text: '最初の歌詞'},
    {time: 16, text: '次の歌詞'},
    {time: 40, text: '間奏のあと'},
    {time: 44, text: ''},
    {time: 52, text: '最後'},
  ]);
  assert.deepEqual(gapsOf(c), [
    {row: 0, kind: 'start', start: 0, end: 12},
    {row: 1, kind: 'after', start: 19, end: 40},
    {row: 3, kind: 'line', start: 44, end: 52},
  ]);
});

test('interlude gaps: lines sung one after another and short empty lines have none', () => {
  const c = context([{time: 1, text: 'あ'}, {time: 4, text: 'い'}, {time: 9, text: 'う'}, {time: 10, text: '♪'}, {time: 12, text: 'え'}]);
  assert.deepEqual(gapsOf(c), []);
});

test('interlude gaps: word timing gives the end of the singing', () => {
  const c = context([{time: 2, text: 'ab', words: [{text: 'a', time: 2, end: 3}, {text: 'b', time: 3, end: 4}]}, {time: 9, text: 'c'}]);
  assert.deepEqual(gapsOf(c), [{row: 0, kind: 'after', start: 4, end: 9}]);
});

test('interlude dots fill one after another and only the row in the break is marked on', () => {
  const lines = [{time: 12, text: 'a'}, {time: 16, text: 'b'}];
  const c = context(lines);
  const rows = [row(), row()];
  c.rows = rows;
  vm.runInContext('globalThis.view = interludeView(); updateInterludeDots(view, rows, 6)', c);
  assert.ok(rows[0].classes.has('ytmls-gap-start') && rows[0].classes.has('ytmls-gap-on'));
  assert.equal(rows[0].props['--ytmls-gap-1'], '1.00');
  assert.equal(rows[0].props['--ytmls-gap-2'], '0.50');
  assert.equal(rows[0].props['--ytmls-gap-3'], '0.00');
  vm.runInContext('updateInterludeDots(view, rows, 13)', c);
  assert.ok(!rows[0].classes.has('ytmls-gap-on'));
  vm.runInContext('STATE.interludeDots = false; updateInterludeDots(view, rows, 6)', c);
  assert.ok(!rows[0].classes.has('ytmls-gap-start') && !rows[0].classes.has('ytmls-gap-on'));
});
