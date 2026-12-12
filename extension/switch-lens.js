// スイッチとスライダーのガラスの動き: while a switch flips, its white knob swells into a clear glass lens for a
// moment (the track colour shows through, a bright rim and a soft shadow), then settles back into
// the plain knob where it lands. CSS only (pages-glass.css for the settings, liquid-glass.css for
// the "…" menu): a class on the switch from the press, kept while it is held and for 450 ms after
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
  const LENS_MS = 450, SLIDER_LENS_MS = 300;
  let wanted = true, motion = true;
  const on = () => wanted && motion && !reduced.matches;
  const apply = () => root.classList.toggle('ytmls-switch-lens', on());
  try {
    chrome.storage.local.get({ytmlsSwitchLens: true, ytmlsExtraMotionEnabled: true}, data => {
      wanted = data?.ytmlsSwitchLens !== false; motion = data?.ytmlsExtraMotionEnabled !== false; apply();
      const toggle = document.getElementById('switchLensToggle');
      if (toggle) { toggle.checked = wanted; toggle.disabled = false; }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.ytmlsSwitchLens) wanted = changes.ytmlsSwitchLens.newValue !== false;
      if (changes.ytmlsExtraMotionEnabled) motion = changes.ytmlsExtraMotionEnabled.newValue !== false;
      const toggle = document.getElementById('switchLensToggle');
      if (toggle) toggle.checked = wanted;
      apply();
    });
  } catch (_) { /* the extension was reloaded under this page */ }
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
    if (ms) timers.set(el, setTimeout(() => el.classList.remove('is-lens'), ms));
  }
  // Glass from the moment a switch or a slider is pressed, kept while it is held, and for a moment
  // after it is let go (a switch also gets its full time again when it flips, below).
  const PRESSABLE = '.switch, #ytmls-more .ytmls-menu-switch-row, input[type="range"], .ytmls-am-volume-slider, .ytmls-am-progress';
  let pressedLens = null;
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const el = event.target?.closest?.(PRESSABLE);
    if (!el || el.disabled || el.querySelector?.('input:disabled')) return;
    pressedLens = el; lens(el, 0);
  }, true);
  const releaseLens = () => {
    const el = pressedLens; pressedLens = null;
    if (el?.classList.contains('is-lens')) lens(el, el.matches(SLIDERS) ? SLIDER_LENS_MS : LENS_MS);
  };
  document.addEventListener('pointerup', releaseLens, true);
  document.addEventListener('pointercancel', releaseLens, true);
  // Settings switches: the checkbox changed (a click or the end of a drag).
  document.addEventListener('change', event => {
    const input = event.target;
    if (input?.matches?.('.switch input[type="checkbox"]')) lens(input.closest('.switch'));
  }, true);
  // The "…" menu's switch rows (ふりがな, カタカナ読み, ローマ字).
  document.addEventListener('click', event => {
    const row = event.target?.closest?.('#ytmls-more .ytmls-menu-switch-row');
    if (row && !row.disabled) lens(row);
  }, true);

  // Sliders: while a knob is held, the lens stretches along the track and thins the faster it is
  // dragged, and fills out again when the pointer slows or stops. Only a number on the slider
  // (--ytmls-lens-stretch, 0 to .35), read by the held knob's transform; nothing while it rests.
  let held = null, lastX = 0, lastT = 0, speed = 0, settleTimer = 0;
  const stretchTo = value => held?.style.setProperty('--ytmls-lens-stretch', value.toFixed(3));
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !root.classList.contains('ytmls-switch-lens')) return;
    held = event.target?.closest?.(SLIDERS) || null;
    lastX = event.clientX; lastT = event.timeStamp; speed = 0;
  }, true);
  document.addEventListener('pointermove', event => {
    if (!held) return;
    const dt = Math.max(1, event.timeStamp - lastT);
    // Pixels per millisecond, smoothed a little so one jumpy event does not snap the lens.
    speed = speed * .6 + Math.abs(event.clientX - lastX) / dt * .4;
    lastX = event.clientX; lastT = event.timeStamp;
    stretchTo(Math.min(.35, speed * .25));
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { speed = 0; stretchTo(0); }, 80);
  }, true);
  const letGo = () => {
    if (!held) return;
    clearTimeout(settleTimer);
    held.style.removeProperty('--ytmls-lens-stretch');
    held = null;
  };
  document.addEventListener('pointerup', letGo, true);
  document.addEventListener('pointercancel', letGo, true);

  // The "…" menu's switches can be held and slid too (as the settings' switches, switch-drag.js):
  // press on the switch and hold a moment, or just start sliding, and the knob lifts into a large
  // clear bead that follows the pointer; let go and it springs onto the nearer side, wobbling back
  // into the knob (the row is clicked for it when that changes it). A press anywhere else on the row
  // is a plain click. Not tied to the glass setting: holding and sliding always works.
  const MENU_TRAVEL = 11, MENU_HOLD_MS = 220, MENU_LANDING_MS = 1100; // 25px knob, 40px track
  let menuPress = null, swallowMenuClick = false, menuClicking = false;
  const menuX = (row, x) => row.style.setProperty('--ytmls-knob-x', `${x.toFixed(1)}px`);
  const menuLift = p => {
    p.lifted = true; clearTimeout(p.timer);
    menuX(p.row, p.pos); p.row.classList.toggle('is-drag-on', p.pos > MENU_TRAVEL / 2); p.row.classList.add('is-lifted');
  };
  const menuLand = (row, want) => {
    menuX(row, want ? MENU_TRAVEL : 0);
    row.classList.remove('is-lifted', 'is-drag-on');
    row.classList.add('is-landing');
    clearTimeout(row.ytmlsLandingTimer);
    row.ytmlsLandingTimer = setTimeout(() => {
      row.classList.add('is-settling'); row.classList.remove('is-landing'); row.style.removeProperty('--ytmls-knob-x');
      requestAnimationFrame(() => requestAnimationFrame(() => row.classList.remove('is-settling')));
    }, MENU_LANDING_MS);
  };
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const row = event.target?.closest?.('#ytmls-more .ytmls-menu-switch-row');
    const knob = row?.querySelector('.ytmls-menu-switch');
    if (!row || row.disabled || !knob) return;
    const r = knob.getBoundingClientRect();
    if (event.clientX < r.left - 10 || event.clientX > r.right + 10) return;
    clearTimeout(row.ytmlsLandingTimer); row.classList.remove('is-landing', 'is-settling');
    const on = row.getAttribute('aria-checked') === 'true', start = on ? MENU_TRAVEL : 0;
    const p = menuPress = {row, x: event.clientX, on, start, pos: start, lifted: false, id: event.pointerId};
    try { row.setPointerCapture(event.pointerId); } catch (_) {}
    p.timer = setTimeout(() => { if (menuPress === p && !p.lifted) menuLift(p); }, MENU_HOLD_MS);
  }, true);
  document.addEventListener('pointermove', event => {
    const p = menuPress;
    if (!p) return;
    const dx = event.clientX - p.x;
    // Sliding lifts it at once (no need to wait for the hold).
    if (!p.lifted) { if (Math.abs(dx) < 4) return; menuLift(p); }
    if (Math.abs(dx) >= 4) p.moved = true;
    p.pos = Math.max(0, Math.min(MENU_TRAVEL, p.start + dx));
    menuX(p.row, p.pos); p.row.classList.toggle('is-drag-on', p.pos > MENU_TRAVEL / 2);
  }, true);
  const endMenuPress = ok => {
    const p = menuPress;
    if (!p) return;
    menuPress = null;
    clearTimeout(p.timer);
    try { p.row.releasePointerCapture(p.id); } catch (_) {}
    if (!p.lifted) return; // a plain click: the row handles it
    // Lifted by a slow press but not slid: still a click, so it flips.
    const want = p.moved ? p.pos > MENU_TRAVEL / 2 : !p.on;
    menuLand(p.row, ok ? want : p.on);
    // The browser's own click after the gesture is dropped; the row is clicked only when it changes.
    swallowMenuClick = true; setTimeout(() => { swallowMenuClick = false; }, 80);
    if (ok && want !== p.on) { menuClicking = true; try { p.row.click(); } finally { menuClicking = false; } }
    // The row did not flip (a refused change): the knob goes back to the side it really is on.
    if ((p.row.getAttribute('aria-checked') === 'true') !== (ok ? want : p.on)) {
      clearTimeout(p.row.ytmlsLandingTimer); p.row.classList.remove('is-landing'); p.row.style.removeProperty('--ytmls-knob-x');
    }
  };
  document.addEventListener('pointerup', () => endMenuPress(true), true);
  document.addEventListener('pointercancel', () => endMenuPress(false), true);
  document.addEventListener('click', event => {
    const row = event.target?.closest?.('#ytmls-more .ytmls-menu-switch-row');
    if (!row) return;
    if (swallowMenuClick && event.isTrusted) { swallowMenuClick = false; event.preventDefault(); event.stopImmediatePropagation(); return; }
    // Flipped some other way while still landing (a click, Enter): the landing would hold the knob
    // on the old side, so it is handed back to the normal rules at once.
    if (!menuClicking && row.classList.contains('is-landing')) {
      clearTimeout(row.ytmlsLandingTimer); row.classList.remove('is-landing'); row.style.removeProperty('--ytmls-knob-x');
    }
  }, true);

  // The setting itself, in 見た目と動き.
  // A save that fails puts the switch back and says so (like the other settings switches).
  document.getElementById('switchLensToggle')?.addEventListener('change', event => {
    const toggle = event.target, value = toggle.checked;
    const failed = () => {
      toggle.checked = !value;
      const status = document.getElementById('motionStatus');
      if (status) status.textContent = '保存できませんでした。もう一度お試しください。';
    };
    try {
      chrome.storage.local.set({ytmlsSwitchLens: value}, () => { if (chrome.runtime.lastError) failed(); });
    } catch (_) { failed(); }
  });
})();
