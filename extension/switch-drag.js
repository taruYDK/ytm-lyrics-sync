// Switches can be held and slid like Liquid Glass's: hold a moment, or just start sliding, and the
// knob lifts into a large clear bead of glass, wider than the track, that follows the pointer freely;
// let go and it springs onto the nearer side, wobbling as it shrinks back into the knob. A plain
// click toggles as before.
// Classes on the switch (pages-glass.css): .is-lifted while held (the bead, under the pointer at
// --ytmls-knob-x), .is-landing while it springs into place, .is-settling for one frame after that
// (so handing the knob back to the normal rules does not animate). .is-drag-on / .is-drag-off colour
// the track for the side it would land on.
(() => {
  'use strict';
  const TRAVEL = 20;           // the 27px knob on its 51px track, 2px insets
  const HOLD_MS = 220;         // how long to hold before the knob lifts
  const LANDING_MS = 1100;     // the landing springs (pages-glass.css) settle within this
  function attach(box, input) {
    if (!box || !input || box.dataset.dragReady) return;
    box.dataset.dragReady = 'true';
    let press = null, swallowClick = false, landingTimer = 0;
    const lift = p => { p.lifted = true; clearTimeout(p.timer); setX(p.pos); side(p.pos > TRAVEL / 2); box.classList.add('is-lifted'); };
    const setX = x => box.style.setProperty('--ytmls-knob-x', `${x.toFixed(1)}px`);
    const side = on => { box.classList.toggle('is-drag-on', on); box.classList.toggle('is-drag-off', !on); };
    const swallow = () => { swallowClick = true; setTimeout(() => { swallowClick = false; }, 60); };
    let committing = false;
    const commit = want => {
      if (want === input.checked) return;
      input.checked = want;
      committing = true;
      try {
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
      } finally { committing = false; }
    };
    // Changed some other way while it is still landing (Space on the switch, say): the landing would
    // hold the knob on the old side, so it is handed back to the normal rules at once.
    input.addEventListener('change', () => {
      if (committing || !box.classList.contains('is-landing')) return;
      clearTimeout(landingTimer);
      box.classList.remove('is-landing');
      box.style.removeProperty('--ytmls-knob-x');
    });
    function land(want) {
      setX(want ? TRAVEL : 0);
      box.classList.remove('is-lifted', 'is-drag-on', 'is-drag-off');
      box.classList.add('is-landing');
      clearTimeout(landingTimer);
      landingTimer = setTimeout(() => {
        box.classList.add('is-settling');
        box.classList.remove('is-landing');
        box.style.removeProperty('--ytmls-knob-x');
        requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('is-settling')));
      }, LANDING_MS);
    }
    box.addEventListener('pointerdown', event => {
      if (input.disabled || event.button !== 0) return;
      clearTimeout(landingTimer);
      box.classList.remove('is-landing', 'is-settling');
      const start = input.checked ? TRAVEL : 0;
      const p = press = {x: event.clientX, start, pos: start, lifted: false, id: event.pointerId};
      try { box.setPointerCapture(event.pointerId); } catch (_) {}
      p.timer = setTimeout(() => { if (press === p && !p.lifted) lift(p); }, HOLD_MS);
    });
    box.addEventListener('pointermove', event => {
      if (!press) return;
      const dx = event.clientX - press.x;
      // Sliding lifts it at once (no need to wait for the hold).
      if (!press.lifted) { if (Math.abs(dx) < 4) return; lift(press); }
      if (Math.abs(dx) >= 4) press.moved = true;
      press.pos = Math.max(0, Math.min(TRAVEL, press.start + dx));
      setX(press.pos); side(press.pos > TRAVEL / 2);
    });
    const end = ok => {
      const p = press;
      if (!p) return;
      press = null;
      clearTimeout(p.timer);
      try { box.releasePointerCapture(p.id); } catch (_) {}
      if (p.lifted) {
        // Lifted by a slow press but not slid: still a click, so it flips (a press held a little
        // long must not leave the switch as it was).
        const want = !ok ? input.checked : p.moved ? p.pos > TRAVEL / 2 : !input.checked;
        land(want); swallow(); if (ok) commit(want);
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
