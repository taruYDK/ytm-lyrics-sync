// ---------- Fade out when pausing (設定 → 再生バー・演出 → 止めるときに音を小さく) ----------
// The fading itself is done by the player bridge (player-bridge.js), where every pause from the
// extension goes; this tells it whether to (chrome.storage.local ytmlsFadeOnPause, on by default).
function initFadeOnPause() {
 const send = value => {
  sendToPlayerBridge({type: 'fade-config', enabled: value !== false});
  if (typeof sleepTimerFadeOn !== 'undefined') sleepTimerFadeOn = value !== false;
 };
 try {
  chrome.storage.local.get({ytmlsFadeOnPause: true}, data => { if (!chrome.runtime.lastError) send(data.ytmlsFadeOnPause); });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.ytmlsFadeOnPause) send(changes.ytmlsFadeOnPause.newValue); });
 } catch (_) {}
}
