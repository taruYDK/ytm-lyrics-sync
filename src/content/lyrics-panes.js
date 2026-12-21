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
