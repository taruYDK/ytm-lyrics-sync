// Settings: three ready-made sets (集中・作業用 / カラオケ・練習用 / 鑑賞用), each a tap. A set writes
// only the settings it names (lyrics size and look, readings, motion, background); everything else
// — providers, saved lyrics, per-song settings — stays as it is. The popup reloads afterwards so
// every switch shows the new values; the set that matches the current settings is marked.
(() => {
  'use strict';
  const PRESETS = {
    focus: {
      label: '集中・作業用',
      sync: {fontSize: 28, focusFade: true, wordGlow: false, readingJapanese: false, readingEnglish: false, uiVersion: 9},
      local: {musicGlassLightweight: true, ytmlsExtraMotionEnabled: false, ytmlsDepthAnimationEnabled: false, appleAmbientEnabled: false},
    },
    karaoke: {
      label: 'カラオケ・練習用',
      sync: {fontSize: 40, focusFade: true, wordGlow: true, readingJapanese: true, readingEnglish: true, trackingEnabled: true, uiVersion: 9},
      local: {musicGlassLightweight: false, ytmlsExtraMotionEnabled: false, ytmlsDepthAnimationEnabled: true},
    },
    watch: {
      label: '鑑賞用',
      sync: {fontSize: 32, focusFade: true, wordGlow: true, readingJapanese: false, readingEnglish: false, uiVersion: 9},
      local: {musicGlassEnabled: true, musicGlassArtwork: true, musicGlassLightweight: false, ytmlsExtraMotionEnabled: true, ytmlsDepthAnimationEnabled: true, appleAmbientEnabled: true},
    },
  };
  // The values each setting has when never changed (as the rest of the extension reads them).
  const SYNC_DEFAULTS = {fontSize: 32, focusFade: true, wordGlow: true, readingJapanese: true, readingEnglish: true, trackingEnabled: true};
  const LOCAL_DEFAULTS = {musicGlassLightweight: false, ytmlsExtraMotionEnabled: true, ytmlsDepthAnimationEnabled: true, appleAmbientEnabled: true, musicGlassEnabled: true, musicGlassArtwork: true};
  const box = document.getElementById('settingsPresets');
  if (!box) return;
  const status = document.getElementById('settingsPresetsStatus');
  const buttons = [...box.querySelectorAll('button[data-preset]')];
  const same = (a, b) => (typeof a === 'number' || typeof b === 'number') ? Number(a) === Number(b) : (a !== false) === (b !== false);
  function matches(preset, sync, local) {
    return Object.entries(preset.sync).every(([k, v]) => k === 'uiVersion' || same(sync[k], v))
      && Object.entries(preset.local).every(([k, v]) => same(local[k], v));
  }
  function mark() {
    chrome.storage.sync.get(SYNC_DEFAULTS, sync => {
      const syncError = chrome.runtime.lastError;
      chrome.storage.local.get(LOCAL_DEFAULTS, local => {
        if (syncError || chrome.runtime.lastError || !sync || !local) return;
        for (const button of buttons) button.setAttribute('aria-pressed', String(matches(PRESETS[button.dataset.preset], sync, local)));
      });
    });
  }
  function apply(name) {
    const preset = PRESETS[name];
    if (!preset) return;
    for (const button of buttons) button.disabled = true;
    chrome.storage.sync.get({uiVersion: 0}, current => {
    // Never lowers the settings version (a later version's migration must not run again).
    const sync = {...preset.sync, uiVersion: Math.max(Number(preset.sync.uiVersion) || 0, Number(chrome.runtime.lastError ? 0 : current?.uiVersion) || 0)};
    chrome.storage.sync.set(sync, () => {
      const syncError = chrome.runtime.lastError;
      chrome.storage.local.set(preset.local, () => {
        const error = syncError || chrome.runtime.lastError;
        for (const button of buttons) button.disabled = false;
        if (error) { if (status) status.textContent = '切り替えられませんでした。もう一度お試しください。'; return; }
        try { sessionStorage.setItem('ytmlsPresetApplied', preset.label); } catch (_) {}
        location.reload();
      });
    });
    });
  }
  for (const button of buttons) button.addEventListener('click', () => apply(button.dataset.preset));
  let applied = '';
  try { applied = sessionStorage.getItem('ytmlsPresetApplied') || ''; sessionStorage.removeItem('ytmlsPresetApplied'); } catch (_) {}
  if (applied && status) status.textContent = `「${applied}」に切り替えました`;
  chrome.storage.onChanged.addListener(mark);
  mark();
  globalThis.ytmlsSettingsPresets = Object.freeze({PRESETS, matches});
})();
