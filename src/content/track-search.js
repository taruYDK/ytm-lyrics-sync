  // ---------- 曲切り替え / マルチプロバイダ ----------
  // A failure part way (outside the providers, which catch their own) must not leave the search
  // marked as running: the look-ahead and the candidate list wait for it to end.
  async function checkTrackChange() {
    const generationBefore = Number(STATE.searchGeneration) || 0;
    try {
      return await checkTrackChangeInner();
    } catch (error) {
      // Only this search's flag: a newer search started meanwhile (two generations on) keeps its own.
      if ((Number(STATE.searchGeneration) || 0) <= generationBefore + 1) STATE.isSearching = false;
      throw error; // reported by the tick (tickPart), not left unhandled
    }
  }
  async function checkTrackChangeInner() {
    // ended直後はURL/MediaSessionが前曲のまま残るため、旧曲を再検索しない。
    const playback = getVideoElement();
    const liveSnap = getFreshPlayerSnapshot();
    if (liveSnap && liveSnap.videoId) {
      if (liveSnap.playerState === 0) return;
    } else if (playback && playback.ended) {
      return;
    }

    // ended後、同じvideo要素が先に ended=false / currentTime=0 へ戻っても、
    // URL/プレイヤーIDが終了曲のままなら旧曲を再検索しない。
    if (STATE.endedTransitionPending) {
      const urlVideoId = getVideoId();
      const playerVideoId = getPlayerVideoIdFromDom();
      if (urlVideoId && playerVideoId && urlVideoId !== playerVideoId) return;
      const activeVideoId = String(playerVideoId || urlVideoId || "");
      if (!activeVideoId || (STATE.endedVideoId && activeVideoId === STATE.endedVideoId)) return;
    }

    let info = getTrackInfo();
    if (!info) return;
    if (!STATE.manualSearchOverridesLoaded || !STATE.pinnedLyricsLoaded || !STATE.localLyricsLoaded) return;

    // Lyrics already at hand for this song (in the cache, or looked up ahead): show them without the
    // waits below. Those waits keep a new video id from being searched with the previous song's
    // title; a cache key holds the video id with its own title, so a hit means they belong together,
    // and lyrics looked up ahead are used only when the title is the one the queue showed.
    const readyInfo = effectiveSearchInfo(info) || info;
    const readyKey = info.videoId ? lyricsCacheKey(readyInfo) : "";
    // Saved and pinned lyrics are kept by video id alone, so they fit whatever the title says, but the
    // title is still recorded when they are shown: only when it cannot be the previous song's (a new
    // id with the last song's title is the mix these waits are for). The entry is only looked up
    // here, not parsed (this runs on every tick).
    // A song with the same title by someone else (a cover next in the queue) is not the stale case.
    const sameArtist = (a, b) => !a || !b || String(a).toLowerCase().replace(/\s+/g, "") === String(b).toLowerCase().replace(/\s+/g, "");
    const titleMayBeStale = Boolean(STATE.lastDisplayedTitle && titlesLikelySame(info.title, STATE.lastDisplayedTitle) && sameArtist(info.artist, STATE.lastDisplayedArtist));
    const lyricsReady = Boolean(info.videoId && !titleMayBeStale && (getLocalLyricsEntry(info.videoId) || getPinnedLyricsEntry(info.videoId))) ||
      Boolean(readyKey && (STATE.lyricsCache.has(readyKey) ||
      (typeof peekPrefetchedLyrics === "function" && peekPrefetchedLyrics(info.videoId, readyInfo.title))));

    // 自動次曲ではvideoIdだけ先に次曲へ変わり、タイトルだけ終了曲のまま残る場合がある。
    // その混在情報で検索しない。1.2秒以上同じなら同名曲の可能性を考慮して先へ進める。
    if (
      !lyricsReady &&
      STATE.endedTransitionPending &&
      STATE.endedVideoId &&
      info.videoId &&
      info.videoId !== STATE.endedVideoId &&
      STATE.lastDisplayedTitle &&
      titlesLikelySame(info.title, STATE.lastDisplayedTitle) &&
      performance.now() - STATE.videoIdChangedAt < 1200
    ) {
      return;
    }

    // URL(videoId)切り替え直後はメタデータ更新が追いつくまでごく短時間だけ待つ。
    if (!lyricsReady && info.videoId && info.videoId === STATE.observedVideoId &&
        performance.now() - STATE.videoIdChangedAt < 300) return;

    const baseInfo = info;
    info = effectiveSearchInfo(baseInfo) || baseInfo;
    STATE.activeBaseInfo = baseInfo;
    STATE.activeSearchInfo = info;

    const key = `${info.videoId || ""}::${info.title}::${info.artist}`;
    if (key === STATE.lastTrackKey) {
      STATE.trackCandidateKey = key;
      STATE.trackCandidateSince = performance.now();
      return;
    }

    // 高速な次曲連打では URL / DOMタイトル / MediaSession が別々の順で更新される。
    // 同じ組み合わせが少しの間安定してから検索を開始し、一瞬だけ存在する混在状態を捨てる。
    const now = performance.now();
    if (!lyricsReady) {
      if (STATE.trackCandidateKey !== key) {
        STATE.trackCandidateKey = key;
        STATE.trackCandidateSince = now;
        return;
      }
      if (now - STATE.trackCandidateSince < 450) return;
    }

    STATE.lastTrackKey = key;
    STATE.lastTrackInfo = info;
    // 曲変更検知経路に関係なく、検索開始が確定した時点でLyricsタブを優先する。
    // endedイベントを取りこぼした場合でも「次のコンテンツ」のままにならない。
    openLyricsTabForTrack(info.videoId || getAuthoritativeVideoId());
    if (typeof warmJapaneseReadings === "function") warmJapaneseReadings();
    if (info.videoId) STATE.stableTrackVideoId = info.videoId;
    STATE.stableTrackTitle = info.title || STATE.stableTrackTitle;
    const myGeneration = ++STATE.searchGeneration;
    STATE.lyricCandidates = [];
    STATE.candidateSearchKey = "";
    STATE.isCollectingCandidates = false;
    STATE.candidateCollectToken = (STATE.candidateCollectToken || 0) + 1;
    STATE.activeCandidateId = "";
    STATE.manualSelectedCandidateId = "";
    updateLyricsToolsUi();
    const oldNativeSignature = STATE.previousNativeSignature;
    STATE.previousNativeSignature = "";

    // ローカル歌詞と固定候補は、通常キャッシュやネット検索より常に優先する。
    // 歌詞データ一式を保存しているため、提供サイト側で後から取得できなくても再表示できる。
    const savedLocalResult = localLyricsResult(info.videoId);
    if (savedLocalResult) {
      upsertLyricsCandidate(savedLocalResult);
      if (applyLyricsResult(savedLocalResult, info, key, myGeneration)) {
        STATE.manualSelectedCandidateId = savedLocalResult._candidateId;
        STATE.isSearching = false;
        return;
      }
    }

    const pinnedEntry = getPinnedLyricsEntry(info.videoId);
    if (pinnedEntry) {
      const pinnedResult = pinnedEntry.result;
      pinnedResult._candidateId = pinnedEntry.candidateId || pinnedResult._candidateId || lyricCandidateIdentity(pinnedResult);
      upsertLyricsCandidate(pinnedResult);
      if (applyLyricsResult(pinnedResult, info, key, myGeneration)) {
        STATE.manualSelectedCandidateId = pinnedResult._candidateId;
        STATE.isSearching = false;
        return;
      }
    }

    // 同じ曲(タイトル+アーティスト)なら、保存済みの歌詞をすぐ表示して
    // プロバイダへの再検索をスキップする。表示が速くなり、
    // Homeへ戻って歌詞タブに戻った時などの余計な再検索も避けられる。
    const cacheKey = lyricsCacheKey(info);
    let cachedResult = cacheKey ? STATE.lyricsCache.get(cacheKey) : null;
    let cacheSource = cachedResult ? "cache" : "";
    // Lyrics looked up ahead for this song (lyrics-prefetch.js) are kept by video id too: the title
    // and artist read when the song starts (the player's own data, often a channel name) can differ
    // from the queue's, and so give another cache key.
    if (!cachedResult && typeof takePrefetchedLyrics === "function") {
      // Read, not taken: if they cannot be shown yet (the id still switching), the next try can.
      const ahead = typeof readPrefetchedLyrics === "function" ? readPrefetchedLyrics(info.videoId) : null;
      if (ahead) { cachedResult = ahead; cacheSource = "look-ahead"; }
    }
    STATE.lastCacheLookup = `${cacheSource || "miss"}`;
    STATE.lastCacheLookupKey = cacheKey;
    if (cachedResult && cachedResult._providerSignature !== providerConfigSignature()) {
      STATE.lyricsCache.delete(cacheKey);
      saveLyricsCacheToStorage();
      cachedResult = null;
    }
    if (cachedResult) {
      const cachedExpectedLanguage = inferTrackLanguage(info);
      const cleanedCachedResult = sanitizeCandidateForTrackLanguage(cachedResult, cachedExpectedLanguage);
      const cleanedUsable = Boolean(
        cleanedCachedResult &&
        String(cleanedCachedResult.syncLevel || "none") !== "none" &&
        cleanedCachedResult.lines.some((line) => line && line.time != null) &&
        lyricsLanguageFit(cleanedCachedResult, info, cachedExpectedLanguage) >= 0
      );
      const rawUsable = Boolean(
        String(cachedResult.syncLevel || "none") !== "none" &&
        Array.isArray(cachedResult.lines) &&
        cachedResult.lines.some((line) => line && line.time != null)
      );
      const cachedToApply = cleanedUsable ? cleanedCachedResult : (rawUsable ? cachedResult : null);
      if (cachedToApply) {
        upsertLyricsCandidate(cachedToApply);
        if (applyLyricsResult(cachedToApply, info, key, myGeneration)) {
          STATE.isSearching = false;
          // How long after the song changed the lyrics showed (diagnostics).
          STATE.lastCacheLookup = `${cacheSource}:shown@${Math.round(performance.now() - (STATE.videoIdChangedAt || performance.now()))}ms`;
          // Under this song's own key from now on (look-ahead lyrics came by video id).
          if (cacheSource === "look-ahead") {
            takePrefetchedLyrics(info.videoId);
            if (cacheKey) rememberLyricsInCache(cacheKey, cachedToApply, info);
          }
          return;
        }
        STATE.lastCacheLookup = `${cacheSource}:not-applied`;
        // 曲IDの更新途中などでキャッシュを適用できなかった場合は、ここで検索を
        // 打ち切らず通常検索へ続ける。以前は空表示のまま永久に止まることがあった。
      }
      // Only lyrics that cannot be used go; good ones that could not be shown yet (the song's id
      // still switching) stay for the next try.
      if (cacheSource === "cache" && !cachedToApply) { STATE.lyricsCache.delete(cacheKey); saveLyricsCacheToStorage(); }
      if (!/:not-applied$/.test(STATE.lastCacheLookup)) STATE.lastCacheLookup = `${cacheSource}:unusable`;
    }

    clearLyricsForNewTrack("歌詞を探し中…");
    STATE.searchCutoffKey = "";
    cancelUnwantedRemoteFetches();

    const duration = await getTrackDuration(key);
    if (key !== STATE.lastTrackKey || myGeneration !== STATE.searchGeneration) return;

    let foundAny = false;
    let appliedCandidate = null;
    const collectedResults = [];
    const metadataLanguage = inferTrackLanguage(info);
    let nativeLanguageHint = "unknown";
    const ambiguousLanguageGateUntil = performance.now() + 1350;

    // メタデータの文字種より、実際の同一曲に表示された標準歌詞本文を優先する。
    // 日本語名のアーティストが英語詞を歌うケースなどで、有効な同期候補を全除外しない。
    const resolvedTrackLanguage = () =>
      nativeLanguageHint !== "unknown" ? nativeLanguageHint : metadataLanguage;

    const candidateIdentity = (result) => lyricCandidateIdentity(result);

    const reevaluateCandidates = (force = false) => {
      if (key !== STATE.lastTrackKey || myGeneration !== STATE.searchGeneration) return;

      const expected = resolvedTrackLanguage();
      // 曲名がローマ字/漢字だけ等で言語を断定できない場合は、標準歌詞の言語が
      // 取得できる余地を少しだけ残す。これで日本曲の中国語候補を先に表示しにくくする。
      if (
        !force &&
        metadataLanguage === "unknown" &&
        nativeLanguageHint === "unknown" &&
        performance.now() < ambiguousLanguageGateUntil
      ) return;

      const ranked = collectedResults
        .map((rawResult) => {
          const result = sanitizeCandidateForTrackLanguage(rawResult, expected);
          if (!result) return null;
          result._recommendationScore = candidateRecommendationScore(result, info, expected);
          return {
            result,
            languageFit: lyricsLanguageFit(result, info, expected),
            recommendationScore: result._recommendationScore,
            quality: resultQuality(result),
            purity: result._languageSanitized ? 0 : 1,
          };
        })
        .filter((x) => x && x.languageFit >= 0)
        .sort((a, b) =>
          (b.languageFit - a.languageFit) ||
          (b.recommendationScore - a.recommendationScore) ||
          (b.quality - a.quality) ||
          (b.purity - a.purity)
        );

      let best = ranked[0];
      // 言語判定はヒューリスティックなので、同期候補そのものがある場合は
      // 「見つかりません」にせず、最終的に最も品質の高い候補を表示する。
      // 翻訳行除外に成功した候補がある場合は、従来どおりそちらを優先する。
      if (!best && force) {
        best = collectedResults
          .filter((result) => result && Array.isArray(result.lines) && result.lines.length)
          .map((result) => {
            result._recommendationScore = candidateRecommendationScore(result, info, expected);
            return {
              result,
              languageFit: 0,
              recommendationScore: result._recommendationScore,
              quality: resultQuality(result),
              purity: 0,
            };
          })
          .sort((a, b) =>
            (b.recommendationScore - a.recommendationScore) ||
            (b.quality - a.quality)
          )[0];
      }
      if (!best) return;
      if (STATE.manualSelectedCandidateId) return;
      if (appliedCandidate && candidateIdentity(appliedCandidate) === candidateIdentity(best.result)) return;

      upsertLyricsCandidate(best.result);
      if (applyLyricsResult(best.result, info, key, myGeneration)) {
        foundAny = true;
        appliedCandidate = best.result;
        // Preserve the usable result even if a slower provider is still searching.
        if (cacheKey) rememberLyricsInCache(cacheKey, best.result, info);
      }
    };

    const acceptResult = (result) => {
      if (key !== STATE.lastTrackKey || myGeneration !== STATE.searchGeneration) return;
      // Past the time limit the search has ended with what it had ("見つかりませんでした" may be on
      // screen): a provider that was still on the wire is not taken in afterwards.
      if (STATE.searchCutoffKey === key) return;
      if (!result || !Array.isArray(result.lines) || !result.lines.length) return;
      if (String(result.syncLevel || "none") === "none" || !result.lines.some((line) => line && line.time != null)) return;

      const id = candidateIdentity(result);
      result._candidateId = id;
      if (!collectedResults.some((x) => candidateIdentity(x) === id)) collectedResults.push(result);
      upsertLyricsCandidate(result);

      reevaluateCandidates(false);
    };

    const ambiguousGateTimer = setTimeout(() => {
      if (key === STATE.lastTrackKey && myGeneration === STATE.searchGeneration) {
        reevaluateCandidates(true);
      }
    }, 1400);

    const providerTasks = providerTasksFor(info, duration, key);

    // 全ソースを並列検索。1件返るたび、その場で表示/アップグレードする。
    const tasks = providerTasks.map(async (provider) => {
      let result = null;
      try {
        result = await provider.run();
      } catch (_) {
        result = null;
      }
      if (key !== STATE.lastTrackKey || myGeneration !== STATE.searchGeneration) return;
      if (result) result._providerKey = provider.key;
      acceptResult(result);
    });

    tasks.push((async () => {
      // YouTube Music標準歌詞は表示には使わず、原曲言語の判定にのみ使う。
      const nativeLines = await waitForNativeLyrics(key, myGeneration, oldNativeSignature);
      if (nativeLines && nativeLines.length) {
        const detected = detectLyricsLanguageFromText(nativeLines.join("\n"));
        if (detected !== "unknown") {
          nativeLanguageHint = detected;
          reevaluateCandidates(false);
        }
      }
    })());

    // A time limit for the whole search: 20 seconds while nothing is shown, 30 once lyrics are on
    // screen (slower providers may still bring better ones). Past it the providers stop at their
    // next check (trackKeyWanted) and the search ends with what it has.
    const settled = Promise.allSettled(tasks);
    let timedOut = !(await raceSearchDeadline(settled, SEARCH_DEADLINE_MS));
    if (timedOut && foundAny) timedOut = !(await raceSearchDeadline(settled, SEARCH_DEADLINE_SHOWN_MS - SEARCH_DEADLINE_MS));
    if (timedOut && key === STATE.lastTrackKey && myGeneration === STATE.searchGeneration) {
      STATE.searchCutoffKey = key;
      STATE.lastSearchTimedOut = key;
      cancelUnwantedRemoteFetches();
    }
    clearTimeout(ambiguousGateTimer);
    if (key !== STATE.lastTrackKey || myGeneration !== STATE.searchGeneration) return;
    // The list of candidates is complete only when every provider finished.
    STATE.candidateSearchKey = timedOut ? "" : key;
    reevaluateCandidates(true);

    STATE.isSearching = false;
    // A candidate the user picked while providers were still running is a result too.
    if (foundAny || (STATE.manualSelectedCandidateId && STATE.hasLyricsResult)) {
      // 最終的に採用された歌詞を維持。検索完了時に消さない。
      applySettings();
      if (cacheKey) {
        const activeCandidate = STATE.lyricCandidates.find((candidate) => candidate.id === STATE.activeCandidateId);
        rememberLyricsInCache(cacheKey, activeCandidate ? activeCandidate.result : {
          lines: STATE.lines,
          syncLevel: STATE.syncLevel,
          _source: STATE.source,
        }, info);
      }
      return;
    }

    STATE.hasLyricsResult = false;
    setStatus((resolvedTrackLanguage() === "ja" ? "日本語の同期歌詞が見つかりませんでした" : "同期歌詞が見つかりませんでした") +
      (timedOut ? "（時間内に見つからなかったため検索を終えました。「歌詞を再取得」でもう一度探せます）" : ""));
    ensureLyricsMount();
    renderLines();
    applySettings();
  }

  // Whether the promise settled within ms (true) or the time ran out first (false).
  function raceSearchDeadline(promise, ms) {
    let timer = 0;
    const limit = new Promise(resolve => { timer = setTimeout(() => resolve(false), Math.max(0, ms)); });
    return Promise.race([promise.then(() => true), limit]).finally(() => clearTimeout(timer));
  }

  // light: quick, one-request providers (the look-ahead for the next song uses only these).
  function providerTasksFor(info, duration, key) {
    return [
      { key: "youtubeMusic", light: true, run: () => fetchFromYouTubeMusic(info, duration, key) },
      { key: "betterLyrics", light: true, run: () => fetchFromBetterLyricsV2(info, duration, key) },
      { key: "betterLyrics", run: () => fetchFromBetterLyricsJson(info, duration, key) },
      { key: "betterLyrics", run: () => fetchFromBetterLyrics(info, duration, key) },
      { key: "betterLyrics", run: () => fetchFromBoiduProvider(info, duration, key, "qq") },
      { key: "betterLyrics", run: () => fetchFromBoiduProvider(info, duration, key, "kugou") },
      { key: "lrclib", run: () => fetchFromLrclib(info, duration, key) },
      { key: "lrclib", light: true, run: () => fetchFromLrclibQuick(info, duration, key) },
      { key: "unison", run: () => fetchFromUnison(info, duration, key) },
      { key: "binilyrics", run: () => fetchFromBiniLyrics(info, duration, key) },
      { key: "karalyr", run: () => fetchFromKaralyr(info, duration, key) },
    ].filter((provider) => STATE.providerEnabled[provider.key] !== false);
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
    if (`${info.videoId || ""}::${info.title}::${info.artist}` !== key) return;
    STATE.candidateSearchKey = key;
    STATE.isCollectingCandidates = true;
    // Its own key: a main search that hit its time limit stays stopped (its late results are not taken
    // in), while this collection runs the providers under "collect::<key>".
    const token = ++STATE.candidateCollectToken;
    // One key per collection: an older collection ending must not take away a newer one's key.
    const collectKey = `collect${token}::${key}`;
    STATE.collectKeys?.add(collectKey);
    refreshCandidatePane();
    // A newer collection (or a new song clearing the list) owns the candidates from then on.
    let timedOut = false;
    const current = () => !timedOut && key === STATE.lastTrackKey && generation === STATE.searchGeneration && token === STATE.candidateCollectToken;
    let finished = false;
    const expected = inferTrackLanguage(info);
    const sameText = (a, b) => a._providerKey === b._providerKey &&
      lyricsTextForLanguage(a).slice(0, 120) === lyricsTextForLanguage(b).slice(0, 120);
    try {
      const duration = await getTrackDuration(key);
      if (!current()) return;
      const collecting = Promise.allSettled(providerTasksFor(info, duration, STATE.collectKeys ? collectKey : key).map(async (provider) => {
        let result = null;
        try { result = await provider.run(); } catch (_) { result = null; }
        if (!current() || !result || !Array.isArray(result.lines) || !result.lines.length) return;
        if (String(result.syncLevel || "none") === "none" || !result.lines.some((line) => line && line.time != null)) return;
        result._providerKey = provider.key;
        result._candidateId = lyricCandidateIdentity(result);
        const candidate = sanitizeCandidateForTrackLanguage(result, expected) || result;
        if (STATE.lyricCandidates.some((item) => item.id === candidate._candidateId || sameText(item.result, candidate))) return;
        candidate._recommendationScore = candidateRecommendationScore(candidate, info, expected);
        upsertLyricsCandidate(candidate);
        refreshCandidatePane();
      }));
      // The same time limit as the search once lyrics are shown (30 seconds): past it the list ends
      // with what it has, the providers stop at their next check, and opening the list again retries.
      if (!(await raceSearchDeadline(collecting, typeof SEARCH_DEADLINE_SHOWN_MS === 'number' ? SEARCH_DEADLINE_SHOWN_MS : 30000))) {
        timedOut = true;
        STATE.collectKeys?.delete(collectKey);
        cancelUnwantedRemoteFetches();
      }
      finished = current();
    } finally {
      STATE.collectKeys?.delete(collectKey);
      // A newer collection owns the flag; otherwise always clear it, even when a new search
      // (saved local lyrics, manual search) replaced this one on the same track.
      if (token === STATE.candidateCollectToken) {
        STATE.isCollectingCandidates = false;
        // An abandoned run did not search every provider, so let the next opening retry.
        if (!finished && STATE.candidateSearchKey === key) STATE.candidateSearchKey = "";
        refreshCandidatePane();
      }
    }
  }
