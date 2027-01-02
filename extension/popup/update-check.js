// Tells you in the settings when a newer version is on GitHub (the extension is installed from its
// Releases page, so the browser does not update it; YouTube Music shows it too: update-notice.js
// and update-service.js). When the settings open, the latest release is asked for at most once
// every 12 hours (GitHub's public API, no account), and can be checked at once with 今すぐ確認.
// It can be switched off; then nothing is sent.
(() => {
  'use strict';
  const REPO = 'taruYDK/ytm-lyrics-sync';
  const API = `https://api.github.com/repos/${REPO}/releases/latest`;
  const NEWEST = `https://github.com/${REPO}/releases/latest`; // the newest as it is pressed (update-notice.js)
  const EVERY = 12 * 3600 * 1000;
  const status = document.getElementById('updateStatus');
  const title = document.getElementById('updateTitle');
  const checkNow = document.getElementById('updateCheckNow');
  const download = document.getElementById('updateDownload');
  const toggle = document.getElementById('updateCheckToggle');
  const pill = document.getElementById('updatePill');
  const current = chrome.runtime.getManifest().version;

  // "v3.6.0" / "3.6" → [3, 6, 0]; newer when the first differing number is larger.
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
  const say = text => {
    if (status) status.textContent = text;
  };
  function render(latest, enabled) {
    const newer = Boolean(enabled && latest?.version && isNewer(latest.version, current));
    if (pill) {
      pill.hidden = !newer;
      if (newer) {
        pill.href = NEWEST;
        pill.textContent = 'アップデートあり';
      }
    }
    // With a newer version out, the row is about that: its button downloads instead of checking.
    if (title) title.textContent = newer ? '新しいバージョンがあります' : '新しいバージョン';
    if (checkNow) checkNow.hidden = newer;
    if (download) {
      download.hidden = !newer;
      download.href = NEWEST;
    }
    if (!enabled) {
      say('確認しない設定です。');
      return;
    }
    if (!latest?.version) {
      say(latest?.error ? '確認できませんでした。あとで試してください。' : 'まだ確認していません。');
      return;
    }
    const when = latest.checkedAt
      ? new Date(latest.checkedAt).toLocaleString('ja-JP', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      : '';
    if (newer) {
      // The number of the new one is not said: a still newer one may be out since, and the button opens that.
      say(`今は v${current}`);
    } else if (latest.error) {
      say('確認できませんでした。あとで試してください。');
    } else {
      say(`最新です（v${current}）${when ? `・${when} に確認` : ''}`);
    }
  }
  async function fetchLatest() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(API, {
        headers: {Accept: 'application/vnd.github+json'},
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        version: String(data.tag_name || data.name || ''),
        checkedAt: Date.now()
      };
    } finally {
      clearTimeout(timer);
    }
  }
  async function check(force) {
    const stored = await chrome.storage.local.get({ytmlsUpdateCheckEnabled: true, ytmlsUpdateLatest: null});
    const enabled = stored.ytmlsUpdateCheckEnabled !== false;
    if (toggle) {
      toggle.checked = enabled;
      toggle.disabled = false;
    }
    if (checkNow) checkNow.disabled = !enabled;
    let latest = stored.ytmlsUpdateLatest;
    render(latest, enabled);
    if (!enabled) return;
    // After a failure, an hour before asking again (as the background does), not on every open.
    if (
      !force &&
      latest?.checkedAt &&
      Date.now() >= latest.checkedAt &&
      Date.now() - latest.checkedAt < (latest.error ? 3600 * 1000 : EVERY)
    ) {
      return;
    }
    if (checkNow) checkNow.disabled = true;
    say('確認しています…');
    try {
      latest = await fetchLatest();
    } catch (_) {
      // A failed check says so (it showed 最新です with the time of the failure when an earlier check had
      // worked); the version from that earlier check is kept, so アップデートあり still shows if it was newer.
      latest = {...(latest || {}), error: true, checkedAt: Date.now()};
    }
    try {
      await chrome.storage.local.set({ytmlsUpdateLatest: latest});
    } catch (_) {
      // Not kept (it is asked again next time): the answer still shows, and 今すぐ確認 comes back.
    }
    // Switched off while it was asking: 確認しない設定です stays.
    if (toggle && !toggle.checked) return;
    if (checkNow) checkNow.disabled = false;
    render(latest, true);
  }
  globalThis.ytmlsShowUpdateState = () => void check(false); // backup-view.js: after a restore there
  checkNow?.addEventListener('click', () => {
    void check(true);
  });
  toggle?.addEventListener('change', async () => {
    let failed = false;
    try {
      await chrome.storage.local.set({ytmlsUpdateCheckEnabled: toggle.checked});
    } catch (_) {
      failed = true;
    }
    // Not saved: the switch goes back to what is (check reads it again), and it says so.
    await check(false);
    if (failed) say('保存できませんでした。もう一度お試しください。');
  });
  void check(false);
})();
