// 歌詞シンクロ - player bridge v2.0.0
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
  let paused = false, watchedMedia = null;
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
    // Paused: the time stands still, so it is sent less often (schedule below); the song starting
    // again, a seek or a pause is sent at once (watched on the video).
    paused = media ? Boolean(media.paused) : playerState === 2;
    if (media && media !== watchedMedia) {
      // A new video element (YouTube Music replaced it): the old one is no longer listened to.
      for (const type of ['play', 'playing', 'pause', 'seeked']) watchedMedia?.removeEventListener(type, publishNow);
      watchedMedia = media;
      for (const type of ['play', 'playing', 'pause', 'seeked']) media.addEventListener(type, publishNow);
    }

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
        timeSource,
        sampledAt,
        wallTime: Date.now()
      }
    });
  }

  // Registered here, before the page's own scripts, so it runs before their "leave this site?"
  // listeners; it only acts after the extension's reload button was pressed.
  let skipLeaveQuestion = false;
  listen.call(window, 'beforeunload', event => {
    if (!skipLeaveQuestion) return;
    event.stopImmediatePropagation();
  }, true);

  listen.call(document, `ytmls-bridge-in-${key}`, (event) => {
    let message;
    try { message = parse(detailOf.call(event)); } catch (_) { return; }
    if (!message || typeof message !== 'object') return;
    // The extension's reload notice: YouTube Music asks "reload this site?" while a song is loaded.
    // The person already chose to reload, so skip that question (see skipLeaveQuestion) and reload.
    if (message.type === 'reload-page') {
      skipLeaveQuestion = true;
      try { window.onbeforeunload = null; } catch (_) {}
      location.reload();
      return;
    }
    if (message.type === 'tracking-config') {enabled=message.enabled===true;if(enabled){publish(true);schedule();}else{clearTimeout(timer);timer=null;}return;}
    // The queue's songs (the Mac-style Up Next panel): YouTube Music loads their pictures only when
    // the queue is on screen, so the picture addresses and video ids come from its own item data.
    if (message.type === 'queue-info') {
      const list = [...document.querySelectorAll('ytmusic-player-queue-item')].map(item => {
        let data = null;
        try { data = item.data || item.__data?.data || null; } catch (_) {}
        const thumbs = Array.isArray(data?.thumbnail?.thumbnails) ? data.thumbnail.thumbnails : [];
        const small = thumbs.filter(t => t && typeof t.url === 'string').sort((a, b) => (a.width || 0) - (b.width || 0));
        const pick = small.find(t => (t.width || 0) >= 88) || small.at(-1) || null;
        return {videoId: typeof data?.videoId === 'string' ? data.videoId : '', thumb: pick ? String(pick.url) : ''};
      });
      post({type: 'queue-info', payload: list});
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
          const find = (node, depth) => {
            if (!node || typeof node !== 'object' || depth > 10) return null;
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
    // A search from the Mac-style screen's search field: YouTube Music moves to its results page
    // itself (no reload, so the music goes on and the page does not ask "サイトから移動しますか？").
    if (message.type === 'search') {
      let ok = false;
      const query = message.payload && typeof message.payload.query === 'string' ? message.payload.query.slice(0, 500) : '';
      try {
        const app = document.querySelector('ytmusic-app');
        if (app && query) {
          const endpoint = {
            commandMetadata: {webCommandMetadata: {url: `/search?q=${encodeURIComponent(query)}`, webPageType: 'WEB_PAGE_TYPE_SEARCH', rootVe: 4724}},
            searchEndpoint: {query}
          };
          dispatch.call(app, new CustomEventCtor('yt-navigate', {bubbles: true, composed: true, detail: {endpoint}}));
          ok = true;
        }
      } catch (_) { ok = false; }
      post({type: 'search-result', payload: {id: message.payload && message.payload.id, ok}});
      return;
    }
    // How long the sound fades on pause / resume (pause-fade.js, the 一時停止のフェード setting).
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
    if (message.type === 'fade-config') {
      const ms = Number(message.payload?.ms);
      fadeMs = Number.isFinite(ms) ? Math.min(1500, Math.max(0, ms)) : 300;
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
        const state = readNumber(() => player.getPlayerState());
        if (state === null) return;
        if (state === 1 || state === 3) fadePause(player);
        else fadePlay(player);
        return;
      }
      if (typeof player.seekTo === 'function') player.seekTo(Math.max(0, requestedTime), true);
    } catch (_) {}
  }, false);

  // ---------- Pause / resume with a short fade (like Apple Music) ----------
  // Pausing lowers the sound to nothing over fadeMs, then pauses and puts the volume back; playing
  // starts silent and rises to the volume over a little less. Only the media element's own volume is
  // moved (not the player's setting, so YouTube Music's volume and our slider do not change), and the
  // exact value from before is put back. If something else changes the volume meanwhile (the person,
  // YouTube Music, a new song), the fade stops and leaves it alone.
  let fadeMs = 300, fade = null;
  const fadeMedia = player => player.querySelector?.('video') || document.querySelector('video.html5-main-video, video');
  function stopFade(restore) {
    if (!fade) return;
    const {media, normal, frame, timer: wait, onPlaying} = fade;
    cancelAnimationFrame(frame); clearTimeout(wait);
    if (onPlaying && media) media.removeEventListener('playing', onPlaying);
    fade = null;
    if (restore && media) { try { media.volume = normal; } catch (_) {} }
  }
  // aborted: something else moved the volume meanwhile (theirs is kept).
  // rising: ease out, so the sound is there at once and only its last part swells (an ease in and
  // out kept the first tenth of a second nearly silent, and playing seemed to start late).
  function rampVolume(media, from, to, ms, done, aborted = () => {}, rising = false) {
    const started = performance.now();
    let last = from;
    try { media.volume = from; last = media.volume; } catch (_) { fade = null; done(); return; }
    const step = now => {
      if (!fade || fade.media !== media) return;
      if (Math.abs(media.volume - last) > .002) { fade = null; aborted(); return; }
      const p = Math.min(1, (now - started) / ms);
      const eased = rising ? 1 - (1 - p) * (1 - p) : .5 - Math.cos(Math.PI * p) / 2;
      try { media.volume = Math.min(1, Math.max(0, from + (to - from) * eased)); last = media.volume; } catch (_) {}
      if (p < 1) fade.frame = requestAnimationFrame(step);
      else { fade = null; done(); }
    };
    fade.frame = requestAnimationFrame(step);
  }
  function fadePause(player) {
    const media = fadeMedia(player);
    // Pressed again while it fades out: the person changed their mind, keep playing.
    if (fade?.kind === 'out') { stopFade(true); return; }
    // From where a fade-in has got to (no jump up first); the volume to put back stays the same.
    const normal = fade ? fade.normal : media?.volume;
    stopFade(false);
    if (!fadeMs || !media || media.muted || !(normal > 0) || !(media.volume > 0) || document.hidden) {
      try { player.pauseVideo(); } catch (_) {}
      if (media && normal > 0 && media.volume !== normal) { try { media.volume = normal; } catch (_) {} }
      return;
    }
    fade = {kind: 'out', media, normal, frame: 0, timer: 0};
    const pauseNow = () => { try { player.pauseVideo(); } catch (_) {} };
    rampVolume(media, media.volume, 0, fadeMs, () => {
      pauseNow();
      // Back to the volume once the pause has taken (not heard: the sound has stopped by then).
      const putBack = () => { try { if (media.volume === 0) media.volume = normal; } catch (_) {} };
      if (media.paused) putBack();
      else { media.addEventListener('pause', putBack, {once: true}); setTimeout(putBack, 400); }
    }, pauseNow);
  }
  function fadePlay(player) {
    const media = fadeMedia(player);
    const normal = fade ? fade.normal : media?.volume;
    stopFade(true);
    if (!fadeMs || !media || media.muted || !(normal > 0) || document.hidden) { try { player.playVideo(); } catch (_) {} return; }
    fade = {kind: 'in', media, normal, frame: 0, timer: 0};
    try { media.volume = 0; } catch (_) {}
    try { player.playVideo(); } catch (_) {}
    // Only once per fade: the 'playing' event and the timer below can both call it, and two ramps on
    // the same media would each take the other's step for an outside change and stop near silence.
    const rise = () => {
      if (fade?.kind !== 'in' || fade.media !== media || fade.rising) return;
      fade.rising = true;
      clearTimeout(fade.timer);
      media.removeEventListener('playing', rise);
      rampVolume(media, 0, normal, Math.round(fadeMs * .7), () => {}, () => {}, true);
    };
    // Rise once the sound really starts (or after a moment, if it never says so).
    if (!media.paused && media.readyState >= 3) rise();
    else {
      fade.onPlaying = rise;
      media.addEventListener('playing', rise, {once: true});
      fade.timer = setTimeout(() => { if (fade?.kind === 'in' && fade.media === media) { if (media.paused) stopFade(true); else rise(); } }, 1500);
    }
  }

  // The fades step on animation frames, which stop in a hidden tab: hidden mid-fade, finish it at once
  // (a fade-out pauses and puts the volume back, a fade-in goes straight to the volume).
  // A fade-out pauses first and puts the volume back after (the other way round, the sound came back
  // at full volume for a moment before the pause took).
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !fade) return;
    const {kind, media, normal} = fade;
    if (kind !== 'out') { stopFade(true); return; }
    stopFade(false);
    try { document.getElementById('movie_player')?.pauseVideo?.(); } catch (_) {}
    // Once only, by the pause or after 400ms, whichever comes first (a listener left waiting would set
    // the old volume again at some later pause).
    let done = false;
    const putBack = () => {
      if (done) return;
      done = true;
      media?.removeEventListener('pause', putBack);
      try { if (media && media.volume !== normal) media.volume = normal; } catch (_) {}
    };
    if (!media || media.paused) putBack();
    else { media.addEventListener('pause', putBack, {once: true}); setTimeout(putBack, 400); }
  });

  // About 30 times a second while playing (the lyrics follow each word); 4 times a second while paused.
  let timer = null;
  function schedule() {
    if (!enabled || timer !== null) return;
    timer=setTimeout(()=>{timer=null;publish();schedule();},paused?250:34);
  }
  function publishNow() {
    if (!enabled) return;
    clearTimeout(timer); timer = null;
    publish(); schedule();
  }
  publish(true);schedule();
  window.addEventListener('yt-navigate-finish', ()=>publish(true), true);
  document.addEventListener('ytmd-player-state-change', ()=>publish(true), true);
})();
