import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function setup({look = 'blend', video = false, still = false, artwork, width = 1440, height = 810} = {}) {
  const root = {dataset: {ytmlsPlayerLook: look}, matches: () => video};
  const part = name => ({
    name,
    kids: [],
    animations: [],
    getAnimations: () => [],
    addEventListener() {},
    append(el) {
      this.kids.push(el);
      el.inside = this;
    },
    prepend(el) {
      this.append(el);
    },
    animate(frames, timing) {
      this.animations.push([frames, timing]);
      return {finished: Promise.resolve()};
    },
    remove() {
      this.removed = true;
    }
  });
  const [cover, head, list, now] = ['cover', 'head', 'list', 'now'].map(part);
  cover.complete = true;
  head.append(cover);
  const box = {
    ...part('box'),
    dataset: {},
    isConnected: false,
    layers: [],
    insertBefore(el) {
      this.layers.push(el);
    },
    querySelector: selector =>
      ({'.ytmls-full-cover': cover, '.ytmls-full-head': head, '.ytmls-full-list': list})[selector],
    querySelectorAll: () => [list, now]
  };
  const notes = [];
  const context = vm.createContext({
    innerWidth: width,
    innerHeight: height,
    STATE: {fullscreenArtwork: artwork},
    document: {documentElement: root},
    fullscreenNowPart: (_, name) => part(name),
    setDataIfNew: (el, key, value) => (el.dataset[key] = value),
    setPracticeNoLyrics: (_, value) => notes.push(value),
    playerFeedbackEnabled: () => !still
  });
  vm.runInContext(read('src/content/fullscreen-melt.js'), context);
  return {context, root, box, cover, head, list, now, notes};
}

test('溶かす: the fullscreen keeps the melted artwork, the other forms have it by the title', () => {
  for (const look of ['under', 'cards', undefined]) {
    const {context, box, cover, head} = setup({look: look ?? null});
    context.placeFullscreenCover(box);
    assert.equal(cover.inside, head, String(look));
    assert.ok(!box.melt);
  }
  const {context, root, box, cover, head} = setup();
  context.placeFullscreenCover(box);
  assert.equal(cover.inside.name, 'ytmls-full-melt');
  assert.equal(box.dataset.melt, 'true');
  assert.equal(cover.animations.length, 0, 'opening: the view fades as a whole');
  context.placeFullscreenCover(box);
  assert.equal(box.layers.length, 1, 'once');
  // The form changed in the settings, open over the view.
  box.isConnected = true;
  const layer = box.melt;
  root.dataset.ytmlsPlayerLook = 'cards';
  context.placeFullscreenCover(box);
  assert.equal(cover.inside, head);
  assert.ok(layer.removed && !box.melt);
  assert.equal(box.dataset.melt, 'false');
  assert.equal(cover.animations.length, 1);
});

test('溶かす: without lyrics the note stands in their place, but not over the video', () => {
  const {context, box, notes} = setup();
  context.updateFullscreenNoLyrics(box);
  assert.deepEqual(notes, [], 'nothing known of the song yet');
  context.placeFullscreenCover(box);
  context.updateFullscreenNoLyrics(box, true);
  context.updateFullscreenNoLyrics(box, false);
  assert.deepEqual(notes, ['beside', 'false']);
  for (const options of [{video: true}, {look: 'under'}]) {
    const other = setup(options);
    other.context.placeFullscreenCover(other.box);
    other.context.updateFullscreenNoLyrics(other.box, true);
    assert.deepEqual(other.notes, ['true']);
  }
});

test('溶かす: opening and closing is a fade in place, the lyrics of the page and the view one after the other', () => {
  for (const opening of [true, false]) {
    const {context, box, list, now} = setup();
    context.meltFullscreen(box, opening);
    const [[frames, timing]] = box.animations;
    assert.ok(!JSON.stringify(frames).includes('transform'), 'no step: the picture lies on the same one');
    for (const el of [list, now]) {
      const [[, part]] = el.animations;
      if (opening) assert.ok(part.delay >= timing.duration / 2);
      else assert.ok(part.duration <= timing.duration / 2);
    }
  }
});

test('溶かす: the picture in the page and in the fullscreen has the same edge', () => {
  const css = read('extension/styles/player-looks.css');
  const masks = [
    ...css.matchAll(
      /mask-image: linear-gradient\(90deg, #000 ([\d.]+)(%|vw), [^,]*? ([\d.]+)\2, transparent ([\d.]+)\2\)/g
    )
  ];
  assert.equal(masks.length, 4, 'the page, the view, over the whole window, and the copies');
  for (const [, from, unit, middle, to] of masks) {
    // The picture is 60% of the window.
    const share = unit === '%' ? 0.6 : 1;
    // Over the whole window the mask is twice as wide, the edge in its right half.
    const half = from === '73';
    assert.deepEqual(
      [from, middle, to].map(at => Number(((half ? (at - 50) * 2 : at) * share).toFixed(1))),
      [27.6, 47.4, 56.4]
    );
  }
  assert.match(
    css,
    /\.ytmls-full-melt \{[^}]*width: calc\(var\(--melt-side\) \+ \(100vw - var\(--melt-side\)\) \* 0\.6\);/
  );
  assert.match(read('src/apple-shell/player-looks.js'), /wide \* 0\.6/);
});

test('溶かす: the next song’s artwork changes in place, no copy flies over the title and the controls', () => {
  const code = read('src/content/outro-next.js');
  const start = code.slice(code.indexOf('function startOutroCoverFlight'));
  const stop = start.indexOf(
    "if (view ? view.melt : document.documentElement?.dataset?.ytmlsLook === 'blend') return;"
  );
  assert.ok(stop > 0 && stop < start.indexOf('createOutroGhost('));
});

test('ジャケットの形: melted or square whatever the page’s form is, changed while the view is open too', () => {
  const melts = options => {
    const {context, box} = setup(options);
    context.placeFullscreenCover(box);
    return Boolean(box.melt);
  };
  for (const look of ['now', 'under', 'cards', 'blend', '']) {
    assert.equal(melts({look, artwork: 'melt'}), true, look);
    assert.equal(melts({look, artwork: 'square'}), false, look);
    assert.equal(melts({look, artwork: 'auto'}), look === 'blend', look);
  }
  assert.equal(melts({artwork: 'melt', width: 900}), false, 'no room');
  const {context, box, cover, head} = setup({look: 'now', artwork: 'square'});
  context.placeFullscreenCover(box);
  assert.equal(cover.inside, head);
  context.STATE.fullscreenArtwork = 'melt';
  context.placeFullscreenCover(box);
  assert.equal(cover.inside.name, 'ytmls-full-melt');
  assert.match(
    read('extension/shared/settings-schema.js'),
    /fullscreenArtwork: choice\(\['auto', 'melt', 'square'\], 'melt'\)/
  );
  assert.match(read('src/content/state.js'), /'fullscreenArtwork'/);
  const options = read('extension/popup/popup.html').split('<select id="fullscreenArtwork" data-segmented>')[1];
  assert.deepEqual(
    [...options.split('</select>')[0].matchAll(/value="(\w+)"/g)].map(([, value]) => value),
    ['auto', 'melt', 'square']
  );
});

test('settings: all that is for the fullscreen lyrics stands under one heading, and each group holds one kind', () => {
  const html = read('extension/popup/popup.html');
  const titles = [...html.matchAll(/<h2 class="section-title">([^<]+)</g)].map(([, title]) => title);
  const from = titles.indexOf('背景');
  assert.deepEqual(titles.slice(from, from + 7), ['背景', 'Mac 版の画面', '再生画面', '動画', '全画面', '動き', '音']);
  const part = html.split('<h2 class="section-title">全画面</h2>')[1].split('<h2')[0];
  const ids = [...part.matchAll(/class="label" for="(\w+)"/g)].map(([, id]) => id);
  assert.deepEqual(ids, [
    'fullscreenVideoLook',
    'fullscreenArtwork',
    'fullscreenProgressLineToggle',
    'fullscreenIdleCenterToggle'
  ]);
  // Found by 全画面 in the search too, though their names no longer say it.
  assert.equal([...part.matchAll(/data-search="全画面 /g)].length, 4);
});

test('settings search: a heading with nothing left under it is hidden', () => {
  const search = read('extension/popup/settings-search.js');
  assert.match(search, /if \(note\.previousElementSibling\?\.hidden\) hide\(note\);/);
  assert.match(search, /if \(!groups\.length \|\| groups\.some\(el => !el\.hidden\)\) continue;\s*hide\(heading\);/);
});

test('溶かす on the page and in the fullscreen: there the artwork covers the whole window', () => {
  const wide = options => {
    const {context, box} = setup(options);
    context.placeFullscreenCover(box);
    return box.dataset.meltWide;
  };
  assert.equal(wide({look: 'blend', artwork: 'melt'}), 'true');
  assert.equal(wide({look: 'under', artwork: 'melt'}), 'false', 'the page has a square: different as it is');
  assert.equal(wide({look: 'blend', artwork: 'auto'}), 'false', '再生画面に合わせる: the same as the page');
  assert.equal(wide({look: 'blend', artwork: 'melt', width: 900}), 'false', 'no room');
  // It grows out of the page's picture, and goes back to it.
  for (const opening of [true, false]) {
    const {context, box} = setup({artwork: 'melt', width: 1900, height: 990});
    context.placeFullscreenCover(box);
    context.meltFullscreen(box, opening);
    const [[frames, timing]] = box.melt.animations;
    // One picture at a time: the view has faded in before it is far, and fades out only when it is nearly back.
    const [[, fade]] = box.animations;
    if (opening) assert.ok(timing.delay >= fade.duration / 2);
    else assert.ok(fade.delay >= timing.duration * 0.7);
    assert.equal(frames[opening ? 0 : 1].transform, 'translateX(-380px) scale(0.6)');
    assert.equal(frames[opening ? 1 : 0].transform, 'none');
  }
  // The lyrics lie on it: they have the shade they have over the video.
  assert.match(
    read('extension/styles/apple-shell.css'),
    /#ytmls-fullscreen\[data-melt-wide='true'\] > \.ytmls-full-shade-lyrics,[^{]*\{\s*display: block;/
  );
});
