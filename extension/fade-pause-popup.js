// The settings page's 「止めるときに音を小さく」 (ytmlsFadeOnPause, on by default; fade-pause.js).
(() => {
  'use strict';
  const key = 'ytmlsFadeOnPause';
  const toggle = document.getElementById('fadeOnPauseToggle');
  const status = document.getElementById('fadeOnPauseStatus');
  if (!toggle) return;
  let saved = true;
  const render = value => { saved = value !== false; toggle.checked = saved; };
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[key]) render(changes[key].newValue); });
  chrome.storage.local.get({[key]: true}, data => {
    if (chrome.runtime.lastError) { status.textContent = '読み込みに失敗しました。設定画面を開き直してください。'; return; }
    render(data[key]); toggle.disabled = false;
  });
  toggle.addEventListener('change', () => {
    const value = toggle.checked; toggle.disabled = true;
    chrome.storage.local.set({[key]: value}, () => {
      toggle.disabled = false;
      if (chrome.runtime.lastError) { render(saved); status.textContent = '保存できませんでした。もう一度お試しください。'; return; }
      render(value); status.textContent = '';
    });
  });
})();
