// ---------- 次の曲の歌詞を先に読み込む ----------
// While a song plays, the next song in the queue (次に再生) is looked up with the same providers
// and the best lyrics are put in the lyrics cache. When that song starts, checkTrackChange finds
// them in the cache and shows them at once, without waiting for the providers.
// One look-ahead at a time, once per song, after the song on screen has its lyrics. Searches run
// under their own key (STATE.prefetchKeys), so the providers keep going for it and never write
// progress into the lyrics panel (providerStatus). Only the quick, one-request providers are asked
// (providerTasksFor's light ones: YouTube Music, Better Lyrics V2, LRCLIB's quick search), so a
// look-ahead costs a few requests, not the whole search again; the full search still runs if the
// song starts without lyrics.
const PREFETCH_START_AFTER_MS = 6000; // after the song on screen started (its own search first)
// The song on screen shows lyrics, but a slow provider can keep its search open for a long time
// (or, on a bad network, not end at all): look ahead anyway after this long.
const PREFETCH_START_WHILE_SEARCHING_MS = 15000;
const PREFETCH_TIMEOUT_MS = 25000;
const PREFETCH_RETRY_MS = 20000; // the queue can fill in later
const PREFETCH_MAX_TRIES = 3;
const prefetchState = {
 forKey: '', tries: 0, lastTryAt: 0, running: false, trackKey: '', trackSince: 0,
 next: '', result: '-', ms: 0, waiting: '', cacheKey: '',
};

// Lyrics found ahead, by video id (a few songs): checkTrackChange takes them when the song starts
// and its own cache key (from the title and artist the player reports) has nothing.
const prefetchedLyrics = new Map();
let prefetchCancel = null; // ends the running look-ahead at once (cancelLyricsPrefetch)
function keepPrefetchedLyrics(videoId, result, title = '') {
 if (!videoId || !result) return;
 prefetchedLyrics.delete(videoId);
 prefetchedLyrics.set(videoId, {...result, _providerSignature: providerConfigSignature(), _aheadTitle: String(title || '')});
 while (prefetchedLyrics.size > 6) prefetchedLyrics.delete(prefetchedLyrics.keys().next().value);
}
// Whether lyrics looked up ahead are waiting for this song, with the title the queue showed (so a
// new video id still paired with the previous song's title is not taken for it).
function peekPrefetchedLyrics(videoId, title) {
 const result = videoId ? prefetchedLyrics.get(String(videoId)) : null;
 if (!result) return false;
 return !result._aheadTitle || (typeof titlesLikelySame === 'function' ? titlesLikelySame(title, result._aheadTitle) : String(title) === result._aheadTitle);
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
 const parts = String(text || '').trim().split(':').map(Number);
 if (!parts.length || parts.some(n => !Number.isFinite(n))) return null;
 return parts.reduce((sum, n) => sum * 60 + n, 0) || null;
}
// The video ids of the queue's songs, in the queue's order, from the player bridge (the page's own
// item data; the content script cannot read it).
let queueRequestSerial = 0;
function requestQueueIds(timeoutMs = 1500) {
 return new Promise(resolve => {
  if (typeof ytmlsBridge === 'undefined') { resolve(null); return; }
  let off = null;
  const id = `q${++queueRequestSerial}`;
  const timer = setTimeout(() => { off?.(); resolve(null); }, timeoutMs);
  off = ytmlsBridge.listen(message => {
   // Our own answer (an answer without an id is from an older bridge: taken too).
   if (message?.type !== 'queue-info' || !Array.isArray(message.payload) || (message.id && message.id !== id)) return;
   clearTimeout(timer); off?.(); resolve(message.payload);
  });
  ytmlsBridge.send({type: 'queue-info', id});
 });
}
// The song after the one playing: the next queue item with a different video id (the autoplay
// suggestions follow the queue, so after the last queued song this is the one autoplay picks).
function nextQueueSong(ids, currentId = getAuthoritativeVideoId()) {
 const items = [...document.querySelectorAll('ytmusic-player-queue-item')];
 if (!items.length || !Array.isArray(ids) || ids.length !== items.length) return null;
 const text = (el, selector) => String(el.querySelector(selector)?.textContent || '').replace(/\s+/g, ' ').trim();
 // By the playing song's id. Only without an id, by the marked item (the automix part of the queue
 // can hold a second marked item, so with an id that is not in the queue it is not guessed).
 let at = currentId ? ids.findIndex(item => item?.videoId === currentId) : items.findIndex(el => el.hasAttribute('selected'));
 if (at < 0) return null;
 // Shuffle on (the extension's): the song that really comes next is the next in its order.
 const shuffleIndex = globalThis.ytmlsAppleControls?.shuffleOn?.() ? globalThis.ytmlsAppleControls.shuffleNextIndex?.() : -1;
 if (Number.isInteger(shuffleIndex) && shuffleIndex >= 0 && shuffleIndex < items.length) {
  const videoId = String(ids[shuffleIndex]?.videoId || '');
  const title = text(items[shuffleIndex], '.song-title');
  if (/^[A-Za-z0-9_-]{11}$/.test(videoId) && videoId !== currentId && title) {
   return {videoId, title, artist: text(items[shuffleIndex], '.byline').split(/[•·]/)[0].trim(), duration: prefetchDuration(text(items[shuffleIndex], '.duration'))};
  }
 }
 for (let i = at + 1; i < items.length; i++) {
  const videoId = String(ids[i]?.videoId || '');
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || videoId === currentId) continue;
  const title = text(items[i], '.song-title');
  const artist = text(items[i], '.byline').split(/[•·]/)[0].trim();
  if (!title) continue;
  return {videoId, title, artist, duration: prefetchDuration(text(items[i], '.duration'))};
 }
 return null;
}
// The same choice the search for the song on screen makes in the end (checkTrackChange's
// reevaluateCandidates with force): fitting language first, then recommendation, quality, purity;
// failing that, the best-scored candidate.
function pickPrefetchedLyrics(results, info) {
 const expected = inferTrackLanguage(info);
 const ranked = results.map(raw => {
  const result = sanitizeCandidateForTrackLanguage(raw, expected);
  if (!result) return null;
  result._recommendationScore = candidateRecommendationScore(result, info, expected);
  return {result, languageFit: lyricsLanguageFit(result, info, expected), score: result._recommendationScore, quality: resultQuality(result), purity: result._languageSanitized ? 0 : 1};
 }).filter(entry => entry && entry.languageFit >= 0)
  .sort((a, b) => (b.languageFit - a.languageFit) || (b.score - a.score) || (b.quality - a.quality) || (b.purity - a.purity));
 if (ranked[0]) return ranked[0].result;
 return results.map(result => ({result, score: candidateRecommendationScore(result, info, expected), quality: resultQuality(result)}))
  .sort((a, b) => (b.score - a.score) || (b.quality - a.quality))[0]?.result || null;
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
 if (cached && cached._providerSignature === providerConfigSignature()) { keepPrefetchedLyrics(info.videoId, cached, info.title); return 'cached'; }
 const key = `prefetch::${info.videoId}::${info.title}::${info.artist}`;
 STATE.prefetchKeys.add(key);
 let myCancel = null;
 try {
  const results = [];
  const tasks = providerTasksFor(info, song.duration, key).filter(provider => provider.light).map(async provider => {
   let result = null;
   try { result = await provider.run(); } catch (_) { result = null; }
   if (!STATE.prefetchKeys.has(key) || !result || !Array.isArray(result.lines) || !result.lines.length) return;
   if (String(result.syncLevel || 'none') === 'none' || !result.lines.some(line => line && line.time != null)) return;
   result._providerKey = provider.key;
   result._candidateId = lyricCandidateIdentity(result);
   if (!results.some(other => other._candidateId === result._candidateId)) results.push(result);
  });
  const cancelled = new Promise(resolve => { prefetchCancel = myCancel = resolve; });
  await Promise.race([Promise.allSettled(tasks), sleep(PREFETCH_TIMEOUT_MS), cancelled]);
  if (!STATE.prefetchKeys.has(key)) return 'cancelled';
  // The song may have started meanwhile and found (or been given) its lyrics: keep those.
  const now = STATE.lyricsCache.get(cacheKey);
  if (now && now._providerSignature === providerConfigSignature()) { keepPrefetchedLyrics(info.videoId, now, info.title); return 'cached'; }
  const best = pickPrefetchedLyrics(results, info);
  if (!best) return 'none';
  rememberLyricsInCache(cacheKey, best, info);
  keepPrefetchedLyrics(info.videoId, best, info.title);
  return `found:${best._source || best._providerKey || '?'}`;
 } finally {
  STATE.prefetchKeys.delete(key);
  // Only its own: a newer look-ahead may have set one meanwhile.
  if (prefetchCancel === myCancel) prefetchCancel = null;
 }
}
// Stops a running look-ahead now: its providers stop at their next check, and the wait for them
// ends at once (running goes back to false, so the next look-ahead is not held back).
function cancelLyricsPrefetch() {
 STATE.prefetchKeys.clear();
 prefetchCancel?.();
 if (typeof cancelUnwantedRemoteFetches === 'function') cancelUnwantedRemoteFetches();
}
async function maybePrefetchNextLyrics() {
 if (!STATE.enabled || STATE.prefetchNextLyrics === false || STATE.contextInvalidated) { if (STATE.prefetchKeys.size) cancelLyricsPrefetch(); return; }
 const trackKey = STATE.lastTrackKey;
 if (!trackKey) return;
 const now = performance.now();
 if (trackKey !== prefetchState.trackKey) { prefetchState.trackKey = trackKey; prefetchState.trackSince = now; }
 const playing = now - prefetchState.trackSince;
 const searchHolds = STATE.isSearching && !(STATE.hasLyricsResult && playing >= PREFETCH_START_WHILE_SEARCHING_MS);
 prefetchState.waiting = prefetchState.running ? '' : playing < PREFETCH_START_AFTER_MS ? 'song-just-started' : searchHolds ? (STATE.hasLyricsResult ? 'current-search-still-running' : 'current-lyrics-not-found-yet') : '';
 if (prefetchState.running || playing < PREFETCH_START_AFTER_MS || searchHolds) return;
 if (prefetchState.forKey === trackKey && (prefetchState.tries >= PREFETCH_MAX_TRIES || now - prefetchState.lastTryAt < PREFETCH_RETRY_MS)) return;
 if (prefetchState.forKey !== trackKey) { prefetchState.forKey = trackKey; prefetchState.tries = 0; }
 prefetchState.tries += 1;
 prefetchState.lastTryAt = now;
 prefetchState.running = true;
 const started = performance.now();
 try {
  const song = nextQueueSong(await requestQueueIds());
  if (!song) { prefetchState.result = 'no-next'; return; }
  prefetchState.next = `${song.title} / ${song.artist}`;
  prefetchState.result = 'searching';
  prefetchState.result = await prefetchLyricsFor(song);
  // Done with this song (found, nothing found, or nothing to do): no more tries for it.
  if (prefetchState.result !== 'cancelled') prefetchState.tries = PREFETCH_MAX_TRIES;
 } catch (error) {
  prefetchState.result = `error:${String(error?.message || error).slice(0, 60)}`;
 } finally {
  prefetchState.ms = Math.round(performance.now() - started);
  prefetchState.running = false;
 }
}
function prefetchDiagnostics() {
 return `songStart=${STATE.lastCacheLookup || '-'} startKey="${STATE.lastCacheLookupKey || '-'}" aheadKey="${prefetchState.cacheKey || '-'}" on=${STATE.prefetchNextLyrics !== false} waiting=${prefetchState.waiting || '-'} next="${prefetchState.next || '-'}" result=${prefetchState.result} ms=${prefetchState.ms} tries=${prefetchState.tries} running=${prefetchState.running}`;
}
// Its own slow timer: the content script's tick follows the screen's frames, which stop while the
// tab is in the background, and music often plays from a background tab.
setInterval(() => { void maybePrefetchNextLyrics(); }, 2000);
