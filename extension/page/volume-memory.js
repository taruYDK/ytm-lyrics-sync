// Volume memory: YouTube Music starts with the volume (and mute) it was last left at.
//
// YouTube Music saves the volume only when its own slider is moved, so a volume set any other way
// (this extension's slider, mute) was lost on a reload. Three steps:
//   1. Remember: every change of the player's volume or mute (from any control) is kept here, in this
//      site's localStorage (read without waiting, unlike chrome.storage).
//   2. Before YouTube Music starts (this script runs at document_start, before the page's scripts),
//      that value is written into YouTube Music's own saved volume (yt-player-volume), which it reads
//      when it starts. So it simply starts at the right volume, with no fight afterwards.
//   3. A safety net: once a song is playing, if the volume is still not the remembered one, it is set
//      once (and once more if YouTube Music changes it again within a few seconds). Anything the person
//      does to the volume ends this at once; their change always wins.
// The pause fade (player-bridge.js) moves only the media element's volume, never the player's, so
// it is never remembered.
(() => {
  'use strict';
  if (globalThis.ytmlsVolumeMemory) return;
  const OWN_KEY = 'ytmlsVolumeMemoryV1';
  const YTM_KEY = 'yt-player-volume';
  const DAY = 24 * 3600 * 1000;
  const SAVE_DELAY = 500;
  const CHECK_DELAY = 600;
  const WATCH_MS = 5000;

  const valid = v => v && Number.isFinite(v.volume) && v.volume >= 0 && v.volume <= 100 && typeof v.muted === 'boolean';
  function readOwn() {
    try {
      const v = JSON.parse(localStorage.getItem(OWN_KEY) || 'null');
      return valid(v) ? {volume: Math.round(v.volume), muted: v.muted} : null;
    } catch (_) {
      return null;
    }
  }
  function writeOwn(v) {
    try {
      localStorage.setItem(OWN_KEY, JSON.stringify({volume: v.volume, muted: v.muted, at: Date.now()}));
      return true;
    } catch (_) {
      return false;
    }
  }
  function readYtm(area) {
    try {
      const entry = JSON.parse(area.getItem(YTM_KEY) || 'null');
      const data = entry && typeof entry.data === 'string' ? JSON.parse(entry.data) : null;
      return data && Number.isFinite(data.volume)
        ? {volume: Math.round(data.volume), muted: Boolean(data.muted)}
        : null;
    } catch (_) {
      return null;
    }
  }
  // In YouTube Music's own shape: {data: '{"volume":N,"muted":B}', creation, expiration} (the session
  // copy has no expiration). Fields it keeps there besides these two are left as they are.
  function writeYtm(v) {
    const now = Date.now();
    for (const [area, lasting] of [
      [localStorage, true],
      [sessionStorage, false]
    ]) {
      try {
        let entry = null;
        let data = {};
        try {
          entry = JSON.parse(area.getItem(YTM_KEY) || 'null');
        } catch (_) {}
        try {
          data = entry && typeof entry.data === 'string' ? JSON.parse(entry.data) || {} : {};
        } catch (_) {}
        const next = entry && typeof entry === 'object' ? entry : {};
        next.data = JSON.stringify({...data, volume: v.volume, muted: v.muted});
        next.creation = now;
        if (lasting || 'expiration' in next) next.expiration = now + 30 * DAY;
        area.setItem(YTM_KEY, JSON.stringify(next));
      } catch (_) {}
    }
  }

  // ---------- 2. before YouTube Music starts ----------
  const remembered = readOwn();
  const debug = {
    remembered,
    ytmBefore: readYtm(localStorage),
    primed: false,
    startedAt: null,
    fixes: 0,
    saves: 0,
    last: null,
    ended: ''
  };
  if (remembered) {
    writeYtm(remembered);
    debug.primed = true;
  }

  const bridge = globalThis.ytmlsBridge;
  let saved = remembered;
  let seen = null;
  let saveTimer = 0;
  // 'check': waiting for the first song to play, then the safety net. 'live': remembering changes.
  let phase = remembered ? 'check' : 'live';
  let watchUntil = 0;
  let fixedOnce = false;
  let lastFixAt = -Infinity;
  const same = (a, b) => a && b && a.volume === b.volume && a.muted === b.muted;

  function endCheck(reason) {
    if (phase !== 'check') return;
    phase = 'live';
    debug.ended = reason;
    // What it is now is what the person has (their own change, or the remembered one in place).
    if (seen && !same(seen, saved)) scheduleSave();
  }
  // Asked at every player report (some 30 a second) until it is saved: set once. Started over each
  // time, it never came while a song played.
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      if (phase !== 'live' || !seen || same(seen, saved)) return;
      saved = {...seen};
      if (writeOwn(saved)) debug.saves++;
    }, SAVE_DELAY);
  }
  // Save at once when the page goes away (a change in its last half second is not lost).
  function flushSave() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (phase === 'live' && seen && !same(seen, saved)) {
      saved = {...seen};
      if (writeOwn(saved)) debug.saves++;
    }
  }
  addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushSave();
  });

  // ---------- 3. the safety net ----------
  function fix(now) {
    if (!bridge || !saved || !seen) return;
    debug.fixes++;
    lastFixAt = now;
    // Marked, so these are not taken for the person's own change (onSend below).
    // Setting a volume above 0 also unmutes (player-bridge.js), so mute is checked after it.
    let muted = seen.muted;
    if (seen.volume !== saved.volume) {
      bridge.send({type: 'set-volume', payload: {volume: saved.volume}, fromVolumeMemory: true});
      if (saved.volume > 0) muted = false;
    }
    if (muted !== saved.muted) bridge.send({type: 'toggle-mute', fromVolumeMemory: true});
  }
  function onSnapshot(p) {
    if (!Number.isFinite(p?.volume) || typeof p.muted !== 'boolean') return;
    const now = performance.now();
    seen = {volume: Math.round(p.volume), muted: p.muted};
    debug.last = seen;
    if (phase === 'live') {
      if (!same(seen, saved)) scheduleSave();
      return;
    }
    // Waiting for a song to play (YouTube Music applies its own starting volume around then).
    if (debug.startedAt === null) {
      if (p.playerState !== 1) return;
      debug.startedAt = now;
      watchUntil = now + CHECK_DELAY + WATCH_MS;
      return;
    }
    if (now < debug.startedAt + CHECK_DELAY) return;
    if (same(seen, saved)) {
      if (now >= watchUntil) endCheck(fixedOnce ? 'fixed' : 'already right');
      return;
    }
    if (now >= watchUntil) {
      endCheck('watch over');
      return;
    }
    // Not right: set it (twice at most, at least a second apart, so the setting has time to show).
    if (debug.fixes < 2 && now - lastFixAt > 1000) {
      fixedOnce = true;
      fix(now);
    }
  }
  bridge?.listen(message => {
    if (message?.type === 'snapshot') onSnapshot(message.payload);
  });

  // The person's own volume controls end the safety net at once: this extension's slider and mute
  // button (they also go through set-volume / toggle-mute below), and YouTube Music's volume control.
  bridge?.onSend(message => {
    if ((message?.type === 'set-volume' || message?.type === 'toggle-mute') && !message.fromVolumeMemory) {
      endCheck('person (extension control)');
    }
  });
  const volumeControl =
    '.ytmls-am-volume, ytmusic-player-bar :is(#volume-slider, #expand-volume-slider, .volume, #expand-volume), .ytMusicMiniPlayerVolumeWrapper, tp-yt-paper-slider#volume-slider';
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    addEventListener(
      type,
      event => {
        if (phase !== 'check') return;
        if (event.composedPath?.().some(el => el instanceof Element && el.matches(volumeControl))) {
          endCheck('person (volume control)');
        }
      },
      {capture: true, passive: true}
    );
  }

  globalThis.ytmlsVolumeMemory = Object.freeze({
    debugLine() {
      const v = x => (x ? `${x.volume}${x.muted ? ' muted' : ''}` : '-');
      return `remembered=${v(debug.remembered)} ytmBefore=${v(debug.ytmBefore)} primed=${debug.primed} now=${v(debug.last)} saved=${v(saved)} phase=${phase}${debug.ended ? `(${debug.ended})` : ''} fixes=${debug.fixes} saves=${debug.saves}`;
    }
  });
})();
