// "アップデートあり" on YouTube Music itself (home, lyrics, any page), not only in the settings:
// when GitHub has a newer version than the one installed, a small capsule sits in the toolbar,
// left of the volume (without the Mac-style screen, in YouTube Music's own top bar beside its
// account button). It opens the
// download page; its × hides it until the next version comes out. The check itself runs in the
// background (update-service.js), at most every 12 hours, and not at all while
// 新しいバージョンを確認 is off.
(() => {
  'use strict';
  if (window.top !== window) return;
  const current = chrome.runtime.getManifest().version;
  const RELEASES = 'https://github.com/taruYDK/ytm-lyrics-sync/releases';
  const parts = v =>
    String(v || '')
      .replace(/^v/i, '')
      .split(/[.\-+]/)
      .slice(0, 4)
      .map(n => parseInt(n, 10) || 0);
  function isNewer(latest, installed) {
    const a = parts(latest);
    const b = parts(installed);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
  }
  const plain = v => String(v || '').replace(/^v/i, '');
  let state = {enabled: true, latest: null, dismissed: '', extension: true};
  let pill = null;

  function wanted() {
    const v = state.latest?.version;
    return Boolean(state.extension && state.enabled && v && isNewer(v, current) && plain(state.dismissed) !== plain(v));
  }
  function build() {
    pill = document.createElement('div');
    pill.id = 'ytmls-update-notice';
    pill.setAttribute('role', 'status');
    pill.innerHTML =
      '<a class="ytmls-update-link" target="_blank" rel="noopener"><span class="ytmls-update-dot" aria-hidden="true"></span><span class="ytmls-update-text">アップデートあり</span></a><button type="button" class="ytmls-update-close" aria-label="このバージョンの通知を閉じる"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg></button>';
    pill.querySelector('.ytmls-update-close').addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const version = plain(state.latest?.version);
      state.dismissed = version;
      chrome.storage.local.set({ytmlsUpdateDismissed: version});
      render();
    });
    return pill;
  }
  // In the Mac-style toolbar, left of the volume; else in YouTube Music's own top bar, beside its
  // account button.
  function place() {
    if (!pill) return;
    // Only while the Mac-style screen is on: switched off (or inactive) its toolbar stays in the page,
    // hidden, and the capsule would be hidden with it.
    const right = document.documentElement?.classList.contains('ytmls-am')
      ? document.querySelector('#ytmls-am .ytmls-am-right')
      : null;
    if (right) {
      // First in the group, left of the volume: appearing there moves nothing that is already in
      // place (beside the account button it pushed the volume slider along each time).
      if (right.firstElementChild !== pill) right.prepend(pill);
      pill.classList.add('in-toolbar');
      pill.classList.remove('in-navbar');
      return;
    }
    pill.classList.remove('in-toolbar');
    // Without it: in YouTube Music's own top bar, before the account button; failing that, fixed at
    // the top right.
    const settings = document.querySelector('ytmusic-nav-bar ytmusic-settings-button');
    if (settings?.parentElement) {
      if (pill.nextElementSibling !== settings) settings.parentElement.insertBefore(pill, settings);
      pill.classList.add('in-navbar');
    } else {
      if (pill.parentElement !== document.body) document.body.append(pill);
      pill.classList.remove('in-navbar');
    }
  }
  function render() {
    if (!wanted()) {
      pill?.remove();
      return;
    }
    if (!pill) build();
    const v = plain(state.latest.version);
    const link = pill.querySelector('.ytmls-update-link');
    link.href = /^https:\/\/github\.com\//.test(String(state.latest.url || '')) ? state.latest.url : RELEASES;
    link.title = `新しいバージョン v${v} があります（今は v${current}）。押すとダウンロードページを開きます。`;
    place();
  }
  chrome.storage.local.get(
    {ytmlsUpdateCheckEnabled: true, ytmlsUpdateLatest: null, ytmlsUpdateDismissed: ''},
    stored => {
      state = {
        ...state,
        enabled: stored.ytmlsUpdateCheckEnabled !== false,
        latest: stored.ytmlsUpdateLatest,
        dismissed: stored.ytmlsUpdateDismissed || ''
      };
      render();
      // Ask the background to check (it decides whether it is time to).
      try {
        chrome.runtime.sendMessage({type: 'YTMLS_UPDATE_CHECK'}, () => void chrome.runtime.lastError);
      } catch (_) {}
    }
  );
  chrome.storage.sync?.get({enabled: true}, stored => {
    state.extension = stored.enabled !== false;
    render();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enabled) state.extension = changes.enabled.newValue !== false;
    if (area === 'local') {
      if (changes.ytmlsUpdateCheckEnabled) state.enabled = changes.ytmlsUpdateCheckEnabled.newValue !== false;
      if (changes.ytmlsUpdateLatest) state.latest = changes.ytmlsUpdateLatest.newValue;
      if (changes.ytmlsUpdateDismissed) state.dismissed = changes.ytmlsUpdateDismissed.newValue || '';
    }
    render();
  });
  // The toolbar is built (and rebuilt), shown and hidden by apple-shell.js: keep the capsule where
  // it can be seen. Only while there is one to show.
  setInterval(() => {
    if (pill && wanted() && !document.hidden) place();
  }, 2000);
  // A tab left open for days asks again now and then (the background checks at most every 12 h).
  const askAgain = () => {
    try {
      chrome.runtime.sendMessage({type: 'YTMLS_UPDATE_CHECK'}, () => void chrome.runtime.lastError);
    } catch (_) {}
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) askAgain();
  });
  setInterval(askAgain, 3600 * 1000);
  globalThis.ytmlsUpdateNotice = {isNewer};
})();
