// Reading annotations are display-only. Never write ruby text into STATE.lines.
let lyricsReadingGeneration = 0;
const lyricsReadingCache = new Map();

// Loading the Japanese dictionary takes about a second the first time (and again after it
// idles out). Start it while lyrics are still being searched so readings appear with them.
let readingWarmupAt = -Infinity;
function warmJapaneseReadings() {
  if (STATE.readingJapanese === false || STATE.contextInvalidated) return;
  const now = performance.now();
  if (now - readingWarmupAt < 60000) return;
  readingWarmupAt = now;
  try {
    void chrome.runtime.sendMessage({type: 'YTMLS_JAPANESE_TOKENS', text: '歌詞'}).catch(() => {});
  } catch (_) {}
}

function getJapaneseReadingTokenizer() {
  return Promise.resolve({
    tokenize: async text => {
      const response = await chrome.runtime.sendMessage({type: 'YTMLS_JAPANESE_TOKENS', text});
      if (!response?.ok) throw new Error(response?.error || '日本語辞書を読み込めません');
      return response.tokens;
    }
  });
}

// The lines of Japanese in Latin letters, by the dictionary loaded for their song.
const romajiLinesOf = new WeakMap();
// async: once the extension was updated, sendMessage throws at once instead of giving a rejected promise.
async function getEnglishReadings(texts = []) {
  const words = [
    ...new Set(
      texts.flatMap(text =>
        Array.from(String(text).matchAll(/[A-Za-z]+(?:['’][A-Za-z]+)*/g), match =>
          match[0].toLowerCase().replaceAll('’', "'")
        )
      )
    )
  ]
    .filter(word => word.length <= 128)
    .slice(0, 10000);
  if (!words.length) return {};
  const response = await chrome.runtime.sendMessage({type: 'YTMLS_ENGLISH_READINGS', words});
  if (!response?.ok || !response.dictionary) throw new Error(response?.error || '英語辞書を読み込めません');
  romajiLinesOf.set(response.dictionary, romajiLines(texts, response.dictionary));
  return response.dictionary;
}

// The note floats over the top of the lyrics (a capsule under the buttons), so it does not stay:
// with hideAfter it goes by itself, and with delay a short step (readings ready in a moment on
// every song) shows only if it is still going on then.
let readingStatusTimer = 0;
function showLyricsReadingStatus(message, {delay = 0, hideAfter = 0} = {}) {
  if (!lyricsToolsEl) return;
  clearTimeout(readingStatusTimer);
  readingStatusTimer = 0;
  if (message && delay) {
    readingStatusTimer = setTimeout(() => showLyricsReadingStatus(message, {hideAfter}), delay);
    return;
  }
  let status = lyricsToolsEl.querySelector('#ytmls-reading-status');
  if (!status) {
    if (!message) return;
    status = document.createElement('span');
    status.id = 'ytmls-reading-status';
    status.setAttribute('role', 'status');
    lyricsToolsEl.appendChild(status);
  }
  status.textContent = message;
  status.hidden = !message;
  if (message && hideAfter) {
    readingStatusTimer = setTimeout(() => {
      if (status.textContent === message) showLyricsReadingStatus('');
    }, hideAfter);
  }
}

function putReadingParts(node, text, offset, ranges) {
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  // A timed word, or the text of a line timed by the line (it fills as one word): each piece gets
  // its own share of the fill, so the furigana fill with their text (they sit outside the box).
  const timed = node.classList?.contains('ytmls-word') || node.classList?.contains('ytmls-line-text');
  if (timed) node.dataset.readingParts = 'true';
  for (const part of readingPartsForFragment(text, offset, ranges)) {
    const start = cursor;
    cursor += part.text.length;
    const progress = readingSegmentProgressCss(start, cursor, text.length);
    if (!part.reading) {
      if (!timed) {
        fragment.appendChild(document.createTextNode(part.text));
        continue;
      }
      const plain = document.createElement('span');
      plain.className = 'ytmls-reading-plain';
      plain.textContent = part.text;
      plain.style.setProperty('--ytmls-part-progress', progress);
      plain.ytmlsShare = [start / text.length, cursor / text.length];
      fragment.appendChild(plain);
      continue;
    }
    const ruby = document.createElement('ruby');
    ruby.className = 'ytmls-ruby';
    if (timed) {
      ruby.style.setProperty('--ytmls-part-progress', progress);
      ruby.ytmlsShare = [start / text.length, cursor / text.length];
    }
    const base = document.createElement('rb');
    base.textContent = part.text;
    const reading = document.createElement('rt');
    reading.textContent = part.reading;
    reading.setAttribute('aria-hidden', 'true');
    ruby.append(base, reading);
    fragment.appendChild(ruby);
  }
  node.replaceChildren(fragment);
}

const HAS_KANJI = /[\p{Script=Han}々〆ヶ]/u;

// Still being put over the lines (after-reload.js shows the lyrics once they are there).
let lyricsReadingsBusy = false;
// shown: the lines are on the screen already (a switch, a corrected reading): they change together at the end,
// softly (lyrics-ease.js). A new song's lines get theirs one after another.
async function refreshLyricsReadings(shown = false) {
  const generation = ++lyricsReadingGeneration;
  if (!listEl) return;
  const list = listEl;
  const lines = STATE.lines;
  const rows = Array.from(list.children);
  const ja = STATE.readingJapanese === true;
  const en = STATE.readingEnglish === true;
  const clear = () => {
    list.dataset.readings = ja || en ? 'on' : 'off';
    lines.forEach((line, index) => {
      if (rows[index]) restoreRowText(rows[index], line);
    });
  };
  const same = () => generation === lyricsReadingGeneration && listEl === list && STATE.lines === lines;
  const soft = shown && typeof lyricsEaseAllowed === 'function' && lines.length > 0 && Boolean(shownLyricsList());
  if (!soft) clear();
  ensureReadingEditButton();
  showLyricsReadingStatus('');
  lyricsReadingsBusy = (ja || en) && lines.length > 0;
  if ((!ja && !en) || !lines.length) {
    if (soft) {
      if (!(await fadeLineParts('rt', same))) return;
      easeLyricsChange(list, clear);
    }
    scheduleTrackingRealignment();
    if (typeof refreshPracticeExtras === 'function') void refreshPracticeExtras();
    return;
  }
  const texts = lines.map(line => editableLineText(line) || '♪');
  const needsJapanese = ja && texts.some(text => HAS_KANJI.test(text));
  const needsEnglish = en && texts.some(text => /[A-Za-z]/.test(text));

  showLyricsReadingStatus('読み仮名を準備中…', {delay: 800});
  const videoId = typeof getAuthoritativeVideoId === 'function' ? String(getAuthoritativeVideoId() || '') : '';
  const loaded = await Promise.allSettled([
    needsJapanese ? getJapaneseReadingTokenizer() : null,
    needsEnglish ? getEnglishReadings(texts) : null,
    loadManualReadings(videoId),
    loadSharedReadings()
  ]);
  const current = () =>
    generation === lyricsReadingGeneration &&
    listEl === list &&
    STATE.lines === lines &&
    !STATE.contextInvalidated &&
    (!videoId || String(getAuthoritativeVideoId() || '') === videoId);
  if (!current()) return;
  const [tokenizer, dictionary, manual, shared] = loaded.map(result =>
    result.status === 'fulfilled' ? result.value : null
  );
  let skipped = false;
  const later = [];
  for (let index = 0; index < lines.length; index++) {
    if (!current()) return;
    const row = rows[index];
    const text = texts[index];
    if (!row || row.parentElement !== list) continue;
    if (text.length > 4000) {
      skipped = true;
      continue;
    }
    const automatic = await cachedLineReadings(text, tokenizer, dictionary, shared || []);
    if (!automatic) skipped = true;
    if (!current()) return;
    const occurrence = texts.slice(0, index).filter(other => other === text).length;
    const merged = mergeManualReadings(
      text,
      automatic || [],
      manualReadingsForLine(manual || [], text, texts),
      ja,
      en,
      index,
      occurrence
    );
    const put = () =>
      putRowReadings(row, lines[index], text, layoutManualLineReadings(text, merged, ja, en, automatic || []));
    if (soft) later.push(put);
    else put();
    if (index % 8 === 7) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!current()) return;
  if (soft) {
    const english = part => /[A-Za-z]/.test(part.previousElementSibling?.textContent || '');
    if (!(await fadeLineParts('rt', current, part => (english(part) ? !en : !ja)))) return;
    easeLyricsChange(list, () => {
      clear();
      for (const put of later) put();
    });
  }
  lyricsReadingsBusy = false;
  if (typeof refreshPracticeExtras === 'function') void refreshPracticeExtras();
  let message = '';
  if (loaded.some(result => result.status === 'rejected')) {
    message = '辞書または保存済みの読み仮名を読み込めませんでした。ページを再読み込みしてください。';
  } else if (skipped) {
    message = '長い行など、一部の読み仮名を省略しました。';
  }
  showLyricsReadingStatus(message, {hideAfter: 8000});
  scheduleTrackingRealignment();
}

// Restore the original text for toggles, keeping timed span elements and their classes.
function restoreRowText(row, line) {
  if (line.words?.length) {
    row.querySelectorAll('.ytmls-word').forEach((span, index) => {
      span.textContent = line.words[index]?.text || '';
      delete span.dataset.readingParts;
    });
  } else if (typeof lyricLineTextBox === 'function' && typeof row.replaceChildren === 'function') {
    // With what stands under it (ローマ字・和訳).
    row.replaceChildren(lyricLineTextBox(line.text), ...row.querySelectorAll(':scope > .ytmls-extra'));
  } else {
    row.textContent = line.text || '♪';
  }
}

function putRowReadings(row, line, text, ranges) {
  if (!line.words?.length) {
    putReadingParts(row.querySelector?.(':scope > .ytmls-line-text') || row, text, 0, ranges);
    return;
  }
  const spans = row.querySelectorAll('.ytmls-word');
  let offset = 0;
  line.words.forEach((word, index) => {
    const wordText = String(word.text || '');
    if (spans[index]) putReadingParts(spans[index], wordText, offset, ranges);
    offset += wordText.length;
  });
}

// The readings the dictionaries give a line. A Japanese token may contain Latin letters: its reading in
// context comes first, and an English one that overlaps it is left out.
// shared: the user's own readings for every song, which come before the dictionaries'.
async function automaticReadings(text, tokenizer, dictionary, shared = []) {
  const tokens = tokenizer ? await tokenizer.tokenize(text) : null;
  const ranges = [
    ...(tokens ? japaneseReadingRanges(text, tokens) : []),
    ...(dictionary ? englishReadingRanges(text, dictionary, romajiLinesOf.get(dictionary)?.has(text)) : [])
  ].sort((a, b) => a.start - b.start);
  const own = ranges.filter((range, index) => !ranges.slice(0, index).some(previous => previous.end > range.start));
  return shared.length ? applySharedReadings(text, own, shared, tokens, Boolean(dictionary)) : own;
}

// null when they could not be made.
let cachedSharedReadings = '[]';
async function cachedLineReadings(text, tokenizer, dictionary, shared) {
  const words = JSON.stringify(shared);
  if (words !== cachedSharedReadings) lyricsReadingCache.clear();
  cachedSharedReadings = words;
  const romaji = Boolean(dictionary && romajiLinesOf.get(dictionary)?.has(text));
  const key = `${Boolean(tokenizer)}:${Boolean(dictionary)}:${romaji}:${text}`;
  const known = lyricsReadingCache.get(key);
  if (known) return known;
  try {
    const ranges = await automaticReadings(text, HAS_KANJI.test(text) ? tokenizer : null, dictionary, shared);
    lyricsReadingCache.set(key, ranges);
    if (lyricsReadingCache.size > 250) lyricsReadingCache.delete(lyricsReadingCache.keys().next().value);
    return ranges;
  } catch (_) {
    return null;
  }
}

// Corrections saved before lines were told apart by their occurrence: safe to use where the line is there once.
function manualReadingsForLine(entries, text, texts) {
  const onlyOne = texts.filter(other => other === text).length === 1;
  return entries.map(entry =>
    entry && entry.occurrence === undefined && entry.text === text && onlyOne ? {...entry, occurrence: 0} : entry
  );
}

const MANUAL_READINGS_STORAGE_KEY = 'ytmlsManualReadingsV256';
function loadManualReadings(videoId) {
  if (!videoId) return Promise.resolve([]);
  return sendUserDataMutation({action: 'readReadings', videoId}).then(data => data.entries || []);
}
// The readings for every song lie beside the songs' own, under a name no song has (so a backup, a deletion
// and its undo treat them like a song's).
async function loadSharedReadings() {
  return loadManualReadings(YTMLSSettings.SHARED_READINGS_ID);
}

function canEditLyricsReadings() {
  const videoId = String(getAuthoritativeVideoId() || '');
  return Boolean(
    STATE.enabled &&
    !STATE.contextInvalidated &&
    STATE.hasLyricsResult &&
    Array.isArray(STATE.lines) &&
    STATE.lines.some(line => editableLineText(line).trim()) &&
    videoId &&
    (!STATE.displayedVideoId || String(STATE.displayedVideoId) === videoId)
  );
}

function ensureReadingEditButton() {
  if (!lyricsToolsEl) return;
  const existing = lyricsToolsEl.querySelector('#ytmls-reading-edit');
  if (existing) {
    setPropIfChanged(existing, 'disabled', !canEditLyricsReadings());
    setAttrIfChanged(
      existing,
      'aria-description',
      existing.disabled ? '曲と歌詞の読み込みが完了すると編集できます' : '行ごとのふりがなを編集'
    );
    return;
  }
  const button = document.createElement('button');
  button.className = 'ytmls-tool-button';
  button.id = 'ytmls-reading-edit';
  button.type = 'button';
  button.textContent = 'ふりがなを編集';
  button.dataset.icon = 'ruby';
  button.disabled = !canEditLyricsReadings();
  button.setAttribute(
    'aria-description',
    button.disabled ? '曲と歌詞の読み込みが完了すると編集できます' : '行ごとのふりがなを編集'
  );
  button.addEventListener('click', () => {
    const more = lyricsToolsEl.querySelector('#ytmls-more');
    if (more) closeMoreMenu(more);
    openManualReadingEditor();
  });
  // Beside 歌詞を編集, before タイミング調整.
  lyricsToolsEl.querySelector('#ytmls-lyrics-menu')?.insertBefore(button, editLyricsButtonEl?.nextSibling || null);
}

// Whether 保存 is for this song or for every song: kept while the page is open.
let readingsForAllSongs = false;
function buildReadingScope() {
  const scope = panelPart('div', {className: 'ytmls-reading-scope'});
  scope.setAttribute('role', 'group');
  scope.setAttribute('aria-label', '直した読みを使う曲');
  for (const [name, all] of [
    ['この曲だけ', false],
    ['すべての曲', true]
  ]) {
    const button = panelPart('button', {type: 'button', textContent: name});
    button.setAttribute('aria-pressed', String(readingsForAllSongs === all));
    button.addEventListener('click', () => {
      readingsForAllSongs = all;
      for (const other of scope.querySelectorAll('button')) {
        other.setAttribute('aria-pressed', String(other === button));
      }
    });
    scope.append(button);
  }
  return scope;
}

// The line itself, large with its reading over it as in the lyrics, between ‹ and ›; pressing it opens the
// list of lines (the select lies over it, unseen). Under it the reading to write, then for which songs and
// the buttons.
function buildReadingEditor(lines) {
  const lineSelect = panelPart('select', {id: 'ytmls-reading-line'});
  lineSelect.setAttribute('aria-label', '編集する行');
  lines.forEach((line, index) => {
    const textContent = `${index + 1}. ${editableLineText(line)}`;
    lineSelect.append(panelPart('option', {value: String(index), textContent}));
  });
  const step = (name, by) => {
    const button = panelPart('button', {type: 'button', className: 'ytmls-reading-step'});
    button.setAttribute('aria-label', name);
    button.dataset.step = by < 0 ? 'back' : 'on';
    return button;
  };
  const back = step('前の行', -1);
  const on = step('次の行', 1);
  const preview = panelPart('div', {className: 'ytmls-reading-preview'});
  preview.setAttribute('aria-label', '保存後のふりがなプレビュー');
  const place = panelPart('div', {className: 'ytmls-reading-place'});
  place.setAttribute('aria-hidden', 'true');
  const stage = panelPart('div', {className: 'ytmls-reading-stage'}, preview, place, lineSelect);
  const reading = panelPart('textarea', {
    id: 'ytmls-reading-text',
    rows: 1,
    placeholder: '空のまま保存すると、ふりがなは消えます',
    maxLength: 1000
  });
  reading.setAttribute('aria-label', 'この行のふりがな');
  const reset = paneButton('自動に戻す', 'ytmls-tools-secondary', () => {});
  reset.setAttribute('aria-label', '自動の読みに戻す');
  reset.hidden = true;
  const save = panelPart('button', {type: 'submit', textContent: '保存', className: 'ytmls-tools-primary'});
  const status = panelPart('div', {className: 'ytmls-reading-message', textContent: '読み込み中…'});
  status.setAttribute('role', 'status');
  const form = panelPart(
    'form',
    {id: 'ytmls-reading-form'},
    panelPart('div', {className: 'ytmls-reading-lines'}, back, stage, on),
    panelPart(
      'div',
      {className: 'ytmls-reading-actions'},
      pillField('ruby', reading),
      buildReadingScope(),
      reset,
      save
    ),
    status
  );
  return {form, lineSelect, back, on, place, reading, preview, reset, save, status};
}

// Older corrections name only the text of their line: they are given each line with that text, so editing
// one line keeps them on the others. Then every correction gets which of the same lines it is for.
function readingEntriesPerLine(entries, lines) {
  const texts = lines.map(line => editableLineText(line));
  const nth = lineIndex => texts.slice(0, lineIndex).filter(text => text === texts[lineIndex]).length;
  return entries
    .filter(Boolean)
    .flatMap(entry => {
      if (entry.lineIndex !== undefined || !texts.includes(entry.text)) return [entry];
      return texts.flatMap((text, lineIndex) => (text === entry.text ? [{...entry, lineIndex}] : []));
    })
    .map(entry => {
      const placed = entry.occurrence === undefined && Number.isInteger(entry.lineIndex);
      if (!placed || (texts[entry.lineIndex] ?? '') !== entry.text) return entry;
      return {...entry, occurrence: nth(entry.lineIndex)};
    });
}

async function openManualReadingEditor() {
  if (!canEditLyricsReadings()) return;
  const videoId = String(getAuthoritativeVideoId() || '');
  if (!videoId || !STATE.lines.length || !lyricsToolsPaneEl) return;
  closeLyricsToolsPane();
  const lines = STATE.lines;
  // Beside the title: whether the line shown has a reading of its own.
  const saved = openToolsPane('readings', 'ふりがなを編集');
  const {form, lineSelect, back, on, place, reading, preview, reset, save, status} = buildReadingEditor(lines);
  if (STATE.currentIndex >= 0 && STATE.currentIndex < lines.length) lineSelect.value = String(STATE.currentIndex);
  preview.textContent = editableLineText(lines[Number(lineSelect.value)]);
  lyricsToolsPaneEl.append(form, paneCloseButton());
  const current = () =>
    form.isConnected && STATE.lines === lines && String(getAuthoritativeVideoId() || '') === videoId;
  const setBusy = busy => {
    for (const control of [save, reset, lineSelect, reading]) control.disabled = busy;
    back.disabled = busy || nextLine(-1) < 0;
    on.disabled = busy || nextLine(1) < 0;
  };
  // The next line with words in that direction, or -1.
  const nextLine = by => {
    let index = Number(lineSelect.value) + by;
    while (lines[index] && !editableLineText(lines[index]).trim()) index += by;
    return lines[index] ? index : -1;
  };

  setBusy(true);
  const [manual, japanese, english, everySong] = await Promise.allSettled([
    loadManualReadings(videoId),
    getJapaneseReadingTokenizer(),
    getEnglishReadings(lines.map(line => editableLineText(line))),
    loadSharedReadings()
  ]);
  if (!current()) return;
  if (manual.status === 'rejected' || everySong.status === 'rejected') {
    status.textContent = '読み込みに失敗しました。閉じてから再度お試しください。';
    return;
  }
  const tokenizer = japanese.status === 'fulfilled' ? japanese.value : null;
  const dictionary = english.status === 'fulfilled' ? english.value : null;
  // What the storage holds (a save checks that it has not changed), and the same made ready for editing.
  let loadedEntries = manual.value;
  let entries = readingEntriesPerLine(loadedEntries, lines);
  let shared = everySong.value;

  const lineIndex = () => Number(lineSelect.value);
  const lineText = () => editableLineText(lines[lineIndex()]);
  const occurrence = () => {
    const text = lineText();
    return lines.slice(0, lineIndex()).filter(line => editableLineText(line) === text).length;
  };
  const isForLine = entry => {
    if (!entry || entry.text !== lineText()) return false;
    if (entry.occurrence !== undefined) return entry.occurrence === occurrence();
    return entry.lineIndex === undefined || entry.lineIndex === lineIndex();
  };

  let automatic = [];
  // The dictionary's words of the line, and the readings for every song that it uses.
  let tokens = null;
  let sharedHere = [];
  // What was typed on a line and not saved yet: still there when coming back to the line.
  const drafts = new Map();
  lyricsToolsPaneUnsaved = () => drafts.size > 0;
  let unedited = '';
  const showPreview = () => {
    const text = lineText();
    const {readingJapanese, readingEnglish} = STATE;
    const typed =
      readingJapanese || readingEnglish
        ? [{lineIndex: lineIndex(), start: 0, end: text.length, reading: reading.value.trim()}]
        : [];
    const ranges = layoutManualLineReadings(
      text,
      typed,
      readingJapanese !== false,
      readingEnglish !== false,
      automatic
    );
    putReadingParts(preview, text, 0, ranges);
  };
  const showState = () => {
    const own = entries.some(isForLine);
    saved.textContent = drafts.has(lineIndex())
      ? '未保存'
      : own
        ? '直した読み'
        : sharedHere.length
          ? 'すべての曲で直した読み'
          : '自動の読み';
    reset.hidden = !own && !sharedHere.length;
  };
  let shownLine = 0;
  const showLine = async () => {
    const showing = ++shownLine;
    reading.disabled = save.disabled = true;
    back.disabled = nextLine(-1) < 0;
    on.disabled = nextLine(1) < 0;
    place.textContent = `${lineIndex() + 1} / ${lines.length}`;
    const text = lineText();
    const words = tokenizer && HAS_KANJI.test(text) ? await tokenizer.tokenize(text).catch(() => null) : null;
    const kept = words && {tokenize: async () => words};
    const found = await automaticReadings(text, kept, dictionary, shared).catch(() => []);
    if (showing !== shownLine || !current()) return;
    reading.disabled = save.disabled = false;
    automatic = found;
    tokens = words;
    sharedHere = sharedReadingsIn(text, shared, tokens);
    const whole = entries.findLast(entry => isForLine(entry) && entry.start === 0 && entry.end === text.length);
    const merged = () => mergeManualReadings(text, automatic, entries, true, true, lineIndex(), occurrence());
    reading.value = whole
      ? whole.reading
      : readingPartsForFragment(text, 0, merged())
          .map(part => part.reading || part.text)
          .join('');
    unedited = reading.value;
    if (drafts.has(lineIndex())) reading.value = drafts.get(lineIndex());
    showPreview();
    showState();
  };
  // A button that is off or gone after its press lets go of the focus: back to the field, so the keys
  // (Escape, Tab) go on working from here.
  const keepFocus = () => {
    const at = document.activeElement;
    const lost = !at || at === document.body || at.disabled || at.hidden;
    if (lost && current()) reading.focus();
  };
  // done: said beside the title, so the pane keeps its height.
  const keepReadings = (id, before, next, title, artist) =>
    sendUserDataMutation({
      action: 'entry',
      key: MANUAL_READINGS_STORAGE_KEY,
      videoId: id,
      expectedEntries: before,
      entry: next.length ? {entries: next, title, artist, updatedAt: Date.now()} : null
    });
  // next: this song's; nextShared: those for every song (left out: as they are).
  const saveEntries = async (next, done, nextShared = shared) => {
    status.textContent = '';
    if (!current()) {
      status.textContent = '曲や歌詞が変わりました。編集画面を開き直してください。';
      return;
    }
    if (next.length > 2000 || nextShared.length > 2000) {
      status.textContent = '保存できる修正件数を超えました。';
      return;
    }
    setBusy(true);
    try {
      if (nextShared !== shared) {
        const words = nextShared.map(entry => entry.text).join('・');
        await keepReadings(YTMLSSettings.SHARED_READINGS_ID, shared, nextShared, 'すべての曲のふりがな', words);
        shared = nextShared;
      }
      if (next !== entries) {
        const {title, artist} = STATE.activeBaseInfo || STATE.activeSearchInfo || {};
        await keepReadings(videoId, loadedEntries, next, title || '', artist || '');
        loadedEntries = entries = next;
      }
      drafts.delete(lineIndex());
      if (!current()) return;
      await showLine();
      saved.textContent = done;
      refreshLyricsReadings(true);
      if (typeof showSavedPop === 'function') showSavedPop();
    } catch (error) {
      if (current()) status.textContent = error.message || '保存できませんでした。もう一度お試しください。';
    } finally {
      setBusy(false);
      requestAnimationFrame(keepFocus);
    }
  };

  // The words whose reading was changed go to every song; the line then needs no reading of its own.
  const saveForAllSongs = (text, others) => {
    const typed = reading.value.trim();
    const words = typed && wordsOfNewReading(text, typed, automatic, tokens);
    if (!words) {
      status.textContent = typed
        ? '漢字と英語の読みだけを直してください。ほかの文字も変えるときは「この曲だけ」で保存します。'
        : '読みを消すときは「この曲だけ」で保存してください。';
      return;
    }
    if (words.some(word => !word.text || word.text.length > 100)) {
      status.textContent = '言葉ごとに分けられませんでした。「この曲だけ」で保存してください。';
      return;
    }
    if (!words.length) {
      if (others.length < entries.length) saveEntries(others, '保存しました');
      else status.textContent = '変わった読みがありません。';
      return;
    }
    // One that was made here before and holds a new word (宇宙船, now 宇宙) would hide it.
    const same = (a, b) => a.text.toLowerCase().includes(b.text.toLowerCase());
    const kept = shared.filter(
      entry => !words.some(word => entry.text === word.text || (sharedHere.includes(entry) && same(entry, word)))
    );
    const names = words.map(word => `${word.text}（${word.reading}）`).join('、');
    const own = others.length < entries.length ? others : entries;
    saveEntries(own, `すべての曲に保存：${names}`, [...kept, ...words]);
  };

  reading.addEventListener('input', () => {
    if (reading.value === unedited) drafts.delete(lineIndex());
    else drafts.set(lineIndex(), reading.value);
    showPreview();
    showState();
  });
  // A reading is one line: Enter saves it (not the Enter that ends typing in Japanese).
  reading.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    form.requestSubmit();
  });
  reset.disabled = lineSelect.disabled = false;
  await showLine();
  status.textContent = '';
  const lineChanged = async () => {
    status.textContent = '';
    await showLine();
    requestAnimationFrame(keepFocus);
  };
  lineSelect.addEventListener('change', lineChanged);
  for (const [button, by] of [
    [back, -1],
    [on, 1]
  ]) {
    button.addEventListener('click', () => {
      const index = nextLine(by);
      if (index < 0) return;
      lineSelect.value = String(index);
      lineChanged();
    });
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (save.disabled) return;
    const text = lineText();
    if (!text) {
      status.textContent = '文字のある行を選んでください。';
      return;
    }
    const others = entries.filter(entry => !isForLine(entry));
    if (readingsForAllSongs) {
      saveForAllSongs(text, others);
      return;
    }
    const changed = [
      ...others,
      {
        text,
        occurrence: occurrence(),
        lineIndex: lineIndex(),
        start: 0,
        end: text.length,
        reading: reading.value.trim()
      }
    ];
    saveEntries(changed, '保存しました');
  });
  // This song's own first; a line that has none gives up the words it takes from every song.
  reset.addEventListener('click', () => {
    const others = entries.filter(entry => !isForLine(entry));
    if (others.length < entries.length) saveEntries(others, '元に戻しました');
    else {
      const left = shared.filter(entry => !sharedHere.includes(entry));
      saveEntries(entries, 'すべての曲で元に戻しました', left);
    }
  });
  reading.focus();
}
