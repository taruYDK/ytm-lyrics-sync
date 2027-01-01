// ---------- 全画面：窓に溶けたジャケット ----------
// 全画面：ジャケットの形 (sync fullscreenArtwork). melt: the whole artwork at the left, as high as the window,
// its right edge melting into the background (player-looks.css). blur: melting the same way, out of focus
// before it is gone. square: by the title, as on the page.
// The view's own artwork is used: it only moves from the title's side to a layer behind the lyrics.
function fullscreenMelts(box) {
  // A song without lyrics: the artwork is what there is to see, whole, in the middle of the window.
  if (box.noLyrics) return false;
  // The smaller layouts of the view have no room beside the lyrics.
  return innerWidth >= 980 && innerHeight >= 560 && STATE.fullscreenArtwork !== 'square';
}
// glides: with the lyrics gone or there again, the artwork goes from the one place to the other.
function placeFullscreenCover(box, glides = false) {
  const melt = fullscreenMelts(box);
  if (Boolean(box.melt) === melt) {
    blurFullscreenMelt(box);
    return;
  }
  const cover = box.querySelector('.ytmls-full-cover');
  const head = box.querySelector('.ytmls-full-head');
  if (!cover || !head) return;
  if (typeof coverTilt === 'object' && coverTilt?.cover === cover) stopCoverTilt();
  const was = glides && !cover.hidden ? cover.getBoundingClientRect() : null;
  const left = was && !melt ? [box.melt, box.meltGlow] : null;
  cover.getAnimations?.().forEach(motion => motion.cancel());
  if (melt) {
    box.melt = fullscreenNowPart('div', 'ytmls-full-melt');
    box.melt.append(cover);
    // Over the moving background (placed after the first of these layers), under the shades.
    const above = box.querySelector(':scope > .ytmls-full-corner');
    box.meltGlow = fullscreenNowPart('div', 'ytmls-full-melt-glow', {'aria-hidden': 'true'});
    box.meltGlow.hidden = Boolean(cover.hidden);
    box.insertBefore(box.meltGlow, above);
    box.insertBefore(box.melt, above);
    // In the first picture of the view that is drawn, not a moment later.
    cover.decoding = 'sync';
    blurFullscreenMelt(box);
  } else {
    head.prepend(cover);
    if (!left) {
      box.melt.remove();
      box.meltGlow.remove();
    }
    box.melt = box.meltGlow = null;
    blurFullscreenMelt(box);
    cover.decoding = 'async';
  }
  setDataIfNew(box, 'melt', String(melt));
  if (was) {
    updateFullscreenNoLyrics(box);
    if (melt) {
      takeCoverChange(box.melt, cover, head);
      growFullscreenCover(box, true, was);
    } else unmeltFullscreenCover(box, cover, was, left);
    return;
  }
  // The form changed in the settings, open over the view, or a picture the page did not show.
  const appear = () => {
    if (!playerFeedbackEnabled()) return;
    const softs = box.melt?.querySelectorAll('.ytmls-full-melt-soft') || [];
    for (const el of [cover, box.meltGlow, ...softs])
      el?.animate?.([{opacity: 0}, {}], {duration: 320, easing: 'ease'});
  };
  if (box.isConnected) appear();
  else if (melt && !cover.complete) cover.addEventListener('load', appear, {once: true});
  updateFullscreenNoLyrics(box);
}
// The next song's cover is just coming over the last one's (ambient.js, slideCovers): on the way to the side
// of the window the last one fades away over it.
function takeCoverChange(layer, cover, head) {
  const last = [...head.querySelectorAll(':scope > .ytmls-cover-ghost')];
  cover.classList.remove('ytmls-cover-unseen');
  const old = last.pop();
  for (const el of last) el.remove();
  if (!old) return;
  const opacity = getComputedStyle(old).opacity;
  old.getAnimations({subtree: true}).forEach(motion => motion.cancel());
  Object.assign(old.style, {left: '0', top: '0', width: '100%', height: '100%', borderRadius: '0'});
  layer.append(old);
  const gone = () => old.remove();
  old.animate([{opacity}, {opacity: 0}], {duration: 360, easing: 'ease', fill: 'forwards'}).finished.then(gone, gone);
}
// From the side of the window to the middle: the artwork and, fading, the melted one under it go the same way,
// so its soft edge becomes the picture's own.
function unmeltFullscreenCover(box, cover, was, [layer, glow]) {
  const now = box.querySelector('.ytmls-full-now');
  const copy = fullscreenNowPart('img', 'ytmls-full-melt-copy', {alt: '', 'aria-hidden': 'true'});
  copy.src = cover.currentSrc || cover.src;
  layer.prepend(copy);
  // Not the glide setPracticeNoLyrics gave it: that is from its place by the title.
  cover.getAnimations?.().forEach(motion => motion.cancel());
  const at = cover.getBoundingClientRect();
  if (!at.width || !was.width) {
    layer.remove();
    glow.remove();
    return;
  }
  const size = was.width / at.width;
  const middle = side => was[side] - at[side] + (was.width - at.width) / 2;
  const timing = {duration: 640, easing: glassMorphEasing()}; // as the parts around it (setPracticeNoLyrics)
  const from = {translate: `${middle('left')}px ${middle('top')}px`, scale: `${size}`};
  cover.animate([from, {translate: '0px 0px', scale: '1'}], timing);
  cover.animate([{opacity: 0}, {opacity: 1}], {duration: 320, easing: 'ease'});
  // Where it ends: without what the parts around it still have to go.
  const ahead = [now, cover.parentElement].map(el => getComputedStyle(el).translate.split(' ').map(parseFloat));
  const left = at.left - was.left - ahead.reduce((sum, [x]) => sum + (x || 0), 0);
  const top = at.top - was.top - ahead.reduce((sum, [, y]) => sum + (y || 0), 0);
  layer.animate(
    [
      {transform: 'none', transformOrigin: '0 0'},
      {transform: `translate(${left}px,${top}px) scale(${1 / size})`, transformOrigin: '0 0'}
    ],
    {...timing, fill: 'forwards'}
  );
  for (const el of [layer, glow]) {
    const gone = () => el.remove();
    el.animate([{}, {opacity: 0}], {duration: 360, easing: 'ease', fill: 'forwards'}).finished.then(gone, gone);
  }
}
// Under the melted artwork lie its own colours, very soft, going on to the right of it as in a mirror
// (.ytmls-full-melt-glow): with only the darker background there, bright artwork looked cut off.
// ジャケットの形：ぼかして溶かす has a blurred picture over the sharp one too, seen only where that goes (its
// own mask). Both are drawn once for each cover, small: a CSS blur this large was made anew in every frame.
function blurFullscreenMelt(box) {
  const form = box.melt ? STATE.fullscreenArtwork : '';
  if ((box.meltForm || '') === form) return;
  box.meltForm = form;
  const cover = box.querySelector('.ytmls-full-cover');
  const draw = () => {
    if (!box.meltForm) return;
    showMeltPicture(box.meltGlow, 'ytmls-full-melt-colors', coverColors(cover));
    showMeltPicture(box.melt, 'ytmls-full-melt-soft', box.meltForm === 'blur' ? blurredCover(cover) : null);
  };
  if (!box.meltDraw) {
    // A cover that does not load: the last song's colours do not stay without it.
    for (const type of ['load', 'error']) cover.addEventListener(type, () => box.meltDraw());
  }
  box.meltDraw = draw;
  if (form && cover.complete) draw();
}
// The next song's comes over the last one's, as the sharp ones crossfade (ytmlsCrossfadeImage).
function showMeltPicture(layer, name, picture) {
  const old = [...layer.querySelectorAll(`.${name}`)];
  const clear = () => old.forEach(el => el.remove());
  if (picture) layer.append(picture);
  if (picture && old.length && playerFeedbackEnabled()) {
    picture.animate([{opacity: 0}, {}], {duration: 500, easing: 'ease'}).finished.then(clear, clear);
  } else clear();
}
// Twice as wide as the artwork: it, and its mirror to the right. Darker towards the lyrics, which are white.
const COLORS_PX = 128;
function coverColors(picture) {
  const {naturalWidth: width, naturalHeight: height} = picture;
  if (!width || !height) return null;
  const size = COLORS_PX;
  const sheet = fullscreenNowPart('canvas', '');
  sheet.width = size * 4;
  sheet.height = size * 3;
  const colors = fullscreenNowPart('canvas', 'ytmls-full-melt-colors');
  colors.width = size * 2;
  colors.height = size;
  const tile = sheet.getContext('2d');
  const out = colors.getContext('2d');
  if (!tile || !out) return null;
  const side = Math.min(width, height);
  const from = [(width - side) / 2, (height - side) / 2, side, side];
  // Mirrored on every side, so the blur does not thin out at the edges.
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 3; row++) {
      const [x, y] = [column % 2 ? 1 : -1, row % 2 ? 1 : -1];
      tile.setTransform(x, 0, 0, y, size * (column + (x < 0)), size * (row + (y < 0)));
      tile.drawImage(picture, ...from, 0, 0, size, size);
    }
  }
  out.filter = `blur(${size * 0.11}px) saturate(1.15)`;
  out.drawImage(sheet, -size, -size);
  out.filter = 'none';
  const shade = out.createLinearGradient(0, 0, size * 2, 0);
  for (const [at, dark] of [
    [0.2, 0],
    [0.33, 0.22],
    [0.46, 0.48],
    [0.6, 0.55]
  ]) {
    shade.addColorStop(at, `rgb(0 0 0 / ${dark})`);
  }
  out.fillStyle = shade;
  out.fillRect(0, 0, size * 2, size);
  return colors;
}
const BLURRED_COVER_PX = 256;
function blurredCover(picture) {
  const {naturalWidth: width, naturalHeight: height} = picture;
  if (!width || !height) return null;
  const size = BLURRED_COVER_PX;
  const sheet = fullscreenNowPart('canvas', '');
  sheet.width = size;
  sheet.height = size * 3;
  const soft = fullscreenNowPart('canvas', 'ytmls-full-melt-soft', {'aria-hidden': 'true'});
  soft.width = soft.height = size;
  const tile = sheet.getContext('2d');
  const out = soft.getContext('2d');
  if (!tile || !out) return null;
  // As object-fit: cover, with its mirror above and below: the blur would thin out at those edges.
  const side = Math.min(width, height);
  const from = [(width - side) / 2, (height - side) / 2, side, side];
  tile.drawImage(picture, ...from, 0, size, size, size);
  tile.scale(1, -1);
  tile.drawImage(picture, ...from, 0, -size, size, size);
  tile.drawImage(picture, ...from, 0, -size * 3, size, size);
  out.filter = `blur(${size * 0.017}px)`;
  out.drawImage(sheet, 0, -size);
  return soft;
}
// A song without lyrics: all is in the middle ('true'), over the video without a note. Beside the video in
// its frame (動画の形：左だけ) the note stands where the lyrics would be.
function updateFullscreenNoLyrics(box, noLyrics = box.noLyrics) {
  if (noLyrics === undefined) return;
  box.noLyrics = noLyrics;
  if (Boolean(box.melt) !== fullscreenMelts(box)) {
    // (Opening the view, it is there at once.)
    const known = box.dataset.noLyrics !== undefined;
    placeFullscreenCover(box, known && playerFeedbackEnabled() && !fullscreenOverVideo());
    return;
  }
  const side = fullscreenOverVideo() && document.documentElement.matches('.ytmls-am-video-side');
  const value = noLyrics && side ? 'beside' : String(noLyrics);
  setPracticeNoLyrics(box, value, box.querySelector('.ytmls-full-list'));
}
const fullscreenOverVideo = () => document.documentElement.matches('.ytmls-am-video-full.ytmls-am-page-open');
// Opening and closing: the lyrics and the controls of the one are gone before those of the other come (at
// once, every line was seen twice).
function meltFullscreen(box, opening) {
  // From or to as faint as each is by itself (the corners show only near the pointer).
  const fade = (el, timing) => el.animate([opening ? {opacity: 0} : {}, opening ? {} : {opacity: 0}], timing);
  const parts = opening
    ? {duration: 300, delay: 180, fill: 'backwards', easing: 'ease'}
    : {duration: 130, fill: 'forwards', easing: 'ease'};
  for (const el of box.querySelectorAll(
    ':scope > :is(.ytmls-full-list, .ytmls-full-now, .ytmls-full-corner, .ytmls-full-size, .ytmls-outro-next)'
  )) {
    fade(el, parts);
  }
  if (growFullscreenCover(box, opening)) {
    return fade(box, {
      ...(opening ? {duration: 170} : {delay: 285, duration: 130, fill: 'forwards'}),
      easing: 'ease'
    });
  }
  return fade(box, opening ? {duration: 360, easing: 'ease'} : {duration: 280, easing: 'ease', fill: 'forwards'});
}
// The artwork grows out of its place on the page, and goes back there. It lies exactly on the page's while the
// view fades in or out (out: only once it is there), so only one picture is seen. Its edge melts on the way.
// from: out of another place instead (the middle of the window, for a song without lyrics).
function growFullscreenCover(box, opening, from = null) {
  const cover = box.querySelector('.ytmls-full-cover');
  if (!cover || cover.hidden || fullscreenOverVideo()) return false;
  if (!opening) {
    settlePageCover();
    leaveCoverTilt();
  }
  from ||= practiceCoverSource()?.rect;
  const to = box.melt.getBoundingClientRect();
  if (!from || !to.width) return false;
  const scale = from.width / to.width;
  const small = {
    transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${scale})`,
    transformOrigin: '0 0',
    borderRadius: `${16 / scale}px`
  };
  const large = {transform: 'none', transformOrigin: '0 0', borderRadius: '0px'};
  const move = (first, last, timing) =>
    box.melt.animate(opening ? [first, last] : [last, first], {fill: opening ? 'backwards' : 'forwards', ...timing});
  move(
    small,
    large,
    opening
      ? {delay: 110, duration: 520, easing: 'cubic-bezier(.35,0,.15,1)'}
      : {delay: 20, duration: 275, easing: 'cubic-bezier(.4,0,.2,1)'}
  );
  const edge = opening
    ? {delay: 110, duration: 240, easing: 'ease-out'}
    : {delay: 125, duration: 165, easing: 'ease-in'};
  move({maskPosition: '0% 0'}, {maskPosition: '100% 0'}, edge);
  // Its colours beside it: there when it has nearly arrived, gone before it leaves.
  box.meltGlow.animate(
    opening ? [{opacity: 0}, {}] : [{}, {opacity: 0}],
    opening
      ? {delay: 330, duration: 420, fill: 'backwards', easing: 'ease'}
      : {duration: 150, fill: 'forwards', easing: 'ease'}
  );
  for (const soft of box.melt.querySelectorAll('.ytmls-full-melt-soft')) {
    const shown = [{opacity: 0}, {opacity: 1}];
    soft.animate(opening ? shown : shown.reverse(), {fill: opening ? 'backwards' : 'forwards', ...edge});
  }
  return true;
}
