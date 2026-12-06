// YT Music 歌詞シンクロ - player bridge v2.0.0
// MAIN world から YouTube Music プレイヤー本体の状態を毎フレーム取得する。
(() => {
  'use strict';
  // Talks to the extension only through events named with a key traded before the page's
  // scripts run (see bridge-channel.js). Built-ins are captured now, so later page scripts
  // cannot patch them to read or fake the messages.
  const ATTR = 'data-ytmls-bridge-key';
  const dispatch = EventTarget.prototype.dispatchEvent, listen = EventTarget.prototype.addEventListener;
  const CustomEventCtor = CustomEvent, stringify = JSON.stringify, parse = JSON.parse;
  const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, 'detail').get;
  const root = document.documentElement;
  let key = root.getAttribute(ATTR);
  if (key) root.removeAttribute(ATTR);
  else { key = crypto.randomUUID(); root.setAttribute(ATTR, key); }
  const post = message => dispatch.call(document, new CustomEventCtor(`ytmls-bridge-out-${key}`, {detail: stringify(message)}));

  function readNumber(fn) {
    try {
      const value = Number(fn());
      return Number.isFinite(value) ? value : null;
    } catch (_) {
      return null;
    }
  }

  let enabled = true, metadataAt = -Infinity, metadata = null, metadataPlayer = null;
  const bridgeTranslators = new Map();
  const bridgeTranslatorsInUse = new Map(); // source → translations running
  function publish(forceMetadata = false) {
    if (!enabled) return;
    const sampledAt = performance.now();
    const player = document.getElementById('movie_player');
    if (!player) return;

    if (forceMetadata || player !== metadataPlayer || sampledAt - metadataAt >= 250) {
      try { metadata = typeof player.getVideoData === 'function' ? player.getVideoData() : null; } catch (_) { metadata=null; }
      metadataAt=sampledAt;metadataPlayer=player;
    }
    const data = metadata;

    const apiCurrentTime = readNumber(() => player.getCurrentTime());
    const duration = readNumber(() => player.getDuration());
    const playerState = readNumber(() => player.getPlayerState());
    const playbackRate = readNumber(() => typeof player.getPlaybackRate === 'function' ? player.getPlaybackRate() : 1);
    const videoId = data && data.video_id ? String(data.video_id) : '';
    const title = data && data.title ? String(data.title) : '';
    const artist = data && (data.author || data.artist) ? String(data.author || data.artist) : '';
    const volume = readNumber(() => player.getVolume());
    let muted = null;
    try { muted = typeof player.isMuted === 'function' ? Boolean(player.isMuted()) : null; } catch (_) {}

    // 通常再生中は実videoの currentTime が最も高精度で、毎フレーム滑らかに進む。
    // ただし自動次曲では前曲videoが一瞬残るため、Player API と0.75秒以上食い違う
    // media時刻は旧曲とみなし、Player APIへフォールバックする。
    let media = null;
    try {
      media = player.querySelector('video.html5-main-video') || player.querySelector('video');
    } catch (_) {}
    const mediaCurrentTime = media ? readNumber(() => media.currentTime) : null;
    const mediaUsable = Boolean(
      media &&
      !media.ended &&
      mediaCurrentTime != null &&
      (apiCurrentTime == null || Math.abs(mediaCurrentTime - apiCurrentTime) <= 0.75)
    );

    const currentTime = mediaUsable ? mediaCurrentTime : apiCurrentTime;
    const timeSource = mediaUsable ? 'media' : 'player-api';

    if (!videoId && currentTime == null && duration == null) return;

    post({
      type: 'snapshot',
      payload: {
        videoId,
        title,
        artist,
        currentTime,
        duration,
        playerState,
        playbackRate,
        volume,
        muted,
        // A fade-out pause is running: its dip is not a volume anyone chose.
        fading: !!fading,
        timeSource,
        sampledAt,
        wallTime: Date.now()
      }
    });
  }

  listen.call(document, `ytmls-bridge-in-${key}`, (event) => {
    let message;
    try { message = parse(detailOf.call(event)); } catch (_) { return; }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'tracking-config') {enabled=message.enabled===true;if(enabled){publish(true);schedule();}else{clearTimeout(timer);timer=null;}return;}
    // The queue's songs (the Mac-style Up Next panel): YouTube Music loads their pictures only when
    // the queue is on screen, so the picture addresses and video ids come from its own item data.
    if (message.type === 'queue-info') {
      const list = [...document.querySelectorAll('ytmusic-player-queue-item')].map(item => {
        let data = null;
        try { data = item.data || item.__data?.data || null; } catch (_) {}
        const thumbs = Array.isArray(data?.thumbnail?.thumbnails) ? data.thumbnail.thumbnails : [];
        // A copy is sorted (filter makes one), never YouTube Music's own list; https addresses only.
        const small = thumbs.slice(0, 20).filter(t => t && typeof t.url === 'string' && /^https:\/\//.test(t.url)).sort((a, b) => (a.width || 0) - (b.width || 0));
        const pick = small.find(t => (t.width || 0) >= 88) || small.at(-1) || null;
        return {videoId: typeof data?.videoId === 'string' ? data.videoId : '', thumb: pick ? String(pick.url) : ''};
      });
      // The asker's id comes back with the answer (two asks at once each get their own).
      post({type: 'queue-info', id: typeof message.id === 'string' ? message.id.slice(0, 40) : '', payload: list});
      return;
    }
    // A song found by its lyrics (lyrics-finder.js): played through YouTube Music's own navigation,
    // so the page stays and the queue works as usual.
    // Plays a song of the queue the way pressing its row does: YouTube Music's own endpoint for that
    // row (it keeps the queue). The row is the one at payload.index among the queue's rows, in the
    // same page order the asking side counts. (A script's click or tap on the row did nothing.)
    if (message.type === 'play-queue-item') {
      const p = message.payload || {};
      let ok = false;
      try {
        const items = document.querySelectorAll('ytmusic-player-queue-item');
        const item = items[Math.trunc(Number(p.index))];
        const data = item && (item.data || (item.__data && item.__data.data));
        const endpoint = data && data.navigationEndpoint;
        if (endpoint && endpoint.watchEndpoint) {
          // Without the row's position number: it counts the playlist's songs that are not shown
          // (unavailable ones…), so the first row could start the third song. The song (videoId, and
          // playlistSetVideoId when there is one) picks the row.
          const watch = Object.assign({}, endpoint.watchEndpoint);
          delete watch.index;
          const target = Object.assign({}, endpoint, {watchEndpoint: watch});
          dispatch.call(item, new CustomEventCtor('yt-navigate', {bubbles: true, composed: true, detail: {endpoint: target}}));
          ok = true;
        }
      } catch (_) { ok = false; }
      post({type: 'play-queue-item-result', payload: {id: typeof p.id === 'string' ? p.id.slice(0, 40) : '', ok}});
      return;
    }
    if (message.type === 'play-video') {
      const videoId = String((message.payload && message.payload.videoId) || '');
      let ok = false;
      if (/^[\w-]{6,20}$/.test(videoId)) {
        try {
          const app = document.querySelector('ytmusic-app') || document.documentElement;
          dispatch.call(app, new CustomEventCtor('yt-navigate', {bubbles: true, composed: true, detail: {endpoint: {watchEndpoint: {videoId}}}}));
          ok = true;
        } catch (_) { ok = false; }
      }
      post({type: 'play-video-result', payload: {videoId, ok}});
      return;
    }
    // Japanese translations of the lyrics (lyrics-translation.js), when the extension's own world
    // cannot reach the browser's built-in translator. Only text goes back and forth.
    if (message.type === 'translation') {
      const p = message.payload || {};
      const reply = (result, error) => post({type: 'translation-result', payload: {id: p.id, result, error}});
      const api = globalThis.Translator;
      if (!api) { reply(null, 'unavailable'); return; }
      // A language code only (en, pt-BR …); at most a few translators kept.
      const source = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(String(p.source || '')) ? String(p.source) : '';
      if (p.op !== 'detect' && !source) { reply(null, 'unavailable'); return; }
      const translatorFor = () => {
        if (!bridgeTranslators.has(source) && bridgeTranslators.size >= 4) {
          // The oldest one not translating right now (one in use is never ended under its request).
          const idle = [...bridgeTranslators.keys()].find(key => !bridgeTranslatorsInUse.get(key));
          if (idle !== undefined) {
            const made = bridgeTranslators.get(idle);
            bridgeTranslators.delete(idle);
            Promise.resolve(made).then(t => t?.destroy?.(), () => {});
          }
        }
        if (!bridgeTranslators.has(source)) {
          const made = api.create({sourceLanguage: source, targetLanguage: 'ja'});
          bridgeTranslators.set(source, made);
          // Only this attempt's entry (a newer one made after it stays).
          made.catch(() => { if (bridgeTranslators.get(source) === made) bridgeTranslators.delete(source); });
        }
        return bridgeTranslators.get(source);
      };
      // Lyrics text only: a bounded length.
      if (String(p.text || '').length > 6000) { reply(null, 'too long'); return; }
      (async () => {
        if (p.op === 'detect') {
          if (!globalThis.LanguageDetector) return '';
          const detector = await globalThis.LanguageDetector.create();
          let results;
          try { results = await detector.detect(String(p.text || '')); }
          finally { try { if (detector.destroy) detector.destroy(); } catch (_) {} }
          const best = results && results[0];
          return best && best.confidence > 0.4 && best.detectedLanguage !== 'und' ? String(best.detectedLanguage).split('-')[0] : '';
        }
        if (p.op === 'availability') return String(await api.availability({sourceLanguage: source, targetLanguage: 'ja'}));
        if (p.op === 'prepare') { await translatorFor(); return true; }
        if (p.op === 'translate') {
          bridgeTranslatorsInUse.set(source, (bridgeTranslatorsInUse.get(source) || 0) + 1);
          try { return String(await (await translatorFor()).translate(String(p.text || ''))); }
          finally { bridgeTranslatorsInUse.set(source, Math.max(0, (bridgeTranslatorsInUse.get(source) || 1) - 1)); }
        }
        throw Error('unknown');
      })().then(result => reply(result, null), error => reply(null, String(error && error.message || error)));
      return;
    }
    // The album / playlist page's red "再生" (the Mac-style screen): plays the list from its first
    // song through the endpoint YouTube Music keeps on the header's own round play button. Pressing
    // that button instead only paused and resumed when the list was the one already playing.
    // With payload.shuffle, the header's "シャッフル再生" (in its ⋮ menu's data, so the menu is not
    // opened: pressing a menu item from outside did not take, and the menu stayed open).
    if (message.type === 'play-header') {
      let ok = false;
      try {
        const header = document.querySelector('ytmusic-browse-response:not([hidden]) :is(ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer)');
        const dataOf = el => { try { return el && (el.data || (el.__data && el.__data.data)) || null; } catch (_) { return null; } };
        let target = null, endpoint = null;
        if (message.payload && message.payload.shuffle) {
          // A renderer marked with the shuffle icon, or named シャッフル, that carries an endpoint.
          const textOf = t => t ? (typeof t.simpleText === 'string' ? t.simpleText : Array.isArray(t.runs) ? t.runs.map(r => r && r.text || '').join('') : '') : '';
          // Each object once (the data can point back to itself), and at most 10 levels down.
          const seen = new WeakSet();
          const find = (node, depth) => {
            if (!node || typeof node !== 'object' || depth > 10 || seen.has(node)) return null;
            seen.add(node);
            const icon = node.icon && node.icon.iconType;
            const end = node.navigationEndpoint || node.serviceEndpoint || node.command;
            if (end && typeof end === 'object' && (icon === 'MUSIC_SHUFFLE' || icon === 'SHUFFLE' || /シャッフル|shuffle/i.test(textOf(node.text)))) return end;
            for (const key of Object.keys(node)) { const found = find(node[key], depth + 1); if (found) return found; }
            return null;
          };
          for (const el of header ? [header, ...header.querySelectorAll('ytmusic-menu-renderer')] : []) {
            endpoint = find(dataOf(el), 0);
            if (endpoint) { target = el; break; }
          }
        } else {
          target = header && header.querySelector('ytmusic-play-button-renderer');
          const data = dataOf(target);
          endpoint = data && data.playNavigationEndpoint;
        }
        if (target && endpoint && typeof endpoint === 'object') {
          dispatch.call(target, new CustomEventCtor('yt-navigate', {bubbles: true, composed: true, detail: {endpoint}}));
          ok = true;
        }
      } catch (_) { ok = false; }
      post({type: 'play-header-result', payload: {id: message.payload && message.payload.id, ok}});
      return;
    }
    // Volume (the Mac-style toolbar and Now Playing screen): 0-100, through the player itself so
    // YouTube Music's own volume stays in step. Not tied to a song.
    if (message.type === 'set-volume' || message.type === 'toggle-mute') {
      const player = document.getElementById('movie_player');
      if (!player) return;
      try {
        if (message.type === 'toggle-mute') { if (player.isMuted()) player.unMute(); else player.mute(); }
        else {
          const value = Math.round(Math.min(100, Math.max(0, Number(message.payload?.volume))));
          if (!Number.isFinite(value)) return;
          player.setVolume(value);
          if (value > 0 && player.isMuted()) player.unMute();
        }
        rememberVolumeSetting(player);
      } catch (_) {}
      publish(true);
      return;
    }
    if (!['seek', 'toggle-playback'].includes(message.type) || !enabled) return;
    const payload = message.payload || {};
    const requestedVideoId = String(payload.videoId || '');
    const requestedTime = Number(payload.time);
    if (!requestedVideoId || (message.type === 'seek' && !Number.isFinite(requestedTime))) return;

    const player = document.getElementById('movie_player');
    if (!player) return;
    let data = null;
    try { data = typeof player.getVideoData === 'function' ? player.getVideoData() : null; } catch (_) {}
    const actualVideoId = data && data.video_id ? String(data.video_id) : '';
    // 表示している歌詞と実再生曲が一致する時だけseekする。古いvideo要素には触れない。
    if (!actualVideoId || actualVideoId !== requestedVideoId) return;
    try {
      if (message.type === 'toggle-playback') {
        // Pressed again while the sound fades out: it keeps playing at its own volume.
        if (fading) { fading.cancel(); return; }
        const state = readNumber(() => player.getPlayerState());
        if (state === null) return;
        if (state === 1 || state === 3) {
          if (fadeOnPause && state === 1) fadeThenPause(player, payload.fade === 'long' ? FADE_LONG_MS : FADE_MS);
          else player.pauseVideo();
        }
        else player.playVideo();
        return;
      }
      if (typeof player.seekTo === 'function') player.seekTo(Math.max(0, requestedTime), true);
    } catch (_) {}
  }, false);

  // player.setVolume changes the sound but YouTube Music does not save it: only its own volume slider
  // does, so after a reload the volume set from this extension's slider went back to the old one.
  // The saved copy that a reload reads (yt-player-volume, the same format YouTube Music writes) is
  // updated. YouTube Music's own (hidden) slider is not touched: moving it (an earlier try) made the
  // volume drop by itself.
  let volumeSaveTimer = 0, volumeSaveCount = 0, volumeSavePending = null;
  function rememberVolumeSetting(player) {
    clearTimeout(volumeSaveTimer);
    volumeSaveCount++;
    // A moment later: after YouTube Music's own handlers, and once per drag rather than per step.
    volumeSavePending = () => {
      volumeSaveTimer = 0; volumeSavePending = null;
      const volume = readNumber(() => player.getVolume());
      if (volume === null) return;
      let muted = false;
      try { muted = !!player.isMuted(); } catch (_) {}
      writeVolumeStore(Math.round(volume), muted);
    };
    volumeSaveTimer = setTimeout(() => volumeSavePending?.(), 250);
  }
  // A save still waiting is written now (a fade about to start notes the saved copy first, and
  // must note the new one, not the one before the change).
  function flushVolumeSave() {
    if (!volumeSavePending) return;
    clearTimeout(volumeSaveTimer);
    volumeSavePending();
  }
  function writeVolumeStore(volume, muted) {
    const now = Date.now();
    for (const [area, persistent] of [[window.localStorage, true], [window.sessionStorage, false]]) {
      try {
        let entry = null;
        try { entry = JSON.parse(area.getItem('yt-player-volume') || 'null'); } catch (_) {}
        let data = {};
        try { data = entry && typeof entry.data === 'string' ? JSON.parse(entry.data) || {} : {}; } catch (_) {}
        // A saved copy that is not an object (a number, a string): started again, or every later
        // save failed on it.
        if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
        data.volume = volume;
        data.muted = muted;
        const next = entry && typeof entry === 'object' ? entry : {};
        next.data = JSON.stringify(data);
        next.creation = now;
        if (persistent || 'expiration' in next) next.expiration = now + 30 * 24 * 3600 * 1000;
        area.setItem('yt-player-volume', JSON.stringify(next));
      } catch (_) {}
    }
  }

  // Pausing: the sound goes down first (the media element's own volume, put back once paused). Off
  // with fade-config. A press (Space, the button) fades only briefly, so the song and the lyrics stop
  // right away; the sleep timer asks for the long, gentle one.
  // YouTube Music follows changes of the media element's volume and saves them as its own volume
  // setting (the one used after a reload). The media volume is the setting times the song's loudness
  // adjustment, so putting the media volume back made YouTube Music save that adjusted number as the
  // setting: after a reload the sound was quieter (or louder) than before. So the setting itself
  // (player volume, mute, and the saved copy in storage) is noted before the fade and put back after.
  let fadeOnPause = true, fading = null;
  const FADE_MS = 250, FADE_LONG_MS = 1000;
  const VOLUME_STORE_KEYS = ['yt-player-volume'];
  function readVolumeStore() {
    const saved = [];
    for (const store of [window.localStorage, window.sessionStorage]) {
      for (const k of VOLUME_STORE_KEYS) {
        try { saved.push([store, k, store.getItem(k)]); } catch (_) {}
      }
    }
    return saved;
  }
  function fadeThenPause(player, fadeMs = FADE_MS) {
    let media = null;
    try { media = player.querySelector('video.html5-main-video') || player.querySelector('video'); } catch (_) {}
    if (!media || media.muted || !(media.volume > 0)) { player.pauseVideo(); return; }
    const start = media.volume, began = performance.now();
    flushVolumeSave();
    const setting = readNumber(() => player.getVolume());
    let mutedSetting = null;
    try { mutedSetting = !!player.isMuted(); } catch (_) {}
    const store = readVolumeStore();
    const saveMark = volumeSaveCount;
    let handle = 0, done = false;
    const finish = pause => {
      if (done) return; done = true; clearTimeout(handle); fading = null;
      try { window.removeEventListener('pagehide', onLeave, true); } catch (_) {}
      try { if (pause) player.pauseVideo(); } catch (_) {}
      // The volume or mute was changed during the fade: that change stays (nothing below is put
      // back), and the media element takes the new volume from the player instead of the old one.
      if (volumeSaveCount !== saveMark) {
        try { const now = readNumber(() => player.getVolume()); if (now !== null) player.setVolume(now); else media.volume = start; } catch (_) {}
        return;
      }
      try { media.volume = start; } catch (_) {}
      // The setting as it was: through the player (it applies the loudness adjustment again), then
      // the saved copy, so a reload starts at the same volume.
      try { if (setting !== null && Math.abs(readNumber(() => player.getVolume()) - setting) >= 1) player.setVolume(setting); } catch (_) {}
      try { if (mutedSetting === false && player.isMuted()) player.unMute(); } catch (_) {}
      for (const [area, k, value] of store) {
        try {
          if (area.getItem(k) === value) continue;
          if (value === null) area.removeItem(k); else area.setItem(k, value);
        } catch (_) {}
      }
    };
    // Reloading or leaving mid-fade: put everything back first.
    const onLeave = () => finish(false);
    try { window.addEventListener('pagehide', onLeave, true); } catch (_) {}
    const step = () => {
      const f = Math.min(1, (performance.now() - began) / fadeMs);
      // Gentle at first, then down to silence (a quarter-circle curve).
      try { media.volume = Math.max(0, start * Math.cos(f * Math.PI / 2)); } catch (_) {}
      if (f >= 1 || media.paused) { finish(!media.paused); return; }
      handle = setTimeout(step, 30);
    };
    fading = {cancel: () => finish(false)};
    step();
  }
  listen.call(document, `ytmls-bridge-in-${key}`, (event) => {
    let message;
    try { message = parse(detailOf.call(event)); } catch (_) { return; }
    if (message && message.type === 'fade-config') fadeOnPause = message.enabled !== false;
  }, false);

  let timer = null;
  function schedule() {
    if (!enabled || timer !== null) return;
    // One failed sample must not stop the samples for good: the next one is always scheduled.
    timer=setTimeout(()=>{timer=null;try{publish();}catch(_){}finally{schedule();}},34);
  }
  publish(true);schedule();
  window.addEventListener('yt-navigate-finish', ()=>publish(true), true);
  document.addEventListener('ytmd-player-state-change', ()=>publish(true), true);
})();
