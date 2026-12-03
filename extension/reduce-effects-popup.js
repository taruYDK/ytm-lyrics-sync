// The settings page's 「動きと効果を減らす」: the light mode (musicGlassLightweight →
// html.ytmls-lyrics-motion-lightweight, display-class-settings.js). It stops the blur, the moving
// backgrounds and the lyrics' and menus' motion everywhere; the separate animation switches below
// stay as they are and apply again when it is turned off.
(() => {
  'use strict';
  const key = 'musicGlassLightweight';
  const toggle = document.getElementById('reduceEffectsToggle');
  const status = document.getElementById('reduceEffectsStatus');
  if (!toggle) return;
  const others = ['depthAnimationToggle', 'extraMotionToggle'].map(id => document.getElementById(id)?.closest('.setting-row')).filter(Boolean);
  let saved = false, revision = 0;
  const render = value => {
    saved = value === true;
    toggle.checked = saved;
    // The switches it overrides look set aside while it is on (they can still be changed).
    for (const row of others) row.classList.toggle('is-overridden', saved);
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key]) { revision++; render(changes[key].newValue); }
  });
  const start = revision;
  chrome.storage.local.get({[key]: false}, data => {
    if (chrome.runtime.lastError) { status.textContent = '読み込みに失敗しました。設定画面を開き直してください。'; return; }
    if (revision === start) render(data[key]);
    toggle.disabled = false;
  });
  toggle.addEventListener('change', () => {
    const value = toggle.checked;
    toggle.disabled = true;
    chrome.storage.local.set({[key]: value}, () => {
      toggle.disabled = false;
      if (chrome.runtime.lastError) { render(saved); status.textContent = '保存できませんでした。もう一度お試しください。'; return; }
      render(value);
      status.textContent = value ? '動きと効果を減らしました。' : '動きと効果を元に戻しました。';
    });
  });
})();
