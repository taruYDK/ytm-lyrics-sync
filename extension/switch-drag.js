// Switches can be dragged across like Apple's: hold the knob (or anywhere on the switch) and slide
// it; the knob follows the pointer freely along the track, and on letting go it settles on the side
// it is nearer to. A plain click still toggles as before. While dragging, .is-dragging / .is-free
// and --ytmls-knob-x place the knob, and .is-drag-on / .is-drag-off colour the track for the side
// it would land on (pages-glass.css).
(() => {
  'use strict';
  // The knob is stretched to 33px while held, on a 51px track with 2px insets: 14px of travel.
  const TRAVEL = 14;
  function attach(box, input) {
    if (!box || !input || box.dataset.dragReady) return;
    box.dataset.dragReady = 'true';
    let startX = null, startOn = false, moved = false, pos = 0, swallowClick = false, pointer = null;
    const clear = () => { box.classList.remove('is-dragging', 'is-free', 'is-drag-on', 'is-drag-off'); box.style.removeProperty('--ytmls-knob-x'); };
    box.addEventListener('pointerdown', event => {
      if (input.disabled || event.button !== 0) return;
      startX = event.clientX; startOn = input.checked; moved = false; pointer = event.pointerId;
      // Kept while the pointer is down, even when it leaves the switch.
      try { box.setPointerCapture(event.pointerId); } catch (_) {}
    });
    box.addEventListener('pointermove', event => {
      if (startX === null) return;
      const dx = event.clientX - startX;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      pos = Math.max(0, Math.min(TRAVEL, (startOn ? TRAVEL : 0) + dx));
      const want = pos > TRAVEL / 2;
      box.classList.add('is-dragging', 'is-free');
      box.style.setProperty('--ytmls-knob-x', `${pos.toFixed(1)}px`);
      box.classList.toggle('is-drag-on', want);
      box.classList.toggle('is-drag-off', !want);
    });
    const end = commit => {
      if (startX === null) return;
      startX = null;
      try { if (pointer !== null) box.releasePointerCapture(pointer); } catch (_) {}
      pointer = null;
      const want = pos > TRAVEL / 2;
      clear();
      if (!moved) return;
      // The click that follows a drag must not toggle it back.
      swallowClick = true; setTimeout(() => { swallowClick = false; }, 60);
      if (commit && want !== input.checked) {
        input.checked = want;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
      }
    };
    box.addEventListener('pointerup', () => end(true));
    box.addEventListener('pointercancel', () => end(false));
    box.addEventListener('lostpointercapture', () => end(true));
    box.addEventListener('click', event => { if (swallowClick) { event.preventDefault(); event.stopPropagation(); swallowClick = false; } }, true);
  }
  globalThis.ytmlsAttachSwitchDrag = attach;
  const all = () => document.querySelectorAll('.switch').forEach(box => attach(box, box.querySelector('input[type=checkbox]')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
})();
