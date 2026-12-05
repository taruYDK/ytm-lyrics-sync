// Settings: a small accent dot on every setting changed from its standard value, and on its
// category in the sidebar, so "where did I change that?" is answered at a glance. It reads the
// switches and lists as they are shown (each settings script fills its own), so it needs no
// storage of its own.
(() => {
  'use strict';
  // The standard value of each control as shown (a switch's checked state, a list's or slider's value).
  const STANDARD = {
    fontSizeSelect: '32', focusFadeToggle: true, readingJapaneseToggle: true, readingEnglishToggle: true,
    trackingToggle: true, wordTrackingStyleSelect: 'smooth', wordGlowToggle: true, trackingPosition: '42',
    manualScrollReturnMs: '3500', autoLyricsOnIdleToggle: true,
    reduceEffectsToggle: false, playerBarCustomToggle: true, depthAnimationToggle: true, fadeOnPauseToggle: true, extraMotionToggle: true,
    musicGlassQuickToggle: true, appleShellToggle: true, appleAmbientToggle: true, appleSideAutohideToggle: true, appleAlbumButtonsToggle: true,
    ytmCommentsToggle: false, musicGlassScrollbarToggle: false, musicGlassArtworkToggle: true, musicGlassDislikeToggle: false, musicGlassIntensity: '65',
    prefetchNextLyricsToggle: true,
  };
  function changed(control, standard) {
    return typeof standard === 'boolean' ? control.checked !== standard : String(control.value) !== standard;
  }
  function rowOf(control) {
    const row = control.closest('.setting-row');
    if (row) return row;
    const before = control.previousElementSibling;
    return before?.classList.contains('setting-row') ? before : null;
  }
  function update() {
    for (const [id, standard] of Object.entries(STANDARD)) {
      const control = document.getElementById(id);
      const row = control && rowOf(control);
      if (!row) continue;
      // Still loading (disabled until its saved value arrives): not judged yet.
      const isChanged = !control.disabled && changed(control, standard);
      if (row.classList.contains('is-changed') !== isChanged) row.classList.toggle('is-changed', isChanged);
      if (isChanged) row.dataset.changedTitle = '標準から変更しています';
      else delete row.dataset.changedTitle;
    }
    for (const link of document.querySelectorAll('.settings-nav a[href^="#"]')) {
      const target = document.getElementById(link.getAttribute('href').slice(1));
      const has = Boolean(target?.querySelector('.setting-row.is-changed'));
      if (link.classList.contains('has-changes') !== has) link.classList.toggle('has-changes', has);
      const label = has ? '標準から変えた項目があります' : '';
      if ((link.getAttribute('aria-description') || '') !== label) { if (label) link.setAttribute('aria-description', label); else link.removeAttribute('aria-description'); }
    }
  }
  let queued = false;
  const later = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; update(); }, 60); };
  document.addEventListener('change', later, true);
  document.addEventListener('input', later, true);
  chrome.storage.onChanged.addListener(later);
  // The saved values arrive a moment after opening (and switches are enabled when they do).
  new MutationObserver(later).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['disabled']});
  for (const ms of [150, 600, 1500]) setTimeout(update, ms);
  globalThis.ytmlsSettingsChanged = Object.freeze({STANDARD, update});
})();
