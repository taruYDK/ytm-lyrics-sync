// ---------- 全画面：窓に溶けたジャケット ----------
// 全画面：ジャケットの形 (sync fullscreenArtwork). melt: the whole artwork at the left, as high as the window,
// its right edge melting into the background (player-looks.css). blur: melting the same way, out of focus
// before it is gone. square: by the title, as on the page.
// The view's own artwork is used: it only moves from the title's side to a layer behind the lyrics.
function fullscreenMelts() {
  // The smaller layouts of the view have no room beside the lyrics.
  return innerWidth >= 980 && innerHeight >= 560 && STATE.fullscreenArtwork !== 'square';
}
function placeFullscreenCover(box) {
  const melt = fullscreenMelts();
  if (Boolean(box.melt) === melt) {
    blurFullscreenMelt(box);
    return;
  }
  const cover = box.querySelector('.ytmls-full-cover');
  const head = box.querySelector('.ytmls-full-head');
  if (!cover || !head) return;
  cover.getAnimations?.().forEach(motion => motion.cancel());
  if (melt) {
    box.melt = fullscreenNowPart('div', 'ytmls-full-melt');
    box.melt.append(cover);
    // Over the moving background (placed after the first of these layers), under the shades.
    box.insertBefore(box.melt, box.querySelector(':scope > .ytmls-full-corner'));
    // In the first picture of the view that is drawn, not a moment later.
    cover.decoding = 'sync';
    blurFullscreenMelt(box);
  } else {
    head.prepend(cover);
    box.melt.remove();
    box.melt = null;
    box.meltBlur = false;
    cover.decoding = 'async';
  }
  setDataIfNew(box, 'melt', String(melt));
  // The form changed in the settings, open over the view, or a picture the page did not show.
  const appear = () => {
    if (!playerFeedbackEnabled()) return;
    for (const el of [cover, ...(box.melt?.querySelectorAll('.ytmls-full-melt-soft') || [])])
      el.animate?.([{opacity: 0}, {opacity: 1}], {duration: 320, easing: 'ease'});
  };
  if (box.isConnected) appear();
  else if (melt && !cover.complete) cover.addEventListener('load', appear, {once: true});
  updateFullscreenNoLyrics(box);
}
// ジャケットの形：ぼかして溶かす. The blurred picture lies over the sharp one, seen only where that goes (its own
// mask). It is drawn once for each cover, small: a CSS blur this large was made anew in every frame.
function blurFullscreenMelt(box) {
  const blur = Boolean(box.melt) && STATE.fullscreenArtwork === 'blur';
  if (Boolean(box.meltBlur) === blur) return;
  box.meltBlur = blur;
  if (!blur) {
    for (const soft of box.melt?.querySelectorAll('.ytmls-full-melt-soft') || []) soft.remove();
    return;
  }
  const cover = box.querySelector('.ytmls-full-cover');
  const draw = () => {
    if (!box.meltBlur) return;
    const old = [...box.melt.querySelectorAll('.ytmls-full-melt-soft')];
    const soft = blurredCover(cover);
    if (soft) {
      box.melt.append(soft);
      // The next song's comes over the last one's, as the sharp ones crossfade (ytmlsCrossfadeImage).
      if (old.length && playerFeedbackEnabled()) {
        const gone = () => old.forEach(el => el.remove());
        soft.animate([{opacity: 0}, {opacity: 1}], {duration: 500, easing: 'ease'}).finished.then(gone, gone);
        return;
      }
    }
    old.forEach(el => el.remove());
  };
  if (!box.meltDraw) {
    // A cover that does not load: the last song's blurred edge does not stay without it.
    for (const type of ['load', 'error']) cover.addEventListener(type, () => box.meltDraw());
  }
  box.meltDraw = draw;
  if (cover.complete) draw();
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
// A song without lyrics: beside the melted artwork the note stands where the lyrics would be. Otherwise
// ('true') all is in the middle, and over the video there is no note.
function updateFullscreenNoLyrics(box, noLyrics = box.noLyrics) {
  if (noLyrics === undefined) return;
  box.noLyrics = noLyrics;
  const root = document.documentElement;
  const video = root.matches('.ytmls-am-video-full.ytmls-am-page-open');
  const side = video ? root.matches('.ytmls-am-video-side') : box.melt;
  const value = noLyrics && side ? 'beside' : String(noLyrics);
  setPracticeNoLyrics(box, value, box.querySelector('.ytmls-full-list'));
}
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
      ...(opening ? {duration: 170} : {delay: 230, duration: 170, fill: 'forwards'}),
      easing: 'ease'
    });
  }
  return fade(box, opening ? {duration: 360, easing: 'ease'} : {duration: 280, easing: 'ease', fill: 'forwards'});
}
// The artwork grows out of its place on the page, and goes back there. It lies exactly on the page's while the
// view fades in or out, so only one picture is seen. Its edge melts on the way.
function growFullscreenCover(box, opening) {
  const cover = box.querySelector('.ytmls-full-cover');
  if (!cover || cover.hidden || document.documentElement.matches('.ytmls-am-video-full.ytmls-am-page-open'))
    return false;
  if (!opening) settlePageCover();
  const from = practiceCoverSource()?.rect;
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
      : {delay: 30, duration: 300, easing: 'cubic-bezier(.4,0,.2,1)'}
  );
  const edge = opening
    ? {delay: 110, duration: 240, easing: 'ease-out'}
    : {delay: 150, duration: 180, easing: 'ease-in'};
  move({maskPosition: '0% 0'}, {maskPosition: '100% 0'}, edge);
  for (const soft of box.melt.querySelectorAll('.ytmls-full-melt-soft')) {
    const shown = [{opacity: 0}, {opacity: 1}];
    soft.animate(opening ? shown : shown.reverse(), {fill: opening ? 'backwards' : 'forwards', ...edge});
  }
  return true;
}
