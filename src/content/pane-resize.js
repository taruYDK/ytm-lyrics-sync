// ---------- The lyrics tool pane grows and shrinks on a spring ----------
// When the pane's content changes (歌詞を検索 → 歌詞を編集, a message appearing, the candidates
// coming in), its height moved at once and the lyrics below jumped (and, with the tracking
// realigning, went too far and came back). Like a Mac sheet, the height now moves from the old size
// to the new one on a small spring, and the lyrics follow. Off with the setting 画面の伸び縮み
// (sync paneResizeMotion), animations off or reduced motion. Only while the pane is shown: opening
// and closing are glass-morph.js's.
// The same spring as the glass surfaces (glass-morph.js): one curve to tune, and its cubic-bezier
// stand-in where linear() is not understood (Chrome 111–112 allowed by the manifest), where a
// linear() string made animate() throw.
const PANE_RESIZE_MS = GLASS_MORPH_OPEN_MS;
function paneResizeEasing() {
 return typeof glassMorphEasing === 'function' ? glassMorphEasing() : 'cubic-bezier(.34, 1.4, .64, 1)';
}
function paneResizeAllowed() {
 if (STATE.paneResizeMotion === false || !STATE.enabled) return false;
 if (document.documentElement.classList.contains('ytmls-extra-motion-disabled')) return false;
 try { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (_) {}
 return true;
}
function watchPaneResize(pane) {
 if (!pane || pane.dataset.resizeWatched || typeof pane.animate !== 'function' || typeof MutationObserver !== 'function' || typeof ResizeObserver !== 'function') return;
 pane.dataset.resizeWatched = 'true';
 // The height it was last seen at, settled (0 while hidden: opening is not a resize).
 let last = pane.hidden ? 0 : pane.offsetHeight;
 let running = null;
 new ResizeObserver(() => { if (!running) last = pane.hidden ? 0 : pane.offsetHeight; }).observe(pane);
 new MutationObserver(() => {
  if (pane.hidden) { running?.cancel(); last = 0; return; }
  // Opening or closing (glass-morph.js moves it then, with a fixed height while it closes): not
  // resized on top of that; the height it settles at is taken as the start for the next change.
  if (pane.dataset.morphing) { running?.cancel(); last = pane.dataset.morphing === 'closing' ? 0 : pane.offsetHeight; return; }
  // A change while it still moves starts from where it is now.
  const from = running ? pane.getBoundingClientRect().height : last;
  running?.cancel();
  const to = pane.offsetHeight;
  last = to;
  if (!from || Math.abs(to - from) < 2 || !paneResizeAllowed()) return;
  let animation;
  try { animation = pane.animate([{height: `${from}px`, overflow: 'hidden'}, {height: `${to}px`, overflow: 'hidden'}], {duration: PANE_RESIZE_MS, easing: paneResizeEasing()}); }
  catch (_) { return; }
  running = animation;
  const settle = () => { if (running === animation) { running = null; last = pane.hidden ? 0 : pane.offsetHeight; } };
  animation.onfinish = settle; animation.oncancel = settle;
 }).observe(pane, {childList: true, subtree: true});
}
