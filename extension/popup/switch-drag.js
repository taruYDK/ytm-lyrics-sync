// Switches can be held and slid like Liquid Glass's: hold a moment, or just start sliding, and the
// knob lifts into a large clear bead of glass, wider than the track, that follows the pointer freely;
// let go and it springs onto the nearer side, wobbling as it shrinks back into the knob. A plain
// click toggles as before.
// Classes on the switch (popup.css): .is-lifted while held (the bead, under the pointer at
// --ytmls-knob-x), .is-landing while it springs into place, .is-settling for one frame after that
// (so handing the knob back to the normal rules does not animate). .is-drag-on / .is-drag-off colour
// the track for the side it would land on.
(() => {
  'use strict';
  const TRAVEL = 18; // the 38px knob on its 60px track, 2px insets
  const HOLD_MS = 220; // how long to hold before the knob lifts
  const LANDING_MS = 1100; // the landing springs (popup.css) settle within this
  function attach(box, input) {
    if (!box || !input || box.dataset.dragReady) return;
    box.dataset.dragReady = 'true';
    let press = null;
    let swallowClick = false;
    let landingTimer = 0;
    let landingWatch = 0;
    const lift = p => {
      p.lifted = true;
      clearTimeout(p.timer);
      setX(p.pos);
      side(p.pos > TRAVEL / 2);
      box.classList.add('is-lifted');
    };
    const setX = x => box.style.setProperty('--ytmls-knob-x', `${x.toFixed(1)}px`);
    const side = on => {
      box.classList.toggle('is-drag-on', on);
      box.classList.toggle('is-drag-off', !on);
    };
    const swallow = () => {
      swallowClick = true;
      setTimeout(() => {
        swallowClick = false;
      }, 60);
    };
    let committing = false;
    const commit = want => {
      if (want === input.checked) return;
      input.checked = want;
      committing = true;
      try {
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
      } finally {
        committing = false;
      }
    };
    // Changed some other way while it is still landing (Space on the switch, say): the landing would
    // hold the knob on the old side, so it is handed back to the normal rules at once.
    function endLanding() {
      clearTimeout(landingTimer);
      clearInterval(landingWatch);
      box.classList.remove('is-landing');
      box.style.removeProperty('--ytmls-knob-x');
    }
    input.addEventListener('change', () => {
      if (!committing && box.classList.contains('is-landing')) endLanding();
    });
    function land(want) {
      setX(want ? TRAVEL : 0);
      box.classList.remove('is-lifted', 'is-drag-on', 'is-drag-off');
      box.classList.add('is-landing');
      clearTimeout(landingTimer);
      // A failed save puts the switch back a moment later, with no event: while it lands, it is
      // checked every 100 ms, and a switch that is no longer on the landing side is handed back.
      clearInterval(landingWatch);
      landingWatch = setInterval(() => {
        if (input.checked !== want) endLanding();
      }, 100);
      landingTimer = setTimeout(() => {
        clearInterval(landingWatch);
        box.classList.add('is-settling');
        box.classList.remove('is-landing');
        box.style.removeProperty('--ytmls-knob-x');
        requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('is-settling')));
      }, LANDING_MS);
    }
    box.addEventListener('pointerdown', event => {
      if (input.disabled || event.button !== 0) return;
      // A new press ends the last landing, its 100 ms check included (left running, it could clear
      // the knob's place in the middle of this press).
      clearTimeout(landingTimer);
      clearInterval(landingWatch);
      box.classList.remove('is-landing', 'is-settling');
      const start = input.checked ? TRAVEL : 0;
      const p = (press = {x: event.clientX, start, pos: start, lifted: false, id: event.pointerId});
      try {
        box.setPointerCapture(event.pointerId);
      } catch (_) {}
      p.timer = setTimeout(() => {
        if (press === p && !p.lifted) lift(p);
      }, HOLD_MS);
    });
    box.addEventListener('pointermove', event => {
      if (!press) return;
      const dx = event.clientX - press.x;
      // Sliding lifts it at once (no need to wait for the hold).
      if (!press.lifted) {
        if (Math.abs(dx) < 4) return;
        lift(press);
      }
      if (Math.abs(dx) >= 4) press.moved = true;
      press.pos = Math.max(0, Math.min(TRAVEL, press.start + dx));
      setX(press.pos);
      side(press.pos > TRAVEL / 2);
    });
    const end = ok => {
      const p = press;
      if (!p) return;
      press = null;
      clearTimeout(p.timer);
      try {
        box.releasePointerCapture(p.id);
      } catch (_) {}
      if (p.lifted) {
        // Lifted by a slow press but not slid: still a click, so it flips (a press held a little
        // long must not leave the switch as it was).
        const want = !ok ? input.checked : p.moved ? p.pos > TRAVEL / 2 : !input.checked;
        land(want);
        swallow();
        if (ok) commit(want);
      }
    };
    box.addEventListener('pointerup', () => end(true));
    box.addEventListener('pointercancel', () => end(false));
    // Also on the window, in case the pointer could not be captured and is let go off the switch.
    addEventListener(
      'pointerup',
      event => {
        if (press && event.pointerId === press.id) end(true);
      },
      true
    );
    addEventListener(
      'pointercancel',
      event => {
        if (press && event.pointerId === press.id) end(false);
      },
      true
    );
    box.addEventListener('lostpointercapture', () => end(true));
    box.addEventListener(
      'click',
      event => {
        if (swallowClick) {
          event.preventDefault();
          event.stopPropagation();
          swallowClick = false;
        }
      },
      true
    );
  }
  globalThis.ytmlsAttachSwitchDrag = attach;
  const all = () =>
    document.querySelectorAll('.switch').forEach(box => attach(box, box.querySelector('input[type=checkbox]')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all);
  else all();
})();
