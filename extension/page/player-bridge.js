// 歌詞シンクロ - player bridge
// MAIN world から YouTube Music プレイヤー本体の状態を毎フレーム取得する。
(() => {
  'use strict';
  // Talks to the extension only through events named with a key traded before the page's
  // scripts run (see bridge-channel.js). Built-ins are captured now, so later page scripts
  // cannot patch them to read or fake the messages.
  const ATTR = 'data-ytmls-bridge-key';
  const dispatch = EventTarget.prototype.dispatchEvent;
  const listen = EventTarget.prototype.addEventListener;
  const CustomEventCtor = CustomEvent;
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  const detailOf = Object.getOwnPropertyDescriptor(CustomEvent.prototype, 'detail').get;
  const root = document.documentElement;
  let key = root.getAttribute(ATTR);
  if (key) {
    root.removeAttribute(ATTR);
  } else {
    key = crypto.randomUUID();
    root.setAttribute(ATTR, key);
  }
  const post = message =>
    dispatch.call(document, new CustomEventCtor(`ytmls-bridge-out-${key}`, {detail: stringify(message)}));

  function readNumber(fn) {
    try {
      const value = Number(fn());
      return Number.isFinite(value) ? value : null;
    } catch (_) {
      return null;
    }
  }

  let enabled = true;
  let metadataAt = -Infinity;
  let metadata = null;
  let metadataPlayer = null;
  let paused = false;
  let watchedMedia = null;
  let songSeen = '';
  let songSeenAt = -Infinity;
  const bridgeTranslators = new Map();
  const bridgeTranslatorsInUse = new Map(); // source → translations running
  // ---------- 曲ごとの音量をそろえる ----------
  // YouTube keeps a loudness for each song (playerConfig.audioConfig.loudnessDb: how many dB louder
  // than its target). It turns loud songs down itself (the media element's volume ends up below the
  // player's volume) but never turns quiet ones up, so a quietly mastered song stays quieter.
  // Here the difference that is left is made up with Web Audio: media → gain → limiter → speakers.
  //   - Only touched once a song needs it (more than 0.5 dB off) and the setting is on.
  //   - The element is routed only while the audio context is running (a suspended context would be
  //     silent) and only for blob: / same-site media (cross-site media without CORS would be silent).
  //   - Up to +9 dB; the limiter keeps the raised song from clipping. Loud songs YouTube did not turn
  //     down are turned down here instead.
  // Once routed an element cannot be un-routed, so with the setting off the gain simply goes back to 1.
  let levelOn = true;
  let levelCtx = null;
  let levelGain = null;
  let levelSources = new WeakMap();
  let levelDb = null;
  let levelVideoId = '';
  let levelYtFactor = 1;
  let levelValue = 1;
  let levelCheckedAt = -Infinity;
  let levelResumeWaiting = false;
  function readLoudnessDb(player, videoId) {
    let response = null;
    try {
      response = typeof player.getPlayerResponse === 'function' ? player.getPlayerResponse() : null;
    } catch (_) {}
    // Right after a song change the player can still answer for the song before.
    const owner = String(response?.videoDetails?.videoId || '');
    if (owner && owner !== videoId) return null;
    const db = Number(response?.playerConfig?.audioConfig?.loudnessDb);
    return Number.isFinite(db) ? db : null;
  }
  function levelMediaUsable(media) {
    const src = String(media?.currentSrc || media?.src || '');
    if (src.startsWith('blob:')) return true;
    try {
      return new URL(src, location.href).origin === location.origin;
    } catch (_) {
      return false;
    }
  }
  function levelResumeOnGesture() {
    if (levelResumeWaiting) return;
    levelResumeWaiting = true;
    const resume = () => {
      levelResumeWaiting = false;
      for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, resume, true);
      try {
        levelCtx?.resume?.()?.catch?.(() => {});
      } catch (_) {}
    };
    for (const type of ['pointerdown', 'keydown']) listen.call(window, type, resume, true);
  }
  function levelContext() {
    if (levelCtx) return levelCtx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      levelCtx = new Ctx();
      levelGain = levelCtx.createGain();
      const limiter = levelCtx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      levelGain.connect(limiter);
      limiter.connect(levelCtx.destination);
      // Something stopped the context (a device change, the system): start it again at once, or at
      // the next press if the browser wants one. While it is stopped a routed element is silent.
      levelCtx.addEventListener('statechange', () => {
        if (levelCtx.state === 'running' || levelCtx.state === 'closed') return;
        try {
          levelCtx.resume().catch(() => {});
        } catch (_) {}
        levelResumeOnGesture();
      });
    } catch (_) {
      levelCtx = null;
      levelGain = null;
    }
    return levelCtx;
  }
  function levelRoute(media) {
    if (levelSources.has(media)) return true;
    const ctx = levelContext();
    if (!ctx || !levelGain) return false;
    if (ctx.state !== 'running') {
      try {
        ctx.resume().catch(() => {});
      } catch (_) {}
      levelResumeOnGesture();
      return false;
    }
    try {
      const source = ctx.createMediaElementSource(media);
      source.connect(levelGain);
      levelSources.set(media, source);
      return true;
    } catch (_) {
      return false;
    }
  }
  // The extension turned off: its snapshots stop, and updateLevel with them, so a raised song would
  // stay raised (also for the next, maybe loud, song). Back to the song's own volume at once.
  function resetLevel() {
    levelVideoId = '';
    levelDb = null;
    levelYtFactor = 1;
    levelCheckedAt = -Infinity;
    if (levelValue !== 1) setLevel(1, 0.1);
  }
  // seconds: how softly it gets there.
  function setLevel(value, seconds) {
    levelValue = value;
    try {
      levelGain.gain.setTargetAtTime(value, levelCtx.currentTime, seconds);
    } catch (_) {}
  }
  function updateLevel(player, media, videoId, now) {
    if (now - levelCheckedAt < 500) return;
    levelCheckedAt = now;
    if (videoId !== levelVideoId) {
      levelVideoId = videoId;
      levelDb = null;
      levelYtFactor = 1;
    }
    if (levelDb == null && videoId) levelDb = readLoudnessDb(player, videoId);
    readYtFactor(player, media);
    const want =
      levelOn && levelDb != null ? Math.min(2.818, Math.max(0.25, Math.pow(10, -levelDb / 20) / levelYtFactor)) : 1;
    if (!media || !levelRouted(media, want)) {
      // Not routed (a new element, nothing to change): the gain node goes back to 1 too. Left where the
      // last song had it, an element routed earlier and used again would play at that song's gain.
      if (levelValue !== 1) setLevel(1, 0.1);
      return;
    }
    if (Math.abs(want - levelValue) >= 0.005) setLevel(want, 0.25);
  }
  // How much YouTube Music already turned this song down: the element's volume against the
  // player's (read only when nothing else is moving the element's volume).
  function readYtFactor(player, media) {
    try {
      const playerVolume = Number(player.getVolume()) / 100;
      if (fade || !media || media.muted || media.paused || playerVolume <= 0.02 || media.volume <= 0) return;
      levelYtFactor = Math.min(1, Math.max(0.05, media.volume / playerVolume));
    } catch (_) {}
  }
  // Routed through the gain node already, or now, if the change is enough to hear (half a decibel).
  function levelRouted(media, want) {
    if (levelSources.has(media)) return true;
    return Math.abs(20 * Math.log10(want)) >= 0.5 && levelMediaUsable(media) && levelRoute(media);
  }

  // ---------- 動画を最高画質で ----------
  // YouTube Music has no menu for a video's quality and picks one by itself (often lower than there
  // is). While a video is shown, its best quality is asked for; back on 曲 (a still picture) and with
  // the setting off, the choice is YouTube Music's again. Player methods that are missing: nothing.
  const QUALITIES = ['highres', 'hd2880', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
  let bestOn = false; // until the setting is known
  let bestAsked = ''; // the video and quality last asked for
  let bestAskedAt = 0;
  let bestTries = 0;
  let bestCheckedAt = -Infinity;
  let videoQuality = null; // for the diagnostics
  function bestQuality(player) {
    let list = [];
    try {
      // With what this account may play (a quality only for Premium is listed, but would not play).
      const data = typeof player.getAvailableQualityData === 'function' ? player.getAvailableQualityData() : null;
      if (Array.isArray(data)) list = data.filter(q => q && q.isPlayable !== false).map(q => q.quality);
      if (!list.length && typeof player.getAvailableQualityLevels === 'function') {
        list = [...player.getAvailableQualityLevels()];
      }
    } catch (_) {}
    return QUALITIES.find(quality => list.includes(quality)) || '';
  }
  function askQuality(player, quality) {
    try {
      player.setPlaybackQualityRange(quality, quality);
    } catch (_) {}
  }
  function resetQuality(player) {
    videoQuality = null;
    if (!bestAsked) return;
    bestAsked = '';
    if (typeof player?.setPlaybackQualityRange === 'function') askQuality(player, 'auto');
  }
  function updateQuality(player, videoId, now, still) {
    if (now - bestCheckedAt < 500) return;
    bestCheckedAt = now;
    if (typeof player.setPlaybackQualityRange !== 'function') return;
    if (!videoId || !document.querySelector('ytmusic-player')?.hasAttribute('video-mode')) {
      resetQuality(player);
      return;
    }
    let playing = '';
    try {
      playing = String(player.getPlaybackQuality?.() || '');
    } catch (_) {}
    if (!bestOn) resetQuality(player);
    const best = bestQuality(player);
    videoQuality = {playing, best, on: bestOn, asked: bestTries, still};
    if (!bestOn || !best) return;
    const ask = `${videoId} ${best}`;
    if (ask !== bestAsked) bestTries = 0;
    // Still another quality some time later (asked while the song was changing): twice more, no
    // endless asking where YouTube Music will not play it. Not while paused: nothing new is loaded
    // then, so the quality cannot change, and the tries were used up before the video went on.
    else if (still || playing === best || bestTries >= 3 || now - bestAskedAt < 6000) return;
    bestAsked = ask;
    bestAskedAt = now;
    bestTries += 1;
    askQuality(player, best);
  }

  // Asked for four times a second, not on every frame.
  function readMetadata(player, now, force) {
    if (!force && player === metadataPlayer && now - metadataAt < 250) return;
    try {
      metadata = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    } catch (_) {
      metadata = null;
    }
    metadataAt = now;
    metadataPlayer = player;
  }
  function findMedia(player) {
    try {
      return player.querySelector('video.html5-main-video') || player.querySelector('video');
    } catch (_) {
      return null;
    }
  }
  // Playing again, a seek or a pause is sent at once. A new video element (YouTube Music replaced it):
  // the old one is no longer listened to.
  function watchMedia(media) {
    if (!media || media === watchedMedia) return;
    const types = ['play', 'playing', 'pause', 'seeked'];
    for (const type of types) watchedMedia?.removeEventListener(type, publishNow);
    watchedMedia = media;
    for (const type of types) media.addEventListener(type, publishNow);
  }
  // 通常再生中は実videoの currentTime が最も高精度で、毎フレーム滑らかに進む。
  // ただし自動次曲では前曲videoが一瞬残るため、Player API と0.75秒以上食い違う
  // media時刻は旧曲とみなし、Player APIへフォールバックする。
  function readTime(player, media) {
    const apiTime = readNumber(() => player.getCurrentTime());
    const mediaTime = media ? readNumber(() => media.currentTime) : null;
    const agrees = mediaTime != null && (apiTime == null || Math.abs(mediaTime - apiTime) <= 0.75);
    return agrees && !media.ended
      ? {currentTime: mediaTime, timeSource: 'media'}
      : {currentTime: apiTime, timeSource: 'player-api'};
  }
  function readMuted(player) {
    try {
      return typeof player.isMuted === 'function' ? Boolean(player.isMuted()) : null;
    } catch (_) {
      return null;
    }
  }

  function publish(forceMetadata = false) {
    if (!enabled) return;
    const sampledAt = performance.now();
    const player = document.getElementById('movie_player');
    if (!player) return;
    readMetadata(player, sampledAt, forceMetadata);
    const media = findMedia(player);
    const videoId = String(metadata?.video_id || '');
    if (videoId !== songSeen) {
      songSeen = videoId;
      songSeenAt = sampledAt;
    }
    const {currentTime, timeSource} = readTime(player, media);
    const duration = readNumber(() => player.getDuration());
    const playerState = readNumber(() => player.getPlayerState());
    // Paused: the time stands still, so it is sent less often (schedule below).
    paused = media ? Boolean(media.paused) : playerState === 2;
    watchMedia(media);
    updateLevel(player, media, videoId, sampledAt);
    updateQuality(player, videoId, sampledAt, paused);
    if (!videoId && currentTime == null && duration == null) return;

    post({
      type: 'snapshot',
      payload: {
        videoId,
        title: String(metadata?.title || ''),
        artist: String(metadata?.author || metadata?.artist || ''),
        currentTime,
        duration,
        playerState,
        playbackRate: readNumber(() => (typeof player.getPlaybackRate === 'function' ? player.getPlaybackRate() : 1)),
        volume: readNumber(() => player.getVolume()),
        muted: readMuted(player),
        timeSource,
        videoQuality,
        level: {
          on: levelOn,
          db: levelDb,
          gain: Math.round(levelValue * 1000) / 1000,
          state: levelCtx ? levelCtx.state : 'none'
        },
        sampledAt
      }
    });
  }

  // Registered here, before the page's own scripts, so it runs before their "leave this site?"
  // listeners; it only acts after the extension's reload button was pressed.
  let skipLeaveQuestion = false;
  listen.call(
    window,
    'beforeunload',
    event => {
      if (!skipLeaveQuestion) return;
      event.stopImmediatePropagation();
    },
    true
  );

  // ---------- 拡張機能からの頼みごと ----------
  // What the extension can ask for, by the message's type; each gets the message's payload.
  const REQUESTS = new Map(
    Object.entries({
      'reload-page': reloadPage,
      'queue-info': sendQueueInfo,
      'queue-undo': undoRemoval,
      'play-header': playHeader,
      search: openSearch,
      'play-song': playSong,
      translation: translate,
      'level-config': payload => {
        levelOn = payload?.on !== false;
        levelCheckedAt = -Infinity;
      },
      'quality-config': payload => {
        bestOn = payload?.on !== false;
        bestCheckedAt = -Infinity;
      },
      'fade-config': payload => {
        const ms = Number(payload?.ms);
        fadeMs = Number.isFinite(ms) ? Math.min(1500, Math.max(0, ms)) : 300;
      },
      'set-volume': payload =>
        changeVolume(player => {
          const value = Math.round(Math.min(100, Math.max(0, Number(payload?.volume))));
          if (!Number.isFinite(value)) return false;
          player.setVolume(value);
          if (value > 0 && player.isMuted()) player.unMute();
        }),
      'toggle-mute': () =>
        changeVolume(player => {
          if (player.isMuted()) player.unMute();
          else player.mute();
        }),
      seek: payload => {
        const time = Number(payload?.time);
        if (Number.isFinite(time)) {
          withPlayerOf(payload, player => {
            if (typeof player.seekTo === 'function') player.seekTo(Math.max(0, time), true);
          });
        }
      },
      'toggle-playback': payload =>
        withPlayerOf(payload, player => {
          const state = readNumber(() => player.getPlayerState());
          if (state === null) return;
          if (state === 1 || state === 3) fadePause(player);
          else fadePlay(player);
        })
    })
  );
  listen.call(
    document,
    `ytmls-bridge-in-${key}`,
    event => {
      let message;
      try {
        message = parse(detailOf.call(event));
      } catch (_) {
        return;
      }
      if (!message || typeof message !== 'object') return;
      if (message.type === 'tracking-config') setEnabled(message.enabled === true);
      else REQUESTS.get(message.type)?.(message.payload);
    },
    false
  );

  function setEnabled(on) {
    enabled = on;
    if (enabled) {
      publish(true);
      schedule();
    } else {
      clearTimeout(timer);
      timer = null;
      resetLevel();
      resetQuality(document.getElementById('movie_player'));
    }
  }

  // The extension's reload notice: YouTube Music asks "reload this site?" while a song is loaded.
  // The person already chose to reload, so skip that question (see skipLeaveQuestion) and reload.
  function reloadPage() {
    skipLeaveQuestion = true;
    try {
      window.onbeforeunload = null;
    } catch (_) {}
    // On its way: whoever asked does not start it over (a slow connection).
    document.documentElement.dataset.ytmlsReloading = 'true';
    location.reload();
  }

  // ---------- 次のコンテンツ：「キューから削除」を元に戻す ----------
  // YouTube Music's queue drops the song and keeps nothing of it. Each one is kept here with the songs that
  // stood before and after it, for as long as the extension offers to put it back (src/content/queue-undo.js).
  let removals = [];
  const songOf = item =>
    item?.playlistPanelVideoRenderer ||
    item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
  // The number YouTube Music gave the song in this queue (the same song twice has two), with the song itself:
  // another list's numbers begin anew.
  const numberOf = item => {
    const {index, videoId} = songOf(item)?.navigationEndpoint?.watchEndpoint || {};
    return index === undefined ? undefined : `${index}/${videoId}`;
  };
  const queueParts = queue => {
    const state = queue.store.getState();
    return {
      songs: state.queue.items || [],
      automix: state.queue.automixItems || [],
      casting: state.castConnectionState === 'CONNECTED'
    };
  };
  function noteRemoval(before, after) {
    const part = ['songs', 'automix'].find(name => after[name].length === before[name].length - 1);
    if (!enabled || !part || after.casting || !after.songs.length) return;
    const list = before[part];
    const at = list.findIndex((item, i) => numberOf(item) !== numberOf(after[part][i]));
    const song = songOf(list[at]);
    if (numberOf(list[at]) === undefined) return;
    removals.push({part, item: list[at], at, left: numberOf(list[at - 1]), right: numberOf(list[at + 1])});
    const title = song.title?.runs?.map(run => run.text).join('') || song.title?.simpleText || '';
    post({type: 'queue-removed', payload: {title}});
  }
  // Taken hold of at the first press in a song's menu: the queue is not there from the start.
  function watchRemovals() {
    const queue = document.querySelector('ytmusic-player-queue')?.queue;
    if (typeof queue?.removeItem !== 'function' || Object.hasOwn(queue, 'removeItem')) return;
    const original = queue.removeItem;
    queue.removeItem = function (...args) {
      let before = null;
      try {
        before = queueParts(this);
      } catch (_) {}
      const result = original.apply(this, args);
      try {
        if (before) noteRemoval(before, queueParts(this));
      } catch (_) {}
      return result;
    };
  }
  listen.call(
    document,
    'click',
    event => {
      if (enabled && event.target?.closest?.('ytmusic-menu-popup-renderer')) watchRemovals();
    },
    true
  );
  // A song that was playing when it was removed comes back as one that is not.
  function notPlaying(item) {
    const mark = song => song && {...song, selected: false};
    const wrapper = item.playlistPanelVideoWrapperRenderer;
    if (!wrapper) return {...item, playlistPanelVideoRenderer: mark(item.playlistPanelVideoRenderer)};
    const primary = wrapper.primaryRenderer;
    return {
      ...item,
      playlistPanelVideoWrapperRenderer: {
        ...wrapper,
        primaryRenderer: {...primary, playlistPanelVideoRenderer: mark(primary.playlistPanelVideoRenderer)}
      }
    };
  }
  // The last one removed first, so each finds its neighbours again. forget: the offer is over.
  function undoRemoval(payload) {
    const all = removals;
    removals = [];
    if (payload?.forget) return;
    const queue = document.querySelector('ytmusic-player-queue')?.queue;
    for (const {part, item, at, left, right} of all.reverse()) {
      try {
        const now = queueParts(queue);
        const numbers = now[part].map(numberOf);
        if (now.casting || numbers.includes(numberOf(item))) continue;
        // Shuffled or moved since: beside the song it stood after, or before.
        const after = left === undefined ? -1 : numbers.indexOf(left);
        const before = right === undefined ? -1 : numbers.indexOf(right);
        if (after < 0 && before < 0 && numbers.length) continue; // another list by now
        const index = after >= 0 ? after + 1 : before >= 0 ? before : Math.min(at, numbers.length);
        const nextQueueItemId = queue.store.getState().queue.nextQueueItemId;
        if (part === 'songs') {
          queue.store.dispatch({
            type: 'ADD_ITEMS',
            payload: {items: [notPlaying(item)], index, shouldAssignIds: false, nextQueueItemId}
          });
        } else {
          const automixItems = now.automix.slice();
          automixItems.splice(index, 0, item);
          queue.store.dispatch({
            type: 'REPLACE_AUTOMIX_ITEMS',
            payload: {automixItems, shouldAssignIds: false, nextQueueItemId}
          });
        }
      } catch (_) {
        // The queue is as it was.
      }
    }
  }
  // The queue's songs (the Mac-style Up Next panel): YouTube Music loads their pictures only when
  // the queue is on screen, so the picture addresses and video ids come from its own item data.
  function sendQueueInfo() {
    const list = [...document.querySelectorAll('ytmusic-player-queue-item')].map(item => {
      const data = rendererData(item);
      const thumbs = Array.isArray(data?.thumbnail?.thumbnails) ? data.thumbnail.thumbnails : [];
      const small = thumbs.filter(t => t && typeof t.url === 'string').sort((a, b) => (a.width || 0) - (b.width || 0));
      const pick = small.find(t => (t.width || 0) >= 88) || small.at(-1) || null;
      return {videoId: typeof data?.videoId === 'string' ? data.videoId : '', thumb: pick ? String(pick.url) : ''};
    });
    post({type: 'queue-info', payload: list});
  }

  // The data YouTube Music keeps on one of its elements.
  function rendererData(el) {
    try {
      return el?.data || el?.__data?.data || null;
    } catch (_) {
      return null;
    }
  }
  // YouTube Music goes to an endpoint of its own (no reload, so the music goes on). answer: the type
  // of the reply, which says whether there was anywhere to go.
  function navigate(answer, payload, findTarget) {
    let ok = false;
    try {
      const {target, endpoint} = findTarget() || {};
      if (target && endpoint && typeof endpoint === 'object') {
        dispatch.call(target, new CustomEventCtor('yt-navigate', {bubbles: true, composed: true, detail: {endpoint}}));
        ok = true;
      }
    } catch (_) {
      ok = false;
    }
    post({type: answer, payload: {id: payload?.id, ok}});
  }

  // The album / playlist page's red "再生" (the Mac-style screen): plays the list from its first
  // song through the endpoint YouTube Music keeps on the header's own round play button. Pressing
  // that button instead only paused and resumed when the list was the one already playing.
  // With payload.shuffle, YouTube Music's own "シャッフル再生": as the header's ⋮ menu has it in its data
  // (the menu is not opened: it stayed open), else the same made for this list. (A list of one's own has
  // a round button instead, which gets its command from elsewhere: pressed from here, nothing played.)
  // YouTube Music's own lists (RD…) take another word for it: with the other's, no song came back.
  const shuffleParams = list => (/^RD/.test(list) ? 'wAEB8gECGAE%3D' : 'wAEB8gECKAE%3D');
  function playHeader(payload) {
    if (payload?.shuffle && shuffleLoaded()) {
      post({type: 'play-header-result', payload: {id: payload.id, ok: true, here: true}});
      return;
    }
    navigate('play-header-result', payload, () => {
      const header = document.querySelector(
        'ytmusic-browse-response:not([hidden]) :is(ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer)'
      );
      if (!header) return null;
      if (!payload?.shuffle) {
        const target = header.querySelector('ytmusic-play-button-renderer');
        return {target, endpoint: rendererData(target)?.playNavigationEndpoint};
      }
      const found = [header, ...header.querySelectorAll('ytmusic-menu-renderer')]
        .map(at => findShuffle(rendererData(at)))
        .find(Boolean);
      // With payload.closed, YouTube Music's own word for "do not open the page of the song playing".
      const shuffled = endpoint => ({
        target: header,
        endpoint: !payload.closed
          ? endpoint
          : {
              ...endpoint,
              watchPlaylistEndpoint: {
                ...endpoint.watchPlaylistEndpoint,
                watchPlaylistEndpointMusicConfig: {
                  ...endpoint.watchPlaylistEndpoint.watchPlaylistEndpointMusicConfig,
                  suggestedInitialPlayerMode: 'MUSIC_WATCH_PLAYER_MODE_COLLAPSED'
                }
              }
            }
      });
      if (found?.watchPlaylistEndpoint) return shuffled(found);
      // Never one with a song in it (watchEndpoint): when that song is in the queue already, YouTube Music
      // only goes to it, and the second press did not shuffle.
      const play = rendererData(header.querySelector('ytmusic-play-button-renderer'))?.playNavigationEndpoint;
      const playlistId =
        found?.watchEndpoint.playlistId ||
        (play?.watchEndpoint || play?.watchPlaylistEndpoint)?.playlistId ||
        new URLSearchParams(location.search).get('list');
      if (playlistId) {
        return shuffled({watchPlaylistEndpoint: {playlistId, params: shuffleParams(playlistId)}});
      }
      return null;
    });
  }
  // Loading a song, the player asks for its own width and height over twenty times, and each time the
  // browser styled the whole page anew (seconds in all). They do not change meanwhile: measured once.
  function withPlayerSizeKept(work) {
    const player = document.getElementById('movie_player');
    const sizes = player ? {clientWidth: player.clientWidth, clientHeight: player.clientHeight} : {};
    try {
      for (const [name, value] of Object.entries(sizes)) {
        Object.defineProperty(player, name, {configurable: true, value});
      }
      work();
    } finally {
      for (const name of Object.keys(sizes)) delete player[name];
    }
  }
  // The open list is the queue already: shuffled here, on to another song at once. Asked for anew, YouTube
  // Music emptied the queue first, and it was silent for seconds. Only when the queue has every song of
  // the page's list and no other (a song added or removed since: asked for anew).
  function shuffleLoaded() {
    try {
      const page = document.querySelector('ytmusic-browse-response:not([hidden])');
      const queue = document.querySelector('ytmusic-player-queue')?.queue;
      const state = queue?.store?.getState?.();
      if (!page || !state || state.castConnectionState === 'CONNECTED') return false;
      const watch = item =>
        (
          item?.playlistPanelVideoRenderer ||
          item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer
        )?.navigationEndpoint?.watchEndpoint;
      const items = state.queue.items;
      const at = state.queue.selectedItemIndex;
      const current = watch(items[at]);
      const play = rendererData(page.querySelector('ytmusic-play-button-renderer'))?.playNavigationEndpoint;
      const list = (play?.watchEndpoint || play?.watchPlaylistEndpoint)?.playlistId;
      if (!list || !current || !items.every(item => watch(item)?.playlistId === list)) return false;
      const shelf = rendererData(page.querySelector('ytmusic-playlist-shelf-renderer, ytmusic-shelf-renderer'));
      // (Songs that cannot be played, shown grey, are not in the queue. A row that is no song: more to load.)
      const songs = shelf?.contents
        ?.map(row => row?.musicResponsiveListItemRenderer)
        .filter(row => !/GREY_OUT/.test(row?.musicItemRendererDisplayPolicy || ''))
        .map(row => row?.playlistItemData);
      if (!songs?.length || songs.length !== items.length || shelf.continuations) return false;
      const queued = new Set(items.flatMap(item => [watch(item).playlistSetVideoId, watch(item).videoId]));
      if (!songs.every(song => queued.has(song?.playlistSetVideoId || song?.videoId))) return false;

      const others = items.filter((_, index) => index !== at);
      for (let i = others.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [others[i], others[j]] = [others[j], others[i]];
      }
      const first = others.findIndex(item => watch(item).videoId !== current.videoId);
      if (first < 0) return false;
      others.unshift(...others.splice(first, 1));
      // The song playing keeps its place for now (it would be loaded for a moment otherwise), unless
      // that is the first one.
      others.splice(at || 1 + Math.floor(Math.random() * others.length), 0, items[at]);
      queue.unblockPlaybackAutostart?.();
      queue.autoPlaying = false;
      withPlayerSizeKept(() => {
        queue.store.dispatch({type: 'RESET_ITEMS', payload: others});
        queue.store.dispatch({type: 'SET_INDEX', payload: 0});
      });
      return true;
    } catch (_) {
      return false;
    }
  }
  // A song by its id, in the list it was playing from (after a reload: after-reload.js).
  function playSong(payload) {
    const valid = (value, longest) => new RegExp(`^[\\w-]{1,${longest}}$`).test(String(value || ''));
    const {videoId, list, time} = payload || {};
    const watch = {videoId};
    if (valid(list, 80)) watch.playlistId = list;
    // From this second on, never heard from 0:00.
    if (Number(time) >= 1) watch.startTimeSeconds = Math.floor(Number(time));
    navigate(
      'play-song-result',
      payload,
      () =>
        valid(videoId, 20) && {
          target: document.querySelector('ytmusic-app'),
          endpoint: {watchEndpoint: watch}
        }
    );
  }
  // The endpoint of a renderer marked with the shuffle icon, or named シャッフル, anywhere in this data.
  // Only one that plays: others (a switch's) do nothing when navigated to.
  function findShuffle(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 10) return null;
    const icon = node.icon?.iconType || node.defaultIcon?.iconType || node.iconName;
    const text = node.text;
    const name =
      typeof text?.simpleText === 'string'
        ? text.simpleText
        : Array.isArray(text?.runs)
          ? text.runs.map(r => r?.text || '').join('')
          : '';
    const endpoint = [
      node.navigationEndpoint,
      node.serviceEndpoint,
      node.command,
      node.defaultNavigationEndpoint,
      node.defaultServiceEndpoint,
      node.onTap?.innertubeCommand
    ].find(at => at?.watchEndpoint || at?.watchPlaylistEndpoint);
    if (endpoint && (icon === 'MUSIC_SHUFFLE' || icon === 'SHUFFLE' || /シャッフル|shuffle/i.test(name))) {
      return endpoint;
    }
    for (const key of Object.keys(node)) {
      const found = findShuffle(node[key], depth + 1);
      if (found) return found;
    }
    return null;
  }

  // A search from the Mac-style screen's search field: YouTube Music moves to its results page
  // itself (the page does not ask "サイトから移動しますか？").
  function openSearch(payload) {
    const query = typeof payload?.query === 'string' ? payload.query.slice(0, 500) : '';
    navigate(
      'search-result',
      payload,
      () =>
        query && {
          target: document.querySelector('ytmusic-app'),
          endpoint: {
            commandMetadata: {
              webCommandMetadata: {
                url: `/search?q=${encodeURIComponent(query)}`,
                webPageType: 'WEB_PAGE_TYPE_SEARCH',
                rootVe: 4724
              }
            },
            searchEndpoint: {query}
          }
        }
    );
  }

  // Japanese translations of the lyrics (lyrics-translation.js), when the extension's own world
  // cannot reach the browser's built-in translator. Only text goes back and forth.
  function translate(payload) {
    const {id, op} = payload || {};
    const text = String(payload?.text || '');
    const reply = (result, error) => post({type: 'translation-result', payload: {id, result, error}});
    // A language code only (en, pt-BR …).
    const source = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(String(payload?.source || '')) ? String(payload.source) : '';
    if (!globalThis.Translator || (op !== 'detect' && !source)) {
      reply(null, 'unavailable');
      return;
    }
    // Lyrics text only: a bounded length.
    if (text.length > 6000) {
      reply(null, 'too long');
      return;
    }
    (async () => {
      if (op === 'detect') return detectLanguage(text);
      if (op === 'availability') {
        return String(await globalThis.Translator.availability({sourceLanguage: source, targetLanguage: 'ja'}));
      }
      if (op === 'prepare') {
        await translatorFrom(source);
        return true;
      }
      if (op === 'translate') {
        bridgeTranslatorsInUse.set(source, (bridgeTranslatorsInUse.get(source) || 0) + 1);
        try {
          return String(await (await translatorFrom(source)).translate(text));
        } finally {
          bridgeTranslatorsInUse.set(source, Math.max(0, (bridgeTranslatorsInUse.get(source) || 1) - 1));
        }
      }
      throw Error('unknown');
    })().then(
      result => reply(result, null),
      error => reply(null, String((error && error.message) || error))
    );
  }
  async function detectLanguage(text) {
    if (!globalThis.LanguageDetector) return '';
    const detector = await globalThis.LanguageDetector.create();
    let results;
    try {
      results = await detector.detect(text);
    } finally {
      try {
        detector.destroy?.();
      } catch (_) {}
    }
    const best = results && results[0];
    return best && best.confidence > 0.4 && best.detectedLanguage !== 'und'
      ? String(best.detectedLanguage).split('-')[0]
      : '';
  }
  // The translator from this language into Japanese; at most a few are kept.
  function translatorFrom(source) {
    const kept = bridgeTranslators.get(source);
    if (kept) return kept;
    if (bridgeTranslators.size >= 4) {
      // The oldest one not translating right now (one in use is never ended under its request).
      const idle = [...bridgeTranslators.keys()].find(key => !bridgeTranslatorsInUse.get(key));
      if (idle !== undefined) {
        bridgeTranslators.get(idle).then(
          t => t?.destroy?.(),
          () => {}
        );
        bridgeTranslators.delete(idle);
      }
    }
    const made = Promise.resolve(globalThis.Translator.create({sourceLanguage: source, targetLanguage: 'ja'}));
    bridgeTranslators.set(source, made);
    // Only this attempt's entry (a newer one made after it stays).
    made.catch(() => {
      if (bridgeTranslators.get(source) === made) bridgeTranslators.delete(source);
    });
    return made;
  }

  // Volume (the Mac-style toolbar and Now Playing screen): 0-100, through the player itself so
  // YouTube Music's own volume stays in step. Not tied to a song.
  function changeVolume(change) {
    const player = document.getElementById('movie_player');
    if (!player) return;
    try {
      if (change(player) === false) return;
    } catch (_) {}
    publish(true);
  }

  // 表示している歌詞と実再生曲が一致する時だけ操作する。古いvideo要素には触れない。
  function withPlayerOf(payload, act) {
    const videoId = String(payload?.videoId || '');
    const player = enabled && videoId ? document.getElementById('movie_player') : null;
    if (!player) return;
    try {
      if (String(player.getVideoData()?.video_id || '') === videoId) act(player);
    } catch (_) {}
  }

  // ---------- Pause / resume with a short fade (like Apple Music) ----------
  // Pausing lowers the sound to nothing over fadeMs, then pauses and puts the volume back; playing
  // starts silent and rises to the volume over a little less. Only the media element's own volume is
  // moved (not the player's setting, so YouTube Music's volume and our slider do not change), and the
  // exact value from before is put back. If something else changes the volume meanwhile (the person,
  // YouTube Music, a new song), the fade stops and leaves it alone.
  let fadeMs = 300;
  let fade = null;
  const fadeMedia = player =>
    player.querySelector?.('video') || document.querySelector('video.html5-main-video, video');
  function stopFade(restore) {
    if (!fade) return;
    const {media, normal, frame, timer: wait, onPlaying} = fade;
    cancelAnimationFrame(frame);
    clearTimeout(wait);
    if (onPlaying && media) media.removeEventListener('playing', onPlaying);
    fade = null;
    if (restore && media) {
      try {
        media.volume = normal;
      } catch (_) {}
    }
  }
  // aborted: something else moved the volume meanwhile (theirs is kept).
  // rising: ease out, so the sound is there at once and only its last part swells (an ease in and
  // out kept the first tenth of a second nearly silent, and playing seemed to start late).
  function rampVolume(media, from, to, ms, done, aborted = () => {}, rising = false) {
    const started = performance.now();
    let last = from;
    try {
      media.volume = from;
      last = media.volume;
    } catch (_) {
      fade = null;
      done();
      return;
    }
    const step = now => {
      if (!fade || fade.media !== media) return;
      if (Math.abs(media.volume - last) > 0.002) {
        fade = null;
        aborted();
        return;
      }
      const p = Math.min(1, (now - started) / ms);
      const eased = rising ? 1 - (1 - p) * (1 - p) : 0.5 - Math.cos(Math.PI * p) / 2;
      try {
        media.volume = Math.min(1, Math.max(0, from + (to - from) * eased));
        last = media.volume;
      } catch (_) {}
      if (p < 1) {
        fade.frame = requestAnimationFrame(step);
      } else {
        fade = null;
        done();
      }
    };
    fade.frame = requestAnimationFrame(step);
  }
  // Back to the volume once the pause has taken (not heard: the sound has stopped by then), unless
  // something else set it meanwhile. Once only, by the pause or after 400ms, whichever comes first (a
  // listener left waiting would set the old volume again at some later pause).
  function volumeBackOncePaused(media, normal) {
    const faded = media.volume;
    let done = false;
    const putBack = () => {
      if (done) return;
      done = true;
      media.removeEventListener('pause', putBack);
      try {
        if (media.volume === faded) media.volume = normal;
      } catch (_) {}
    };
    if (media.paused) {
      putBack();
      return;
    }
    media.addEventListener('pause', putBack, {once: true});
    setTimeout(putBack, 400);
  }
  function fadePause(player) {
    const media = fadeMedia(player);
    // Pressed again while it fades out: the person changed their mind, keep playing.
    if (fade?.kind === 'out') {
      stopFade(true);
      return;
    }
    // From where a fade-in has got to (no jump up first); the volume to put back stays the same.
    const normal = fade ? fade.normal : media?.volume;
    stopFade(false);
    if (!fadeMs || !media || media.muted || !(normal > 0) || !(media.volume > 0) || document.hidden) {
      try {
        player.pauseVideo();
      } catch (_) {}
      if (media && normal > 0 && media.volume !== normal) {
        try {
          media.volume = normal;
        } catch (_) {}
      }
      return;
    }
    fade = {kind: 'out', media, normal, frame: 0, timer: 0};
    const pauseNow = () => {
      try {
        player.pauseVideo();
      } catch (_) {}
    };
    rampVolume(
      media,
      media.volume,
      0,
      fadeMs,
      () => {
        pauseNow();
        volumeBackOncePaused(media, normal);
      },
      pauseNow
    );
  }
  function fadePlay(player) {
    const media = fadeMedia(player);
    const normal = fade ? fade.normal : media?.volume;
    stopFade(true);
    if (!fadeMs || !media || media.muted || !(normal > 0) || document.hidden) {
      try {
        player.playVideo();
      } catch (_) {}
      return;
    }
    fade = {kind: 'in', media, normal, frame: 0, timer: 0};
    try {
      media.volume = 0;
    } catch (_) {}
    try {
      player.playVideo();
    } catch (_) {}
    // Only once per fade: the 'playing' event and the timer below can both call it, and two ramps on
    // the same media would each take the other's step for an outside change and stop near silence.
    const rise = () => {
      if (fade?.kind !== 'in' || fade.media !== media || fade.rising) return;
      fade.rising = true;
      clearTimeout(fade.timer);
      media.removeEventListener('playing', rise);
      rampVolume(
        media,
        0,
        normal,
        Math.round(fadeMs * 0.7),
        () => {},
        () => {},
        true
      );
    };
    // Rise once the sound really starts (or after a moment, if it never says so).
    if (!media.paused && media.readyState >= 3) {
      rise();
    } else {
      fade.onPlaying = rise;
      media.addEventListener('playing', rise, {once: true});
      fade.timer = setTimeout(() => {
        if (fade?.kind === 'in' && fade.media === media) {
          if (media.paused) stopFade(true);
          else rise();
        }
      }, 1500);
    }
  }

  // The fades step on animation frames, which stop in a hidden tab: hidden mid-fade, finish it at once
  // (a fade-out pauses and puts the volume back, a fade-in goes straight to the volume).
  // A fade-out pauses first and puts the volume back after (the other way round, the sound came back
  // at full volume for a moment before the pause took).
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !fade) return;
    const {kind, media, normal} = fade;
    if (kind !== 'out') {
      stopFade(true);
      return;
    }
    stopFade(false);
    try {
      document.getElementById('movie_player')?.pauseVideo?.();
    } catch (_) {}
    if (media) volumeBackOncePaused(media, normal);
  });

  // About 30 times a second while playing (the lyrics follow each word); 4 times a second while paused,
  // and 10 times with no lyrics on screen but the line in the top bar (the player page closed). Just after
  // a song change always the first: the change counts once a few reports agree.
  let timer = null;
  let layout = null;
  function untilNext() {
    if (paused) return 250;
    if (performance.now() - songSeenAt < 2000 || document.getElementById('ytmls-fullscreen')) return 34;
    if (!layout?.isConnected) layout = document.querySelector('ytmusic-app-layout');
    const closed = layout && !layout.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened');
    return closed ? 100 : 34;
  }
  function schedule() {
    if (!enabled || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      publish();
      schedule();
    }, untilNext());
  }
  function publishNow() {
    if (!enabled) return;
    clearTimeout(timer);
    timer = null;
    publish();
    schedule();
  }
  publish(true);
  schedule();
})();
