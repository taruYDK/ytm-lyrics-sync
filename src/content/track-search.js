// ---------- 曲切り替え / マルチプロバイダ ----------
// Called by every tick: when another song is playing, its lyrics are shown from what is saved, or
// looked for at every source.
async function checkTrackChange() {
  if (waitingForNextSong()) return;
  const baseInfo = getTrackInfo();
  if (!baseInfo) return;
  if (!STATE.manualSearchOverridesLoaded || !STATE.pinnedLyricsLoaded || !STATE.localLyricsLoaded) return;

  const info = effectiveSearchInfo(baseInfo) || baseInfo;
  const lyricsReady = lyricsAtHand(baseInfo, info);
  if (!lyricsReady && titleMayLagBehind(baseInfo)) return;
  STATE.activeBaseInfo = baseInfo;
  STATE.activeSearchInfo = info;

  const key = `${info.videoId || ''}::${info.title}::${info.artist}`;
  if (key === STATE.lastTrackKey) {
    STATE.trackCandidateKey = key;
    STATE.trackCandidateSince = performance.now();
    return;
  }
  if (!lyricsReady && !songHasSettled(key)) return;
  // Pressing 次へ quickly: the player can already be on a later song. Its lyrics would be refused
  // (applyLyricsResult), and coming back to this song at once found it already searched: no lyrics.
  if (!playerIsOnSong(info.videoId)) return;

  const search = beginSongSearch(info, key);
  if (showSavedLyrics(search) || showCachedLyrics(search)) return;
  clearLyricsForNewTrack('歌詞を探し中…');
  await searchProviders(search);
}

// ended直後はURL/MediaSessionが前曲のまま残るため、旧曲を再検索しない。
function waitingForNextSong() {
  const liveSnap = getFreshPlayerSnapshot();
  if (liveSnap && liveSnap.videoId) {
    if (liveSnap.playerState === 0) return true;
  } else if (getVideoElement()?.ended) {
    return true;
  }
  // ended後、同じvideo要素が先に ended=false / currentTime=0 へ戻っても、
  // URL/プレイヤーIDが終了曲のままなら旧曲を再検索しない。
  if (!STATE.endedTransitionPending) return false;
  const urlVideoId = getVideoId();
  const playerVideoId = getPlayerVideoIdFromDom();
  if (urlVideoId && playerVideoId && urlVideoId !== playerVideoId) return true;
  const activeVideoId = String(playerVideoId || urlVideoId || '');
  return Boolean(!activeVideoId || (STATE.endedVideoId && activeVideoId === STATE.endedVideoId));
}

// Lyrics already at hand for this song (in the cache, or looked up ahead): show them without the
// waits below. Those waits keep a new video id from being searched with the previous song's
// title; a cache key holds the video id with its own title, so a hit means they belong together,
// and lyrics looked up ahead are used only when the title is the one the queue showed.
function lyricsAtHand(info, searchInfo) {
  if (!info.videoId) return false;
  // Saved and pinned lyrics are kept by video id alone, so they fit whatever the title says, but the
  // title is still recorded when they are shown: only when it cannot be the previous song's (a new
  // id with the last song's title is the mix these waits are for). The entry is only looked up
  // here, not parsed (this runs on every tick).
  // A song with the same title by someone else (a cover next in the queue) is not the stale case.
  const sameArtist = (a, b) =>
    !a || !b || String(a).toLowerCase().replace(/\s+/g, '') === String(b).toLowerCase().replace(/\s+/g, '');
  const titleMayBeStale = Boolean(
    STATE.lastDisplayedTitle &&
    titlesLikelySame(info.title, STATE.lastDisplayedTitle) &&
    sameArtist(info.artist, STATE.lastDisplayedArtist)
  );
  if (!titleMayBeStale && (getLocalLyricsEntry(info.videoId) || getPinnedLyricsEntry(info.videoId))) return true;
  const cacheKey = lyricsCacheKey(searchInfo);
  return Boolean(
    cacheKey &&
    (STATE.lyricsCache.has(cacheKey) ||
      (typeof peekPrefetchedLyrics === 'function' && peekPrefetchedLyrics(info.videoId, searchInfo.title)))
  );
}

function titleMayLagBehind(info) {
  if (!info.videoId) return false;
  const sinceNewId = performance.now() - STATE.videoIdChangedAt;
  // 自動次曲ではvideoIdだけ先に次曲へ変わり、タイトルだけ終了曲のまま残る場合がある。
  // その混在情報で検索しない。1.2秒以上同じなら同名曲の可能性を考慮して先へ進める。
  if (
    STATE.endedTransitionPending &&
    STATE.endedVideoId &&
    info.videoId !== STATE.endedVideoId &&
    STATE.lastDisplayedTitle &&
    titlesLikelySame(info.title, STATE.lastDisplayedTitle) &&
    sinceNewId < 1200
  ) {
    return true;
  }
  // URL(videoId)切り替え直後はメタデータ更新が追いつくまでごく短時間だけ待つ。
  return info.videoId === STATE.observedVideoId && sinceNewId < 300;
}

// 高速な次曲連打では URL / DOMタイトル / MediaSession が別々の順で更新される。
// 同じ組み合わせが少しの間安定してから検索を開始し、一瞬だけ存在する混在状態を捨てる。
function songHasSettled(key) {
  const now = performance.now();
  if (STATE.trackCandidateKey === key) return now - STATE.trackCandidateSince >= 450;
  STATE.trackCandidateKey = key;
  STATE.trackCandidateSince = now;
  return false;
}

// Everything about the song before is put away. The search handed on is current() until the song
// changes again (or the search starts over); after that nothing it finds is used.
function beginSongSearch(info, key) {
  STATE.lastTrackKey = key;
  STATE.lastTrackInfo = info;
  // 曲変更検知経路に関係なく、検索開始が確定した時点でLyricsタブを優先する。
  // endedイベントを取りこぼした場合でも「次のコンテンツ」のままにならない。
  openLyricsTabForTrack(info.videoId || getAuthoritativeVideoId());
  if (typeof warmJapaneseReadings === 'function') warmJapaneseReadings();
  if (info.videoId) STATE.stableTrackVideoId = info.videoId;
  STATE.stableTrackTitle = info.title || STATE.stableTrackTitle;
  const generation = ++STATE.searchGeneration;
  STATE.lyricCandidates = [];
  STATE.candidateSearchKey = '';
  STATE.isCollectingCandidates = false;
  STATE.activeCandidateId = '';
  STATE.manualSelectedCandidateId = '';
  updateLyricsToolsUi();
  const oldNativeSignature = STATE.previousNativeSignature;
  STATE.previousNativeSignature = '';
  return {
    info,
    key,
    generation,
    oldNativeSignature,
    cacheKey: lyricsCacheKey(info),
    current: () => key === STATE.lastTrackKey && generation === STATE.searchGeneration,
    show: result => applyLyricsResult(result, info, key, generation)
  };
}

// ローカル歌詞と固定候補は、通常キャッシュやネット検索より常に優先する。
// 歌詞データ一式を保存しているため、提供サイト側で後から取得できなくても再表示できる。
// 両方あるときは、あとから選んだほう（保存した時刻が新しいほう）を使う。ローカル歌詞が
// いつも先だったため、ほかの候補を固定しても、開き直すとローカル歌詞に戻っていた。
// どちらも候補の一覧には入れる（使わないほうも選び直せるように）。
function showSavedLyrics({info, show}) {
  const savedLocalResult = localLyricsResult(info.videoId);
  const pinnedEntry = getPinnedLyricsEntry(info.videoId);
  const pinnedResult = pinnedEntry ? pinnedEntry.result : null;
  if (pinnedResult) {
    pinnedResult._candidateId =
      pinnedEntry.candidateId || pinnedResult._candidateId || lyricCandidateIdentity(pinnedResult);
  }
  const pinnedFirst = Boolean(
    pinnedResult &&
    (!savedLocalResult ||
      Number(pinnedEntry.updatedAt || 0) > Number(getLocalLyricsEntry(info.videoId)?.updatedAt || 0))
  );
  const savedResults = (pinnedFirst ? [pinnedResult, savedLocalResult] : [savedLocalResult, pinnedResult]).filter(
    Boolean
  );
  for (const saved of savedResults) upsertLyricsCandidate(saved);
  for (const saved of savedResults) {
    if (!show(saved)) continue;
    STATE.manualSelectedCandidateId = saved._candidateId;
    STATE.isSearching = false;
    return true;
  }
  return false;
}

const hasTimedLines = result =>
  Boolean(
    result &&
    String(result.syncLevel || 'none') !== 'none' &&
    Array.isArray(result.lines) &&
    result.lines.some(line => line && line.time != null)
  );

// 同じ曲(タイトル+アーティスト)なら、保存済みの歌詞をすぐ表示して
// プロバイダへの再検索をスキップする。表示が速くなり、
// Homeへ戻って歌詞タブに戻った時などの余計な再検索も避けられる。
function showCachedLyrics({info, cacheKey, show}) {
  let cachedResult = cacheKey ? STATE.lyricsCache.get(cacheKey) : null;
  let cacheSource = cachedResult ? 'cache' : '';
  // Lyrics looked up ahead for this song (lyrics-prefetch.js) are kept by video id too: the title
  // and artist read when the song starts (the player's own data, often a channel name) can differ
  // from the queue's, and so give another cache key.
  if (!cachedResult && typeof takePrefetchedLyrics === 'function') {
    // Read, not taken: if they cannot be shown yet (the id still switching), the next try can.
    const ahead = typeof readPrefetchedLyrics === 'function' ? readPrefetchedLyrics(info.videoId) : null;
    if (ahead) {
      cachedResult = ahead;
      cacheSource = 'look-ahead';
    }
  }
  STATE.lastCacheLookup = `${cacheSource || 'miss'}`;
  STATE.lastCacheLookupKey = cacheKey;
  if (!cachedResult) return false;
  if (cachedResult._providerSignature !== providerConfigSignature()) {
    STATE.lyricsCache.delete(cacheKey);
    saveLyricsCacheToStorage();
    return false;
  }

  const cachedToApply = cachedLyricsToShow(cachedResult, info);
  if (cachedToApply) {
    upsertLyricsCandidate(cachedToApply);
    if (show(cachedToApply)) {
      STATE.isSearching = false;
      // How long after the song changed the lyrics showed (diagnostics).
      STATE.lastCacheLookup = `${cacheSource}:shown@${Math.round(performance.now() - (STATE.videoIdChangedAt || performance.now()))}ms`;
      // Under this song's own key from now on (look-ahead lyrics came by video id).
      if (cacheSource === 'look-ahead') {
        takePrefetchedLyrics(info.videoId);
        if (cacheKey) rememberLyricsInCache(cacheKey, cachedToApply);
      }
      return true;
    }
    // 曲IDの更新途中などでキャッシュを適用できなかった場合は、ここで検索を
    // 打ち切らず通常検索へ続ける。以前は空表示のまま永久に止まることがあった。
  }
  STATE.lastCacheLookup = `${cacheSource}:${cachedToApply ? 'not-applied' : 'unusable'}`;
  if (cacheSource === 'cache') STATE.lyricsCache.delete(cacheKey);
  saveLyricsCacheToStorage();
  return false;
}

// The cached lyrics without the lines in another language, or as they are when that leaves nothing usable.
function cachedLyricsToShow(cachedResult, info) {
  if (isNoWordsNote(cachedResult)) return null; // kept by an earlier version
  const expected = inferTrackLanguage(info);
  const cleaned = sanitizeCandidateForTrackLanguage(cachedResult, expected);
  if (hasTimedLines(cleaned) && lyricsLanguageFit(cleaned, info, expected) >= 0) return cleaned;
  return hasTimedLines(cachedResult) ? cachedResult : null;
}

// 全ソースを並列検索。1件返るたび、その場で表示/アップグレードする。
async function searchProviders(search) {
  const {info, key, generation, cacheKey, current} = search;
  const duration = await getTrackDuration(key);
  if (!current()) return;

  const candidates = candidateRanking(search);
  const ambiguousGateTimer = setTimeout(() => candidates.showBest(true), 1400);
  const tasks = providerTasksFor(info, duration, key).map(async provider => {
    let result = null;
    try {
      result = await provider.run();
    } catch (_) {
      result = null;
    }
    if (!current()) return;
    if (result) result._providerKey = provider.key;
    candidates.add(result);
  });
  // YouTube Music標準歌詞は表示には使わず、原曲言語の判定にのみ使う。
  tasks.push(
    waitForNativeLyrics(key, generation, search.oldNativeSignature).then(nativeLines => {
      if (nativeLines && nativeLines.length) {
        candidates.hearLanguage(detectLyricsLanguageFromText(nativeLines.join('\n')));
      }
    })
  );
  await Promise.allSettled(tasks);
  clearTimeout(ambiguousGateTimer);
  if (!current()) return;
  STATE.candidateSearchKey = key;
  candidates.showBest(true);

  STATE.isSearching = false;
  // A candidate the user picked while providers were still running is a result too.
  if (candidates.shown() || (STATE.manualSelectedCandidateId && STATE.hasLyricsResult)) {
    // 最終的に採用された歌詞を維持。検索完了時に消さない。
    applySettings();
    if (cacheKey) {
      const activeCandidate = STATE.lyricCandidates.find(candidate => candidate.id === STATE.activeCandidateId);
      rememberLyricsInCache(
        cacheKey,
        activeCandidate
          ? activeCandidate.result
          : {
              lines: STATE.lines,
              syncLevel: STATE.syncLevel,
              _source: STATE.source
            }
      );
    }
    return;
  }

  STATE.hasLyricsResult = false;
  setStatus(
    candidates.language() === 'ja' ? '日本語の同期歌詞が見つかりませんでした' : '同期歌詞が見つかりませんでした'
  );
  ensureLyricsMount();
  renderLines();
  applySettings();
}

// The lyrics found so far for one search; the best of them is on screen.
function candidateRanking({info, cacheKey, current, show}) {
  const collectedResults = [];
  const metadataLanguage = inferTrackLanguage(info);
  const ambiguousLanguageGateUntil = performance.now() + 1350;
  let nativeLanguageHint = 'unknown';
  let appliedCandidate = null;

  // メタデータの文字種より、実際の同一曲に表示された標準歌詞本文を優先する。
  // 日本語名のアーティストが英語詞を歌うケースなどで、有効な同期候補を全除外しない。
  const language = () => (nativeLanguageHint !== 'unknown' ? nativeLanguageHint : metadataLanguage);

  const rank = (result, expected, languageFit, purity) => {
    result._recommendationScore = candidateRecommendationScore(result, info, expected);
    return {
      result,
      languageFit,
      recommendationScore: result._recommendationScore,
      quality: resultQuality(result),
      purity
    };
  };
  const byRank = (a, b) =>
    b.languageFit - a.languageFit ||
    b.recommendationScore - a.recommendationScore ||
    b.quality - a.quality ||
    b.purity - a.purity;
  const best = force => {
    const expected = language();
    const ranked = collectedResults
      .map(rawResult => sanitizeCandidateForTrackLanguage(rawResult, expected))
      .filter(Boolean)
      .map(result =>
        rank(result, expected, lyricsLanguageFit(result, info, expected), result._languageSanitized ? 0 : 1)
      )
      .filter(x => x.languageFit >= 0)
      .sort(byRank);
    // 言語判定はヒューリスティックなので、同期候補そのものがある場合は
    // 「見つかりません」にせず、最終的に最も品質の高い候補を表示する。
    // 翻訳行除外に成功した候補がある場合は、従来どおりそちらを優先する。
    if (ranked.length || !force) return ranked[0]?.result;
    return collectedResults.map(result => rank(result, expected, 0, 0)).sort(byRank)[0]?.result;
  };

  const showBest = force => {
    if (!current()) return;
    // 曲名がローマ字/漢字だけ等で言語を断定できない場合は、標準歌詞の言語が
    // 取得できる余地を少しだけ残す。これで日本曲の中国語候補を先に表示しにくくする。
    if (!force && language() === 'unknown' && performance.now() < ambiguousLanguageGateUntil) return;
    const result = best(force);
    if (!result || STATE.manualSelectedCandidateId) return;
    if (appliedCandidate && lyricCandidateIdentity(appliedCandidate) === lyricCandidateIdentity(result)) return;
    upsertLyricsCandidate(result);
    if (!show(result)) return;
    appliedCandidate = result;
    // Preserve the usable result even if a slower provider is still searching.
    if (cacheKey) rememberLyricsInCache(cacheKey, result);
  };

  return {
    language,
    showBest,
    shown: () => Boolean(appliedCandidate),
    add(result) {
      if (!current() || !hasTimedLines(result)) return;
      const id = lyricCandidateIdentity(result);
      result._candidateId = id;
      if (!collectedResults.some(x => lyricCandidateIdentity(x) === id)) collectedResults.push(result);
      upsertLyricsCandidate(result);
      showBest(false);
    },
    hearLanguage(detected) {
      if (detected === 'unknown') return;
      nativeLanguageHint = detected;
      showBest(false);
    }
  };
}

function providerTasksFor(info, duration, key) {
  return [
    {key: 'youtubeMusic', run: () => fetchFromYouTubeMusic(info, duration, key)},
    {key: 'betterLyrics', run: () => fetchFromBetterLyricsV2(info, duration, key)},
    {key: 'betterLyrics', run: () => fetchFromBetterLyricsJson(info, duration, key)},
    {key: 'betterLyrics', run: () => fetchFromBetterLyrics(info, duration, key)},
    {key: 'betterLyrics', run: () => fetchFromBoiduProvider(info, duration, key, 'qq')},
    {key: 'betterLyrics', run: () => fetchFromBoiduProvider(info, duration, key, 'kugou')},
    {key: 'lrclib', run: () => fetchFromLrclib(info, duration, key)},
    {key: 'lrclib', run: () => fetchFromLrclibQuick(info, duration, key)},
    {key: 'unison', run: () => fetchFromUnison(info, duration, key)},
    {key: 'binilyrics', run: () => fetchFromBiniLyrics(info, duration, key)},
    {key: 'karalyr', run: () => fetchFromKaralyr(info, duration, key)}
  ]
    .filter(provider => STATE.providerEnabled[provider.key] !== false)
    .map(provider => ({
      ...provider,
      run: async () => {
        const result = await provider.run();
        return isNoWordsNote(result) ? null : result;
      }
    }));
}

// Saved, pinned and cached lyrics are shown without a provider search, so the candidate
// list starts with one entry. Opening the list fills it in the background; the lyrics
// on screen are never switched automatically.
async function collectMoreCandidates() {
  const key = STATE.lastTrackKey;
  // Use the info the current key was built from: activeSearchInfo already points at the next
  // song while the track change is still settling.
  const info = STATE.lastTrackInfo;
  const generation = STATE.searchGeneration;
  if (!key || !info || STATE.isSearching || STATE.candidateSearchKey === key) return;
  if (`${info.videoId || ''}::${info.title}::${info.artist}` !== key) return;
  STATE.candidateSearchKey = key;
  STATE.isCollectingCandidates = true;
  const token = ++STATE.candidateCollectToken;
  refreshCandidatePane();
  const current = () => key === STATE.lastTrackKey && generation === STATE.searchGeneration;
  let finished = false;
  const expected = inferTrackLanguage(info);
  const sameText = (a, b) =>
    a._providerKey === b._providerKey &&
    lyricsTextForLanguage(a).slice(0, 120) === lyricsTextForLanguage(b).slice(0, 120);
  try {
    const duration = await getTrackDuration(key);
    if (!current()) return;
    await Promise.allSettled(
      providerTasksFor(info, duration, key).map(async provider => {
        let result = null;
        try {
          result = await provider.run();
        } catch (_) {
          result = null;
        }
        if (!current() || !result || !Array.isArray(result.lines) || !result.lines.length) return;
        if (String(result.syncLevel || 'none') === 'none' || !result.lines.some(line => line && line.time != null)) {
          return;
        }
        result._providerKey = provider.key;
        result._candidateId = lyricCandidateIdentity(result);
        const candidate = sanitizeCandidateForTrackLanguage(result, expected) || result;
        if (
          STATE.lyricCandidates.some(item => item.id === candidate._candidateId || sameText(item.result, candidate))
        ) {
          return;
        }
        candidate._recommendationScore = candidateRecommendationScore(candidate, info, expected);
        upsertLyricsCandidate(candidate);
        refreshCandidatePane();
      })
    );
    finished = current();
  } finally {
    // A newer collection owns the flag; otherwise always clear it, even when a new search
    // (saved local lyrics, manual search) replaced this one on the same track.
    if (token === STATE.candidateCollectToken) {
      STATE.isCollectingCandidates = false;
      // An abandoned run did not search every provider, so let the next opening retry.
      if (!finished && STATE.candidateSearchKey === key) STATE.candidateSearchKey = '';
      refreshCandidatePane();
    }
  }
}
