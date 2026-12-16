// ---------- The lyrics tool pane grows and shrinks on a spring ----------
// When the pane's content changes (歌詞を検索 → 歌詞を編集, a message appearing, the candidates
// coming in), its height moved at once and the lyrics below jumped (and, with the tracking
// realigning, went too far and came back). Like a Mac sheet, the height now moves from the old size
// to the new one on a small spring, and the lyrics follow. Off with the setting 画面の伸び縮み
// (sync paneResizeMotion), animations off or reduced motion. Only while the pane is shown: opening
// and closing are glass-morph.js's.
const PANE_RESIZE_MS = 470;
// The spring the settings page's highlight uses (pages-glass.css), so both move alike.
const PANE_RESIZE_EASING = 'linear(0, 0.025, 0.091, 0.184, 0.293, 0.409, 0.525, 0.636, 0.736, 0.825, 0.9, 0.961, 1.01, 1.046, 1.07, 1.086, 1.093, 1.095, 1.091, 1.084, 1.074, 1.064, 1.053, 1.042, 1.032, 1.022, 1.014, 1.008, 1.002, 0.998, 0.995, 0.993, 0.992, 0.991, 0.991, 0.992, 0.992, 0.993, 0.994, 0.995, 1)';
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
  // A change while it still moves starts from where it is now.
  const from = running ? pane.getBoundingClientRect().height : last;
  running?.cancel();
  const to = pane.offsetHeight;
  last = to;
  if (!from || Math.abs(to - from) < 2 || !paneResizeAllowed()) return;
  const animation = pane.animate([{height: `${from}px`, overflow: 'hidden'}, {height: `${to}px`, overflow: 'hidden'}], {duration: PANE_RESIZE_MS, easing: PANE_RESIZE_EASING});
  running = animation;
  const settle = () => { if (running === animation) { running = null; last = pane.hidden ? 0 : pane.offsetHeight; } };
  animation.onfinish = settle; animation.oncancel = settle;
 }).observe(pane, {childList: true, subtree: true});
}
