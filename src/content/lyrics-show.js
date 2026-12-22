  // ---------- 見つかった歌詞を画面へ ----------
  function applyLyricsResult(result, info, trackKey, searchGeneration) {
    if (!result || !Array.isArray(result.lines) || !result.lines.length) return false;
    // 同期情報のない通常歌詞は表示しない。追跡できる歌詞だけを採用する。
    if (String(result.syncLevel || "none") === "none" || !result.lines.some((line) => line && line.time != null)) return false;
    if (trackKey !== STATE.lastTrackKey || searchGeneration !== STATE.searchGeneration) return false;

    // 検索開始後にプレイヤーが別曲へ進んだ/一瞬戻った場合、
    // 世代番号だけでは同じ検索の古い結果を防げないケースがあるため、表示直前にも
    // 安定確認済みの実再生videoIdと一致することを必須にする。
    const resultVideoId = String((info && info.videoId) || "");
    if (resultVideoId) {
      const snapshot = getFreshPlayerSnapshot();
      const snapshotVideoId = String((snapshot && snapshot.videoId) || "");
      const urlVideoId = String(getVideoId() || "");
      const stableVideoId = String(getStablePlaybackVideoId() || "");
      // stableVideoIdは曲切替直後に前曲の値が短時間残る。新しいURLまたは新鮮な
      // Playerスナップショットのどちらかが検索対象と一致していれば、取得済み歌詞を拒否しない。
      const liveIds = [snapshotVideoId, urlVideoId].filter(Boolean);
      if (liveIds.length) {
        if (!liveIds.includes(resultVideoId)) return false;
      } else if (stableVideoId && stableVideoId !== resultVideoId) {
        return false;
      }
    }

    const firstResultForTrack = !STATE.hasLyricsResult || STATE.lastDisplayedTrackKey !== trackKey;
    const edited = applySavedLyricsEdits(result, info);
    const displayResult = edited.result;
    STATE.lines = displayResult.lines;
    STATE.syncLevel = displayResult.syncLevel || "none";
    STATE.hasSync = STATE.syncLevel !== "none" && STATE.lines.some((line) => line.time != null);
    STATE.hasLyricsResult = true;
    STATE.source = displayResult._source || "歌詞";
    STATE.activeProviderKey = displayResult._providerKey || "";
    STATE.activeCandidateId = edited.candidateId;
    STATE.lyricsAppliedAt = performance.now();
    STATE.recoveryActiveUntil = 0;
    STATE.recoveryReason = "";
    STATE.lastTrackingPulseAt = 0;
    STATE.lastDisplayedTrackKey = trackKey;
    const displayInfo = STATE.activeBaseInfo && STATE.activeBaseInfo.videoId === info.videoId
      ? STATE.activeBaseInfo
      : info;
    STATE.lastDisplayedTitle = displayInfo.title || "";
    STATE.lastDisplayedArtist = displayInfo.artist || "";
    STATE.displayedVideoId = info.videoId || getVideoId() || "";
    if (STATE.displayedVideoId) STATE.lastDisplayedVideoId = STATE.displayedVideoId;
    const inferredLanguage = inferTrackLanguage(info);
    const langSuffix = inferredLanguage !== "unknown" ? `  •  ${languageLabel(inferredLanguage)}` : "";
    const manualSuffix = info._manualSearch ? "  •  手動検索" : "";
    const editSuffix = edited.edited ? "  •  歌詞編集済み" : "";
    setStatus(`${info.title} - ${info.artist}  •  ${sourceLabel(STATE.source, STATE.syncLevel)}${langSuffix}${manualSuffix}${editSuffix}`);
    ensureLyricsMount();
    // 新曲の最初の歌詞では必ず先頭から開始。旧曲のscrollTopを持ち越さない。
    renderLines({ resetScroll: firstResultForTrack });
    applySettings();
    updateLyricsToolsUi();
    updateTrackTimingControl();
    // 最初の歌詞取得完了時にもタブを開く。曲変更直後にタブDOMがまだ無かったケースを救済する。
    // 後続プロバイダの品質アップグレードでは、ユーザーが後から選んだタブを奪わない。
    if (firstResultForTrack) openLyricsTabForTrack(STATE.displayedVideoId);

    return true;
  }

  function clearLyricsForNewTrack(status = "歌詞を探し中…") {
    STATE.lines = [];
    STATE.syncLevel = "none";
    STATE.hasSync = false;
    STATE.hasLyricsResult = false;
    STATE.source = "";
    STATE.activeProviderKey = "";
    STATE.lyricCandidates = [];
    STATE.activeCandidateId = "";
    STATE.manualSelectedCandidateId = "";
    STATE.isCollectingCandidates = false;
    STATE.candidateSearchKey = "";
    STATE.lyricsAppliedAt = 0;
    STATE.displayedVideoId = "";
    STATE.currentIndex = -1;
    STATE.currentWordIndex = -1;
    STATE.isSearching = true;
    closeLyricsToolsPane();
    manualScrollUntil = 0;
    pendingReturnToCurrent = false;
    autoScrollUntil = 0;
    setStatus(status);
    ensureLyricsMount();
    updateLyricsToolsUi();
    renderLines({ resetScroll: true });
    applySettings();
  }
