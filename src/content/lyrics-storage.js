  // ---------- 歌詞キャッシュ（同じ曲は保存済みを使い回す） ----------
  // 名前の末尾の V… は保存の形の番号。キャッシュは中身の作りを変えたら番号を上げ、前のものを引き継がない。
  // ほかはユーザーのデータなので、番号は変えない（変えると保存した補正や歌詞が読めなくなる）。
  const LYRICS_CACHE_STORAGE_KEY = "ytmlsLyricsCacheV232";
  const LYRICS_CACHE_MAX_ENTRIES = 150;
  const MANUAL_SEARCH_STORAGE_KEY = "ytmlsManualSearchOverridesV190";
  const LYRICS_EDITS_STORAGE_KEY = "ytmlsLyricsEditsV199";
  // 固定・ローカル歌詞はユーザーデータなので、キャッシュのように件数で自動削除しない。
  const PINNED_LYRICS_STORAGE_KEY = "ytmlsPinnedLyricsV200";
  const LOCAL_LYRICS_STORAGE_KEY = "ytmlsLocalLyricsV200";
  const LOCAL_LYRICS_MAX_CHARS = 500000;

  function checkedLocalStorageSet(value) {
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.set(value, () => {
          const error = chrome.runtime && chrome.runtime.lastError;
          if (error) {
            reject(new Error(error.message || "保存できませんでした。"));
            return;
          }
          resolve();
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function mutateStoredTrackMap(storageKey, videoId, entry) {
    const data = await sendUserDataMutation({ action: "entry", key: storageKey, videoId, entry });
    return data[storageKey];
  }

  function getPinnedLyricsEntry(videoId) {
    const entry = STATE.pinnedLyrics && STATE.pinnedLyrics[String(videoId || "")];
    // A pinned copy of the song's own lyrics (ローカル歌詞, pinnable before) is not used: those are
    // used anyway while they exist, and the copy brought them back after they were deleted.
    if (entry?.result?._providerKey === "local") return null;
    return entry && entry.result && Array.isArray(entry.result.lines) && entry.result.lines.length ? entry : null;
  }

  async function savePinnedLyricsCandidate(videoId, candidate, info) {
    const id = String(videoId || "");
    if (!id || !candidate || !candidate.result || !Array.isArray(candidate.result.lines) || candidate.result._providerKey === "local") {
      return { ok: false, message: "この歌詞候補を固定できませんでした。" };
    }
    const candidateId = String(candidate.id || lyricCandidateIdentity(candidate.result));
    let result;
    try {
      result = JSON.parse(JSON.stringify({
        lines: candidate.result.lines,
        syncLevel: candidate.result.syncLevel || "line",
        _source: candidate.result._source || "歌詞",
        _providerKey: candidate.result._providerKey || "",
        _candidateId: candidateId,
        _recommendationScore: Number(candidate.result._recommendationScore || 0),
      }));
    } catch (_) {
      return { ok: false, message: "この歌詞候補を固定できませんでした。" };
    }
    const entry = {
      candidateId,
      result,
      title: String((info && info.title) || ""),
      artist: String((info && info.artist) || ""),
      updatedAt: Date.now(),
    };
    try {
      STATE.pinnedLyrics = await mutateStoredTrackMap(PINNED_LYRICS_STORAGE_KEY, id, entry);
      updateDiagnosticsSummary();
      return { ok: true };
    } catch (_) {
      return { ok: false, message: "固定を保存できませんでした。拡張機能を再読み込みして、もう一度お試しください。" };
    }
  }

  async function deletePinnedLyricsEntry(videoId) {
    const id = String(videoId || "");
    if (!id) return { ok: false, message: "曲IDを取得できませんでした。" };
    try {
      STATE.pinnedLyrics = await mutateStoredTrackMap(PINNED_LYRICS_STORAGE_KEY, id, null);
      updateDiagnosticsSummary();
      return { ok: true };
    } catch (_) {
      return { ok: false, message: "固定の解除を保存できませんでした。" };
    }
  }

  function loadPinnedLyrics() {
    try {
      chrome.storage.local.get({ [PINNED_LYRICS_STORAGE_KEY]: {} }, (data) => {
        const stored = data && data[PINNED_LYRICS_STORAGE_KEY];
        STATE.pinnedLyrics = stored && typeof stored === "object" ? stored : {};
        STATE.pinnedLyricsLoaded = true;
        tick();
      });
    } catch (_) {
      STATE.pinnedLyricsLoaded = true;
    }
  }

  function localLyricsCandidateId(videoId) {
    return `local::${String(videoId || "")}`;
  }

  function getLocalLyricsEntry(videoId) {
    const entry = STATE.localLyrics && STATE.localLyrics[String(videoId || "")];
    return entry && typeof entry.rawLrc === "string" && entry.rawLrc.trim() ? entry : null;
  }

  function localLyricsResult(videoId, entry = getLocalLyricsEntry(videoId)) {
    const id = String(videoId || "");
    if (!id || !entry) return null;
    const parsed = parseLRC(entry.rawLrc)
      .filter((line) => line && Number.isFinite(Number(line.time)) && editableLineText(line).trim());
    if (!parsed.length) return null;
    return {
      lines: rebuildFilteredLineEnds(parsed, "line"),
      syncLevel: "line",
      _source: "ローカル歌詞",
      _providerKey: "local",
      _candidateId: localLyricsCandidateId(id),
      _recommendationScore: 100,
    };
  }

  async function saveLocalLyricsEntry(videoId, rawLrc, info) {
    const id = String(videoId || "");
    const text = String(rawLrc || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
    if (!id) return { ok: false, message: "再生中の曲IDを取得できませんでした。" };
    if (!text) return { ok: false, message: "LRC歌詞を入力してください。" };
    if (text.length > LOCAL_LYRICS_MAX_CHARS) return { ok: false, message: "LRCファイルが大きすぎます。" };
    const entry = {
      rawLrc: text,
      title: String((info && info.title) || ""),
      artist: String((info && info.artist) || ""),
      updatedAt: Date.now(),
    };
    const result = localLyricsResult(id, entry);
    if (!result) return { ok: false, message: "[00:14.32] のような時刻付き歌詞が見つかりません。" };

    try {
      STATE.localLyrics = await mutateStoredTrackMap(LOCAL_LYRICS_STORAGE_KEY, id, entry);
      // Local candidate edits are cleared atomically by the storage worker.
      updateDiagnosticsSummary();
      return { ok: true, entry, result };
    } catch (_) {
      return { ok: false, message: "ローカル歌詞を保存できませんでした。空き容量を確認して、もう一度お試しください。" };
    }
  }

  async function deleteLocalLyricsEntry(videoId) {
    const id = String(videoId || "");
    if (!id) return { ok: false, message: "曲IDを取得できませんでした。" };
    try {
      const data = await sendUserDataMutation({ action: "deleteLocal", videoId: id });
      STATE.localLyrics = data[LOCAL_LYRICS_STORAGE_KEY];
      STATE.pinnedLyrics = data[PINNED_LYRICS_STORAGE_KEY];
      STATE.lyricsEdits = data[LYRICS_EDITS_STORAGE_KEY];
      deleteLyricsCacheForVideoId(id);
      updateDiagnosticsSummary();
      return { ok: true };
    } catch (error) {
      return { ok: false, message: "ローカル歌詞を削除できませんでした。" };
    }
  }

  function loadLocalLyrics() {
    try {
      chrome.storage.local.get({ [LOCAL_LYRICS_STORAGE_KEY]: {} }, (data) => {
        const stored = data && data[LOCAL_LYRICS_STORAGE_KEY];
        STATE.localLyrics = stored && typeof stored === "object" ? stored : {};
        STATE.localLyricsLoaded = true;
        tick();
      });
    } catch (_) {
      STATE.localLyricsLoaded = true;
    }
  }

  function loadManualSearchOverrides() {
    try {
      chrome.storage.local.get({ [MANUAL_SEARCH_STORAGE_KEY]: {} }, (data) => {
        const stored = data && data[MANUAL_SEARCH_STORAGE_KEY];
        STATE.manualSearchOverrides = stored && typeof stored === "object" ? stored : {};
        STATE.manualSearchOverridesLoaded = true;
        tick();
      });
    } catch (_) {
      STATE.manualSearchOverridesLoaded = true;
    }
  }

  function saveManualSearchOverrides(videoId) {
    if (!videoId) return;
    return sendUserDataMutation({ action: "entry", key: MANUAL_SEARCH_STORAGE_KEY,
      videoId, entry: STATE.manualSearchOverrides[videoId] || null }).catch(reportSaveError);
  }

  function getLyricsEditEntry(videoId, candidateId) {
    const track = STATE.lyricsEdits && STATE.lyricsEdits[String(videoId || "")];
    const candidates = track && track.candidates;
    const entry = candidates && candidates[String(candidateId || "")];
    return entry && entry.replacements && typeof entry.replacements === "object" ? entry : null;
  }

  async function saveLyricsEditEntry(videoId, candidateId, replacements, info, source, originalLineCount) {
    const entry = replacements && Object.keys(replacements).length ? {
      replacements, originalLineCount,
      title: String(info?.title || ""), artist: String(info?.artist || ""),
      source: String(source || ""), updatedAt: Date.now(),
    } : null;
    const data = await sendUserDataMutation({ action: "edit", videoId, candidateId, entry });
    STATE.lyricsEdits = data[LYRICS_EDITS_STORAGE_KEY];
  }

  async function deleteLyricsEditEntry(videoId, candidateId) {
    const data = await sendUserDataMutation({ action: "edit", videoId, candidateId, entry: null });
    STATE.lyricsEdits = data[LYRICS_EDITS_STORAGE_KEY];
  }

  function applySavedLyricsEdits(result, info) {
    const candidateId = lyricCandidateIdentity(result);
    const videoId = String((info && info.videoId) || "");
    const entry = getLyricsEditEntry(videoId, candidateId);
    if (!entry || Number(entry.originalLineCount) !== result.lines.length) {
      return { result, candidateId, edited: false };
    }

    let changed = false;
    const lines = [];
    result.lines.forEach((line, index) => {
      if (!Object.prototype.hasOwnProperty.call(entry.replacements, index)) {
        lines.push(line);
        return;
      }
      const text = String(entry.replacements[index] ?? "");
      if (text === editableLineText(line).trim()) {
        lines.push(line);
        return;
      }
      changed = true;
      if (!text) return;
      lines.push({ ...line, text, words: [] });
    });
    if (!changed) return { result, candidateId, edited: false };
    return {
      result: { ...result, lines, _candidateId: candidateId, _lyricsEdited: true },
      candidateId,
      edited: true,
    };
  }

  function loadLyricsEdits() {
    try {
      chrome.storage.local.get({ [LYRICS_EDITS_STORAGE_KEY]: {} }, (data) => {
        const stored = data && data[LYRICS_EDITS_STORAGE_KEY];
        STATE.lyricsEdits = stored && typeof stored === "object" ? stored : {};
        STATE.lyricsEditsLoaded = true;
        const candidate = activeOriginalLyricsCandidate();
        const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
        if (candidate && info && STATE.lastTrackKey) {
          applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration);
        }
        updateLyricsToolsUi();
      });
    } catch (_) {
      STATE.lyricsEditsLoaded = true;
    }
  }

  function effectiveSearchInfo(baseInfo) {
    if (!baseInfo) return null;
    const videoId = String(baseInfo.videoId || "");
    const override = videoId && STATE.manualSearchOverrides
      ? STATE.manualSearchOverrides[videoId]
      : null;
    if (!override || !override.title || !override.artist) return { ...baseInfo };
    return {
      ...baseInfo,
      title: String(override.title).trim(),
      artist: String(override.artist).trim(),
      _manualSearch: true,
      _baseTitle: baseInfo.title || "",
      _baseArtist: baseInfo.artist || "",
    };
  }

  function deleteLyricsCacheForVideoId(videoId) {
    const suffix = `::${String(videoId || "").trim()}`;
    if (suffix === "::") return;
    let changed = false;
    for (const key of [...STATE.lyricsCache.keys()]) {
      if (String(key).endsWith(suffix)) {
        STATE.lyricsCache.delete(key);
        changed = true;
      }
    }
    if (changed) saveLyricsCacheToStorage();
  }

  function lyricsCacheKey(info) {
    const t = normalizeForCompare(stripFeaturing(cleanTitle((info && info.title) || "")));
    if (!t) return "";
    const cleanedArtist = cleanArtist((info && info.artist) || "");
    const firstArtist = cleanedArtist.split(/\s*(?:,|、|&|＆|×| x |\/|／)\s*/i)[0] || cleanedArtist;
    const a = normalizeForCompare(firstArtist);
    // 同じ曲名/歌手でも MV・アルバム版・ライブ版ではイントロ長が違い、
    // 別版の同期歌詞キャッシュを使うと曲頭から一定量ずれる。videoIdを分離キーにする。
    const v = String((info && info.videoId) || "").trim();
    return `${t}::${a}::${v || "no-video-id"}`;
  }

  function loadLyricsCacheFromStorage() {
    try {
      chrome.storage.local.get({ [LYRICS_CACHE_STORAGE_KEY]: {} }, (data) => {
        if (chrome.runtime?.lastError) return;
        const stored = data && data[LYRICS_CACHE_STORAGE_KEY];
        if (!stored || typeof stored !== "object") return;
        for (const [k, v] of Object.entries(stored)) {
          if (v && Array.isArray(v.lines) && v.lines.length) STATE.lyricsCache.set(k, v);
        }
      });
    } catch (_) {
      // ストレージ利用不可時は無視。キャッシュ無しで通常通り検索する。
    }
  }

  // Another tab wrote the shared cache: take its entries and removals, so this tab's next
  // write does not drop them (each tab otherwise wrote only its own in-memory map).
  function mergeLyricsCacheChange(change) {
    const before = change && change.oldValue && typeof change.oldValue === "object" ? change.oldValue : {};
    const after = change && change.newValue && typeof change.newValue === "object" ? change.newValue : {};
    for (const key of Object.keys(before)) {
      if (!Object.prototype.hasOwnProperty.call(after, key)) STATE.lyricsCache.delete(key);
    }
    for (const [key, value] of Object.entries(after)) {
      if (!value || !Array.isArray(value.lines) || !value.lines.length) continue;
      const mine = STATE.lyricsCache.get(key);
      if (!mine || Number(value.ts || 0) > Number(mine.ts || 0)) STATE.lyricsCache.set(key, value);
    }
    while (STATE.lyricsCache.size > LYRICS_CACHE_MAX_ENTRIES) STATE.lyricsCache.delete(STATE.lyricsCache.keys().next().value);
  }

  let lyricsCacheSaveTimer = null;
  function saveLyricsCacheToStorage() {
    clearTimeout(lyricsCacheSaveTimer);
    lyricsCacheSaveTimer = setTimeout(flushLyricsCacheToStorage, 1000);
  }

  function flushLyricsCacheToStorage() {
    clearTimeout(lyricsCacheSaveTimer);
    lyricsCacheSaveTimer = null;
    try {
      const obj = {};
      for (const [k, v] of STATE.lyricsCache.entries()) obj[k] = v;
      // Cache failure must not interrupt playback; consume lastError explicitly.
      void checkedLocalStorageSet({ [LYRICS_CACHE_STORAGE_KEY]: obj }).catch(() => {});
    } catch (_) {}
  }

  // Leaving the page or hiding the tab within that second: saved at once (it was lost before).
  const flushPendingLyricsCache = () => { if (lyricsCacheSaveTimer) flushLyricsCacheToStorage(); };
  globalThis.addEventListener?.("pagehide", flushPendingLyricsCache);
  globalThis.document?.addEventListener?.("visibilitychange", () => { if (document.hidden) flushPendingLyricsCache(); });

  function rememberLyricsInCache(cacheKey, result) {
    if (!cacheKey || !result || !Array.isArray(result.lines) || !result.lines.length) return;
    STATE.lyricsCache.delete(cacheKey); // 挿入順を更新して簡易LRUとして扱う
    STATE.lyricsCache.set(cacheKey, {
      lines: result.lines,
      syncLevel: result.syncLevel || "none",
      _source: result._source || "",
      _providerKey: result._providerKey || "",
      // Edits are saved under this id; rebuilt from filtered lines it would differ.
      _candidateId: result._candidateId || lyricCandidateIdentity(result),
      _providerSignature: providerConfigSignature(),
      ts: Date.now(),
    });
    while (STATE.lyricsCache.size > LYRICS_CACHE_MAX_ENTRIES) {
      const oldestKey = STATE.lyricsCache.keys().next().value;
      STATE.lyricsCache.delete(oldestKey);
    }
    saveLyricsCacheToStorage();
  }
