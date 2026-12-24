// ---------- 全画面：窓に溶けたジャケット ----------
// The artwork as the Now Playing page has it in its form 溶かす (player-looks.js, player-looks.css): in the
// same place with the same soft edge. From that form the one lies exactly over the other, so on opening and
// closing only the tabs, the buttons and the lyrics change.
// The view's own artwork is used: it only moves from the title's side to a layer behind the lyrics.
// 全画面：ジャケットの形 (sync fullscreenArtwork): melt and square whatever the page's form is, auto as the
// page. By the form that was chosen, not by whether the page took it.
function fullscreenMelts() {
  // The smaller layouts of the view have no room beside the lyrics.
  if (innerWidth < 980 || innerHeight < 560) return false;
  if (STATE.fullscreenArtwork === 'melt') return true;
  return STATE.fullscreenArtwork !== 'square' && document.documentElement.dataset.ytmlsPlayerLook === 'blend';
}
function placeFullscreenCover(box) {
  const melt = fullscreenMelts();
  if (Boolean(box.melt) === melt) return;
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
  } else {
    head.prepend(cover);
    box.melt.remove();
    box.melt = null;
    cover.decoding = 'async';
  }
  setDataIfNew(box, 'melt', String(melt));
  // The form changed in the settings, open over the view, or a picture the page did not show.
  const appear = () => {
    if (playerFeedbackEnabled()) cover.animate?.([{opacity: 0}, {opacity: 1}], {duration: 320, easing: 'ease'});
  };
  if (box.isConnected) appear();
  else if (melt && !cover.complete) cover.addEventListener('load', appear, {once: true});
  updateFullscreenNoLyrics(box);
}
// A song without lyrics: beside the melted artwork the note stands where the lyrics would be. Otherwise
// ('true') all is in the middle, and over the video there is no note.
function updateFullscreenNoLyrics(box, noLyrics = box.noLyrics) {
  if (noLyrics === undefined) return;
  box.noLyrics = noLyrics;
  const video = document.documentElement.matches('.ytmls-am-video-full.ytmls-am-page-open');
  const value = noLyrics && box.melt && !video ? 'beside' : String(noLyrics);
  setPracticeNoLyrics(box, value, box.querySelector('.ytmls-full-list'));
}
// Opening and closing over the page's same picture: a fade in place, without a step. The lyrics and the
// controls of the one are gone before those of the other come (at once, every line was seen twice).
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
  return fade(box, opening ? {duration: 360, easing: 'ease'} : {duration: 280, easing: 'ease', fill: 'forwards'});
}
