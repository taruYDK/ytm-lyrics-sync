// ---------- The lyrics tool pane grows and shrinks on a spring ----------
// When the pane's content changes (歌詞を検索 → 歌詞を編集, a message appearing, the candidates
// coming in), its height moved at once and the lyrics below jumped (and, with the tracking
// realigning, went too far and came back). Like a Mac sheet, the height now moves from the old size
// to the new one on a small spring, and the lyrics follow. Not with
// animations off or reduced motion. Only while the pane is shown: opening
// and closing are glass-morph.js's.
// The same spring as the glass surfaces (glass-morph.js): one curve to tune.
const PANE_RESIZE_MS = GLASS_MORPH_OPEN_MS;
function paneResizeAllowed() {
  if (!STATE.enabled) return false;
  if (document.documentElement.classList.contains('ytmls-extra-motion-disabled')) return false;
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  } catch (_) {}
  return true;
}
function watchPaneResize(pane) {
  if (
    !pane ||
    pane.dataset.resizeWatched ||
    typeof pane.animate !== 'function' ||
    typeof MutationObserver !== 'function' ||
    typeof ResizeObserver !== 'function'
  ) {
    return;
  }
  pane.dataset.resizeWatched = 'true';
  // The height it was last seen at, settled (0 while hidden: opening is not a resize).
  let last = pane.hidden ? 0 : pane.offsetHeight;
  let running = null;
  new ResizeObserver(() => {
    if (!running) last = pane.hidden ? 0 : pane.offsetHeight;
  }).observe(pane);
  new MutationObserver(() => {
    if (pane.hidden) {
      running?.cancel();
      last = 0;
      return;
    }
    // Opening or closing (glass-morph.js moves it then, with a fixed height while it closes): not
    // resized on top of that; the height it settles at is taken as the start for the next change.
    if (pane.dataset.morphing) {
      running?.cancel();
      last = pane.dataset.morphing === 'closing' ? 0 : pane.offsetHeight;
      return;
    }
    // A change while it still moves starts from where it is now.
    const from = running ? pane.getBoundingClientRect().height : last;
    running?.cancel();
    const to = pane.offsetHeight;
    last = to;
    if (!from || Math.abs(to - from) < 2 || !paneResizeAllowed()) return;
    let animation;
    try {
      animation = pane.animate(
        [
          {height: `${from}px`, overflow: 'hidden'},
          {height: `${to}px`, overflow: 'hidden'}
        ],
        {duration: PANE_RESIZE_MS, easing: glassMorphEasing()}
      );
    } catch (_) {
      return;
    }
    running = animation;
    const settle = () => {
      if (running === animation) {
        running = null;
        last = pane.hidden ? 0 : pane.offsetHeight;
      }
    };
    animation.onfinish = settle;
    animation.oncancel = settle;
  }).observe(pane, {childList: true, subtree: true});
}
// A pane that closes is lifted out of the layout where it is, so the lyrics move back at once and the
// glass shrinks over them (instead of leaving a gap that closes with a jump at the end). Important: the
// style sheets set the panes' width and place so, and a width in % is another one once it is lifted (the
// pane grew to twice its width as it began to close). Gives back what undoes it.
const PANE_LIFT_KEYS = ['position', 'top', 'left', 'width', 'height', 'margin', 'z-index', 'pointer-events'];
function liftPane(pane) {
  const values = {'pointer-events': 'none'};
  if (pane.offsetParent) {
    Object.assign(values, {
      position: 'absolute',
      top: `${pane.offsetTop}px`,
      left: `${pane.offsetLeft}px`,
      width: `${pane.offsetWidth}px`,
      height: `${pane.offsetHeight}px`,
      margin: '0',
      'z-index': '31'
    });
  }
  for (const [key, value] of Object.entries(values)) pane.style.setProperty(key, value, 'important');
  return () => {
    for (const key of PANE_LIFT_KEYS) pane.style.removeProperty(key);
  };
}

// Opening and closing from the "…" menu (glass-morph.js): the glass grows out of the button over
// half a second, but the lyrics below jumped down to make room at once (and, closing, jumped back
// up at once). They now slide with the glass: from where they were to where they go, with the same
// spring (opening) or ease (closing) as the glass.
// The slide each follower is in (opened and closed quickly, the one before is stopped where it is).
const paneFollowerSlides = new WeakMap();
function slidePaneFollowers(pane) {
  const state = pane.dataset.morphing;
  // Only in the lyrics panel: タイミング調整 opened from the player bar floats over the page.
  if (!state || !paneResizeAllowed() || pane.parentElement?.id !== 'ytmls-panel') return;
  const followers = [];
  for (let el = pane.nextElementSibling; el; el = el.nextElementSibling) {
    if (!el.hidden && typeof el.animate === 'function') followers.push(el);
  }
  if (!followers.length) return;
  // The current lyric line (else the first thing below) is what the eye follows: it starts where it
  // was and slides to where it goes, so the follow-up scroll that keeps it at its place in the list
  // (tracking.js) is done now, inside the slide (left to the next frame, it made a jump in the middle).
  const line =
    typeof listEl !== 'undefined' && listEl && followers.includes(listEl) && STATE.currentIndex >= 0
      ? listEl.children[STATE.currentIndex]
      : null;
  const mark = line || followers[0];
  // Where it sat without the pane taking room (opening: the pane not there; closing: the pane,
  // lifted out of the layout for its shrink, still in it), then where it goes. Measured in this same
  // task, so nothing of the in-between shows.
  let before;
  if (state === 'opening') {
    const was = pane.style.getPropertyValue('display');
    const priority = pane.style.getPropertyPriority('display');
    pane.style.setProperty('display', 'none');
    before = mark.getBoundingClientRect().top;
    if (was) pane.style.setProperty('display', was, priority);
    else pane.style.removeProperty('display');
  } else {
    if (pane.style.getPropertyValue('position') !== 'absolute') return;
    // Back in its place, margins too, for this one measure (liftPane).
    for (const key of ['position', 'margin']) pane.style.removeProperty(key);
    before = mark.getBoundingClientRect().top;
    pane.style.setProperty('position', 'absolute', 'important');
    pane.style.setProperty('margin', '0', 'important');
  }
  // A slide still going (opened and closed quickly): measured above where it shows now, then
  // stopped, so the new slide starts from there (left running, it showed again after the new one).
  for (const el of followers) {
    paneFollowerSlides.get(el)?.cancel();
    paneFollowerSlides.delete(el);
  }
  if (
    line &&
    STATE.hasSync &&
    typeof scrollCurrentLineIntoView === 'function' &&
    !(typeof isManualScrollPaused === 'function' && isManualScrollPaused())
  ) {
    scrollCurrentLineIntoView(line, 'auto');
  }
  const now = mark.getBoundingClientRect().top;
  const shift = before - now;
  if (!Number.isFinite(shift) || Math.abs(shift) < 2) return;
  const timing =
    state === 'opening'
      ? {duration: GLASS_MORPH_OPEN_MS, easing: glassMorphEasing()}
      : {duration: GLASS_MORPH_CLOSE_MS, easing: 'cubic-bezier(.25, .8, .25, 1)'};
  for (const el of followers) {
    try {
      const slide = el.animate([{transform: `translateY(${shift}px)`}, {transform: 'translateY(0px)'}], timing);
      paneFollowerSlides.set(el, slide);
      slide.onfinish = () => {
        if (paneFollowerSlides.get(el) === slide) paneFollowerSlides.delete(el);
      };
    } catch (_) {}
  }
}
function watchPaneMorph(pane) {
  if (!pane || pane.dataset.morphWatched || typeof MutationObserver !== 'function') return;
  pane.dataset.morphWatched = 'true';
  new MutationObserver(records => {
    if (records.some(record => record.attributeName === 'data-morphing') && pane.dataset.morphing) {
      slidePaneFollowers(pane);
    }
  }).observe(pane, {attributes: true, attributeFilter: ['data-morphing']});
}
