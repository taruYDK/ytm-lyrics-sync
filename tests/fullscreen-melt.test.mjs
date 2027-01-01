import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function setup({
  video = false,
  side = false,
  still = false,
  artwork = 'melt',
  page = {left: 60, top: 70, width: 400},
  width = 1440,
  height = 810
} = {}) {
  const root = {dataset: {}, matches: selector => (selector === '.ytmls-am-video-side' ? side : video)};
  const part = name => ({
    name,
    kids: [],
    animations: [],
    getAnimations: () => [],
    getBoundingClientRect: () => ({left: 0, top: 0, width: 800}),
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
      if (this.inside) this.inside.kids = this.inside.kids.filter(el => el !== this);
    },
    querySelectorAll(selector) {
      return this.kids.filter(el => `.${el.name}` === selector);
    },
    getContext: () => ({
      drawImage: (...args) => drawn.push(args),
      createLinearGradient: () => ({addColorStop() {}}),
      scale() {},
      setTransform() {},
      fillRect() {}
    })
  });
  const drawn = [];
  const [cover, head, list, now] = ['cover', 'head', 'list', 'now'].map(part);
  cover.complete = true;
  cover.naturalWidth = cover.naturalHeight = 544;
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
    settlePageCover() {},
    leaveCoverTilt() {},
    practiceCoverSource: () => page && {rect: page},
    playerFeedbackEnabled: () => !still
  });
  vm.runInContext(read('src/content/fullscreen-melt.js'), context);
  return {context, root, box, cover, head, list, now, notes, drawn};
}

test('溶かす: the artwork melts at the side of the window; ジャケット has it by the title', () => {
  const square = setup({artwork: 'square'});
  square.context.placeFullscreenCover(square.box);
  assert.equal(square.cover.inside, square.head);
  assert.ok(!square.box.melt);
  const {context, box, cover, head} = setup();
  context.placeFullscreenCover(box);
  assert.equal(cover.inside.name, 'ytmls-full-melt');
  assert.equal(box.dataset.melt, 'true');
  assert.equal(cover.animations.length, 0, 'opening: the view fades as a whole');
  context.placeFullscreenCover(box);
  assert.equal(box.layers.length, 2, 'once: the artwork and its colours');
  // Changed in the settings, open over the view.
  box.isConnected = true;
  const layer = box.melt;
  context.STATE.fullscreenArtwork = 'square';
  context.placeFullscreenCover(box);
  assert.equal(cover.inside, head);
  assert.ok(layer.removed && !box.melt);
  assert.equal(box.dataset.melt, 'false');
  assert.equal(cover.animations.length, 1);
});

test('a song without lyrics: the whole artwork in the middle, melted again with the next lyrics', () => {
  const {context, box, cover, head, notes} = setup();
  context.updateFullscreenNoLyrics(box);
  assert.deepEqual(notes, [], 'nothing known of the song yet');
  context.placeFullscreenCover(box);
  assert.ok(box.melt);
  context.updateFullscreenNoLyrics(box, true);
  assert.ok(!box.melt);
  assert.equal(cover.inside, head);
  context.placeFullscreenCover(box);
  assert.ok(!box.melt, 'it stays so');
  context.updateFullscreenNoLyrics(box, false);
  assert.equal(cover.inside, box.melt);
  assert.deepEqual(notes, ['true', 'false']);
  // The video in its frame (動画の形：左だけ) leaves the place beside it free too.
  const framed = setup({video: true, side: true, artwork: 'square'});
  framed.context.updateFullscreenNoLyrics(framed.box, true);
  assert.deepEqual(framed.notes, ['beside']);
  for (const options of [{video: true}, {artwork: 'square'}]) {
    const other = setup(options);
    other.context.placeFullscreenCover(other.box);
    other.context.updateFullscreenNoLyrics(other.box, true);
    assert.deepEqual(other.notes, ['true']);
  }
});

test('溶かす: the artwork grows out of the page’s and goes back to it, one picture at a time', () => {
  for (const opening of [true, false]) {
    const {context, box, list, now} = setup();
    context.placeFullscreenCover(box);
    context.meltFullscreen(box, opening);
    const [[frames, timing]] = box.melt.animations;
    const [[, fade]] = box.animations;
    // Exactly on the page's while the view is seen through, never stretched (one scale for both sides).
    assert.equal(frames[opening ? 0 : 1].transform, 'translate(60px,70px) scale(0.5)');
    assert.equal(frames[opening ? 1 : 0].transform, 'none');
    if (opening) assert.ok(timing.delay >= fade.duration / 2);
    else assert.ok(fade.delay >= timing.duration * 0.7);
    for (const el of [list, now]) {
      const [[, part]] = el.animations;
      if (opening) assert.ok(part.delay >= fade.duration / 2);
      else assert.ok(part.duration <= fade.delay);
    }
  }
  // Over the video, or with no artwork on the page: the view only fades.
  for (const options of [{video: true}, {page: null}]) {
    const {context, box} = setup(options);
    context.placeFullscreenCover(box);
    context.meltFullscreen(box, true);
    assert.equal(box.melt.animations.length, 0);
    assert.equal(box.animations.length, 1);
  }
});

test('溶かす: the whole artwork in its own proportions, neither cut off nor larger than the window', () => {
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  const melt = css.match(/\.ytmls-full-melt \{([^}]*)\}/)[1];
  assert.match(
    css,
    /:is\(\.ytmls-full-melt, \.ytmls-full-melt-glow, \.ytmls-full-cover-copy\.is-melted\) \{ --melt-size: min\(100vh, 60vw\);/
  );
  // Clear up to near the lyrics, gone where they start, in windows of any shape.
  assert.match(css, /--melt-to: min\(48vw, var\(--melt-size\) - 3\.5vw\);/);
  assert.match(css, /--melt-end: 3\.5vw; --melt-width: 17vw;/);
  const edge = css.match(/--melt-edge: linear-gradient\((.*?)\); mask-image/)[1];
  const stops = [
    ...edge.matchAll(
      /(#000|transparent|rgb\(0 0 0 \/ ([\d.]+)\)) calc\(50% \+ var\(--melt-to\) \+ var\(--melt-end\) - var\(--melt-width\) \* ([\d.]+)\)/g
    )
  ].map(([, color, alpha, back]) => [color === '#000' ? 1 : Number(alpha || 0), Number(back)]);
  assert.deepEqual([stops[0], stops.at(-1)], [[1, 1], [0, 0]]); // prettier-ignore
  // Smooth: never a corner between two steps that shows as an upright line.
  const slopes = stops.slice(1).map(([alpha], i) => stops[i][0] - alpha);
  assert.ok(slopes.every(slope => slope > 0));
  assert.ok(slopes.slice(1).every((slope, i) => Math.abs(slope - slopes[i]) < 0.04));
  assert.match(melt, / width: var\(--melt-size\); height: var\(--melt-size\);/);
  assert.match(melt, /top: calc\(50vh - var\(--melt-size\) \/ 2\);/);
  // The copy that fades out as the video comes lies on it: the same soft edges, given once for both.
  const masks = [...css.matchAll(/([^{}]*)\{[^{}]*mask-image: var\(--melt-edge\)/g)];
  assert.equal(masks.length, 2);
  for (const [, selector] of masks)
    assert.match(selector, /:is\(\.ytmls-full-melt, \.ytmls-full-cover-copy\.is-melted\)/);
});

test('溶かす: the next song’s artwork changes in place, no copy flies over the title and the controls', () => {
  const code = read('src/content/outro-next.js');
  const start = code.slice(code.indexOf('function startOutroCoverFlight'));
  const stop = start.indexOf('if (view?.melt) return;');
  assert.ok(stop > 0 && stop < start.indexOf('createOutroGhost('));
});

test('ジャケットの形: melted or square, changed while the view is open too', () => {
  const melts = options => {
    const {context, box} = setup(options);
    context.placeFullscreenCover(box);
    return Boolean(box.melt);
  };
  assert.equal(melts(), true);
  assert.equal(melts({artwork: 'square'}), false);
  assert.equal(melts({width: 900}), false, 'no room');
  const {context, box, cover, head} = setup({artwork: 'square'});
  context.placeFullscreenCover(box);
  assert.equal(cover.inside, head);
  context.STATE.fullscreenArtwork = 'melt';
  context.placeFullscreenCover(box);
  assert.equal(cover.inside.name, 'ytmls-full-melt');
  assert.match(read('src/content/state.js'), /'fullscreenArtwork'/);
  const options = read('extension/popup/popup.html').split('<select id="fullscreenArtwork" data-segmented>')[1];
  assert.deepEqual(
    [...options.split('</select>')[0].matchAll(/value="(\w+)"/g)].map(([, value]) => value),
    ['melt', 'blur', 'square']
  );
});

test('ぼかして溶かす: a blurred picture over the edge, drawn once for each cover, gone with the form', () => {
  const {context, box, cover, drawn} = setup({artwork: 'blur'});
  const events = {};
  cover.addEventListener = (type, run) => (events[type] = run);
  const load = () => events.load();
  const softs = () => box.melt.querySelectorAll('.ytmls-full-melt-soft');
  context.placeFullscreenCover(box);
  assert.equal(softs().length, 1);
  const once = drawn.length;
  for (let i = 0; i < 5; i++) context.placeFullscreenCover(box);
  assert.equal(drawn.length, once, 'not again and again');
  // It comes in as the edge melts on the way from the page.
  context.meltFullscreen(box, true);
  assert.deepEqual(JSON.parse(JSON.stringify(softs()[0].animations[0][0])), [{opacity: 0}, {opacity: 1}]);
  // Chosen while the view is open: it comes with the artwork, not before it.
  const other = setup({artwork: 'square'});
  other.context.placeFullscreenCover(other.box);
  other.box.isConnected = true;
  other.context.STATE.fullscreenArtwork = 'blur';
  other.context.placeFullscreenCover(other.box);
  assert.equal(other.box.melt.querySelectorAll('.ytmls-full-melt-soft')[0].animations.length, 1);
  // Over the last song's cover too, which fades out over the new one: its sharp edge was seen for a moment.
  const layer = (file, name) =>
    Number(read(`extension/styles/${file}`).match(new RegExp(`\\n\\.${name} \\{[^}]*z-index: (\\d+)`))[1]);
  assert.ok(layer('player-looks.css', 'ytmls-full-melt-soft') > layer('apple-shell.css', 'ytmls-cover-ghost'));
  // The next song's cover: the new one over the old one.
  load();
  assert.equal(softs().length, 2);
  assert.equal(drawn.length, once * 2);
  // One that does not load: the last song's edge goes with it.
  cover.naturalWidth = 0;
  events.error();
  assert.equal(softs().length, 0);
  cover.naturalWidth = 544;
  // The other forms have none, also when a cover loads later (only the colours under it).
  context.STATE.fullscreenArtwork = 'melt';
  context.placeFullscreenCover(box);
  load();
  assert.equal(softs().length, 0);
  const settings = vm.runInNewContext(`${read('extension/shared/settings-schema.js')};globalThis.YTMLSSettings`);
  assert.equal(settings.valid('fullscreenArtwork', 'blur'), true);
  // The artwork is to be seen too: at 1912×994 about 75% of it is neither blurred nor faded.
  const css = read('extension/styles/player-looks.css');
  const vw = pattern => Number(css.match(pattern)[1]);
  const start = 48 - vw(/var\(--melt-to\) - ([\d.]+)vw - var\(--soft-width\) \* 1\)/) - vw(/--soft-width: ([\d.]+)vw/);
  assert.ok(start / ((994 / 1912) * 100) > 0.74);
});

test('溶かす: its own colours go on under it to the lyrics, so its edge does not look cut off', () => {
  for (const artwork of ['melt', 'blur']) {
    const {context, box, cover} = setup({artwork});
    const events = {};
    cover.addEventListener = (type, run) => (events[type] = run);
    context.placeFullscreenCover(box);
    const colors = () => box.meltGlow.querySelectorAll('.ytmls-full-melt-colors');
    assert.deepEqual([...box.layers].map(({name}) => name), ['ytmls-full-melt-glow', 'ytmls-full-melt']); // prettier-ignore
    assert.equal(colors().length, 1);
    // The next song's comes over the last one's; without a picture there are none.
    events.load();
    assert.deepEqual(JSON.parse(JSON.stringify(colors()[1].animations[0][0])), [{opacity: 0}, {}]);
    // Out of sight while the artwork flies to and from the page.
    context.meltFullscreen(box, false);
    assert.equal(box.meltGlow.animations[0][1].fill, 'forwards');
    cover.naturalWidth = 0;
    events.error();
    assert.equal(colors().length, 0);
    const glow = box.meltGlow;
    context.STATE.fullscreenArtwork = 'square';
    context.placeFullscreenCover(box);
    assert.ok(glow.removed && !box.meltGlow);
    events.load();
  }
});

test('forms no longer there: a saved one is read as the usual one, and a backup that holds it can be restored', () => {
  const settings = vm.runInNewContext(`${read('extension/shared/settings-schema.js')};globalThis.YTMLSSettings`);
  for (const [name, gone, usual] of [
    ['playerLook', 'blend', 'under'],
    ['fullscreenArtwork', 'auto', 'melt']
  ]) {
    assert.equal(settings.spec(name).read(gone), usual);
    assert.equal(settings.valid(name, gone), true);
    assert.equal(settings.valid(name, 'other'), false);
  }
  assert.equal(settings.valid('videoStyle', 'both'), true);
  assert.ok(!settings.backupKeys.includes('videoStyle'));
});

test('switches taken away (they follow アニメーション or are always on): an old backup with them can be restored, the page reads them no more', () => {
  const page =
    read('extension/page/content.js') + read('extension/page/apple-shell.js') + read('extension/shared/switch-lens.js');
  const c = vm.createContext({});
  vm.runInContext(
    read('extension/shared/settings-schema.js') +
      read('extension/shared/backup-validation.js') +
      ';globalThis.S = YTMLSSettings;',
    c
  );
  for (const name of ['paneResizeMotion', 'fullscreenProgressLine', 'fullscreenIdleCenter', 'outroCoverFlight']) {
    assert.equal(c.S.valid(name, false), true, name);
    assert.ok(!c.S.backupKeys.includes(name), name);
    assert.ok(!page.includes(`STATE.${name}`), name);
  }
  for (const name of ['appleAlbumButtons', 'ytmlsSwitchLens']) {
    assert.ok(c.S.OLD_DEVICE.includes(name) && !(name in c.S.DEVICE), name);
    assert.doesNotMatch(page, new RegExp(`[^_]${name}`), name);
  }
  assert.match(read('extension/shared/backup-validation.js'), /YTMLSSettings\.OLD_DEVICE\.includes\(key\)/);
});

test('settings: the page and the fullscreen each have their heading; sound and video are a category of their own', () => {
  const html = read('extension/popup/popup.html');
  const titles = [...html.matchAll(/<h2 class="section-title">([^<]+)</g)].map(([, title]) => title);
  const from = titles.indexOf('背景');
  assert.deepEqual(titles.slice(from, from + 6), ['背景', '画面と動き', '再生画面', '全画面', '音', '動画']);
  const under = title => html.split(`<h2 class="section-title">${title}</h2>`)[1].split('<h2')[0];
  const idsIn = text => [...text.matchAll(/class="label" for="(\w+)"/g)].map(([, id]) => id);
  assert.deepEqual(idsIn(under('再生画面')).slice(0, 2), ['playerLook', 'quietPageToggle']);
  const part = under('全画面');
  assert.deepEqual(idsIn(part), ['fullscreenVideoLook', 'fullscreenArtwork', 'fullscreenVideoPlace']);
  const media = html.split('id="settings-media"')[1].split('</section>')[0];
  assert.deepEqual(idsIn(media), ['pauseFadeMs', 'levelSongsToggle', 'showAvToggleToggle', 'videoBestQualityToggle']);
  assert.match(html, /<a href="#settings-media">/);
  assert.equal([...part.matchAll(/for="fullscreen\w+">全画面の/g)].length, 3);
  assert.equal([...part.matchAll(/data-search="全画面 /g)].length, 3);
});

test('settings search: a heading with nothing left under it is hidden', () => {
  const search = read('extension/popup/settings-search.js');
  assert.match(search, /if \(note\.previousElementSibling\?\.hidden\) hide\(note\);/);
  assert.match(search, /if \(!groups\.length \|\| groups\.some\(el => !el\.hidden\)\) continue;\s*hide\(heading\);/);
});
