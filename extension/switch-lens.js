// スイッチとスライダーのガラスの動き: while a switch flips, its white knob swells into a clear glass lens for a
// moment (the track colour shows through, a bright rim and a soft shadow), then settles back into
// the plain knob where it lands. CSS only (pages-glass.css for the settings, liquid-glass.css for
// the "…" menu): one class on the switch for 200 ms, no blur and nothing drawn while it rests.
// Sliders' knobs (the settings, the timing pane, the volume) are a lens while held: CSS only, under
// the same html.ytmls-switch-lens.
// Off in the settings (ytmlsSwitchLens: false), with アニメーション off, or with the system's
// reduced motion: the switches move exactly as before. Runs in the settings page and on YouTube Music.
(() => {
  'use strict';
  if (globalThis.__ytmlsSwitchLens) return;
  globalThis.__ytmlsSwitchLens = true;
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const LENS_MS = 200;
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
  function lens(el) {
    if (!el || !root.classList.contains('ytmls-switch-lens')) return;
    clearTimeout(timers.get(el));
    el.classList.add('is-lens');
    timers.set(el, setTimeout(() => el.classList.remove('is-lens'), LENS_MS));
  }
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

  // The setting itself, in 見た目と動き.
  document.getElementById('switchLensToggle')?.addEventListener('change', event => {
    const value = event.target.checked;
    try { chrome.storage.local.set({ytmlsSwitchLens: value}); } catch (_) {}
  });
})();
