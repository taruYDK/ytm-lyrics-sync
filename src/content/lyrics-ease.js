// ---------- ふりがな・和訳 come and go softly ----------
// The lines on screen glide from where they were to where the change puts them, and what is new in them
// fades in; what is taken away fades out first. Only what is on the screen is moved, by its translate.
const LINE_PARTS = 'rt, .ytmls-extra';
const LINE_EASE_MS = 380;
const LINE_FADE_MS = 150;

// The list seen now: the fullscreen view's, or the panel's behind it.
function shownLyricsList() {
  const full = typeof practiceFullscreen !== 'undefined' && practiceFullscreen;
  return full && !full.inert ? full.querySelector('.ytmls-full-list') : listEl;
}
function lyricsEaseAllowed(list) {
  return Boolean(
    list?.isConnected &&
    list === shownLyricsList() &&
    list.clientHeight &&
    !document.hidden &&
    typeof playerFeedbackEnabled === 'function' &&
    playerFeedbackEnabled()
  );
}
function linesOnScreen(list) {
  const box = list.getBoundingClientRect();
  const seen = [];
  for (const row of list.children) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom < box.top - 80) continue;
    if (rect.top > box.bottom + 80) break;
    seen.push([row, rect.top]);
  }
  return seen;
}

// change: puts the new words in, at once. place: brings the list back to its line (the panel's is told by
// scheduleTrackingRealignment, before the next picture is drawn).
function easeLyricsChange(list, change, place = scheduleTrackingRealignment) {
  if (!lyricsEaseAllowed(list)) {
    change();
    place();
    return;
  }
  const before = linesOnScreen(list).map(([row, top]) => {
    const had = new Set(Array.from(row.querySelectorAll(LINE_PARTS), part => part.textContent));
    return {row, top, had};
  });
  change();
  place();
  requestAnimationFrame(() => {
    if (!list.isConnected) return;
    cancelLyricsWave(list);
    const moves = before.map(({row, top}) => top - row.getBoundingClientRect().top);
    const wave = [];
    before.forEach(({row, had}, i) => {
      if (!row.isConnected) return;
      const timing = {duration: LINE_EASE_MS, easing: 'cubic-bezier(.25, .8, .3, 1)', fill: 'backwards'};
      if (Math.abs(moves[i]) >= 0.5) {
        // Kept as a wave is: scrolling by hand, or the next line, takes over from it (tracking.js).
        const animation = row.animate([{translate: `0 ${moves[i]}px`}, {translate: '0 0'}], timing);
        const move = {line: row, animation, anchor: row.classList.contains('ytmls-active')};
        animation.onfinish = () => {
          if (list.ytmlsWave) list.ytmlsWave = list.ytmlsWave.filter(other => other !== move);
        };
        wave.push(move);
      }
      for (const part of row.querySelectorAll(LINE_PARTS)) {
        if (!had.has(part.textContent)) part.animate([{opacity: 0}, {}], {...timing, delay: 70});
      }
    });
    list.ytmlsWave = wave.length ? wave : null;
  });
}

// Faded out and still in their rows. The fullscreen view copies the panel's rows a little later: switched off
// and on again before that, its rows read the same as the panel's, and their readings stayed unseen.
const fadedParts = new WeakSet();
const hasFadedParts = row => Array.from(row.querySelectorAll(LINE_PARTS)).some(part => fadedParts.has(part));

// Fades out what is about to be taken away. false: no longer wanted meanwhile (it is shown again).
async function fadeLineParts(selector, wanted, leaves = () => true) {
  const list = shownLyricsList();
  if (!lyricsEaseAllowed(list)) return true;
  const leaving = [];
  for (const [row] of linesOnScreen(list)) {
    for (const part of row.querySelectorAll(selector)) if (leaves(part) && !fadedParts.has(part)) leaving.push(part);
  }
  if (!leaving.length) return true;
  const fades = leaving.map(part => part.animate([{}, {opacity: 0}], {duration: LINE_FADE_MS, fill: 'forwards'}));
  for (const part of leaving) fadedParts.add(part);
  await new Promise(resolve => setTimeout(resolve, LINE_FADE_MS));
  if (wanted()) return true;
  for (const fade of fades) fade.cancel();
  for (const part of leaving) fadedParts.delete(part);
  return false;
}
