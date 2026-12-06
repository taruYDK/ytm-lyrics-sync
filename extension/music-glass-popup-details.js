// 表示の詳細設定: テーマ設定を初期値に戻す (the theme keys only, including the jacket background).
(() => {
  const reset = document.getElementById('musicGlassReset');
  const status = document.getElementById('musicGlassQuickStatus');
  if (!reset) return;
  const defaults = {musicGlassEnabled:true,musicGlassArtwork:true,musicGlassIntensity:65,musicGlassHideScrollbar:false,musicGlassHideDislike:false,musicGlassLightweight:false};
  reset.disabled = false;
  reset.addEventListener('click', () => {
    reset.disabled = true;
    chrome.storage.local.set(defaults, () => {
      reset.disabled = false;
      if (chrome.runtime.lastError) { status.textContent = 'リセットできませんでした。再度お試しください。'; return; }
      const quick = document.getElementById('musicGlassQuickToggle'); if (quick) quick.checked = true;
      const bar = document.getElementById('musicGlassScrollbarToggle'); if (bar) bar.checked = false;
      status.textContent = '';
    });
  });
})();
