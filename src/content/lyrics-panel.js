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

  // ---------- 歌詞から言葉を探す ----------
  // A word typed in lists the lines that have it (with the time each jumps to); pressing one plays
  // from that line, as pressing the line itself does. Width, case and katakana/hiragana do not matter.
  let lyricsFindButtonEl = null;
  const LYRICS_FIND_MAX = 40;
  function lyricsFindKey(text) {
    return String(text || "").normalize("NFKC").toLowerCase().replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }
  function renderLyricsFindResults(list, query) {
    list.replaceChildren();
    const key = lyricsFindKey(query).trim();
    const lines = STATE.lines || [];
    const note = (text) => { const p = document.createElement("p"); p.className = "ytmls-find-note"; p.textContent = text; list.append(p); };
    if (!lines.length) { note("この曲の歌詞がまだありません。"); return; }
    if (!key) { note("探したい言葉を入れてください。"); return; }
    let found = 0;
    const duration = getAuthoritativeDuration(getVideoElement());
    lines.forEach((line, index) => {
      if (found >= LYRICS_FIND_MAX) return;
      const text = editableLineText(line);
      const lineKey = lyricsFindKey(text);
      const at = lineKey.indexOf(key);
      if (at < 0) return;
      found++;
      const row = document.createElement("button");
      row.type = "button";
      row.className = "ytmls-find-result";
      const time = document.createElement("span");
      time.className = "ytmls-find-time";
      const timed = line.time != null && Number.isFinite(Number(line.time));
      time.textContent = timed && typeof lyricLineTimeLabel === "function" ? lyricLineTimeLabel(playbackTimeForLyricsTime(line.time, duration)) : "";
      const body = document.createElement("span");
      body.className = "ytmls-find-text";
      // The matching part marked, when the text kept its length when it was compared.
      if (lineKey.length === text.length) {
        const mark = document.createElement("mark");
        mark.textContent = text.slice(at, at + key.length);
        body.append(text.slice(0, at), mark, text.slice(at + key.length));
      } else body.textContent = text;
      row.append(time, body);
      row.disabled = !timed;
      row.addEventListener("click", () => { listEl?.children[index]?.click(); });
      list.append(row);
    });
    if (!found) note("見つかりませんでした。");
    else if (found >= LYRICS_FIND_MAX) note(`最初の ${LYRICS_FIND_MAX} 行だけを出しています。`);
  }
  function renderLyricsFindPane() {
    if (!lyricsToolsPaneEl) return;
    if (!lyricsToolsPaneEl.hidden && lyricsToolsPaneMode === "find") {
      closeLyricsToolsPane();
      return;
    }
    lyricsToolsPaneMode = "find";
    for (const button of [candidateButtonEl, manualSearchButtonEl, editLyricsButtonEl, localLyricsButtonEl]) button?.setAttribute("aria-pressed", "false");
    lyricsFindButtonEl?.setAttribute("aria-pressed", "true");
    lyricsToolsPaneEl.replaceChildren();
    lyricsToolsPaneEl.hidden = false;
    const heading = document.createElement("div");
    heading.className = "ytmls-tools-heading";
    heading.textContent = "歌詞から言葉を探す";
    const input = document.createElement("input");
    input.type = "search";
    input.className = "ytmls-find-input";
    input.placeholder = "探したい言葉";
    input.setAttribute("aria-label", "歌詞から探す言葉");
    input.autocomplete = "off";
    const list = document.createElement("div");
    list.className = "ytmls-find-results";
    list.setAttribute("role", "list");
    input.addEventListener("input", () => renderLyricsFindResults(list, input.value));
    input.addEventListener("keydown", (event) => {
      // Enter plays from the first line found.
      if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); list.querySelector(".ytmls-find-result:not(:disabled)")?.click(); }
    });
    const close = document.createElement("button");
    close.type = "button";
    close.className = "ytmls-tools-close";
    close.dataset.paneClose = "true";
    close.textContent = "閉じる";
    close.addEventListener("click", closeLyricsToolsPane);
    renderLyricsFindResults(list, "");
    lyricsToolsPaneEl.append(heading, input, list, close);
    requestAnimationFrame(() => input.focus());
  }

  function renderManualSearchPane() {
    if (!lyricsToolsPaneEl) return;
    if (!lyricsToolsPaneEl.hidden && lyricsToolsPaneMode === "manual") {
      closeLyricsToolsPane();
      return;
    }
    lyricsToolsPaneMode = "manual";
    if (candidateButtonEl) candidateButtonEl.setAttribute("aria-pressed", "false");
    if (manualSearchButtonEl) manualSearchButtonEl.setAttribute("aria-pressed", "true");
    if (editLyricsButtonEl) editLyricsButtonEl.setAttribute("aria-pressed", "false");
    if (localLyricsButtonEl) localLyricsButtonEl.setAttribute("aria-pressed", "false");
    lyricsToolsPaneEl.replaceChildren();
    lyricsToolsPaneEl.hidden = false;

    const baseInfo = STATE.activeBaseInfo || getTrackInfo();
    const effectiveInfo = effectiveSearchInfo(baseInfo) || baseInfo || { title: "", artist: "", videoId: "" };

    const heading = document.createElement("div");
    heading.className = "ytmls-tools-heading";
    // Each pane is titled as its item in the "…" menu (without the "…").
    heading.textContent = "歌詞を検索";

    const form = document.createElement("form");
    form.className = "ytmls-manual-form";

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.required = true;
    titleInput.placeholder = "曲名を入力";
    titleInput.value = effectiveInfo.title || "";
    titleInput.setAttribute("aria-label", "曲名");

    const artistInput = document.createElement("input");
    artistInput.type = "text";
    artistInput.required = true;
    artistInput.placeholder = "アーティスト名を入力";
    artistInput.value = effectiveInfo.artist || "";
    artistInput.setAttribute("aria-label", "アーティスト");

    const actions = document.createElement("div");
    actions.className = "ytmls-manual-actions";

    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "ytmls-tools-primary";
    submit.textContent = "検索";

    const auto = document.createElement("button");
    auto.type = "button";
    auto.className = "ytmls-tools-secondary";
    auto.textContent = "自動検出に戻す";
    auto.disabled = !effectiveInfo._manualSearch;
    auto.addEventListener("click", () => {
      const videoId = String((baseInfo && baseInfo.videoId) || getAuthoritativeVideoId() || "");
      if (!videoId) return;
      delete STATE.manualSearchOverrides[videoId];
      saveManualSearchOverrides(videoId);
      deleteLyricsCacheForVideoId(videoId);
      closeLyricsToolsPane();
      restartLyricsSearch("自動検出の曲情報で再検索中…");
    });

    // Like a Mac dialog: the main action at the right end, the others on the left.
    submit.classList.add("ytmls-actions-end");
    actions.append(auto, submit);
    // Like a form in Apple's settings: one rounded group, a label on the left of each row.
    const fields = document.createElement("div");
    fields.className = "ytmls-form-group";
    for (const [text, input] of [["曲名", titleInput], ["アーティスト", artistInput]]) {
      const row = document.createElement("label");
      row.className = "ytmls-form-row";
      const name = document.createElement("span");
      name.className = "ytmls-form-label";
      name.textContent = text;
      row.append(name, input);
      fields.append(row);
    }
    form.append(fields, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const videoId = String((baseInfo && baseInfo.videoId) || getAuthoritativeVideoId() || "");
      const title = titleInput.value.trim();
      const artist = artistInput.value.trim();
      if (!videoId || !title || !artist) return;
      STATE.manualSearchOverrides[videoId] = { title, artist, ts: Date.now() };
      saveManualSearchOverrides(videoId);
      deleteLyricsCacheForVideoId(videoId);
      closeLyricsToolsPane();
      restartLyricsSearch(`手動条件で再検索中… ${title} - ${artist}`);
    });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ytmls-tools-close";
    close.dataset.paneClose = "true";
    close.textContent = "閉じる";
    close.addEventListener("click", closeLyricsToolsPane);

    lyricsToolsPaneEl.append(heading, form, close);
    requestAnimationFrame(() => titleInput.focus());
  }



  function activeOriginalLyricsCandidate() {
    return STATE.lyricCandidates.find((candidate) => candidate.id === STATE.activeCandidateId) || null;
  }

  function renderLyricsEditPane() {
    if (!lyricsToolsPaneEl || !STATE.hasLyricsResult || !STATE.lines.length) return;
    if (!lyricsToolsPaneEl.hidden && lyricsToolsPaneMode === "edit") {
      closeLyricsToolsPane();
      return;
    }

    const candidate = activeOriginalLyricsCandidate();
    const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
    const videoId = String((info && info.videoId) || getAuthoritativeVideoId() || "");
    if (!candidate || !info || !videoId || !STATE.lastTrackKey) return;

    lyricsToolsPaneMode = "edit";
    if (candidateButtonEl) candidateButtonEl.setAttribute("aria-pressed", "false");
    if (manualSearchButtonEl) manualSearchButtonEl.setAttribute("aria-pressed", "false");
    if (editLyricsButtonEl) editLyricsButtonEl.setAttribute("aria-pressed", "true");
    if (localLyricsButtonEl) localLyricsButtonEl.setAttribute("aria-pressed", "false");
    lyricsToolsPaneEl.replaceChildren();
    lyricsToolsPaneEl.hidden = false;

    const originalLines = candidate.result.lines || [];
    if (!originalLines.length) {
      closeLyricsToolsPane();
      return;
    }
    const savedEdit = getLyricsEditEntry(videoId, candidate.id);

    const heading = document.createElement("div");
    heading.className = "ytmls-tools-heading";
    heading.textContent = "歌詞を編集";

    const note = document.createElement("div");
    note.className = "ytmls-edit-note";
    note.textContent = "1行が1つのタイミングです。行を消すときは、文字だけを消して改行は残してください。";

    const form = document.createElement("form");
    form.className = "ytmls-edit-form";

    const textarea = document.createElement("textarea");
    textarea.className = "ytmls-edit-textarea";
    textarea.value = originalLines.map((line, index) => {
      if (savedEdit && Object.prototype.hasOwnProperty.call(savedEdit.replacements, index)) {
        return String(savedEdit.replacements[index] ?? "");
      }
      return editableLineText(line).trim();
    }).join("\n");
    textarea.setAttribute("aria-label", "歌詞の文章");
    textarea.spellcheck = false;

    const message = document.createElement("div");
    message.className = "ytmls-edit-message";
    message.setAttribute("role", "status");

    const actions = document.createElement("div");
    actions.className = "ytmls-edit-actions";

    const save = document.createElement("button");
    save.type = "submit";
    save.className = "ytmls-tools-primary";
    save.textContent = "保存";

    const deleteSelectedLines = document.createElement("button");
    deleteSelectedLines.type = "button";
    deleteSelectedLines.className = "ytmls-tools-secondary ytmls-tools-destructive";
    deleteSelectedLines.textContent = "選択行を削除";
    deleteSelectedLines.setAttribute('aria-description', "カーソルがある行、または選択範囲の行を空欄にします");
    deleteSelectedLines.addEventListener("click", () => {
      const value = textarea.value.replace(/\r/g, "");
      const lines = value.split("\n");
      const selectionStart = Math.max(0, Number(textarea.selectionStart) || 0);
      const selectionEnd = Math.max(selectionStart, Number(textarea.selectionEnd) || selectionStart);
      const startLine = value.slice(0, selectionStart).split("\n").length - 1;
      const adjustedEnd = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n"
        ? selectionEnd - 1
        : selectionEnd;
      const endLine = value.slice(0, adjustedEnd).split("\n").length - 1;
      for (let index = startLine; index <= endLine && index < lines.length; index++) lines[index] = "";
      textarea.value = lines.join("\n");
      const caret = lines.slice(0, startLine).reduce((length, line) => length + line.length + 1, 0);
      textarea.focus();
      textarea.setSelectionRange(caret, caret);
      message.textContent = startLine === endLine
        ? `${startLine + 1}行目を削除対象にしました。「保存」で確定します。`
        : `${startLine + 1}〜${endLine + 1}行目を削除対象にしました。「保存」で確定します。`;
      delete message.dataset.error;
    });

    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "ytmls-tools-secondary";
    reset.textContent = "元の歌詞に戻す";
    reset.disabled = !getLyricsEditEntry(videoId, candidate.id);
    reset.addEventListener("click", async () => {
      if (!window.confirm("この歌詞候補に保存した書き換えを削除し、元の歌詞に戻しますか？")) return;
      reset.disabled = save.disabled = true;
      try {
        await deleteLyricsEditEntry(videoId, candidate.id);
        if (videoId !== getAuthoritativeVideoId()) return;
        applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration);
        closeLyricsToolsPane();
        if (typeof showSavedPop === "function") showSavedPop();
      } catch (error) { message.textContent = `保存できませんでした: ${error.message}`; message.dataset.error = "true"; }
      finally { reset.disabled = save.disabled = false; }
    });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ytmls-tools-secondary";
    close.textContent = "キャンセル";
    close.addEventListener("click", closeLyricsToolsPane);

    // Like a Mac dialog: キャンセル and 保存 at the right end (the main action last), the line and
    // undo actions on the left.
    close.classList.add("ytmls-actions-end");
    actions.append(deleteSelectedLines, reset, close, save);
    form.append(textarea, message, actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const editedTexts = textarea.value.replace(/\r/g, "").split("\n").map((line) => line.trim());
      if (editedTexts.length !== originalLines.length) {
        message.textContent = `行数が変わっています（元 ${originalLines.length}行 / 編集後 ${editedTexts.length}行）。不要な行の文字だけを空にし、改行は残してください。`;
        message.dataset.error = "true";
        return;
      }
      if (!editedTexts.some(Boolean)) {
        message.textContent = "歌詞をすべて空にはできません。";
        message.dataset.error = "true";
        return;
      }

      const replacements = {};
      originalLines.forEach((line, index) => {
        if (editedTexts[index] !== editableLineText(line).trim()) replacements[index] = editedTexts[index];
      });
      if (save.disabled) return;
      reset.disabled = save.disabled = true;
      try {
        await saveLyricsEditEntry(videoId, candidate.id, replacements, info, candidate.result._source || "", originalLines.length);
        if (videoId !== getAuthoritativeVideoId()) return;
        applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration);
        closeLyricsToolsPane();
      } catch (error) { message.textContent = `保存できませんでした: ${error.message}`; message.dataset.error = "true"; }
      finally { reset.disabled = save.disabled = false; }
    });

    lyricsToolsPaneEl.append(heading, note, form);
    requestAnimationFrame(() => textarea.focus());
  }



  function applyLocalLyricsNow(info, result) {
    if (!info || !result || !STATE.lastTrackKey) return false;
    // 保存の完了待ち中に別曲へ移った場合、その曲の検索世代や候補を変更しない。
    if (!info.videoId || String(getAuthoritativeVideoId() || "") !== String(info.videoId)) return false;
    // 進行中の外部検索を無効化し、完了時にローカル歌詞を上書き・消去させない。
    const generation = ++STATE.searchGeneration;
    STATE.lyricCandidates = STATE.lyricCandidates.filter((candidate) => candidate.id !== result._candidateId);
    upsertLyricsCandidate(result);
    STATE.manualSelectedCandidateId = result._candidateId;
    const applied = applyLyricsResult(result, info, STATE.lastTrackKey, generation);
    if (applied) STATE.isSearching = false;
    return applied;
  }

  function renderLocalLyricsPane(options = {}) {
    if (!lyricsToolsPaneEl) return;
    if (!lyricsToolsPaneEl.hidden && lyricsToolsPaneMode === "local") {
      closeLyricsToolsPane();
      return;
    }

    const info = STATE.activeBaseInfo || STATE.activeSearchInfo || getTrackInfo();
    const videoId = String((info && info.videoId) || getAuthoritativeVideoId() || "");
    if (!info || !videoId || !STATE.lastTrackKey) return;

    lyricsToolsPaneMode = "local";
    if (candidateButtonEl) candidateButtonEl.setAttribute("aria-pressed", "false");
    if (manualSearchButtonEl) manualSearchButtonEl.setAttribute("aria-pressed", "false");
    if (editLyricsButtonEl) editLyricsButtonEl.setAttribute("aria-pressed", "false");
    if (localLyricsButtonEl) localLyricsButtonEl.setAttribute("aria-pressed", "true");
    lyricsToolsPaneEl.replaceChildren();
    lyricsToolsPaneEl.hidden = false;

    const heading = document.createElement("div");
    heading.className = "ytmls-tools-heading";
    heading.textContent = "歌詞を追加";

    const note = document.createElement("div");
    note.className = "ytmls-edit-note";
    note.textContent = "LRC形式（[00:14.32]歌詞）で貼り付けるか、ファイルから読み込みます。保存した歌詞は、この曲でいちばん優先して表示されます。";

    const textarea = document.createElement("textarea");
    textarea.className = "ytmls-local-lrc-textarea";
    textarea.setAttribute("aria-label", "ローカルLRC歌詞");
    textarea.placeholder = "[00:14.32]最初の歌詞\n[00:18.75]次の歌詞";
    textarea.spellcheck = false;
    const suppliedDraft = options && typeof options.draftText === "string" ? options.draftText : null;
    const hasRememberedDraft = Object.prototype.hasOwnProperty.call(STATE.localLyricsDrafts, videoId);
    textarea.value = suppliedDraft != null
      ? suppliedDraft
      : hasRememberedDraft
        ? STATE.localLyricsDrafts[videoId]
        : (getLocalLyricsEntry(videoId) || {}).rawLrc || "";
    textarea.addEventListener("input", () => {
      STATE.localLyricsDrafts[videoId] = textarea.value;
    });

    // An ordinary button (ファイルを選択…) opens the file picker; the browser's own file control
    // (Choose File / No file chosen, in English) stays hidden. The chosen file's name shows in grey.
    const fileRow = document.createElement("div");
    fileRow.className = "ytmls-local-file-row";
    const fileLabel = document.createElement("span");
    fileLabel.className = "ytmls-local-file-name";
    fileLabel.textContent = ".lrcファイルからも読み込めます";
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".lrc,text/plain";
    fileInput.className = "ytmls-local-lrc-file";
    fileInput.hidden = true;
    fileInput.tabIndex = -1;
    const fileButton = document.createElement("button");
    fileButton.type = "button";
    fileButton.className = "ytmls-tools-secondary ytmls-local-file-button";
    fileButton.textContent = "ファイルを選択…";
    fileButton.addEventListener("click", () => fileInput.click());
    fileRow.append(fileLabel, fileButton, fileInput);

    const message = document.createElement("div");
    message.className = "ytmls-local-message";
    message.setAttribute("role", "status");

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (file.size > LOCAL_LYRICS_MAX_CHARS * 4) {
        message.textContent = "LRCファイルが大きすぎます。";
        message.dataset.error = "true";
        return;
      }
      try {
        textarea.value = (await file.text()).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
        STATE.localLyricsDrafts[videoId] = textarea.value;
        message.textContent = `${file.name} を読み込みました。`;
        fileLabel.textContent = file.name;
        delete message.dataset.error;
      } catch (_) {
        message.textContent = "LRCファイルを読み込めませんでした。";
        message.dataset.error = "true";
      }
    });

    const actions = document.createElement("div");
    actions.className = "ytmls-edit-actions";

    const save = document.createElement("button");
    save.type = "button";
    save.className = "ytmls-tools-primary";
    save.textContent = "保存";
    save.addEventListener("click", async () => {
      save.disabled = true;
      const stored = await saveLocalLyricsEntry(videoId, textarea.value, info);
      if (!stored.ok) {
        message.textContent = stored.message;
        message.dataset.error = "true";
        save.disabled = false;
        return;
      }
      delete STATE.localLyricsDrafts[videoId];
      if (applyLocalLyricsNow(info, stored.result) && save.isConnected) closeLyricsToolsPane();
      if (typeof showSavedPop === "function") showSavedPop();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "ytmls-tools-secondary ytmls-tools-destructive";
    remove.textContent = "歌詞を削除…";
    remove.disabled = !getLocalLyricsEntry(videoId);
    remove.addEventListener("click", async () => {
      if (!window.confirm("この曲に保存したローカル歌詞を本当に削除しますか？")) return;
      remove.disabled = true;
      const removed = await deleteLocalLyricsEntry(videoId);
      if (!removed.ok) {
        message.textContent = removed.message;
        message.dataset.error = "true";
        remove.disabled = false;
        return;
      }
      delete STATE.localLyricsDrafts[videoId];
      if (String(getAuthoritativeVideoId() || "") !== videoId || !remove.isConnected) return;
      closeLyricsToolsPane();
      restartLyricsSearch("ローカル歌詞を削除し、通常の歌詞を検索中…");
    });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "ytmls-tools-secondary";
    close.dataset.paneClose = "true";
    close.textContent = "閉じる";
    close.addEventListener("click", closeLyricsToolsPane);

    // The main action at the right end, 削除 on the left (閉じる stays hidden for the round ×).
    save.classList.add("ytmls-actions-end");
    actions.append(remove, close, save);
    lyricsToolsPaneEl.append(heading, note, textarea, fileRow, message, actions);
    requestAnimationFrame(() => textarea.focus());
  }

  function diagnosticSnapshot() {
    let version = "unknown";
    try {
      // The name shown (3.8.4-dev for a development build), else the number.
      version = chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version || version;
    } catch (_) {}
    const videoId = String(getAuthoritativeVideoId() || STATE.displayedVideoId || "");
    const player = getFreshPlayerSnapshot();
    return {
      version,
      health: lyricsHealthState(),
      videoId: videoId || "none",
      provider: STATE.source || "none",
      sync: STATE.syncLevel || "none",
      candidates: STATE.lyricCandidates.length,
      offsetPoints: videoId ? getTrackTimingPoints(videoId).length : 0,
      playerSource: String((player && player.timeSource) || (getVideoElement() ? "media" : "none")),
      pinned: Boolean(getPinnedLyricsEntry(videoId)),
      local: Boolean(getLocalLyricsEntry(videoId)),
    };
  }

  // The diagnostics, short by default: the song, the lyrics, the next song's look-ahead and the
  // timings. The long lines about YouTube Music's page layout (written to find layout problems) only
  // with "詳しい情報をコピー".
  function diagnosticText(snapshot = diagnosticSnapshot(), detailed = false) {
    const basic = [
      `Extension: ${snapshot.version}`,
      `State: ${snapshot.health.label}`,
      `Video ID: ${snapshot.videoId}`,
      `Provider: ${snapshot.provider}`,
      `Sync: ${snapshot.sync}`,
      `Candidates: ${snapshot.candidates}`,
      `Offset points: ${snapshot.offsetPoints}`,
      `Player source: ${snapshot.playerSource}`,
      `Pinned lyrics: ${snapshot.pinned ? "yes" : "no"}`,
      `Local lyrics: ${snapshot.local ? "yes" : "no"}`,
    ];
    if (!detailed) return [...basic,
      `Next lyrics: ${typeof prefetchDiagnostics === "function" ? prefetchDiagnostics() : "n/a"}`,
      `Perf: ${typeof perfProbeDiagnostics === "function" ? perfProbeDiagnostics() : "n/a"}`,
      `Heavy hint: ${typeof perfProbeHint === "function" ? perfProbeHint() : "-"}`,
    ].join("\n");
    return [
      `Extension: ${snapshot.version}`,
      `State: ${snapshot.health.label}`,
      `Video ID: ${snapshot.videoId}`,
      `Provider: ${snapshot.provider}`,
      `Sync: ${snapshot.sync}`,
      `Candidates: ${snapshot.candidates}`,
      `Offset points: ${snapshot.offsetPoints}`,
      `Player source: ${snapshot.playerSource}`,
      `Pinned lyrics: ${snapshot.pinned ? "yes" : "no"}`,
      `Local lyrics: ${snapshot.local ? "yes" : "no"}`,
      `Glass lens: ${typeof glassLensDiagnostics === "function" ? glassLensDiagnostics() : "n/a"}`,
      `Guide layout: ${guideLayoutDiagnostics()}`,
      `Player page layout: ${playerPageLayoutDiagnostics()}`,
      `Mac toolbar: ${macToolbarDiagnostics()}`,
      `Next lyrics: ${typeof prefetchDiagnostics === "function" ? prefetchDiagnostics() : "n/a"}`,
      `Player size: ${playerSizeDiagnostics()}`,
      `Mac pages: ${macPagesDiagnostics()}`,
      `Volume: ${(() => { try { return globalThis.ytmlsVolumeMemory?.debugLine() || "n/a"; } catch (error) { return `error ${String(error?.message || error).slice(0, 80)}`; } })()}`,
      `Song level: ${(() => { const l = STATE.levelInfo; if (!l) return "n/a"; const db = Number.isFinite(l.db) ? `${l.db > 0 ? "+" : ""}${l.db.toFixed(1)}dB` : "unknown"; const gain = Number(l.gain) || 1; return `${l.on === false ? "off" : "on"} loudness=${db} gain=${gain.toFixed(2)} (${gain > 0 ? (20 * Math.log10(gain) >= 0 ? "+" : "") + (20 * Math.log10(gain)).toFixed(1) : "?"}dB) audio=${l.state}`; })()}`,
      `Toolbar progress: ${(() => { try { return typeof globalThis.ytmlsToolbarProgressDebug === "function" ? globalThis.ytmlsToolbarProgressDebug() : "n/a"; } catch (error) { return `error ${String(error?.message || error).slice(0, 80)}`; } })()}`,
      `Toast: ${toastDiagnostics()}`,
      `Song menu: ${globalThis.ytmlsSongMenuDebug || (() => { try { return globalThis.ytmlsNoteSongMenu?.() || "none in the page"; } catch (error) { return `error ${String(error?.message || error).slice(0, 80)}`; } })()}`,
      `Perf: ${typeof perfProbeDiagnostics === "function" ? perfProbeDiagnostics() : "n/a"}`,
      `Heavy hint: ${typeof perfProbeHint === "function" ? perfProbeHint() : "-"}`,
    ].join("\n");
  }

  // How YouTube Music sized the cover on the Now Playing page (reported: the cover's size changed
  // from song to song). The player element and its frame, their own style attributes, YouTube
  // Music's attributes, and the size variables set on the page.
  function playerSizeDiagnostics() {
    const page = document.querySelector("ytmusic-app-layout > ytmusic-player-page") || ytmPart('ytmusic-player-page');
    if (!page) return "none";
    const box = el => { if (!el) return "-"; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)} css:${cs.width}/${cs.height} max:${cs.maxWidth}/${cs.maxHeight} pad:${cs.padding} tf:${cs.transform === "none" ? "-" : cs.transform.slice(0, 40)}`; };
    const attrs = el => el ? [...el.attributes].filter(a => !/^(class|style|id|role|tabindex|aria-)/.test(a.name)).map(a => `${a.name}=${String(a.value).slice(0, 24)}`).join(",") : "-";
    const vars = el => { const out = []; for (const name of el?.style || []) if (/player|width|height|size|video/i.test(name)) out.push(`${name}:${el.style.getPropertyValue(name).trim().slice(0, 30)}`); return out.join(",") || "-"; };
    const main = page.querySelector("#main-panel");
    const player = page.querySelector("#main-panel > ytmusic-player, ytmusic-player");
    const art = player?.querySelector("#song-image");
    const img = art?.querySelector("img");
    // The lyrics column on the right and what it shows (the video is kept clear of it).
    const side = page.querySelector("#side-panel");
    const at = el => { if (!el) return "-"; const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`; };
    return `window=${innerWidth}x${innerHeight} page=[${box(page)} attrs:${attrs(page)} vars:${vars(page)}] main=[${box(main)}] player=[${box(player)} attrs:${attrs(player)} style:${String(player?.getAttribute("style") || "-").slice(0, 120)}] art=[${box(art)} style:${String(art?.getAttribute("style") || "-").slice(0, 80)}] img=[${img ? `${Math.round(img.getBoundingClientRect().width)} natural:${img.naturalWidth}x${img.naturalHeight} shown:${(String(img.currentSrc || img.src || "").match(/=(?:w|s)(\d+)/) || [])[1] || "?"}px sharp:${img.dataset.ytmlsSharp ? "yes" : "no"}` : "-"}] side=[${box(side)}] sideTabs=[${at(side?.querySelector("tp-yt-paper-tabs"))}] sideLyrics=[${at(side?.querySelector("#ytmls-panel"))}]`;
  }

  // Mac-style screen: how many of YouTube Music's parts that the Apple-style rules target are on the
  // page (counts and tag names only), to see which ones the real page uses.
  // YouTube Music's notification popups (the Mac-style screen restyles them): their element names,
  // which YouTube changes now and then. They stay in the page, hidden, after they close.
  function toastDiagnostics() {
    try {
      const name = el => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${[...el.classList].slice(0, 3).map(c => "." + c).join("")}`;
      const tree = (el, depth) => name(el) + (depth && el.children.length ? `{${[...el.children].slice(0, 6).map(child => tree(child, depth - 1)).join(",")}}` : "");
      const toasts = [...document.querySelectorAll("tp-yt-paper-toast, ytmusic-notification-action-renderer, yt-notification-action-renderer, [role=alert]")].slice(0, 3);
      if (!toasts.length) return "none";
      return toasts.map(el => {
        const style = getComputedStyle(el);
        return `${tree(el, 3)} parent=${el.parentElement ? name(el.parentElement) : "-"} shown=${style.display !== "none" && style.visibility !== "hidden"} bg=${style.backgroundColor}`;
      }).join(" ; ").slice(0, 1500);
    } catch (error) { return `error ${String(error?.message || error).slice(0, 80)}`; }
  }
  function macPagesDiagnostics() {
    try {
      const count = (selector) => document.querySelectorAll(selector).length;
      const queue = document.querySelector("ytmusic-player-queue-item");
      const menu = document.querySelector("ytmusic-menu-popup-renderer");
      return [
        `queueItems=${count("ytmusic-player-queue-item")}`,
        queue ? `queueItem=[${["song-title", "byline", "duration"].map(c => `${c}:${queue.querySelector("." + c) ? "y" : "n"}`).join(",")} selected:${count("ytmusic-player-queue-item[selected]")} state:${queue.getAttribute("play-button-state") || "-"}]` : "queueItem=none",
        `shelfHeaders=${count("ytmusic-carousel-shelf-basic-header-renderer")}`,
        `twoRow=${count("ytmusic-two-row-item-renderer")}`,
        `listRows=${count("ytmusic-responsive-list-item-renderer")}`,
        `chips=${count("ytmusic-chip-cloud-chip-renderer")}`,
        `playButtons=${count("ytmusic-item-thumbnail-overlay-renderer ytmusic-play-button-renderer")}`,
        `headers=${["ytmusic-responsive-header-renderer", "ytmusic-detail-header-renderer", "ytmusic-immersive-header-renderer", "ytmusic-visual-header-renderer"].map(n => `${n.replace(/^ytmusic-|-header-renderer$/g, "")}:${count(n)}`).join(",")}`,
        `pageButtons=[filled:${count(":is(ytmusic-browse-response, ytmusic-search-page) .yt-spec-button-shape-next--filled")} tonal:${count(":is(ytmusic-browse-response, ytmusic-search-page) .yt-spec-button-shape-next--tonal")} outline:${count(":is(ytmusic-browse-response, ytmusic-search-page) .yt-spec-button-shape-next--outline")}]`,
        `cardShelf=${count("ytmusic-card-shelf-renderer")}`,
        `autoplay=${(() => { const t = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-toggle-button, ytmusic-player-page [role="switch"]')]; return t.length ? `${t.length}:${t.map(x => (x.hasAttribute('checked') || x.getAttribute('aria-pressed') === 'true') ? 'on' : 'off').join('/')}` : 'none'; })()}`,
        `albumPills=${document.querySelectorAll('.ytmls-am-album-actions').length}`,
        // What paints behind the Now Playing artwork (a pale box was reported around it).
        `artBox=${(() => { const box = document.querySelector('ytmusic-player-page ytmusic-player #song-image'); if (!box) return 'none'; const img = box.querySelector('img'); const ir = img?.getBoundingClientRect(); const player = box.closest('ytmusic-player'); const chain = []; for (let el = box; el && el !== player?.parentElement; el = el.parentElement) chain.push(el); const paints = (cs) => cs && cs.content !== 'none' && cs.content !== 'normal' && cs.display !== 'none' && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || (cs.backdropFilter || 'none') !== 'none') || false; const pseudo = [...chain, ...box.querySelectorAll('*')].flatMap(el => ['::before', '::after'].filter(p => paints(getComputedStyle(el, p))).map(p => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${p}`)); const painted = [...chain, ...box.querySelectorAll('*')].filter(Boolean).filter(el => { const cs = getComputedStyle(el); return el !== img && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent' || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || (cs.backdropFilter || 'none') !== 'none'); }).concat(pseudo.map(name => ({tagName: name, id: '', getBoundingClientRect: () => ({width: 0, height: 0}), pseudo: true}))).slice(0, 5).map(el => { const r = el.getBoundingClientRect(); if (el.pseudo) return el.tagName; return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} ${Math.round(r.width)}x${Math.round(r.height)} bg:${getComputedStyle(el).backgroundColor}`; }); const side = ir ? document.elementsFromPoint(Math.max(1, ir.left - 14), ir.top + ir.height / 2).slice(0, 8).map(el => { const cs = getComputedStyle(el), r = el.getBoundingClientRect(); const bits = [cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? 'bg:' + cs.backgroundColor : '', cs.backgroundImage !== 'none' ? 'bgimg' : '', cs.backdropFilter && cs.backdropFilter !== 'none' ? 'backdrop' : '', cs.boxShadow !== 'none' ? 'shadow' : '', cs.filter !== 'none' ? 'filter:' + cs.filter.slice(0, 24) : '', cs.opacity !== '1' ? 'op:' + cs.opacity : ''].filter(Boolean).join(','); return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}(${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)})${bits ? '{' + bits + '}' : ''}`; }) : []; const px = ir ? Math.max(1, ir.left - 14) : 0, py = ir ? ir.top + ir.height / 2 : 0; const covering = ir ? [...document.querySelectorAll('body *')].filter(el => { if (el === img) return false; const r = el.getBoundingClientRect(); if (!(r.left <= px && r.right >= px && r.top <= py && r.bottom >= py) || r.width > innerWidth * .8) return false; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') return false; return cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || (cs.backdropFilter || 'none') !== 'none' || cs.boxShadow !== 'none' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS' || el.tagName === 'IMG' || ['::before', '::after'].some(p => paints(getComputedStyle(el, p))); }).slice(0, 8).map(el => { const cs = getComputedStyle(el), r = el.getBoundingClientRect(); return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}(${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)} pe:${cs.pointerEvents} op:${cs.opacity} bg:${cs.backgroundColor}${(cs.backdropFilter || 'none') !== 'none' ? ' backdrop' : ''}${cs.boxShadow !== 'none' ? ' shadow' : ''})`; }) : []; return `[img ${ir ? Math.round(ir.width) + 'x' + Math.round(ir.height) + '@' + Math.round(ir.left) + ',' + Math.round(ir.top) : '-'} painted: ${painted.join(' ; ') || 'none'} left-of-art: ${side.join(' > ') || 'none'} covering: ${covering.join(' ; ') || 'none'}]`; })()}`,
        `page=${(() => { const pg = document.querySelector('ytmusic-app-layout > ytmusic-player-page'); if (!pg) return 'none'; const cs = getComputedStyle(pg), r = pg.getBoundingClientRect(); return `[${cs.position} left:${cs.left} ml:${cs.marginLeft} pl:${cs.paddingLeft} x:${Math.round(r.left)} w:${Math.round(r.width)} shift:${pg.style.getPropertyValue('--ytmls-am-page-shift') || '-'}]`; })()}`,
        `dropdown=${(() => { const open = [...document.querySelectorAll("tp-yt-iron-dropdown")].find(d => d.offsetParent !== null || getComputedStyle(d).display !== "none"); const inner = open?.querySelector(".dropdown-content > *, #contentWrapper > * > *"); return inner ? `${inner.localName}>${[...new Set([...inner.querySelectorAll("*")].map(el => el.localName).filter(n => /^(ytmusic|tp-yt)-/.test(n)))].slice(0, 6).join("/")}` : "closed"; })()}`,
        `menu=${menu ? `${menu.parentElement?.localName || "-"} items:${[...new Set([...menu.querySelectorAll("[class], *")].map(el => el.localName).filter(n => /^ytmusic-.*item/.test(n)))].join("/")} rows:${[...menu.querySelectorAll("ytmusic-menu-navigation-item-renderer, ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer, ytmusic-menu-service-item-download-renderer")].filter(el => el.offsetParent !== null).map(el => { const inner = el.querySelector("tp-yt-paper-item, a"); return `${Math.round(el.getBoundingClientRect().height)}${inner ? "/" + inner.localName + ":" + Math.round(inner.getBoundingClientRect().height) : ""}`; }).join(",")} box:${Math.round(menu.getBoundingClientRect().width)}x${Math.round(menu.getBoundingClientRect().height)} scroll:${menu.scrollHeight}/${menu.scrollWidth} edges:${(() => { const out = []; for (let el = menu; el && el !== document.body; el = el.parentElement) { const cs = getComputedStyle(el); const bits = [cs.borderTopWidth !== '0px' && cs.borderTopStyle !== 'none' ? 'border:' + cs.borderTopWidth + ' ' + cs.borderTopColor : '', cs.boxShadow !== 'none' ? 'shadow:' + cs.boxShadow.slice(0, 60) : '', cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px' ? 'outline' : '', cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? 'bg:' + cs.backgroundColor : ''].filter(Boolean); if (bits.length) out.push(el.localName + (el.id ? '#' + el.id : '') + '{' + bits.join(',') + '}'); } return out.join(' < ') || 'none'; })()}` : "closed"}`,
      ].join(" ");
    } catch (_) {
      return "error";
    }
  }

  // Mac-style screen (apple-shell.js): for each playback button, whether YouTube Music's own button
  // was found, and what is actually under our button (something on top would take the clicks).
  function macToolbarDiagnostics() {
    try {
      if (!document.getElementById("ytmls-am")) return "off";
      const bar = ytmPart('ytmusic-player-bar');
      const describe = (el) => el ? `${el.localName}${el.id ? "#" + el.id : ""}${el.classList.length ? "." + [...el.classList].slice(0, 2).join(".") : ""}` : "none";
      return [["play", "#play-pause-button"], ["prev", ".previous-button"], ["next", ".next-button"], ["shuffle", ".shuffle"], ["repeat", ".repeat"]].map(([name, selector]) => {
        const ours = document.querySelector(`#ytmls-am .ytmls-am-${name}`);
        const native = bar?.querySelector(selector);
        let hit = "hidden";
        const rect = ours?.getBoundingClientRect();
        if (rect?.width) {
          const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          hit = top && (top === ours || ours.contains(top)) ? "ok" : describe(top);
        }
        return `${name}: native=${native ? describe(native) : "missing"} hit=${hit}`;
      }).join("; ") + "; shuffle: " + (() => {
        // How YouTube Music's shuffle button shows on / off (attribute names and values; no titles of songs).
        const el = bar?.querySelector(".shuffle");
        if (!el) return "missing";
        const attrs = el2 => el2 ? [...el2.attributes].filter(a => a.name !== "style").map(a => `${a.name}=${String(a.value).slice(0, 40)}`).join(" ") : "-";
        return `[${attrs(el)}] inner[${attrs(el.querySelector("button"))}]`;
      })() + "; gap: " + (() => {
        // What sits in the space between the sidebar and the toolbar (a strip was reported there).
        const side = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ytmls-am-side")) || 0;
        return [-10, -4, 2, 8].map(dx => `${dx}=${describe(document.elementFromPoint(Math.max(0, side + dx), 30))}`).join(",");
      })();
    } catch (_) {
      return "error";
    }
  }

  // How the Now Playing page is built (to find the comments): tab labels, the page's columns, and
  // anything whose tag or id says "comment". Element names, ids, classes and sizes only.
  function playerPageLayoutDiagnostics() {
    try {
      const page = ytmPart('ytmusic-player-page');
      if (!page) return "no player page";
      const box = (el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`; };
      const describe = (el) => `${el.localName}${el.id ? "#" + el.id : ""}${el.classList.length ? "." + [...el.classList].slice(0, 3).join(".") : ""}(${box(el)})`;
      const tabs = [...page.querySelectorAll("tp-yt-paper-tab")].map(tab => `${tab.textContent.replace(/\s+/g, " ").trim().slice(0, 12)}${tab.classList.contains("ytmls-tab-hidden") ? "[hidden]" : ""}`);
      const columns = [...(page.querySelector("#content, .content") || page).children].map(describe);
      const comments = [];
      const walker = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT);
      for (let el = walker.nextNode(); el && comments.length < 6; el = walker.nextNode()) {
        if (el.closest("#ytmls-panel")) continue;
        if (/comment/i.test(el.localName) || /comment/i.test(el.id || "")) {
          const chain = []; for (let p = el.parentElement; p && p !== page && chain.length < 4; p = p.parentElement) chain.push(describe(p));
          comments.push(`${describe(el)} < ${chain.join(" < ")}`);
        }
      }
      const av = page.querySelector("ytmusic-av-toggle");
      const avText = av ? `mode=${av.getAttribute("playback-mode") || "-"} disabled=${av.hasAttribute("toggle-disabled")} buttons=${[...av.querySelectorAll(".song-button, .video-button")].map(b => `${describe(b)}[pressed=${b.getAttribute("aria-pressed") || "-"} disabled=${b.disabled || b.hasAttribute("disabled")} aria-disabled=${b.getAttribute("aria-disabled") || "-"}] in ${describe(b.parentElement)}`).join(" , ")}` : "none";
      // The glass bead on the tabs: which tab is chosen, which one the bead is over, and how many tab bars exist.
      const bars = [...page.querySelectorAll("tp-yt-paper-tabs")];
      const thumb = page.querySelector(".ytmls-tabs-segment .ytmls-seg-thumb");
      const tabEls = [...page.querySelectorAll("tp-yt-paper-tab")];
      const chosen = tabEls.map((tab, i) => (tab.getAttribute("aria-selected") === "true" ? "a" : "") + (tab.classList.contains("iron-selected") ? "i" : "") ? i : -1).filter(i => i >= 0);
      let beadAt = "-";
      if (thumb && !thumb.hidden) { const t = thumb.getBoundingClientRect(), mid = t.left + t.width / 2; let best = Infinity; tabEls.forEach((tab, i) => { const r = tab.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - mid); if (d < best) { best = d; beadAt = i; } }); }
      const bead = `bars=${bars.length}(${bars.map(b => (typeof b.checkVisibility === "function" ? (b.checkVisibility() ? "v" : "h") : "?") + (b.classList.contains("ytmls-tabs-glass") ? "g" : "")).join(",")}) chosen=${chosen.join("+") || "none"} beadAt=${beadAt} thumb=${thumb ? (thumb.hidden ? "hidden" : "shown") : "none"} thumbs=${page.querySelectorAll(".ytmls-seg-thumb").length} groups=${page.querySelectorAll(".ytmls-tabs-segment").length} under=${tabEls.findIndex(t => t.classList.contains("ytmls-seg-under"))} lens=${document.querySelector(".ytmls-tabs-segment")?.dataset.lens || "-"}`;
      return `tabs=[${tabs.join(" | ")}] bead=[${bead}] columns=[${columns.join(", ")}] comments=[${comments.join(" ; ") || "none"}] av=[${avText}]`;
    } catch (_) {
      return "error";
    }
  }

  // How YouTube Music builds its side menu, to style it without guessing: element names, ids, slots,
  // classes and sizes only (never titles such as playlist names).
  function guideLayoutDiagnostics() {
    try {
      const describe = (el) => {
        if (!el?.localName) return "?";
        const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
        const attrs = ["slot", "active", "mini", "collapsed", "opened", "persistent", "hidden"].filter((a) => el.hasAttribute?.(a)).map((a) => `[${a}]`).join("");
        return `${el.localName}${el.id ? "#" + el.id : ""}${cls ? "." + cls : ""}${el.getAttribute?.("slot") ? `{slot=${el.getAttribute("slot")}}` : ""}${attrs}`;
      };
      const chain = (el) => {
        const parts = [];
        for (let n = el; n && n.localName !== "ytmusic-app-layout" && parts.length < 9; n = n.parentElement) {
          const r = n.getBoundingClientRect?.();
          parts.push(`${describe(n)}(${r ? Math.round(r.width) + "x" + Math.round(r.height) : ""})`);
        }
        return parts.reverse().join(" > ");
      };
      const inner = (el, depth = 0) => {
        if (!el || depth > 2) return "";
        const kids = [...el.children].slice(0, 4).map((c) => describe(c) + (c.children.length && depth < 2 ? "{" + inner(c, depth + 1) + "}" : ""));
        return kids.join(",");
      };
      const layout = document.querySelector("ytmusic-app-layout");
      const layoutAttrs = layout ? [...layout.attributes].map((a) => a.name).filter((n) => /guide|drawer|mini/.test(n)).join(",") : "none";
      const entries = [...document.querySelectorAll("ytmusic-guide-entry-renderer, ytmusic-mini-guide-entry-renderer")].filter((e) => e.getBoundingClientRect().width > 0);
      const first = entries[0];
      return [
        `layout[${layoutAttrs}]`,
        `renderers=${[...document.querySelectorAll("ytmusic-guide-renderer, ytmusic-mini-guide-renderer")].map((r) => describe(r) + (r.getBoundingClientRect().width ? "" : "(hidden)")).join("|") || "none"}`,
        `visibleEntries=${entries.length}`,
        first ? `entry: ${chain(first)}` : "entry: none",
        first ? `entryInside: ${inner(first)}` : "",
        ...["guide-renderer", "mini-guide-renderer"].map((id) => {
          const r = document.getElementById(id);
          if (!r) return `${id}: none`;
          const box = r.getBoundingClientRect();
          return `${id}(${Math.round(box.width)}x${Math.round(box.height)}): ${inner(r)}`;
        }),
        `sections: ${[...document.querySelectorAll("#guide-renderer ytmusic-guide-section-renderer")].map((sec) => `[${[...sec.children].map(describe).join(",")}]`).join(" ") || "none"}`,
      ].filter(Boolean).join(" ; ");
    } catch (e) {
      return "error " + (e?.message || e);
    }
  }

  function updateDiagnosticsSummary() {
    if (!diagnosticsSummaryEl) return;
    const snapshot = diagnosticSnapshot();
    const sync = syncLevelShortLabel(snapshot.sync);
    const summary = `状態：${snapshot.health.label}  •  曲ID：${snapshot.videoId}  •  歌詞：${snapshot.provider}  •  同期：${sync}  •  候補：${snapshot.candidates}件`;
    if (diagnosticsSummaryEl.textContent !== summary) diagnosticsSummaryEl.textContent = summary;
    // Construct the detailed tooltip only when requested.
  }

  async function copyDiagnostics(detailed = false) {
    const text = diagnosticText(diagnosticSnapshot(), detailed);
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (_) {}
    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try { copied = document.execCommand("copy"); } catch (_) {}
      textarea.remove();
    }
    const button = detailed ? diagnosticsDetailButtonEl : diagnosticsCopyButtonEl;
    if (!button) return;
    const original = detailed ? "詳しい情報をコピー" : "診断情報をコピー";
    button.textContent = copied ? "コピーしました" : "コピーできませんでした";
    window.setTimeout(() => { button.textContent = original; }, 1800);
  }

  function closeMoreMenu(more) {
    if (!more?.open) return;
    const menu=more.querySelector('.ytmls-more-menu');
    const summary=more.querySelector(':scope > summary');
    if (!menu || typeof glassMorph !== 'function' || !glassMorphAllowed(menu)) { more.open=false; return; }
    if (more.dataset.closing==='true') return;
    more.dataset.closing='true';menu.style.pointerEvents='none';
    // Shrink back into the "その他" button.
    const settle=()=>{delete more.dataset.closing;menu.style.removeProperty('pointer-events');};
    glassMorph(menu, summary, {closing: true, onDone: () => {more.open=false;settle();}, onCancel: settle});
  }

  function createPanel() {
    if (panelEl) return;

    panelEl = document.createElement("div");
    panelEl.id = "ytmls-panel";
    panelEl.dataset.sync = "none";

    statusEl = document.createElement("div");
    statusEl.id = "ytmls-status";
    // Announce status changes only; a live panel would read every lyric line on each render.
    statusEl.setAttribute("aria-live", "polite");
    statusEl.textContent = STATE.statusText;
    panelEl.appendChild(statusEl);

    lyricsToolsEl = document.createElement("div");
    lyricsToolsEl.id = "ytmls-tools";

    candidateButtonEl = document.createElement("button");
    candidateButtonEl.type = "button";
    candidateButtonEl.className = "ytmls-tool-button";
    candidateButtonEl.setAttribute("aria-pressed", "false");
    candidateButtonEl.addEventListener("click", renderCandidatePane);

    manualSearchButtonEl = document.createElement("button");
    manualSearchButtonEl.type = "button";
    manualSearchButtonEl.className = "ytmls-tool-button";
    // Items that open a pane end in "…", as in Apple's menus.
    manualSearchButtonEl.textContent = "歌詞を検索…";
    manualSearchButtonEl.dataset.icon = "search";
    manualSearchButtonEl.setAttribute("aria-pressed", "false");
    manualSearchButtonEl.addEventListener("click", renderManualSearchPane);

    editLyricsButtonEl = document.createElement("button");
    editLyricsButtonEl.type = "button";
    editLyricsButtonEl.className = "ytmls-tool-button";
    editLyricsButtonEl.textContent = "歌詞を編集…";
    editLyricsButtonEl.dataset.icon = "pencil";
    editLyricsButtonEl.setAttribute("aria-pressed", "false");
    editLyricsButtonEl.addEventListener("click", renderLyricsEditPane);

    lyricsFindButtonEl = document.createElement("button");
    lyricsFindButtonEl.type = "button";
    lyricsFindButtonEl.className = "ytmls-tool-button";
    lyricsFindButtonEl.textContent = "歌詞から言葉を探す…";
    lyricsFindButtonEl.dataset.icon = "find";
    lyricsFindButtonEl.setAttribute("aria-pressed", "false");
    lyricsFindButtonEl.addEventListener("click", renderLyricsFindPane);

    localLyricsButtonEl = document.createElement("button");
    localLyricsButtonEl.type = "button";
    localLyricsButtonEl.className = "ytmls-tool-button ytmls-local-lyrics-button";
    localLyricsButtonEl.textContent = "歌詞を追加…";
    localLyricsButtonEl.dataset.icon = "plus";
    localLyricsButtonEl.setAttribute("aria-pressed", "false");
    localLyricsButtonEl.addEventListener("click", renderLocalLyricsPane);

    const more = document.createElement("details");
    more.id = "ytmls-more";
    const moreToggle = document.createElement("summary");
    moreToggle.className = "ytmls-tool-button";
    // A round "…" button, like Apple Music's more-actions button (it read "その他" before). The dots are
    // their own element (the summary's ::after holds the glass behind them).
    moreToggle.classList.add("ytmls-more-dots-button");
    moreToggle.setAttribute("aria-label", "歌詞のメニュー");
    moreToggle.title = "歌詞のメニュー";
    const moreDots = document.createElement("span");
    moreDots.className = "ytmls-more-dots";
    moreDots.setAttribute("aria-hidden", "true");
    moreDots.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><circle cx="4" cy="10" r="1.9"/><circle cx="10" cy="10" r="1.9"/><circle cx="16" cy="10" r="1.9"/></svg>';
    moreToggle.append(moreDots);
    moreToggle.addEventListener('click',event=>{
      if(!more.open)return;
      event.preventDefault();
      // Pressed again while it shrinks back: grow out of the button again instead of ignoring the press.
      if(more.dataset.closing==='true'&&typeof stopGlassMorph==='function'){stopGlassMorph(menu);fitMoreMenu(more,menu);glassMorph(menu,moreToggle);return;}
      closeMoreMenu(more);
    });
    const menu = document.createElement("div");
    menu.className = "ytmls-more-menu";
    function menuGroup(title, id) {
      const group = document.createElement('div');
      group.id = id;
      group.className = 'ytmls-menu-group';
      group.setAttribute('role', 'group');
      const label = document.createElement('div');
      label.className = 'ytmls-menu-label';
      label.id = id + '-label';
      label.textContent = title;
      group.setAttribute('aria-labelledby', label.id);
      group.append(label);
      return group;
    }
    const displayGroup = menuGroup('表示', 'ytmls-practice-controls');
    const playbackGroup = menuGroup('再生・同期', 'ytmls-playback-menu');
    const lyricsGroup = menuGroup('歌詞の検索・編集', 'ytmls-lyrics-menu');
    lyricsGroup.append(lyricsFindButtonEl, manualSearchButtonEl, localLyricsButtonEl, editLyricsButtonEl);
    // The menu draws the glass and its rim; the body inside scrolls (so the rim never scrolls away).
    const menuBody = document.createElement("div");
    menuBody.className = "ytmls-more-body";
    menuBody.append(displayGroup, playbackGroup, lyricsGroup);
    menu.append(menuBody);
    more.append(moreToggle, menu);
    lyricsToolsEl.append(candidateButtonEl, more);
    for (const button of [candidateButtonEl, manualSearchButtonEl, editLyricsButtonEl, localLyricsButtonEl, lyricsFindButtonEl]) {
      button.addEventListener("click", () => { closeMoreMenu(more); });
    }
    document.addEventListener("click", event => {
      if (more.open && !more.contains(event.target)) closeMoreMenu(more);
    });
    // As tall as the window allows below it, so the whole menu shows (it scrolls only when it cannot).
    more.addEventListener("toggle", () => {
      if (!more.open) return;
      menu.style.maxHeight = "";
      const top = menu.getBoundingClientRect().top;
      if (top > 0) menu.style.maxHeight = `${Math.max(240, Math.floor(window.innerHeight - top - 12))}px`;
    });
    more.addEventListener("keydown", event => {
      if (event.key === "Escape") { closeMoreMenu(more); moreToggle.focus(); event.stopPropagation(); }
    });
    panelEl.appendChild(lyricsToolsEl);

    diagnosticsEl = document.createElement("div");
    diagnosticsEl.id = "ytmls-diagnostics";
    diagnosticsSummaryEl = document.createElement("span");
    diagnosticsSummaryEl.className = "ytmls-diagnostics-summary";
    diagnosticsCopyButtonEl = document.createElement("button");
    diagnosticsCopyButtonEl.type = "button";
    diagnosticsCopyButtonEl.className = "ytmls-diagnostics-button";
    diagnosticsCopyButtonEl.dataset.icon = "copy";
    diagnosticsCopyButtonEl.textContent = "診断情報をコピー";
    diagnosticsCopyButtonEl.addEventListener("click", () => copyDiagnostics(false));
    // Everything, with the long lines about YouTube Music's page layout.
    diagnosticsDetailButtonEl = document.createElement("button");
    diagnosticsDetailButtonEl.type = "button";
    diagnosticsDetailButtonEl.className = "ytmls-diagnostics-button";
    diagnosticsDetailButtonEl.dataset.icon = "copy";
    diagnosticsDetailButtonEl.textContent = "詳しい情報をコピー";
    diagnosticsDetailButtonEl.addEventListener("click", () => copyDiagnostics(true));
    const diagnosticsButtons = document.createElement("div");
    diagnosticsButtons.className = "ytmls-diagnostics-buttons";
    diagnosticsButtons.append(diagnosticsCopyButtonEl, diagnosticsDetailButtonEl);
    diagnosticsEl.append(diagnosticsSummaryEl, diagnosticsButtons);
    const diagnosticDetails = document.createElement("details");
    diagnosticDetails.className = "ytmls-diagnostic-details";
    const diagnosticToggle = document.createElement("summary");
    diagnosticToggle.textContent = "診断情報";
    diagnosticToggle.dataset.icon = "info";
    diagnosticDetails.append(diagnosticToggle, diagnosticsEl);
    // Rarely needed: its own footer under the last group, without a heading.
    const diagnosticsGroup = document.createElement("div");
    diagnosticsGroup.id = "ytmls-diagnostics-menu";
    diagnosticsGroup.className = "ytmls-menu-group ytmls-menu-footer";
    // The extension's settings, in the middle of the page (settings-overlay.js).
    const settingsButton = document.createElement("button");
    settingsButton.type = "button";
    settingsButton.className = "ytmls-tool-button";
    settingsButton.id = "ytmls-open-settings";
    settingsButton.dataset.icon = "gear";
    settingsButton.textContent = "設定…";
    settingsButton.addEventListener("click", () => { closeMoreMenu(more); openSettingsOverlay(); });
    diagnosticsGroup.append(settingsButton, diagnosticDetails);
    menuBody.append(diagnosticsGroup);
    // The Perf: timings only run while someone is looking at the diagnostics.
    diagnosticDetails.addEventListener("toggle", () => { if (diagnosticDetails.open && typeof perfProbeStart === "function") perfProbeStart(); });
    more.addEventListener("toggle", () => {
      if (more.open) { fitMoreMenu(more, menu); if (typeof updateHelpfulUi === "function") updateHelpfulUi(); }
      else diagnosticDetails.open = false;
    });
    // Grow out of the button as soon as it opens (a mutation runs before the next paint).
    if (typeof MutationObserver === "function") new MutationObserver(() => {
      if (!more.open || more.dataset.closing === "true") return;
      fitMoreMenu(more, menu);
      if (typeof glassMorph === "function") glassMorph(menu, moreToggle);
    }).observe(more, { attributes: true, attributeFilter: ["open"] });

    lyricsToolsPaneEl = document.createElement("div");
    lyricsToolsPaneEl.id = "ytmls-tools-pane";
    // Its height moves on a spring when its content changes (pane-resize.js).
    if (typeof watchPaneResize === "function") watchPaneResize(lyricsToolsPaneEl);
    // The lyrics slide with it as it opens and closes from the "…" menu (pane-resize.js).
    if (typeof watchPaneMorph === "function") watchPaneMorph(lyricsToolsPaneEl);
    // Every pane closes from a round × at its top right, like the timing pane (each pane is built
    // afresh, so the × is put back whenever its content is replaced). The panes' own 閉じる buttons
    // stay in the page for focus and keyboard order, hidden (liquid-glass.css).
    const paneX = document.createElement("button");
    paneX.type = "button";
    paneX.className = "ytmls-pane-x";
    paneX.setAttribute("aria-label", "閉じる");
    // Drawn, not the × character (it sat off centre in the circle; its glyph box differs by font).
    paneX.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
    paneX.addEventListener("click", () => closeLyricsToolsPane());
    if (typeof MutationObserver === "function") {
      new MutationObserver(() => {
        if (lyricsToolsPaneEl.firstElementChild && paneX.parentNode !== lyricsToolsPaneEl) lyricsToolsPaneEl.prepend(paneX);
      }).observe(lyricsToolsPaneEl, {childList: true});
    }
    lyricsToolsPaneEl.hidden = true;
    // Tool panes grow out of the button that opened them (a menu item counts as "その他").
    let toolPaneAnchor = null;
    lyricsToolsEl.addEventListener("click", event => {
      const button = event.target.closest?.("button, summary");
      if (button) toolPaneAnchor = button.closest(".ytmls-more-menu") ? moreToggle : button;
    }, true);
    // Closing by hand ("閉じる", the same button again, Escape) shrinks back into that button.
    // Switching to another pane or closing for other reasons stays instant.
    const closeToolPaneByHand = () => {
      if (lyricsToolsPaneEl.hidden || lyricsToolsPaneEl.dataset.morphing === "closing" || candidateSaveBusy) return false;
      const anchor = toolPaneAnchor?.isConnected && toolPaneAnchor.getClientRects().length ? toolPaneAnchor : candidateButtonEl;
      if (typeof glassMorph !== "function" || !glassMorphAllowed(lyricsToolsPaneEl)) return false;
      const mode = lyricsToolsPaneMode;
      // Lift the pane out of the layout where it is, so the lyrics move back at once and the
      // glass shrinks over them (instead of leaving a gap that closes with a jump at the end).
      const pane = lyricsToolsPaneEl;
      const lifted = { position: "absolute", top: `${pane.offsetTop}px`, left: `${pane.offsetLeft}px`, width: `${pane.offsetWidth}px`, height: `${pane.offsetHeight}px`, margin: "0", zIndex: "31" };
      if (pane.offsetParent) Object.assign(pane.style, lifted);
      pane.style.pointerEvents = "none";
      const unlift = () => { for (const key of ["position", "top", "left", "width", "height", "margin", "z-index", "pointer-events"]) pane.style.removeProperty(key); };
      glassMorph(pane, anchor, { closing: true, onCancel: unlift, onDone: () => {
        unlift();
        // Another pane opened meanwhile: keep it.
        if (lyricsToolsPaneMode === mode) closeLyricsToolsPane();
      } });
      return true;
    };
    lyricsToolsPaneEl.addEventListener("click", event => {
      if (!event.target.closest?.(".ytmls-tools-close, .ytmls-pane-x")) return;
      if (closeToolPaneByHand()) { event.stopImmediatePropagation(); event.preventDefault(); }
    }, true);
    lyricsToolsEl.addEventListener("click", event => {
      const button = event.target.closest?.("#ytmls-tools > .ytmls-tool-button[aria-pressed='true']");
      if (button && closeToolPaneByHand()) { event.stopImmediatePropagation(); event.preventDefault(); }
    }, true);
    // Escape closes the pane, but not while a Japanese conversion is open or a field is in use
    // (Escape there belongs to the IME or the field, and closing would drop unsaved text).
    lyricsToolsPaneEl.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      if (event.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (lyricsToolsPaneEl.hidden || candidateSaveBusy) return;
      event.stopPropagation();
      if (!closeToolPaneByHand() && lyricsToolsPaneEl.dataset.morphing !== "closing") closeLyricsToolsPane();
      (toolPaneAnchor?.isConnected ? toolPaneAnchor : candidateButtonEl)?.focus();
    });
    // Another pane replacing the contents during a hand close takes over: stop the shrink.
    if (typeof MutationObserver === "function") new MutationObserver(() => {
      if (lyricsToolsPaneEl.dataset.morphing === "closing" && typeof stopGlassMorph === "function") stopGlassMorph(lyricsToolsPaneEl);
    }).observe(lyricsToolsPaneEl, { childList: true });
    if (typeof MutationObserver === "function") new MutationObserver(() => {
      if (lyricsToolsPaneEl.hidden) { lyricsToolsPaneEl.wasShown = false; return; }
      if (lyricsToolsPaneEl.wasShown) return;
      lyricsToolsPaneEl.wasShown = true;
      if (typeof glassMorph === "function") glassMorph(lyricsToolsPaneEl, toolPaneAnchor?.isConnected ? toolPaneAnchor : candidateButtonEl);
    }).observe(lyricsToolsPaneEl, { attributes: true, attributeFilter: ["hidden"] });
    // Rebuilding the candidate list under a press would swallow the click: wait until it ends.
    lyricsToolsPaneEl.addEventListener("pointerdown", () => { candidatePointerDown = true; });
    const endCandidatePress = () => {
      if (!candidatePointerDown) return;
      candidatePointerDown = false;
      if (candidateRefreshPending) setTimeout(refreshCandidatePane, 0);
    };
    window.addEventListener("pointerup", endCandidatePress, true);
    window.addEventListener("pointercancel", endCandidatePress, true);
    panelEl.appendChild(lyricsToolsPaneEl);

    listEl = document.createElement("div");
    listEl.id = "ytmls-list";
    panelEl.appendChild(listEl);
    bindScrollInteraction();

    applySettings();
    updateLyricsToolsUi();
    renderLines();
  }

  function ensureLyricsMount() {
    maintainExternalLyricsTab();
    const renderer = externalLyricsOpen ? externalLyricsHost : findLyricsRenderer();
    if (!renderer) {
      if (lyricsRendererEl) lyricsRendererEl.classList.remove("ytmls-replaced");
      lyricsRendererEl = null;
      if (panelEl) { panelEl.style.display = "none"; panelEl.remove(); }
      lyricsWasVisible = false;
      return;
    }

    createPanel();

    if (lyricsRendererEl !== renderer) {
      if (lyricsRendererEl) lyricsRendererEl.classList.remove("ytmls-replaced");
      lyricsRendererEl = renderer;
    }

    if (panelEl && panelEl.parentElement !== renderer) {
      renderer.prepend(panelEl);
      renderLines();
    }

    // 歌詞タブを開き直した時、古いスクロール位置（特に最下部）をそのまま使わない。
    // From the page's marks (no style or layout work every 300ms): the panel is active and the
    // renderer is not hidden.
    const isVisible = isLyricsPanelActive() && !renderer.closest("[hidden]") && (renderer === externalLyricsHost || isLyricsViewVisible());
    if (isVisible && !lyricsWasVisible) {
      // Give the next animation frame time to restart before the watchdog checks.
      trackingDisplayResumedAt = performance.now();
      // v1.7.1: 「歌詞」タブを開いた瞬間にも実再生曲と表示歌詞を照合する。
      // 前曲DOM/歌詞が裏で残っていても、そのまま見せず次曲検索へ切り替える。
      const activeVideoId = getAuthoritativeVideoId();
      if (STATE.hasLyricsResult && STATE.displayedVideoId && activeVideoId && STATE.displayedVideoId !== activeVideoId) {
        STATE.searchGeneration += 1;
        STATE.lastTrackKey = null;
        STATE.trackCandidateKey = "";
        STATE.trackCandidateSince = 0;
        setTimeout(() => {
          if (!STATE.enabled) return;
          clearLyricsForNewTrack("次の曲の歌詞を読み込み中…");
          tick();
        }, 0);
      } else if (STATE.hasLyricsResult) {
        requestAnimationFrame(() => {
          const media = getVideoElement();
          if (STATE.hasSync && media && canTrackCurrentPlayback(media)) {
            STATE.currentIndex = -1;
            STATE.currentWordIndex = -1;
            updateHighlight(getAuthoritativePlaybackTime(media) || 0, true);
          } else if (listEl) {
            listEl.scrollTop = 0;
          }
        });
      }
    }
    lyricsWasVisible = isVisible;

    applySettings();
  }

  function isLyricsPanelActive() {
    if (externalLyricsOpen && STATE.enabled && lyricsRendererEl === externalLyricsHost && panelEl?.parentElement === externalLyricsHost) return true;
    if (!lyricsRendererEl || !lyricsRendererEl.isConnected ||
        lyricsRendererEl.getAttribute("page-type") !== "MUSIC_PAGE_TYPE_TRACK_LYRICS" ||
        panelEl?.parentElement !== lyricsRendererEl) return false;
    const selected = getSelectedPlayerTab();
    if (!selected) return true; // Older layouts expose only the renderer's page-type.
    return isLyricsLabelText(tabLabel(selected));
  }

  let bridgeEnabledSetting;
  function applySettings() {
    if (bridgeEnabledSetting !== STATE.enabled) {
      bridgeEnabledSetting = STATE.enabled;
      sendToPlayerBridge({type:'tracking-config',enabled:STATE.enabled===true});
    }
    // Only what changed is written: this runs every 300ms, and writing even the same value (above
    // all the attribute on <html>, which many style rules depend on) made the browser recheck the
    // styles of the whole page each time — tens of milliseconds on a big YouTube Music page.
    const setStyle = (el, prop, value) => { if (el && el.style[prop] !== value) el.style[prop] = value; };
    const setData = (el, key, value) => { if (el && el.dataset[key] !== value) el.dataset[key] = value; };
    setStyle(listEl, "fontSize", STATE.fontSize + "px");
    if (panelEl) {
      setData(panelEl, "sync", STATE.syncLevel || "none");
      setData(panelEl, "trackingMode", "auto");
      setData(panelEl, "wordTracking", "silky"); // the soft-edged word fill (the only one now)
      setData(panelEl, "wordGlow", STATE.wordGlow === false ? "off" : "on");
      setData(panelEl, "focusFade", STATE.focusFade ? "on" : "off");
    }

    // v1.8.0: 拡張が有効な間はYouTube Music標準歌詞へフォールバックしない。
    // 外部同期歌詞が見つからない場合も、標準歌詞を露出させず拡張パネルに状態を表示する。
    const shouldReplaceNative = STATE.enabled && isLyricsPanelActive();

    setStyle(panelEl, "display", shouldReplaceNative ? "flex" : "none");
    if (!shouldReplaceNative) {
      const more = panelEl?.querySelector("#ytmls-more");
      if (more?.open) more.open = false;
    }
    if (lyricsRendererEl && lyricsRendererEl.classList.contains("ytmls-replaced") !== shouldReplaceNative) {
      lyricsRendererEl.classList.toggle("ytmls-replaced", shouldReplaceNative);
    }
    const enabledValue = STATE.enabled ? "true" : "false";
    if (document.documentElement && document.documentElement.getAttribute("data-ytmls-enabled") !== enabledValue) {
      document.documentElement.setAttribute("data-ytmls-enabled", enabledValue);
    }
    if (resyncButtonEl && resyncButtonEl.hidden !== !STATE.enabled) resyncButtonEl.hidden = !STATE.enabled;
    if (trackTimingButtonEl && trackTimingButtonEl.hidden !== !STATE.enabled) trackTimingButtonEl.hidden = !STATE.enabled;
    updateLyricsToolsUi();
    if (!STATE.enabled) {
      closeExternalLyrics();
      if (externalLyricsButton) externalLyricsButton.hidden = true;
      closeTrackTimingPopover();
      closeLyricsToolsPane();
    }
  }

  function setStatus(text) {
    if (STATE.contextInvalidated) text = CONTEXT_RELOAD_MESSAGE;
    // すでに歌詞を表示できている間は、裏検索の進捗表示で見出しを上書きしない。
    // 歌詞候補を開いたときの裏の候補集めでも同じ。
    if (STATE.hasLyricsResult && (STATE.isSearching || STATE.isCollectingCandidates) &&
        /(探し中|検索中|確認中|準備中|探索中)/.test(String(text || ""))) {
      return;
    }
    STATE.statusText = text;
    if (statusEl) statusEl.textContent = text;
    // The search's end shows here: the candidates badge follows it (red when nothing was found).
    if (typeof candidateButtonEl !== "undefined" && candidateButtonEl) updateLyricsToolsUi();
    updatePlayerBarHealth();
    updateDiagnosticsSummary();
  }

  function sourceLabel(source, syncLevel) {
    if (syncLevel === "syllable") return `${source} • 音節追跡中`;
    if (syncLevel === "word") return `${source} • 単語追跡中`;
    if (syncLevel === "line") return `${source} • 行追跡中`;
    return `${source} • 同期なし`;
  }
