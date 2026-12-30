import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const part = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to));

test('next / previous song: the covers slide the way the queue went', () => {
  const source = read('src/apple-shell/ambient.js');
  const run = new Function(
    'state',
    `let {coverWay, queueSong} = state; const performance = {now: () => 10000};
    const document = {querySelector: () => state.playing};
    ${part(source, 'function songWentBack()', '// A picture laid exactly over')}
    return songWentBack();`
  );
  const never = {at: -1e9, back: false};
  const song = follows => ({isConnected: true, compareDocumentPosition: () => (follows ? 4 : 2)});
  assert.equal(run({coverWay: {at: 9000, back: true}, queueSong: null, playing: null}), true, 'the button pressed');
  assert.equal(run({coverWay: {at: 9000, back: false}, queueSong: song(false), playing: {}}), false);
  assert.equal(run({coverWay: never, queueSong: song(false), playing: {}}), true, 'an earlier song of the queue');
  assert.equal(run({coverWay: never, queueSong: song(true), playing: {}}), false, 'a later one');
  assert.equal(run({coverWay: never, queueSong: null, playing: {}}), false, 'not known: as the next song');
});

test('covers changing places: not the melted artwork, seen while YouTube Music hides the cover, nothing without motion', () => {
  const source = read('src/apple-shell/ambient.js');
  const css = read('extension/styles/apple-shell.css');
  assert.match(source, /oldSrc === img\.getAttribute\('src'\) \|\| ambientStill\(\)\) return false;/);
  assert.match(source, /const slides = !img\.closest\('\[data-melt="true"\]'\)/);
  assert.match(source, /if \(src === coverShownSrc \|\| !isPicture\(src\)\) return;/, 'an empty picture is no cover');
  assert.match(css, /ytmls-cover-sliding:not\(#_\):not\(\[video-mode\]\) #song-image \{ display: block !important; \}/);
});

test('an album cover flies only from a square picture on the screen', () => {
  const source = read('src/apple-shell/cover-flight.js');
  const flightRect = vm.runInNewContext(
    `${part(source, 'function flightRect(', 'function flightRadius(')}; flightRect`,
    {innerWidth: 1900, innerHeight: 1000}
  );
  const img = (left, top, width, height, more = {}) => ({
    isConnected: true,
    offsetParent: {},
    getBoundingClientRect: () => ({left, top, width, height}),
    ...more
  });
  assert.equal(flightRect(img(100, 100, 226, 226), 40)?.width, 226);
  assert.equal(flightRect(img(100, 100, 400, 226), 40), null, 'a video picture');
  assert.equal(flightRect(img(100, 1300, 226, 226), 40), null, 'below the window');
  assert.equal(flightRect(img(100, 100, 30, 30), 40), null);
  assert.equal(flightRect(img(100, 100, 226, 226, {offsetParent: null}), 40), null, 'not shown');
  assert.match(source, /target\.closest\('button, ytmusic-play-button-renderer, ytmusic-menu-renderer'\)/);
  assert.match(source, /classList\.contains\('ytmls-am'\) && !motionStill\(\)/);
});

test('ふりがな・和訳: without motion the change is made at once', () => {
  const source = read('src/content/lyrics-ease.js');
  const done = [];
  const list = {isConnected: true, clientHeight: 500, querySelectorAll: () => assert.fail('nothing to measure')};
  vm.runInNewContext(`${source}; easeLyricsChange(list, () => done.push('change'), () => done.push('place'))`, {
    list,
    listEl: list,
    done,
    document: {hidden: false},
    playerFeedbackEnabled: () => false
  });
  assert.equal(done.join(), 'change,place');
});
