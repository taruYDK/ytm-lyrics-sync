// The update check behind every YouTube Music tab (background service worker). When YouTube Music
// opens, update-notice.js asks for it; GitHub's public API is asked for the latest release at most
// once every 12 hours (an hour after a failure), only while 新しいバージョンを確認 is on, and the
// answer is kept where the settings page (update-check.js) keeps it: ytmlsUpdateLatest.
const YTMLS_UPDATE_API = 'https://api.github.com/repos/taruYDK/ytm-lyrics-sync/releases/latest';
const YTMLS_UPDATE_RELEASES = 'https://github.com/taruYDK/ytm-lyrics-sync/releases';
const YTMLS_UPDATE_EVERY = 12 * 3600 * 1000;
const YTMLS_UPDATE_RETRY = 3600 * 1000;
let ytmlsUpdateRunning = null;
async function ytmlsCheckForUpdate() {
  const stored = await chrome.storage.local.get({ytmlsUpdateCheckEnabled: true, ytmlsUpdateLatest: null});
  if (stored.ytmlsUpdateCheckEnabled === false) return stored.ytmlsUpdateLatest;
  const latest = stored.ytmlsUpdateLatest;
  const age = latest?.checkedAt ? Date.now() - latest.checkedAt : Infinity;
  if (age >= 0 && age < (latest?.error ? YTMLS_UPDATE_RETRY : YTMLS_UPDATE_EVERY)) return latest;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let next;
  try {
    const res = await fetch(YTMLS_UPDATE_API, {
      headers: {Accept: 'application/vnd.github+json'},
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    next = {
      version: String(data.tag_name || data.name || ''),
      url: /^https:\/\/github\.com\//.test(String(data.html_url || '')) ? String(data.html_url) : YTMLS_UPDATE_RELEASES,
      checkedAt: Date.now()
    };
  } catch (_) {
    // Keep the last answer (if any) and mark the failure: the settings page then says it could not
    // check (not 最新です with the time of the failure), and it is tried again after an hour.
    next = {...(latest || {}), checkedAt: Date.now(), error: true};
  } finally {
    clearTimeout(timer);
  }
  await chrome.storage.local.set({ytmlsUpdateLatest: next});
  return next;
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'YTMLS_UPDATE_CHECK' || sender.id !== chrome.runtime.id) return;
  ytmlsUpdateRunning ||= ytmlsCheckForUpdate().finally(() => {
    ytmlsUpdateRunning = null;
  });
  ytmlsUpdateRunning.then(
    latest => sendResponse({ok: true, latest}),
    () => sendResponse({ok: false})
  );
  return true;
});
