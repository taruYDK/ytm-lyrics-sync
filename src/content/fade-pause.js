// ---------- Fade out when pausing (設定 → 再生バー・演出 → 止めるときに音を小さく) ----------
// The fading itself is done by the player bridge (player-bridge.js), where every pause from the
// extension goes; this tells it whether to (chrome.storage.local ytmlsFadeOnPause, on by default).
let fadeOnPauseValue = true;
function initFadeOnPause() {
 const send = value => {
  sendToPlayerBridge({type: 'fade-config', enabled: value !== false});
  if (typeof sleepTimerFadeOn !== 'undefined') sleepTimerFadeOn = value !== false;
 };
 try {
  chrome.storage.local.get({ytmlsFadeOnPause: true}, data => {
   if (chrome.runtime.lastError) return;
   fadeOnPauseValue = data.ytmlsFadeOnPause;
   send(fadeOnPauseValue);
   // Sent again once the player bridge is answering (it may not have been listening yet).
   if (typeof ytmlsBridge !== 'undefined') {
    const stop = ytmlsBridge.listen(message => { if (message?.type !== 'snapshot') return; stop?.(); send(fadeOnPauseValue); });
   }
  });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.ytmlsFadeOnPause) { fadeOnPauseValue = changes.ytmlsFadeOnPause.newValue; send(fadeOnPauseValue); } });
 } catch (_) {}
}
