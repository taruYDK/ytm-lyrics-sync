// Switches can be dragged across like Apple's: slide the knob right to turn on, left to turn off.
// A plain click still toggles as before. While dragging, .is-dragging / .is-drag-on / .is-drag-off on
// the switch show the knob where it will land (pages-glass.css).
(() => {
  'use strict';
  function attach(box, input) {
    if (!box || !input || box.dataset.dragReady) return;
    box.dataset.dragReady = 'true';
    let startX = null, moved = false, want = false, swallowClick = false;
    const clear = () => box.classList.remove('is-dragging', 'is-drag-on', 'is-drag-off');
    box.addEventListener('pointerdown', event => {
      if (input.disabled || event.button !== 0) return;
      startX = event.clientX; moved = false;
    });
    box.addEventListener('pointermove', event => {
      if (startX === null) return;
      const dx = event.clientX - startX;
      if (!moved && Math.abs(dx) < 6) return;
      moved = true; want = dx > 0;
      box.classList.add('is-dragging');
      box.classList.toggle('is-drag-on', want);
      box.classList.toggle('is-drag-off', !want);
    });
    const end = commit => {
      if (startX === null) return;
      startX = null; clear();
      if (!moved) return;
      // The click that follows a drag must not toggle it back.
      swallowClick = true; setTimeout(() => { swallowClick = false; }, 60);
      if (commit && want !== input.checked) {
        input.checked = want;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
      }
    };
    addEventListener('pointerup', () => end(true));
    addEventListener('pointercancel', () => end(false));
    box.addEventListener('click', event => { if (swallowClick) { event.preventDefault(); event.stopPropagation(); swallowClick = false; } }, true);
  }
  globalThis.ytmlsAttachSwitchDrag = attach;
  const all = () => document.querySelectorAll('.switch').forEach(box => attach(box, box.querySelector('input[type=checkbox]')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
})();
