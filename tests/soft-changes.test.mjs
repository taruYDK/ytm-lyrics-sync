import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const part = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to));
const ease = read('src/content/lyrics-ease.js');
const ambient = read('src/apple-shell/ambient.js');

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

test('ふりがな・和訳: faded parts are not faded twice, and come back when they are wanted again', async () => {
  const fades = [];
  const part = {
    animate: () => {
      const fade = {cancelled: false, cancel: () => (fade.cancelled = true)};
      fades.push(fade);
      return fade;
    }
  };
  const row = {querySelectorAll: () => [part]};
  const list = {};
  const context = vm.createContext({setTimeout: run => run(), list});
  vm.runInContext(ease, context);
  vm.runInContext(
    'shownLyricsList = () => list; lyricsEaseAllowed = () => true; linesOnScreen = () => [[row]];',
    Object.assign(context, {row})
  );
  assert.equal(await vm.runInContext("fadeLineParts('rt', () => true)", context), true);
  assert.equal(vm.runInContext('hasFadedParts(row)', context), true); // the fullscreen view takes a new copy
  await vm.runInContext("fadeLineParts('rt', () => true)", context);
  assert.equal(fades.length, 1);
  const again = vm.createContext({setTimeout: run => run(), list, row});
  vm.runInContext(ease, again);
  vm.runInContext(
    'shownLyricsList = () => list; lyricsEaseAllowed = () => true; linesOnScreen = () => [[row]];',
    again
  );
  assert.equal(await vm.runInContext("fadeLineParts('rt', () => false)", again), false);
  assert.equal(fades[1].cancelled, true);
  assert.equal(vm.runInContext('hasFadedParts(row)', again), false);
  const full = fs.readFileSync(new URL('../src/content/practice-fullscreen-lyrics.js', import.meta.url), 'utf8');
  assert.match(full, /\|\| hasFadedParts\(own\)\) changed\.push\(i\)/);
});

test('covers: the newest slide shows the cover again, even when its parts were taken away', () => {
  assert.match(ambient, /if \(coverSlides\.get\(img\) !== next\) return;/);
  assert.match(ambient, /contains\('ytmls-fullscreen-still'\) && !img\.closest\('#ytmls-fullscreen'\)\) return false;/);
  assert.match(ambient, /next\.firstElementChild\.decode\(\)\.then\(change, change\)/);
});

test('the flying cover: from the page left at once, and nothing of the new page stands alone in the air before it lands', () => {
  const source = read('src/apple-shell/cover-flight.js');
  // 戻る: one picture all the way, not gone for a moment between the two pages.
  // Its picture is painted from the one on the screen (a new <img> was not ready in time), and seen the moment
  // that is gone.
  const drawn = [];
  const canvas = {getContext: () => ({drawImage: (...args) => drawn.push(args.slice(1))})};
  const paintedCopy = vm.runInNewContext(
    `${part(source, 'function paintedCopy(', '// find: the place')}; paintedCopy`,
    {document: {createElement: () => canvas}, devicePixelRatio: 2}
  );
  const wide = {complete: true, naturalWidth: 640, naturalHeight: 544, getBoundingClientRect: () => ({width: 264})};
  assert.equal(paintedCopy(wide), canvas);
  assert.equal(canvas.width, 544, 'as sharp as the screen');
  assert.deepEqual(Array.from(drawn[0]), [48, 0, 544, 544, 0, 0, 544, 544], 'its middle, as it is shown');
  assert.equal(paintedCopy({...wide, complete: false}), null);
  assert.match(source, /painted: paintedCopy\(cover\.img\)/);
  assert.match(source, /painted: paintedCopy\(img\)/);
  assert.match(source, /if \(leaving\) ghost\.style\.opacity = '0\.01';\s*document\.body\.append\(ghost\);/);
  assert.match(
    source,
    /leaving\.offsetParent === null\) \{\s*leftAt = performance\.now\(\);\s*ghost\.style\.opacity = '';/
  );
  assert.match(source, /const go = target => \{\s*ghost\.style\.opacity = '';/);
  // Which cover is the page before's is asked at the press, not once the new page may be there.
  assert.ok(source.indexOf('before = openedCover()') < source.indexOf("'ytmls-page-changed'"));
  // Found, it flies on that frame (a page that comes late has its flight too), and by its transform alone: the
  // browser moves that even while the page is busy.
  assert.match(source, /if \(target\) go\(target\);/);
  assert.doesNotMatch(part(source, 'const go = target', '.onfinish'), /borderRadius:/);
  // The pencil on the cover of one's own lists waits for it; the buttons under the cover do not.
  const at = (left, top) => ({getBoundingClientRect: () => ({left, top, width: 40, height: 40})});
  const [pencil, play] = [at(560, 340), at(450, 500)];
  const header = {querySelectorAll: () => [pencil, play]};
  const coverButtons = vm.runInNewContext(
    `const FLIGHT_HEADERS = ''; const FLIGHT_ITEMS = ''; ${part(source, 'function coverButtons(', '// find: the place')}; coverButtons`
  );
  const found = coverButtons({img: {closest: () => header}, rect: {left: 380, top: 128, width: 264, height: 264}});
  assert.equal(found.length, 1);
  assert.equal(found[0], pencil);
  assert.match(source, /const target = find\(\);\s*if \(target\) for \(const button of coverButtons\(target\)\) hide/);
});
