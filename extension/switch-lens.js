// スイッチとスライダーのガラスの動き: while a switch flips, its white knob swells into a clear glass lens for a
// moment (the track colour shows through, a bright rim and a soft shadow), then settles back into
// the plain knob where it lands. CSS only (popup.css, for the settings' switches): a class on
// the switch from the press, kept while it is held and for 450 ms after
// the flip or let-go (300 ms for sliders); no blur and nothing drawn while it rests.
// Sliders' knobs (the settings, the timing pane, the volume, the song position) are a lens while held: CSS only, under
// the same html.ytmls-switch-lens.
// Off in the settings (ytmlsSwitchLens: false), with アニメーション off, or with the system's
// reduced motion: the switches move exactly as before. Runs in the settings page and on YouTube Music.
(() => {
  'use strict';
  if (globalThis.__ytmlsSwitchLens) return;
  globalThis.__ytmlsSwitchLens = true;
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // How long the glass stays after a flip or a let-go: long enough to see it travel and land.
  const LENS_MS = 450;
  const SLIDER_LENS_MS = 300;
  let wanted = true;
  let motion = true;
  const on = () => wanted && motion && !reduced.matches;
  const apply = () => root.classList.toggle('ytmls-switch-lens', on());
  try {
    chrome.storage.local.get({ytmlsSwitchLens: true, ytmlsExtraMotionEnabled: true}, data => {
      wanted = data?.ytmlsSwitchLens !== false;
      motion = data?.ytmlsExtraMotionEnabled !== false;
      apply();
      const toggle = document.getElementById('switchLensToggle');
      if (toggle) {
        toggle.checked = wanted;
        toggle.disabled = false;
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.ytmlsSwitchLens) wanted = changes.ytmlsSwitchLens.newValue !== false;
      if (changes.ytmlsExtraMotionEnabled) motion = changes.ytmlsExtraMotionEnabled.newValue !== false;
      const toggle = document.getElementById('switchLensToggle');
      if (toggle) toggle.checked = wanted;
      apply();
    });
  } catch (_) {
    /* the extension was reloaded under this page */
  }
  reduced.addEventListener?.('change', apply);

  const timers = new WeakMap();
  // Sliders (the lens stays a shorter moment after the let-go and stretches with the drag, below):
  // range inputs, the toolbar's volume and its song position bar.
  const SLIDERS = 'input[type="range"], .ytmls-am-volume-slider, .ytmls-am-progress';
  // ms = how long it stays glass from now; 0 = until let go (lens(el, ms) is called again then).
  function lens(el, ms = LENS_MS) {
    if (!el || !root.classList.contains('ytmls-switch-lens')) return;
    clearTimeout(timers.get(el));
    el.classList.add('is-lens');
    if (ms) {
      timers.set(
        el,
        setTimeout(() => el.classList.remove('is-lens'), ms)
      );
    }
  }
  // Glass from the moment a switch or a slider is pressed, kept while it is held, and for a moment
  // after it is let go (a switch also gets its full time again when it flips, below).
  const PRESSABLE = '.switch, input[type="range"], .ytmls-am-volume-slider, .ytmls-am-progress';
  let pressedLens = null;
  document.addEventListener(
    'pointerdown',
    event => {
      if (event.button !== 0) return;
      const el = event.target?.closest?.(PRESSABLE);
      if (!el || el.disabled || el.querySelector?.('input:disabled')) return;
      pressedLens = el;
      lens(el, 0);
    },
    true
  );
  const releaseLens = () => {
    const el = pressedLens;
    pressedLens = null;
    if (el?.classList.contains('is-lens')) lens(el, el.matches(SLIDERS) ? SLIDER_LENS_MS : LENS_MS);
  };
  document.addEventListener('pointerup', releaseLens, true);
  document.addEventListener('pointercancel', releaseLens, true);
  // Settings switches: the checkbox changed (a click or the end of a drag).
  document.addEventListener(
    'change',
    event => {
      const input = event.target;
      if (input?.matches?.('.switch input[type="checkbox"]')) lens(input.closest('.switch'));
    },
    true
  );
  // Sliders: while a knob is held, the lens stretches along the track and thins the faster it is
  // dragged, and fills out again when the pointer slows or stops. Only a number on the slider
  // (--ytmls-lens-stretch, 0 to .35), read by the held knob's transform; nothing while it rests.
  let held = null;
  let lastX = 0;
  let lastT = 0;
  let speed = 0;
  let settleTimer = 0;
  const stretchTo = value => held?.style.setProperty('--ytmls-lens-stretch', value.toFixed(3));
  document.addEventListener(
    'pointerdown',
    event => {
      if (event.button !== 0 || !root.classList.contains('ytmls-switch-lens')) return;
      held = event.target?.closest?.(SLIDERS) || null;
      lastX = event.clientX;
      lastT = event.timeStamp;
      speed = 0;
    },
    true
  );
  document.addEventListener(
    'pointermove',
    event => {
      if (!held) return;
      const dt = Math.max(1, event.timeStamp - lastT);
      // Pixels per millisecond, smoothed a little so one jumpy event does not snap the lens.
      speed = speed * 0.6 + (Math.abs(event.clientX - lastX) / dt) * 0.4;
      lastX = event.clientX;
      lastT = event.timeStamp;
      stretchTo(Math.min(0.35, speed * 0.25));
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        speed = 0;
        stretchTo(0);
      }, 80);
    },
    true
  );
  const letGo = () => {
    if (!held) return;
    clearTimeout(settleTimer);
    held.style.removeProperty('--ytmls-lens-stretch');
    held = null;
  };
  document.addEventListener('pointerup', letGo, true);
  document.addEventListener('pointercancel', letGo, true);

  // (The "…" menu's on/off items are ✓ items now, like Apple's menus: nothing to hold or slide.)

  // The setting itself, in 見た目と動き.
  // A save that fails puts the switch back and says so (like the other settings switches).
  document.getElementById('switchLensToggle')?.addEventListener('change', event => {
    const toggle = event.target;
    const value = toggle.checked;
    const failed = () => {
      toggle.checked = !value;
      const status = document.getElementById('motionStatus');
      if (status) status.textContent = '保存できませんでした。もう一度お試しください。';
    };
    try {
      chrome.storage.local.set({ytmlsSwitchLens: value}, () => {
        if (chrome.runtime.lastError) failed();
      });
    } catch (_) {
      failed();
    }
  });
})();
