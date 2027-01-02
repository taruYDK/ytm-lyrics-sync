// 長押しで早送り・巻き戻し: 次へ／前へ held down runs through the song, forwards or back, until let go.
// A short press is the song change it always was. The time it has come to shows at the button.
const SCAN_AFTER_MS = 450;
const SCAN_TICK_MS = 250;
const SCAN_SECONDS = 2.5; // each tick: ten times the song's own speed
const SCAN_FASTER_AFTER_MS = 2500; // … twenty times, once held this long
const SCAN_END_GAP = 2; // the song is not run over its end into the next one
function bindHoldScan(el, direction) {
  let waiting = 0;
  let ticking = 0;
  let scan = null;
  let scanned = false;
  const stop = () => {
    clearTimeout(waiting);
    clearInterval(ticking);
    if (!scan) return;
    // Where it was let go, if the player was still busy with the place before.
    if (scan.time !== scan.sent && scan.song === lastSnapshot.videoId) seekPlayback(scan.time);
    scan = null;
    removeEventListener('blur', stop);
    hideTip();
  };
  const tick = () => {
    // Another song, or the button went (the fullscreen closed).
    if (!el.isConnected || scan.song !== lastSnapshot.videoId) {
      scan.sent = scan.time;
      stop();
      return;
    }
    const faster = performance.now() - scan.from > SCAN_FASTER_AFTER_MS ? 2 : 1;
    const end = Math.max(scan.start, scan.duration - SCAN_END_GAP);
    scan.time = Math.min(end, Math.max(0, scan.time + direction * SCAN_SECONDS * faster));
    if (scan.time !== scan.sent && !video?.seeking) {
      scan.sent = scan.time;
      seekPlayback(scan.time);
    }
    const rect = el.getBoundingClientRect();
    // In the fullscreen the song's line is right under the buttons: above them there.
    const y = el.closest('#ytmls-fullscreen') ? rect.top - 30 : (tipAbove(el) ?? rect.bottom + 10);
    showTip(formatTime(scan.time), rect.left + rect.width / 2, y, 0, el);
  };
  const start = pointerId => {
    const {time, duration} = playbackPosition();
    if (!Number.isFinite(time) || !(duration > 0) || !el.isConnected) return;
    scanned = true;
    scan = {song: lastSnapshot.videoId, time, sent: time, start: time, duration, from: performance.now()};
    // Held on, also when the pointer slips off the small button.
    try {
      el.setPointerCapture(pointerId);
    } catch (_) {}
    addEventListener('blur', stop);
    ticking = setInterval(tick, SCAN_TICK_MS);
    tick();
  };
  el.addEventListener('pointerdown', event => {
    stop();
    scanned = false;
    if (event.button !== 0) return;
    waiting = setTimeout(() => start(event.pointerId), SCAN_AFTER_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, stop);
  // Before it ran: a press that leaves the button is given up, as for any button.
  el.addEventListener('pointerleave', () => {
    if (!scan) clearTimeout(waiting);
  });
  el.addEventListener('contextmenu', event => {
    if (scan) event.preventDefault();
  });
  // The click that ends a hold does not change the song. (A key's has no detail: after a hold broken off
  // without a click, the next key press was taken for it.)
  el.addEventListener(
    'click',
    event => {
      const ended = scanned && event.detail > 0;
      scanned = false;
      if (!ended) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
  return el;
}
