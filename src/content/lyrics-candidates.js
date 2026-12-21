  function lyricCandidateIdentity(result) {
    if (result && result._candidateId) return String(result._candidateId);
    const preview = lyricsTextForLanguage(result).slice(0, 180);
    return `${result && result._providerKey || ""}::${result && result._source || ""}::${result && result.syncLevel || ""}::${preview}`;
  }

  function syncLevelShortLabel(syncLevel) {
    if (syncLevel === "syllable") return "音節";
    if (syncLevel === "word") return "単語";
    if (syncLevel === "line") return "行";
    return "同期なし";
  }

  function candidateRecommendationScore(result, info = null, expectedLanguage = "") {
    if (!result || !Array.isArray(result.lines) || !result.lines.length) return 0;

    const syncScore = result.syncLevel === "syllable"
      ? 40
      : result.syncLevel === "word"
        ? 32
        : result.syncLevel === "line"
          ? 22
          : 0;

    const expected = expectedLanguage || inferTrackLanguage(info || STATE.activeSearchInfo || STATE.activeBaseInfo);
    const fit = lyricsLanguageFit(result, info || STATE.activeSearchInfo, expected);
    const languageScore = fit >= 10 ? 25 : fit >= 0 ? 15 : 0;

    const priorityIndex = providerPriority(result._providerKey);
    const providerScore = Math.max(4, 20 - priorityIndex * 4);

    const lineCount = result.lines.length;
    const completenessScore = lineCount >= 40 ? 15 : lineCount >= 20 ? 12 : lineCount >= 8 ? 8 : 4;
    const sanitizedPenalty = Math.min(8, Number(result._translationRowsRemoved) || 0);

    return Math.max(0, Math.min(100,
      syncScore + languageScore + providerScore + completenessScore - sanitizedPenalty
    ));
  }

  function upsertLyricsCandidate(result) {
    if (!result || !Array.isArray(result.lines) || !result.lines.length) return;
    if (!Number.isFinite(Number(result._recommendationScore))) {
      result._recommendationScore = candidateRecommendationScore(result);
    }
    const id = lyricCandidateIdentity(result);
    const entry = { id, result };
    const existingIndex = STATE.lyricCandidates.findIndex((item) => item.id === id);
    if (existingIndex >= 0) STATE.lyricCandidates[existingIndex] = entry;
    else STATE.lyricCandidates.push(entry);
    STATE.lyricCandidates.sort((a, b) =>
      (Number(b.result._recommendationScore || 0) - Number(a.result._recommendationScore || 0)) ||
      (providerPriority(a.result._providerKey) - providerPriority(b.result._providerKey)) ||
      (resultQuality(b.result) - resultQuality(a.result))
    );
    updateLyricsToolsUi();
  }

  // Writes a property only when it changes (writing the same value still made the browser recheck styles).
  function setIfChanged(el, prop, value) {
    if (el && el[prop] !== value) el[prop] = value;
  }
  function updateLyricsToolsUi() {
    if (typeof ensureReadingEditButton === 'function') ensureReadingEditButton();
    if (candidateButtonEl) {
      const count = STATE.lyricCandidates.length;
      // The count is a small badge; rebuilt only when it changes.
      if (typeof candidateButtonEl.replaceChildren !== "function") candidateButtonEl.textContent = `歌詞候補 ${count}`;
      else if (candidateButtonEl.dataset.count !== String(count)) {
        candidateButtonEl.dataset.count = String(count);
        const badge = document.createElement("span");
        badge.className = "ytmls-count";
        badge.textContent = String(count);
        candidateButtonEl.replaceChildren("歌詞候補 ", badge);
        candidateButtonEl.setAttribute("aria-label", `歌詞候補 ${count}件`);
      }
      setIfChanged(candidateButtonEl, 'disabled', count === 0);
      // No candidate once the search has ended: the badge takes a soft red tint (liquid-glass.css), so
      // "no lyrics" shows at a glance. While searching it stays grey.
      const none = count === 0 && !STATE.isSearching && !STATE.hasLyricsResult && !!STATE.lastTrackKey;
      setAttrIfChanged(candidateButtonEl, 'data-state', none ? "none" : (count === 0 ? "searching" : "found"));
      setAttrIfChanged(candidateButtonEl, 'aria-description', count ? "取得した同期歌詞から選択" : (none ? "歌詞が見つかりませんでした" : "候補を検索中です"));
    }
    if (editLyricsButtonEl) {
      setIfChanged(editLyricsButtonEl, 'disabled', !STATE.hasLyricsResult || !Array.isArray(STATE.lines) || !STATE.lines.length);
      setAttrIfChanged(editLyricsButtonEl, 'aria-description', editLyricsButtonEl.disabled
        ? "同期歌詞を表示すると編集できます"
        : "歌詞の文章をタイミングを変えずに編集");
    }
    if (localLyricsButtonEl) {
      const info = STATE.activeBaseInfo || STATE.activeSearchInfo;
      const videoId = String((info && info.videoId) || getAuthoritativeVideoId() || "");
      const ready = Boolean(videoId && STATE.lastTrackKey);
      setIfChanged(localLyricsButtonEl, 'disabled', !ready);
      setAttrIfChanged(localLyricsButtonEl, 'aria-description', ready ? "LRCの追加・読み込み" : "曲の読み込みが完了すると使用できます");
    }
    if (lyricsToolsEl) setIfChanged(lyricsToolsEl, 'hidden', !STATE.enabled);
    updateDiagnosticsSummary();
    if (typeof updateHelpfulUi === "function") updateHelpfulUi();
  }

  function closeLyricsToolsPane() {
    if (!lyricsToolsPaneEl) return;
    lyricsToolsPaneEl.hidden = true;
    lyricsToolsPaneEl.replaceChildren();
    lyricsToolsPaneMode = "";
    if (candidateButtonEl) candidateButtonEl.setAttribute("aria-pressed", "false");
    if (manualSearchButtonEl) manualSearchButtonEl.setAttribute("aria-pressed", "false");
    if (editLyricsButtonEl) editLyricsButtonEl.setAttribute("aria-pressed", "false");
    if (localLyricsButtonEl) localLyricsButtonEl.setAttribute("aria-pressed", "false");
    if (lyricsFindButtonEl) lyricsFindButtonEl.setAttribute("aria-pressed", "false");
  }

  // How well a candidate fits (the おすすめ mark goes to the highest).
  function candidateFitScore(candidate) {
    return Number(candidate?.result?._recommendationScore || candidateRecommendationScore(candidate?.result));
  }

  // keepOpen: the list stays open and is drawn again (pinning and unpinning show the change in place).
  let justChosenCandidateId = "";
  function selectLyricsCandidate(candidateId, keepOpen = false) {
    const candidate = STATE.lyricCandidates.find((item) => item.id === candidateId);
    const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
    if (!candidate || !info || !STATE.lastTrackKey) return;
    STATE.manualSelectedCandidateId = candidateId;
    if (STATE.activeCandidateId !== candidateId) justChosenCandidateId = candidateId;
    STATE.activeCandidateId = candidateId;
    if (applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration)) {
      // ローカル歌詞は専用ストレージが正本。通常キャッシュへ複製すると、
      // 削除後にキャッシュから復活するため保存しない。
      if (candidate.result._providerKey !== "local") {
        const baseCacheKey = lyricsCacheKey(STATE.activeBaseInfo || info);
        const searchCacheKey = lyricsCacheKey(info);
        if (baseCacheKey) rememberLyricsInCache(baseCacheKey, candidate.result);
        if (searchCacheKey && searchCacheKey !== baseCacheKey) rememberLyricsInCache(searchCacheKey, candidate.result);
      }
    }
    if (!keepOpen) closeLyricsToolsPane();
  }

  function renderCandidatePane() {
    if (candidateSaveBusy) return;
    if (!lyricsToolsPaneEl) return;
    if (!lyricsToolsPaneEl.hidden && lyricsToolsPaneMode === "candidates") {
      closeLyricsToolsPane();
      return;
    }
    lyricsToolsPaneMode = "candidates";
    if (candidateButtonEl) candidateButtonEl.setAttribute("aria-pressed", "true");
    if (manualSearchButtonEl) manualSearchButtonEl.setAttribute("aria-pressed", "false");
    if (editLyricsButtonEl) editLyricsButtonEl.setAttribute("aria-pressed", "false");
    if (localLyricsButtonEl) localLyricsButtonEl.setAttribute("aria-pressed", "false");
    lyricsToolsPaneEl.replaceChildren();
    lyricsToolsPaneEl.hidden = false;

    const heading = document.createElement("div");
    heading.className = "ytmls-tools-heading";
    // Titled as the button that opens it.
    heading.textContent = "歌詞候補";
    lyricsToolsPaneEl.appendChild(heading);

    const recommendationNote = document.createElement("div");
    recommendationNote.className = "ytmls-recommendation-note";
    recommendationNote.textContent = "使う歌詞を選びます。ピンを押すと、この曲ではその歌詞に固定されます（自分で追加した歌詞があっても、あとから固定したほうを使います）。";
    lyricsToolsPaneEl.appendChild(recommendationNote);
    if (STATE.isCollectingCandidates) {
      const collecting = document.createElement("div");
      collecting.className = "ytmls-recommendation-note ytmls-candidate-collecting";
      collecting.setAttribute("role", "status");
      collecting.textContent = "ほかの提供元の候補を探しています…";
      lyricsToolsPaneEl.appendChild(collecting);
    }

    const pinMessage = document.createElement("div");
    pinMessage.className = "ytmls-local-message";
    pinMessage.setAttribute("role", "status");
    lyricsToolsPaneEl.appendChild(pinMessage);

    const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
    const videoId = String((info && info.videoId) || getAuthoritativeVideoId() || "");
    const pinned = getPinnedLyricsEntry(videoId);

    // Only the best candidate is marked, with the word おすすめ (no score: Apple's lists do not show an
    // internal number).
    const scoreOf = candidateFitScore;
    const bestId = STATE.lyricCandidates.reduce((best, candidate) => !best || scoreOf(candidate) > scoreOf(best) ? candidate : best, null)?.id;

    for (const candidate of STATE.lyricCandidates) {
      const result = candidate.result;
      const row = document.createElement("div");
      row.className = "ytmls-candidate-row";
      row.dataset.candidateId = candidate.id;
      if (pinned && pinned.candidateId === candidate.id) row.dataset.pinned = "true";

      const button = document.createElement("button");
      button.type = "button";
      button.className = "ytmls-candidate-item ytmls-candidate-select";
      if (candidate.id === STATE.activeCandidateId) button.dataset.active = "true";
      // Just switched to this one by hand: its check springs in once (liquid-glass.css), not on every redraw.
      if (candidate.id === justChosenCandidateId) { button.classList.add("ytmls-just-chosen"); justChosenCandidateId = ""; }

      const textWrap = document.createElement("span");
      textWrap.className = "ytmls-candidate-text";

      const label = document.createElement("span");
      label.className = "ytmls-candidate-label";
      label.textContent = result._source || "歌詞";

      const meta = document.createElement("span");
      meta.className = "ytmls-candidate-meta";
      const lineCount = Array.isArray(result.lines) ? result.lines.length : 0;
      meta.textContent = `${syncLevelShortLabel(result.syncLevel)}同期 • ${lineCount}行`;

      const sub = document.createElement("span");
      sub.className = "ytmls-candidate-sub";
      sub.append(meta);
      if (candidate.id === bestId) {
        // Small, on the line under the name (not a pill floating in the middle of the row).
        const badge = document.createElement("span");
        badge.className = "ytmls-recommendation-badge";
        badge.dataset.level = "best";
        badge.textContent = "おすすめ";
        badge.title = "同期の細かさ・言語・提供元の順番・行数から選んだ、いちばん合いそうな歌詞";
        sub.append(badge);
      }

      textWrap.append(label, sub);
      button.append(textWrap);
      // The list stays open: the ✓ (in use) moves to the one pressed, and the lyrics change behind it.
      button.addEventListener("click", () => {
        if (candidateSaveBusy) return;
        selectLyricsCandidate(candidate.id, true);
        refreshCandidatePane();
      });

      const pinButton = document.createElement("button");
      pinButton.type = "button";
      pinButton.className = "ytmls-candidate-pin";
      const isPinned = Boolean(pinned && pinned.candidateId === candidate.id);
      // A drawn pin (CSS) instead of the emoji; filled while this candidate is pinned.
      // A round pin button: the words are for the tooltip and screen readers only.
      pinButton.textContent = "";
      pinButton.title = isPinned ? "固定を解除" : "この曲ではこの歌詞を使う（固定）";
      pinButton.setAttribute("aria-pressed", String(isPinned));
      pinButton.dataset.pinned = String(isPinned);
      pinButton.setAttribute("aria-label", isPinned ? `${result._source || "この歌詞"}の固定を解除` : `${result._source || "この歌詞"}をこの曲で固定`);
      pinButton.addEventListener("click", async () => {
        if (!videoId || candidateSaveBusy) return;
        candidateSaveBusy = true;
        // Drawn again once done, so the pin, the ✓ (in use) and the lyrics change where they are.
        let redraw = false;
        const controls = Array.from(lyricsToolsPaneEl.querySelectorAll("button"));
        const disabledStates = controls.map(control => control.disabled);
        controls.forEach(control => { control.disabled = true; });
        try {
        if (isPinned) {
          const removed = await deletePinnedLyricsEntry(videoId);
          if (!removed.ok) {
            pinMessage.textContent = removed.message;
            pinMessage.dataset.error = "true";
            pinButton.disabled = false;
            return;
          }
          deleteLyricsCacheForVideoId(videoId);
          if (String(getAuthoritativeVideoId() || "") !== videoId) return;
          // Back to the best fitting of the candidates already found, at once: searching again
          // emptied the lyrics for a moment, and usually brought back the same ones.
          const best = STATE.lyricCandidates.reduce((top, item) => !top || candidateFitScore(item) > candidateFitScore(top) ? item : top, null);
          if (!best) {
            closeLyricsToolsPane();
            restartLyricsSearch("固定を解除し、歌詞候補を検索中…");
            return;
          }
          selectLyricsCandidate(best.id, true);
          // Chosen for you again (not by hand): a better one found later may still take its place.
          STATE.manualSelectedCandidateId = "";
          redraw = true;
          return;
        }
        const saved = await savePinnedLyricsCandidate(videoId, candidate, info);
        if (!saved.ok) {
          pinMessage.textContent = saved.message;
          pinMessage.dataset.error = "true";
          pinButton.disabled = false;
          return;
        }
        if (String(getAuthoritativeVideoId() || "") === videoId) { selectLyricsCandidate(candidate.id, true); redraw = true; }
        if (typeof showSavedPop === "function") showSavedPop("この歌詞に固定しました");
        } finally {
          candidateSaveBusy = false;
          controls.forEach((control, index) => { control.disabled = disabledStates[index]; });
          // In finally: the unpinning branch returns from inside the try.
          if (redraw) refreshCandidatePane();
        }
      });

      // The song's own lyrics (ローカル歌詞) have no pin: they are used without one, and a pinned copy
      // brought them back after they were deleted.
      if (result._providerKey === "local") row.append(button);
      else row.append(button, pinButton);
      lyricsToolsPaneEl.appendChild(row);
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ytmls-tools-close";
    close.dataset.paneClose = "true";
    close.textContent = "閉じる";
    close.addEventListener("click", closeLyricsToolsPane);
    lyricsToolsPaneEl.appendChild(close);
    if (typeof collectMoreCandidates === "function") void collectMoreCandidates();
  }

  // Re-render the open candidate list in place (renderCandidatePane toggles when called directly).
  function refreshCandidatePane() {
    updateLyricsToolsUi();
    candidateRefreshPending = false;
    if (!lyricsToolsPaneEl || lyricsToolsPaneEl.hidden || lyricsToolsPaneMode !== "candidates" || candidateSaveBusy) return;
    if (lyricsToolsPaneEl.dataset.morphing === "closing") return;
    if (candidatePointerDown) {
      candidateRefreshPending = true;
      return;
    }
    // Keep keyboard focus on the same control of the same candidate across the rebuild.
    const focused = document.activeElement;
    const focusedRow = focused && lyricsToolsPaneEl.contains(focused) ? focused.closest(".ytmls-candidate-row") : null;
    const focusedClass = focused && lyricsToolsPaneEl.contains(focused)
      ? ["ytmls-candidate-select", "ytmls-candidate-pin", "ytmls-tools-close"].find((name) => focused.classList.contains(name))
      : "";
    const focusedId = focusedRow ? focusedRow.dataset.candidateId : "";
    const scrollTop = lyricsToolsPaneEl.scrollTop;
    lyricsToolsPaneMode = "";
    renderCandidatePane();
    lyricsToolsPaneEl.scrollTop = scrollTop;
    if (focusedClass) {
      const rows = Array.from(lyricsToolsPaneEl.querySelectorAll(".ytmls-candidate-row"));
      const scope = focusedId ? rows.find((row) => row.dataset.candidateId === focusedId) : lyricsToolsPaneEl;
      const target = scope && scope.querySelector(`.${focusedClass}`);
      if (target) target.focus({ preventScroll: true });
    }
  }
