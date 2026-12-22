// Settings: one アニメーション switch. It saves both motion settings the page reads
// (display-class-settings.js): opening/closing the player page, and the smaller movements
// (the glow on a pressed lyric line, the cover and menus). It shows on only while both are on.
(() => {
  'use strict';
  const keys = ['ytmlsDepthAnimationEnabled', 'ytmlsExtraMotionEnabled'];
  const toggle = document.getElementById('motionToggle');
  const status = document.getElementById('motionStatus');
  let saved = true;
  let rev = 0;
  let clearTimer = 0;
  const render = data => {
    saved = keys.every(key => data[key] !== false);
    toggle.checked = saved;
  };
  const values = {};
  // A confirmation clears itself after a moment; a problem stays until the next change.
  function say(text, lasting) {
    clearTimeout(clearTimer);
    status.textContent = text;
    if (!lasting) {
      clearTimer = setTimeout(() => {
        status.textContent = '';
      }, 3000);
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !keys.some(key => changes[key])) return;
    rev++;
    for (const key of keys) if (changes[key]) values[key] = changes[key].newValue;
    render(values);
  });
  const start = rev;
  chrome.storage.local.get(Object.fromEntries(keys.map(key => [key, true])), data => {
    if (chrome.runtime.lastError) {
      say('読み込みに失敗しました。設定画面を開き直してください。', true);
      return;
    }
    for (const key of keys) if (!(key in values)) values[key] = data[key];
    if (rev === start) render(values);
    toggle.disabled = false;
  });
  toggle.addEventListener('change', () => {
    const on = toggle.checked;
    toggle.disabled = true;
    chrome.storage.local.set(Object.fromEntries(keys.map(key => [key, on])), () => {
      toggle.disabled = false;
      if (chrome.runtime.lastError) {
        render(values);
        say('保存できませんでした。もう一度お試しください。', true);
        return;
      }
      for (const key of keys) values[key] = on;
      render(values);
      say(on ? 'アニメーションをオンにしました。' : 'アニメーションをオフにしました。');
    });
  });
})();
