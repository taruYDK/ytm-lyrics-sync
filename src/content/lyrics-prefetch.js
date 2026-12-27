// ---------- 次の曲の歌詞を先に読み込む ----------
// While a song plays, the next song in the queue (次に再生) is looked up with the same providers
// and the best lyrics are put in the lyrics cache. When that song starts, checkTrackChange finds
// them in the cache and shows them at once, without waiting for the providers.
// One look-ahead at a time, once per song, after the song on screen has its lyrics. Searches run
// under their own key (STATE.prefetchKeys), so the providers keep going for it and never write
// progress into the lyrics panel (providerStatus).
const PREFETCH_START_AFTER_MS = 6000; // after the song on screen started (its own search first)
// The song on screen shows lyrics, but a slow provider can keep its search open for a long time
// (or, on a bad network, not end at all): look ahead anyway after this long.
const PREFETCH_START_WHILE_SEARCHING_MS = 15000;
const PREFETCH_TIMEOUT_MS = 25000;
const PREFETCH_RETRY_MS = 20000; // the queue can fill in later
const PREFETCH_MAX_TRIES = 3;
const prefetchState = {
  forKey: '',
  tries: 0,
  lastTryAt: 0,
  running: false,
  trackKey: '',
  trackSince: 0,
  next: '',
  result: '-',
  ms: 0,
  waiting: '',
  cacheKey: '',
  nextId: ''
};

// Lyrics found ahead, by video id (a few songs): checkTrackChange takes them when the song starts
// and its own cache key (from the title and artist the player reports) has nothing.
const prefetchedLyrics = new Map();
function keepPrefetchedLyrics(videoId, result, title = '') {
  if (!videoId || !result) return;
  notePrefetchedNoLyrics(videoId, false);
  prefetchedLyrics.delete(videoId);
  prefetchedLyrics.set(videoId, {
    ...result,
    _providerSignature: providerConfigSignature(),
    _aheadTitle: String(title || '')
  });
  while (prefetchedLyrics.size > 6) prefetchedLyrics.delete(prefetchedLyrics.keys().next().value);
}
// Whether lyrics looked up ahead are waiting for this song, with the title the queue showed (so a
// new video id still paired with the previous song's title is not taken for it).
function peekPrefetchedLyrics(videoId, title) {
  const result = videoId ? prefetchedLyrics.get(String(videoId)) : null;
  if (!result) return false;
  return (
    !result._aheadTitle ||
    (typeof titlesLikelySame === 'function'
      ? titlesLikelySame(title, result._aheadTitle)
      : String(title) === result._aheadTitle)
  );
}
// Songs looked up ahead that found no lyrics (a few): the next-song card says 歌詞なし for them.
const prefetchedNoLyrics = new Set();
function notePrefetchedNoLyrics(videoId, none) {
  if (!videoId) return;
  prefetchedNoLyrics.delete(String(videoId));
  if (!none) return;
  prefetchedNoLyrics.add(String(videoId));
  while (prefetchedNoLyrics.size > 6) prefetchedNoLyrics.delete(prefetchedNoLyrics.values().next().value);
}
function prefetchFoundNoLyrics(videoId) {
  return Boolean(videoId && prefetchedNoLyrics.has(String(videoId)));
}
function readPrefetchedLyrics(videoId) {
  return (videoId && prefetchedLyrics.get(String(videoId))) || null;
}
function takePrefetchedLyrics(videoId) {
  const result = videoId ? prefetchedLyrics.get(String(videoId)) : null;
  if (result) prefetchedLyrics.delete(String(videoId));
  return result || null;
}
function prefetchDuration(text) {
  const parts = String(text || '')
    .trim()
    .split(':')
    .map(Number);
  if (!parts.length || parts.some(n => !Number.isFinite(n))) return null;
  return parts.reduce((sum, n) => sum * 60 + n, 0) || null;
}
// The video ids of the queue's songs, in the queue's order, from the player bridge (the page's own
// item data; the content script cannot read it).
function requestQueueIds(timeoutMs = 1500) {
  return new Promise(resolve => {
    if (typeof ytmlsBridge === 'undefined') {
      resolve(null);
      return;
    }
    let off = null;
    const timer = setTimeout(() => {
      off?.();
      resolve(null);
    }, timeoutMs);
    off = ytmlsBridge.listen(message => {
      if (message?.type !== 'queue-info' || !Array.isArray(message.payload)) return;
      clearTimeout(timer);
      off?.();
      resolve(message.payload);
    });
    ytmlsBridge.send({type: 'queue-info'});
  });
}
// The song after the one playing: the next queue item with a different video id (the autoplay
// suggestions follow the queue, so after the last queued song this is the one autoplay picks).
function nextQueueSong(ids, currentId = getAuthoritativeVideoId()) {
  const items = [...document.querySelectorAll('ytmusic-player-queue-item')];
  if (!items.length || !Array.isArray(ids) || ids.length !== items.length) return null;
  const text = (el, selector) =>
    String(el.querySelector(selector)?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
  // By the playing song's id. Only without an id, by the marked item (the automix part of the queue
  // can hold a second marked item, so with an id that is not in the queue it is not guessed).
  let at = currentId
    ? ids.findIndex(item => item?.videoId === currentId)
    : items.findIndex(el => el.hasAttribute('selected'));
  if (at < 0) return null;
  // すべてリピート: after the last song of the queue comes its first, not the suggestions under it.
  const suggested = item => Boolean(item.closest?.('#automix-contents'));
  let order = items.map((_, i) => i).slice(at + 1);
  if (typeof outroRepeatMode === 'function' && outroRepeatMode() === 'all' && !suggested(items[at])) {
    order = [...order, ...items.map((_, i) => i).slice(0, at)].filter(i => !suggested(items[i]));
  }
  for (const i of order) {
    // The video version of a song sits right after it in the queue, hidden (#counterpart-renderer,
    // like apple-shell.js's 次の曲をのぞく): the same song, not the next one.
    if (items[i].closest?.('#counterpart-renderer')) continue;
    const videoId = String(ids[i]?.videoId || '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || videoId === currentId) continue;
    const title = text(items[i], '.song-title');
    const artist = text(items[i], '.byline').split(/[•·]/)[0].trim();
    if (!title) continue;
    // The picture from the item's own data (the queue loads its pictures only when on screen).
    const img = items[i].querySelector('img');
    const art = String(ids[i]?.thumb || img?.currentSrc || img?.src || '');
    return {videoId, title, artist, duration: prefetchDuration(text(items[i], '.duration')), art};
  }
  return null;
}
// The same choice the search for the song on screen makes in the end (checkTrackChange's
// reevaluateCandidates with force): fitting language first, then recommendation, quality, purity;
// failing that, the best-scored candidate.
function pickPrefetchedLyrics(results, info) {
  const expected = inferTrackLanguage(info);
  const ranked = results
    .map(raw => {
      const result = sanitizeCandidateForTrackLanguage(raw, expected);
      if (!result) return null;
      result._recommendationScore = candidateRecommendationScore(result, info, expected);
      return {
        result,
        languageFit: lyricsLanguageFit(result, info, expected),
        score: result._recommendationScore,
        quality: resultQuality(result),
        purity: result._languageSanitized ? 0 : 1
      };
    })
    .filter(entry => entry && entry.languageFit >= 0)
    .sort((a, b) => b.languageFit - a.languageFit || b.score - a.score || b.quality - a.quality || b.purity - a.purity);
  if (ranked[0]) return ranked[0].result;
  return (
    results
      .map(result => ({
        result,
        score: candidateRecommendationScore(result, info, expected),
        quality: resultQuality(result)
      }))
      .sort((a, b) => b.score - a.score || b.quality - a.quality)[0]?.result || null
  );
}
async function prefetchLyricsFor(song) {
  const base = {videoId: song.videoId, title: song.title, artist: song.artist};
  const info = effectiveSearchInfo(base) || base;
  const cacheKey = lyricsCacheKey(info);
  prefetchState.cacheKey = cacheKey;
  if (!cacheKey) return 'no-title';
  // Saved and pinned lyrics win over any search when the song starts: nothing to look up.
  if (localLyricsResult(info.videoId) || getPinnedLyricsEntry(info.videoId)) return 'saved';
  const cached = STATE.lyricsCache.get(cacheKey);
  if (cached && cached._providerSignature === providerConfigSignature()) {
    keepPrefetchedLyrics(info.videoId, cached, info.title);
    return 'cached';
  }
  const key = `prefetch::${info.videoId}::${info.title}::${info.artist}`;
  STATE.prefetchKeys.add(key);
  try {
    const results = [];
    const tasks = providerTasksFor(info, song.duration, key).map(async provider => {
      let result = null;
      try {
        result = await provider.run();
      } catch (_) {
        result = null;
      }
      if (!STATE.prefetchKeys.has(key) || !result || !Array.isArray(result.lines) || !result.lines.length) return;
      if (String(result.syncLevel || 'none') === 'none' || !result.lines.some(line => line && line.time != null)) {
        return;
      }
      result._providerKey = provider.key;
      result._candidateId = lyricCandidateIdentity(result);
      if (!results.some(other => other._candidateId === result._candidateId)) results.push(result);
    });
    await Promise.race([Promise.allSettled(tasks), sleep(PREFETCH_TIMEOUT_MS)]);
    if (!STATE.prefetchKeys.has(key)) return 'cancelled';
    // The song may have started meanwhile and found (or been given) its lyrics: keep those.
    const now = STATE.lyricsCache.get(cacheKey);
    if (now && now._providerSignature === providerConfigSignature()) {
      keepPrefetchedLyrics(info.videoId, now, info.title);
      return 'cached';
    }
    const best = pickPrefetchedLyrics(results, info);
    if (!best) {
      notePrefetchedNoLyrics(info.videoId, true);
      return 'none';
    }
    rememberLyricsInCache(cacheKey, best);
    keepPrefetchedLyrics(info.videoId, best, info.title);
    return `found:${best._source || best._providerKey || '?'}`;
  } finally {
    STATE.prefetchKeys.delete(key);
  }
}
function cancelLyricsPrefetch() {
  STATE.prefetchKeys.clear();
}
async function maybePrefetchNextLyrics() {
  if (!STATE.enabled || STATE.prefetchNextLyrics === false || STATE.contextInvalidated) {
    if (STATE.prefetchKeys.size) cancelLyricsPrefetch();
    return;
  }
  const trackKey = STATE.lastTrackKey;
  if (!trackKey) return;
  const now = performance.now();
  if (trackKey !== prefetchState.trackKey) {
    prefetchState.trackKey = trackKey;
    prefetchState.trackSince = now;
  }
  const playing = now - prefetchState.trackSince;
  const searchHolds = STATE.isSearching && !(STATE.hasLyricsResult && playing >= PREFETCH_START_WHILE_SEARCHING_MS);
  prefetchState.waiting = prefetchState.running
    ? ''
    : playing < PREFETCH_START_AFTER_MS
      ? 'song-just-started'
      : searchHolds
        ? STATE.hasLyricsResult
          ? 'current-search-still-running'
          : 'current-lyrics-not-found-yet'
        : '';
  if (prefetchState.running || playing < PREFETCH_START_AFTER_MS || searchHolds) return;
  // Repeating this one song: the next song in the queue does not come, so it is not looked up.
  if (typeof outroRepeatsOne === 'function' && outroRepeatsOne()) {
    prefetchState.waiting = 'repeat-one';
    return;
  }
  if (
    prefetchState.forKey === trackKey &&
    (prefetchState.tries >= PREFETCH_MAX_TRIES || now - prefetchState.lastTryAt < PREFETCH_RETRY_MS)
  ) {
    return;
  }
  if (prefetchState.forKey !== trackKey) {
    prefetchState.forKey = trackKey;
    prefetchState.tries = 0;
  }
  prefetchState.tries += 1;
  prefetchState.lastTryAt = now;
  prefetchState.running = true;
  const started = performance.now();
  try {
    const song = nextQueueSong(await requestQueueIds());
    if (!song) {
      prefetchState.result = 'no-next';
      return;
    }
    prefetchState.nextId = song.videoId;
    prefetchState.next = `${song.title} / ${song.artist}`;
    prefetchState.result = 'searching';
    prefetchState.result = await prefetchLyricsFor(song);
    // The next-song card may already be up for it (a short outro, slow providers): filled in now.
    if (typeof refreshOutroNextLyrics === 'function') refreshOutroNextLyrics(song.videoId);
    // Done with this song (found, nothing found, or nothing to do): no more tries for it.
    if (prefetchState.result !== 'cancelled') prefetchState.tries = PREFETCH_MAX_TRIES;
  } catch (error) {
    prefetchState.result = `error:${String(error?.message || error).slice(0, 60)}`;
  } finally {
    prefetchState.ms = Math.round(performance.now() - started);
    prefetchState.running = false;
  }
}
// Another song comes next than the one looked up (シャッフル, a changed queue): that one is looked up too.
function prefetchChangedNext(videoId) {
  if (prefetchState.running || prefetchState.forKey !== STATE.lastTrackKey) return;
  if (!prefetchState.nextId || prefetchState.nextId === videoId) return;
  prefetchState.tries = 0;
  prefetchState.lastTryAt = -Infinity;
  void maybePrefetchNextLyrics();
}
function prefetchDiagnostics() {
  return `songStart=${STATE.lastCacheLookup || '-'} startKey="${STATE.lastCacheLookupKey || '-'}" aheadKey="${prefetchState.cacheKey || '-'}" on=${STATE.prefetchNextLyrics !== false} waiting=${prefetchState.waiting || '-'} next="${prefetchState.next || '-'}" result=${prefetchState.result} ms=${prefetchState.ms} tries=${prefetchState.tries} running=${prefetchState.running}`;
}
// Its own slow timer: the content script's tick follows the screen's frames, which stop while the
// tab is in the background, and music often plays from a background tab.
setInterval(() => {
  void maybePrefetchNextLyrics();
}, 2000);
