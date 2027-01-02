// 背景を最初の状態に戻す: the settings under 背景 only.
(() => {
  const reset = document.getElementById('musicGlassReset');
  const status = document.getElementById('musicGlassQuickStatus');
  if (!reset) return;
  // appleAmbientEnabled too: ジャケット背景 is the two keys together, and its default 動く needs both on.
  const defaults = {
    musicGlassEnabled: true,
    musicGlassArtwork: true,
    appleAmbientEnabled: true,
    musicGlassIntensity: 65
  };
  reset.disabled = false;
  reset.addEventListener('click', () => {
    reset.disabled = true;
    chrome.storage.local.set(defaults, () => {
      reset.disabled = false;
      if (chrome.runtime.lastError) {
        status.textContent = 'リセットできませんでした。再度お試しください。';
        return;
      }
      const quick = document.getElementById('musicGlassQuickToggle');
      if (quick) quick.checked = true;
      // 背景の明るさ is kept with the other settings: put back by its own control, which saves it.
      const light = document.getElementById('backdropLight');
      if (light && light.value !== 'normal') {
        light.value = 'normal';
        light.dispatchEvent(new Event('change'));
      }
      status.textContent = '';
    });
  });
})();
