// The extension was put in or reloaded (the extensions page's 再読み込み, a new version): a YouTube Music
// tab that is open still runs the old one, cut off from it, until the page is reloaded. Done here for
// every such tab. The song and its place come back by themselves (src/content/after-reload.js, noted by
// the old one as its page goes away).
chrome.runtime.onInstalled.addListener(async ({reason}) => {
  // Not when only the browser was updated: it opens its tabs anew by itself.
  if (reason !== 'install' && reason !== 'update') return;
  for (const tab of await chrome.tabs.query({url: 'https://music.youtube.com/*'})) {
    // Put to sleep by the browser (loaded anew when it is looked at), or just being opened: they get the
    // new one by themselves.
    if (tab.discarded || tab.status === 'loading') continue;
    chrome.scripting
      .executeScript({target: {tabId: tab.id}, func: askPageToReload})
      .catch(() => chrome.tabs.reload(tab.id).catch(() => {}));
  }
});
// Runs in the tab. The old extension's part there still hears the page: it reloads without YouTube Music's
// "サイトから移動しますか？" (reloadMusicPage). Nobody there to hear it: reloaded here.
function askPageToReload() {
  document.dispatchEvent(new Event('ytmls-extension-reloaded'));
  setTimeout(() => {
    if (!document.documentElement.dataset.ytmlsReloading) location.reload();
  }, 1500);
}
