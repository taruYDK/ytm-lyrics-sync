import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const bridge = fs.readFileSync('extension/page/player-bridge.js', 'utf8');

function setup({data, levels, missing = false} = {}) {
  const asked = [];
  const page = {video: true};
  const player = {
    playing: 'large',
    getPlaybackQuality: () => player.playing,
    getAvailableQualityLevels: () => levels || []
  };
  if (data) player.getAvailableQualityData = () => data;
  if (!missing) player.setPlaybackQualityRange = (from, to) => asked.push([from, to].join());
  const c = vm.createContext({document: {querySelector: () => ({hasAttribute: () => page.video})}});
  vm.runInContext(
    bridge.slice(bridge.indexOf('const QUALITIES'), bridge.indexOf('// Asked for four times a second')) +
      ';globalThis.run=updateQuality;globalThis.set=on=>{bestOn=on;bestCheckedAt=-Infinity};globalThis.reset=resetQuality;globalThis.info=()=>videoQuality;',
    c
  );
  c.set(true);
  return {c, player, page, asked};
}
const q = (quality, isPlayable = true) => ({quality, isPlayable});

test('video quality: the best this account may play, asked once for each video', () => {
  const {c, player, asked} = setup({data: [q('hd2160', false), q('hd1080'), q('hd720'), q('auto')]});
  c.run(player, 'a', 1000);
  assert.deepEqual(asked, ['hd1080,hd1080']);
  player.playing = 'hd1080';
  for (let t = 2000; t < 60000; t += 1000) c.run(player, 'a', t);
  assert.equal(asked.length, 1);
  c.run(player, 'b', 61000);
  assert.equal(asked.length, 2, 'the next video');
});

test('video quality: asked again a few times when it did not take, then left alone', () => {
  const {c, player, asked} = setup({levels: ['hd720', 'large']});
  for (let t = 1000; t < 90000; t += 1000) c.run(player, 'a', t);
  assert.deepEqual(asked, ['hd720,hd720', 'hd720,hd720', 'hd720,hd720']);
});

test('video quality: a paused video is asked once, and again only once it goes on', () => {
  const {c, player, asked} = setup({levels: ['hd1080']});
  for (let t = 1000; t < 60000; t += 1000) c.run(player, 'a', t, true);
  assert.equal(asked.length, 1, 'the tries are not used up while nothing is loaded');
  for (let t = 60000; t < 70000; t += 1000) c.run(player, 'a', t, false);
  assert.equal(asked.length, 3);
});

test("video quality: YouTube Music's own choice again for a song, with the setting off, and with the extension off", () => {
  const {c, player, page, asked} = setup({levels: ['hd1080']});
  page.video = false;
  c.run(player, 'a', 1000);
  assert.equal(asked.length, 0, 'a song: nothing');
  page.video = true;
  c.run(player, 'a', 2000);
  page.video = false;
  c.run(player, 'b', 3000);
  c.run(player, 'b', 4000);
  assert.deepEqual(asked, ['hd1080,hd1080', 'auto,auto']);
  page.video = true;
  c.run(player, 'c', 5000);
  c.set(false);
  c.run(player, 'c', 6000);
  c.run(player, 'c', 7000);
  assert.equal(asked.at(-1), 'auto,auto');
  assert.equal(asked.length, 4);
  c.reset(player);
  assert.equal(asked.length, 4, 'nothing left to undo');
  assert.match(bridge, /resetLevel\(\); resetQuality\(document\.getElementById\('movie_player'\)\);/);
});

test('video quality: a player without these methods, or with nothing to choose from, is left alone', () => {
  const gone = setup({levels: ['hd1080'], missing: true});
  gone.c.run(gone.player, 'a', 1000);
  const none = setup({levels: []});
  none.c.run(none.player, 'a', 1000);
  assert.equal(gone.asked.length + none.asked.length, 0);
});
