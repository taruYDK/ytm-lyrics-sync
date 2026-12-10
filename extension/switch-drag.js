// Switches can be held and slid like Liquid Glass's: press and hold a moment, and the knob lifts into
// a large clear bead of glass, wider than the track; slide it anywhere along the track; let go and it
// springs onto the nearer side, wobbling as it shrinks back into the knob. A quick flick to one side
// still turns it that way, and a plain click toggles as before.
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
    const setX = x => box.style.setProperty('--ytmls-knob-x', `${x.toFixed(1)}px`);
    const side = on => { box.classList.toggle('is-drag-on', on); box.classList.toggle('is-drag-off', !on); };
    const swallow = () => { swallowClick = true; setTimeout(() => { swallowClick = false; }, 60); };
    const commit = want => {
      if (want === input.checked) return;
      input.checked = want;
      input.dispatchEvent(new Event('input', {bubbles: true}));
      input.dispatchEvent(new Event('change', {bubbles: true}));
    };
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
      press = {x: event.clientX, start, pos: start, lifted: false, flick: false, id: event.pointerId};
      try { box.setPointerCapture(event.pointerId); } catch (_) {}
      press.timer = setTimeout(() => {
        if (!press || press.flick) return;
        press.lifted = true;
        setX(press.pos); side(press.pos > TRAVEL / 2);
        box.classList.add('is-lifted');
      }, HOLD_MS);
    });
    box.addEventListener('pointermove', event => {
      if (!press) return;
      const dx = event.clientX - press.x;
      if (!press.lifted) {
        // Moved before the hold: a flick, decided by its direction on letting go.
        if (Math.abs(dx) >= 6) { press.flick = true; press.dx = dx; clearTimeout(press.timer); }
        return;
      }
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
        const want = ok ? p.pos > TRAVEL / 2 : input.checked;
        land(want); swallow(); if (ok) commit(want);
      } else if (p.flick) {
        swallow(); if (ok) commit(p.dx > 0);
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
