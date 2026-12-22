// Selection glide: when the selected item of a list changes, its highlight slides over from the item
// that was selected before, with a little spring, instead of jumping there (the Mac-style sidebar on
// YouTube Music, the settings' categories). For the slide only, a copy of the new item's highlight is
// drawn under the items and the item's own highlight is hidden; both are put back when it lands.
// Nothing is drawn or watched while the selection stays. Off with アニメーション off or reduced motion.
// ytmlsGlide(list, fromRect, toItem): fromRect is where the old highlight was (getBoundingClientRect,
// taken before the change), toItem the newly selected item, inside list.
(() => {
  'use strict';
  if (globalThis.ytmlsGlide) return;
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let motion = true;
  try {
    chrome.storage.local.get({ytmlsExtraMotionEnabled: true}, data => {
      motion = data?.ytmlsExtraMotionEnabled !== false;
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.ytmlsExtraMotionEnabled) {
        motion = changes.ytmlsExtraMotionEnabled.newValue !== false;
      }
    });
  } catch (_) {
    /* the extension was reloaded under this page */
  }
  const still = () => !motion || reduced.matches || root.classList.contains('ytmls-extra-motion-disabled');
  const GLIDE_MS = 440;
  const running = new WeakMap();
  // Where a list's highlight is now: the sliding copy while one slides (so a quick second change
  // carries on from there), else the given rect.
  function startRect(list, fallback) {
    const glide = running.get(list);
    return glide?.ghost.isConnected ? glide.ghost.getBoundingClientRect() : fallback;
  }
  function stop(list) {
    const glide = running.get(list);
    if (!glide) return;
    running.delete(list);
    glide.animation?.cancel();
    glide.ghost.remove();
    // Its own highlight back at once (not faded in by its transition, which flickered as the copy went).
    const item = glide.item;
    item.style.transition = 'none';
    item.classList.remove('ytmls-glide-to');
    requestAnimationFrame(() => item.style.removeProperty('transition'));
  }
  globalThis.ytmlsGlide = (list, fromRect, toItem) => {
    if (!list || !toItem || !fromRect) return;
    const from = startRect(list, fromRect);
    stop(list);
    if (still() || typeof toItem.animate !== 'function') return;
    // Its transition off first: its highlight is read as it ends up (not part way through fading in),
    // and is hidden at once under the sliding copy (stop() turns the transition back on).
    toItem.style.transition = 'none';
    const to = toItem.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (
      !from.width ||
      !to.width ||
      !box.width ||
      (Math.abs(from.top - to.top) < 1 && Math.abs(from.left - to.left) < 1)
    ) {
      requestAnimationFrame(() => toItem.style.removeProperty('transition'));
      return;
    }
    const look = getComputedStyle(toItem);
    const listLook = getComputedStyle(list);
    // The copy is placed in the list and kept under its items: the list holds it (positioned) and
    // keeps it to itself (isolated), so it never goes under the page behind.
    if (listLook.position === 'static') list.style.position = 'relative';
    if (listLook.isolation !== 'isolate') list.style.isolation = 'isolate';
    const ghost = document.createElement('div');
    ghost.className = 'ytmls-glide';
    ghost.setAttribute('aria-hidden', 'true');
    // Under the items (z-index -1 in the list's stacking context), where the new item sits.
    const left = to.left - box.left - list.clientLeft + list.scrollLeft;
    const top = to.top - box.top - list.clientTop + list.scrollTop;
    ghost.style.cssText =
      `position:absolute;z-index:-1;pointer-events:none;box-sizing:border-box;left:${left}px;top:${top}px;width:${to.width}px;height:${to.height}px;` +
      `background:${look.background};border:${look.border};border-radius:${look.borderRadius};box-shadow:${look.boxShadow}`;
    list.append(ghost);
    toItem.classList.add('ytmls-glide-to');
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    // A little stretched along the way, like a drop pulled across, then a small overshoot.
    const animation = ghost.animate(
      [
        {transform: `translate(${dx}px, ${dy}px)`, width: `${from.width}px`, height: `${from.height}px`},
        {
          transform: `translate(${dx * 0.45}px, ${dy * 0.45}px) scale(${dy ? 0.96 : 1.04}, ${dy ? 1.08 : 0.94})`,
          offset: 0.45
        },
        {transform: 'none', width: `${to.width}px`, height: `${to.height}px`}
      ],
      {duration: GLIDE_MS, easing: 'cubic-bezier(.3, 1.25, .5, 1)'}
    );
    const glide = {ghost, item: toItem, animation};
    running.set(list, glide);
    animation.onfinish = () => {
      if (running.get(list) === glide) stop(list);
    };
  };
})();
