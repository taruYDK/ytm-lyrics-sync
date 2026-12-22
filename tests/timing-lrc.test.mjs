import test from 'node:test';
import assert from './assert.mjs';
import {interpolateTimingOffsetMs as offset} from '../src/core/timing.mjs';
import {editableLineText} from '../src/core/lrc.mjs';

test('offset: interpolation, exact boundaries and last point hold', () => {
  const points = [
    {position: 0, offsetMs: -10000},
    {position: 0.5, offsetMs: 10000},
    {position: 0.75, offsetMs: 20000}
  ];
  for (const [time, expected] of [
    [-1, -10000],
    [0, -10000],
    [25, 0],
    [50, 10000],
    [62.5, 15000],
    [75, 20000],
    [100, 20000],
    [300, 20000]
  ]) {
    assert.equal(offset(points, time, 100), expected);
  }
});
test('offset: empty, single point, unknown duration and no mutation', () => {
  assert.equal(offset([], 0, 0), 0);
  const points = Object.freeze([Object.freeze({position: 0, offsetMs: 20000})]);
  for (const [time, total] of [
    [10, 0],
    [10, NaN],
    [NaN, 100],
    [10, 100]
  ]) {
    assert.equal(offset(points, time, total), 20000);
  }
});
test('editable text: words joined, plain text otherwise', () => {
  assert.equal(editableLineText({words: [{text: 'hello '}, {text: 'world'}]}), 'hello world');
  assert.equal(editableLineText({text: 'line'}), 'line');
  assert.equal(editableLineText(null), '');
});
