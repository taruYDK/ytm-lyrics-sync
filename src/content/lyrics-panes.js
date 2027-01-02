// ---------- 歌詞の中を探す ----------
// A word typed in lists the lines that have it (with the time each jumps to); pressing one plays
// from that line, as pressing the line itself does. Width, case and katakana/hiragana do not matter.
let lyricsFindButtonEl = null;
const LYRICS_FIND_MAX = 40;
function lyricsFindKey(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
}
let lyricsFindPressed = ''; // the words of the result being pressed: they light up in the line (player-motion.js)
let lyricsFindLines = null; // the lyrics the results were found in
function renderLyricsFindResults(list, query) {
  lyricsFindLines = STATE.lines;
  list.replaceChildren();
  const key = lyricsFindKey(query).trim();
  const lines = STATE.lines || [];
  const note = text => {
    const p = document.createElement('p');
    p.className = 'ytmls-find-note';
    p.textContent = text;
    list.append(p);
  };
  if (!lines.length) {
    note('この曲の歌詞がまだありません。');
    return;
  }
  if (!key) return;
  let found = 0;
  const duration = getAuthoritativeDuration(getVideoElement());
  lines.forEach((line, index) => {
    if (found >= LYRICS_FIND_MAX) return;
    const text = editableLineText(line);
    const lineKey = lyricsFindKey(text);
    if (!lineKey.includes(key)) return;
    found++;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'ytmls-find-result';
    const time = document.createElement('span');
    time.className = 'ytmls-find-time';
    const timed = line.time != null && Number.isFinite(Number(line.time));
    time.textContent =
      timed && typeof lyricLineTimeLabel === 'function'
        ? lyricLineTimeLabel(playbackTimeForLyricsTime(line.time, duration))
        : '';
    const body = document.createElement('span');
    body.className = 'ytmls-find-text';
    // Each matching part marked, when the text kept its length when it was compared.
    if (lineKey.length === text.length) {
      let from = 0;
      for (let at = lineKey.indexOf(key); at >= 0; at = lineKey.indexOf(key, from)) {
        const mark = document.createElement('mark');
        mark.textContent = text.slice(at, at + key.length);
        body.append(text.slice(from, at), mark);
        from = at + key.length;
      }
      body.append(text.slice(from));
    } else {
      body.textContent = text;
    }
    row.append(time, body);
    row.disabled = !timed;
    row.addEventListener('click', () => {
      lyricsFindPressed = key;
      listEl?.children[index]?.click();
      lyricsFindPressed = '';
    });
    list.append(row);
  });
  if (!found) note('見つかりませんでした。');
  else if (found >= LYRICS_FIND_MAX) note(`最初の ${LYRICS_FIND_MAX} 行だけを出しています。`);
}
// Other lyrics came (a better match while the search was still running): the results pointed at the
// lines of the ones before, so pressing one jumped to another place.
function refreshLyricsFind() {
  const list = lyricsToolsPaneMode === 'find' && lyricsToolsPaneEl?.querySelector('.ytmls-find-results');
  if (!list || lyricsFindLines === STATE.lines) return;
  renderLyricsFindResults(list, lyricsToolsPaneEl.querySelector('.ytmls-find-input').value);
}
function renderLyricsFindPane() {
  if (!lyricsToolsPaneEl || closeIfPaneOpen('find')) return;
  // Just the field and the round × beside it: the field itself says what it is for (its heading is for
  // screen readers).
  openToolsPane('find', '歌詞の中を探す');
  const input = panelPart('input', {
    type: 'search',
    className: 'ytmls-find-input',
    placeholder: '歌詞の中の言葉',
    autocomplete: 'off'
  });
  input.setAttribute('aria-label', '歌詞から探す言葉');
  const list = panelPart('div', {className: 'ytmls-find-results'});
  list.setAttribute('role', 'list');
  input.addEventListener('input', () => renderLyricsFindResults(list, input.value));
  input.addEventListener('keydown', event => {
    // Enter plays from the first line found.
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    list.querySelector('.ytmls-find-result:not(:disabled)')?.click();
  });
  renderLyricsFindResults(list, '');
  lyricsToolsPaneEl.append(pillField('search', input), list, paneCloseButton());
  requestAnimationFrame(() => input.focus());
}

function renderManualSearchPane() {
  if (!lyricsToolsPaneEl || closeIfPaneOpen('manual')) return;
  openToolsPane('manual', '歌詞を検索');
  const baseInfo = STATE.activeBaseInfo || getTrackInfo();
  const searchedInfo = effectiveSearchInfo(baseInfo) || baseInfo || {title: '', artist: '', videoId: ''};
  const songId = () => String(baseInfo?.videoId || getAuthoritativeVideoId() || '');
  const searchAgain = (videoId, status) => {
    saveManualSearchOverrides(videoId);
    deleteLyricsCacheForVideoId(videoId);
    closeLyricsToolsPane();
    restartLyricsSearch(status);
  };

  // One line: a round field each for the song and the artist, then 検索. Narrow panes put the fields
  // under each other (liquid-glass.css).
  const addField = (icon, name, value) => {
    const input = panelPart('input', {type: 'text', required: true, placeholder: name, value: value || ''});
    input.setAttribute('aria-label', name);
    fields.append(pillField(icon, input));
    return input;
  };
  const fields = panelPart('div', {className: 'ytmls-pill-fields'});
  const titleInput = addField('song', '曲名', searchedInfo.title);
  const artistInput = addField('artist', 'アーティスト', searchedInfo.artist);

  const auto = paneButton('自動検出に戻す', 'ytmls-tools-secondary', () => {
    const videoId = songId();
    if (!videoId) return;
    delete STATE.manualSearchOverrides[videoId];
    searchAgain(videoId, '自動検出の曲情報で再検索中…');
  });
  // Only for a song searched by hand before: there is nothing to go back to otherwise.
  auto.hidden = !searchedInfo._manualSearch;
  const submit = panelPart('button', {type: 'submit', className: 'ytmls-tools-primary', textContent: '検索'});
  const form = panelPart('form', {className: 'ytmls-manual-form'}, fields, submit, auto);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const videoId = songId();
    const title = titleInput.value.trim();
    const artist = artistInput.value.trim();
    if (!videoId || !title || !artist) return;
    STATE.manualSearchOverrides[videoId] = {title, artist, ts: Date.now()};
    searchAgain(videoId, `手動条件で再検索中… ${title} - ${artist}`);
  });

  lyricsToolsPaneEl.append(form, paneCloseButton());
  requestAnimationFrame(() => titleInput.focus());
}

function activeOriginalLyricsCandidate() {
  return STATE.lyricCandidates.find(candidate => candidate.id === STATE.activeCandidateId) || null;
}

function renderLyricsEditPane() {
  if (!lyricsToolsPaneEl || !STATE.hasLyricsResult || !STATE.lines.length || closeIfPaneOpen('edit')) return;
  const candidate = activeOriginalLyricsCandidate();
  const info = STATE.activeSearchInfo || STATE.activeBaseInfo;
  const videoId = String(info?.videoId || getAuthoritativeVideoId() || '');
  if (!candidate || !info || !videoId || !STATE.lastTrackKey) return;
  const originalLines = candidate.result.lines || [];
  if (!originalLines.length) {
    closeLyricsToolsPane();
    return;
  }

  openToolsPane('edit', '歌詞を編集', '行を消すときも、改行は残してください。');
  const originalTexts = originalLines.map(line => editableLineText(line).trim());
  const savedEdit = getLyricsEditEntry(videoId, candidate.id);
  const textarea = panelPart('textarea', {
    className: 'ytmls-edit-textarea',
    spellcheck: false,
    value: originalTexts
      .map((text, index) => {
        const edited = savedEdit && Object.prototype.hasOwnProperty.call(savedEdit.replacements, index);
        return edited ? String(savedEdit.replacements[index] ?? '') : text;
      })
      .join('\n')
  });
  textarea.setAttribute('aria-label', '歌詞の文章');
  const opened = textarea.value;
  lyricsToolsPaneUnsaved = () => textarea.value !== opened;
  const message = paneMessage('ytmls-edit-message');

  // What both 保存 and 元の歌詞に戻す do: store it, then show the lyrics as they are now.
  const store = async change => {
    reset.disabled = save.disabled = true;
    try {
      await change();
      if (videoId !== getAuthoritativeVideoId()) return;
      applyLyricsResult(candidate.result, info, STATE.lastTrackKey, STATE.searchGeneration);
      closeLyricsToolsPane();
      if (typeof showSavedPop === 'function') showSavedPop();
    } catch (error) {
      message.say(`保存できませんでした: ${error.message}`, true);
    } finally {
      save.disabled = false;
      reset.disabled = !savedEdit; // nothing of the user's own to undo
    }
  };

  const deleteSelectedLines = paneButton('選択行を削除', 'ytmls-tools-secondary ytmls-tools-destructive', () => {
    const {first, last} = blankSelectedLines(textarea);
    const range = first === last ? `${first}行目` : `${first}〜${last}行目`;
    message.say(`${range}を削除対象にしました。「保存」で確定します。`);
  });
  deleteSelectedLines.setAttribute('aria-description', 'カーソルがある行、または選択範囲の行を空欄にします');
  const reset = paneButton('元の歌詞に戻す', 'ytmls-tools-secondary', () => {
    if (!window.confirm('編集を消して、元の歌詞に戻しますか？')) return;
    store(() => deleteLyricsEditEntry(videoId, candidate.id));
  });
  reset.disabled = !savedEdit;
  // 保存 at the right end, the line and undo actions on the left (閉じる stays hidden for the round ×).
  const close = paneCloseButton('ytmls-tools-secondary');
  const save = panelPart('button', {
    type: 'submit',
    className: 'ytmls-tools-primary ytmls-actions-end',
    textContent: '保存'
  });
  const actions = panelPart('div', {className: 'ytmls-edit-actions'}, deleteSelectedLines, reset, close, save);

  const form = panelPart('form', {className: 'ytmls-edit-form'}, textarea, message.element, actions);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const texts = textarea.value
      .replace(/\r/g, '')
      .split('\n')
      .map(line => line.trim());
    if (texts.length !== originalTexts.length) {
      message.say(`行数が違います（元${originalTexts.length}行・今${texts.length}行）。改行は残してください。`, true);
      return;
    }
    if (!texts.some(Boolean)) {
      message.say('歌詞をすべて空にはできません。', true);
      return;
    }
    if (save.disabled) return;
    const replacements = {};
    texts.forEach((text, index) => {
      if (text !== originalTexts[index]) replacements[index] = text;
    });
    const source = candidate.result._source || '';
    store(() => saveLyricsEditEntry(videoId, candidate.id, replacements, info, source, originalTexts.length));
  });

  lyricsToolsPaneEl.append(form);
  focusFromTop(textarea);
}

// Opened at the first line: the caret starts at the end of a filled field, and showed the last lines.
function focusFromTop(textarea) {
  textarea.setSelectionRange(0, 0);
  requestAnimationFrame(() => textarea.focus());
}

// Empties the lines the selection touches (or the caret's line), keeping their line breaks: a line is one
// timing. Gives back the first and last line, counted from 1.
function blankSelectedLines(textarea) {
  const value = textarea.value.replace(/\r/g, '');
  const lines = value.split('\n');
  const lineAt = position => value.slice(0, position).split('\n').length - 1;
  const start = Math.max(0, Number(textarea.selectionStart) || 0);
  const end = Math.max(start, Number(textarea.selectionEnd) || start);
  // A selection that ends right after a line break does not touch the next line.
  const endsAtBreak = end > start && value[end - 1] === '\n';
  const first = lineAt(start);
  const last = lineAt(endsAtBreak ? end - 1 : end);
  for (let index = first; index <= last && index < lines.length; index++) lines[index] = '';
  textarea.value = lines.join('\n');
  const caret = lines.slice(0, first).reduce((length, line) => length + line.length + 1, 0);
  textarea.focus();
  textarea.setSelectionRange(caret, caret);
  return {first: first + 1, last: last + 1};
}

function applyLocalLyricsNow(info, result) {
  if (!info || !result || !STATE.lastTrackKey) return false;
  // 保存の完了待ち中に別曲へ移った場合、その曲の検索世代や候補を変更しない。
  if (!info.videoId || String(getAuthoritativeVideoId() || '') !== String(info.videoId)) return false;
  // 進行中の外部検索を無効化し、完了時にローカル歌詞を上書き・消去させない。
  const generation = ++STATE.searchGeneration;
  STATE.lyricCandidates = STATE.lyricCandidates.filter(candidate => candidate.id !== result._candidateId);
  upsertLyricsCandidate(result);
  STATE.manualSelectedCandidateId = result._candidateId;
  const applied = applyLyricsResult(result, info, STATE.lastTrackKey, generation);
  if (applied) STATE.isSearching = false;
  return applied;
}

function renderLocalLyricsPane(options = {}) {
  if (!lyricsToolsPaneEl || closeIfPaneOpen('local')) return;
  const info = STATE.activeBaseInfo || STATE.activeSearchInfo || getTrackInfo();
  const videoId = String(info?.videoId || getAuthoritativeVideoId() || '');
  if (!info || !videoId || !STATE.lastTrackKey) return;

  openToolsPane('local', '歌詞を追加', 'LRC形式の歌詞を貼り付けます。');
  const textarea = panelPart('textarea', {
    className: 'ytmls-local-lrc-textarea',
    placeholder: '[00:14.32]最初の歌詞\n[00:18.75]次の歌詞',
    spellcheck: false,
    value: localLyricsDraft(videoId, options?.draftText)
  });
  textarea.setAttribute('aria-label', 'ローカルLRC歌詞');
  const rememberDraft = () => {
    STATE.localLyricsDrafts[videoId] = textarea.value;
  };
  textarea.addEventListener('input', rememberDraft);
  const message = paneMessage('ytmls-local-message');

  const save = paneButton('保存', 'ytmls-tools-primary', async () => {
    save.disabled = true;
    const stored = await saveLocalLyricsEntry(videoId, textarea.value, info);
    if (!stored.ok) {
      message.say(stored.message, true);
      save.disabled = false;
      return;
    }
    delete STATE.localLyricsDrafts[videoId];
    if (applyLocalLyricsNow(info, stored.result) && save.isConnected) closeLyricsToolsPane();
    if (typeof showSavedPop === 'function') showSavedPop();
  });
  const remove = paneButton('歌詞を削除', 'ytmls-tools-secondary ytmls-tools-destructive', async () => {
    if (!window.confirm('自分で追加した歌詞を削除しますか？')) return;
    remove.disabled = true;
    const removed = await deleteLocalLyricsEntry(videoId);
    if (!removed.ok) {
      message.say(removed.message, true);
      remove.disabled = false;
      return;
    }
    delete STATE.localLyricsDrafts[videoId];
    if (String(getAuthoritativeVideoId() || '') !== videoId || !remove.isConnected) return;
    closeLyricsToolsPane();
    restartLyricsSearch('ローカル歌詞を削除し、通常の歌詞を検索中…');
  });
  remove.disabled = !getLocalLyricsEntry(videoId);

  const chooseFile = lrcFileButton(message, text => {
    textarea.value = text;
    rememberDraft();
  });

  lyricsToolsPaneEl.append(
    textarea,
    message.element,
    // The main action at the right end, 削除 on the left (閉じる stays hidden for the round ×).
    panelPart(
      'div',
      {className: 'ytmls-edit-actions'},
      remove,
      ...chooseFile,
      paneCloseButton('ytmls-tools-secondary'),
      save
    )
  );
  focusFromTop(textarea);
}

// What to start from: the text handed over, else what was being typed for this song, else what is saved.
function localLyricsDraft(videoId, supplied) {
  if (typeof supplied === 'string') return supplied;
  if (Object.prototype.hasOwnProperty.call(STATE.localLyricsDrafts, videoId)) return STATE.localLyricsDrafts[videoId];
  return getLocalLyricsEntry(videoId)?.rawLrc || '';
}

// An ordinary button (ファイルを選択) opens the file picker; the browser's own file control
// (Choose File / No file chosen, in English) stays hidden. The message under the text names the file.
function lrcFileButton(message, use) {
  const input = panelPart('input', {
    type: 'file',
    accept: '.lrc,text/plain',
    className: 'ytmls-local-lrc-file',
    hidden: true,
    tabIndex: -1
  });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > LOCAL_LYRICS_MAX_CHARS * 4) {
      message.say('LRCファイルが大きすぎます。', true);
      return;
    }
    try {
      use((await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
      message.say(`${file.name} を読み込みました。`);
    } catch (_) {
      message.say('LRCファイルを読み込めませんでした。', true);
    }
  });
  const choose = paneButton('ファイルを選択', 'ytmls-tools-secondary ytmls-actions-end', () => input.click());
  return [choose, input];
}
