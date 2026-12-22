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

function getEnglishReadings(texts = []) {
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
  if (!words.length) return Promise.resolve({});
  return chrome.runtime.sendMessage({type: 'YTMLS_ENGLISH_READINGS', words}).then(response => {
    if (!response?.ok || !response.dictionary) throw new Error(response?.error || '英語辞書を読み込めません');
    return response.dictionary;
  });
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
  status.title = message;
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

async function refreshLyricsReadings() {
  const generation = ++lyricsReadingGeneration;
  if (!listEl) return;
  const list = listEl;
  const lines = STATE.lines;
  const rows = Array.from(list.children);
  const ja = STATE.readingJapanese === true;
  const en = STATE.readingEnglish === true;
  list.dataset.readings = ja || en ? 'on' : 'off';
  // Restore the original text for toggles, keeping timed span elements and their classes.
  for (let index = 0; index < lines.length; index++) {
    const row = rows[index];
    const line = lines[index];
    if (!row) continue;
    if (line.words?.length) {
      const spans = row.querySelectorAll('.ytmls-word');
      spans.forEach((span, wordIndex) => {
        span.textContent = line.words[wordIndex]?.text || '';
        delete span.dataset.readingParts;
      });
    } else if (typeof lyricLineTextBox === 'function' && typeof row.replaceChildren === 'function') {
      row.replaceChildren(lyricLineTextBox(line.text));
    } else {
      row.textContent = line.text || '♪';
    }
  }
  ensureReadingEditButton();
  showLyricsReadingStatus('');
  if ((!ja && !en) || !lines.length) {
    scheduleTrackingRealignment();
    if (typeof refreshPracticeExtras === 'function') void refreshPracticeExtras();
    return;
  }
  const texts = lines.map(line => editableLineText(line) || '♪');
  const needsJapanese = ja && texts.some(text => /[\p{Script=Han}々〆ヶ]/u.test(text));
  const needsEnglish = en && texts.some(text => /[A-Za-z]/.test(text));

  showLyricsReadingStatus('読み仮名を準備中…', {delay: 800});
  const videoId = typeof getAuthoritativeVideoId === 'function' ? String(getAuthoritativeVideoId() || '') : '';
  const [japanese, english, manual] = await Promise.allSettled([
    needsJapanese ? getJapaneseReadingTokenizer() : Promise.resolve(null),
    needsEnglish ? getEnglishReadings(texts) : Promise.resolve(null),
    loadManualReadings(videoId)
  ]);
  const current = () =>
    generation === lyricsReadingGeneration &&
    listEl === list &&
    STATE.lines === lines &&
    !STATE.contextInvalidated &&
    (!videoId || String(getAuthoritativeVideoId() || '') === videoId);
  if (!current()) return;
  const tokenizer = japanese.status === 'fulfilled' ? japanese.value : null;
  const dictionary = english.status === 'fulfilled' ? english.value : null;
  let skipped = false;
  for (let index = 0; index < lines.length; index++) {
    if (!current()) return;
    const line = lines[index];
    const row = rows[index];
    const text = texts[index];
    if (!row || row.parentElement !== list) continue;
    if (text.length > 4000) {
      skipped = true;
      continue;
    }
    const key = `${Boolean(tokenizer)}:${Boolean(dictionary)}:${text}`;
    let ranges = lyricsReadingCache.get(key);
    if (!ranges) {
      try {
        ranges = [
          ...(tokenizer && /[\p{Script=Han}々〆ヶ]/u.test(text)
            ? japaneseReadingRanges(text, await tokenizer.tokenize(text))
            : []),
          ...(dictionary ? englishReadingRanges(text, dictionary) : [])
        ].sort((a, b) => a.start - b.start);
        // A Japanese token may contain Latin letters: prefer its contextual reading.
        ranges = ranges.filter((range, i, all) => !all.slice(0, i).some(previous => previous.end > range.start));
        lyricsReadingCache.set(key, ranges);
        if (lyricsReadingCache.size > 250) lyricsReadingCache.delete(lyricsReadingCache.keys().next().value);
      } catch (_) {
        skipped = true;
        ranges = [];
      }
    }
    const automatic = ranges;
    const occurrence = texts.slice(0, index).filter(t => t === text).length;
    const savedReadings =
      manual.status === 'fulfilled'
        ? manual.value.map(e =>
            e && e.occurrence === undefined && e.text === text && texts.filter(t => t === text).length === 1
              ? {...e, occurrence: 0}
              : e
          )
        : [];
    if (!current()) return;
    ranges = layoutManualLineReadings(
      text,
      mergeManualReadings(text, ranges, savedReadings, ja, en, index, occurrence),
      ja,
      en,
      automatic
    );
    if (line.words?.length) {
      let offset = 0;
      const spans = row.querySelectorAll('.ytmls-word');
      line.words.forEach((word, wi) => {
        const wordText = String(word.text || '');
        if (spans[wi]) putReadingParts(spans[wi], wordText, offset, ranges);
        offset += wordText.length;
      });
    } else {
      putReadingParts(row.querySelector?.(':scope > .ytmls-line-text') || row, text, 0, ranges);
    }
    if (index % 8 === 7) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!current()) return;
  if (typeof refreshPracticeExtras === 'function') void refreshPracticeExtras();
  const failed = japanese.status === 'rejected' || english.status === 'rejected' || manual.status === 'rejected';
  showLyricsReadingStatus(
    failed
      ? '辞書または保存済みの読み仮名を読み込めませんでした。ページを再読み込みしてください。'
      : skipped
        ? '長い行など、一部の読み仮名を省略しました。'
        : '',
    {hideAfter: 8000}
  );
  scheduleTrackingRealignment();
}

function loadManualReadings(videoId) {
  if (!videoId) return Promise.resolve([]);
  return sendUserDataMutation({action: 'readReadings', videoId}).then(data => data.entries || []);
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
  button.textContent = 'ふりがなを編集…';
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
  lyricsToolsEl.querySelector('#ytmls-lyrics-menu')?.append(button);
}

async function openManualReadingEditor() {
  if (!canEditLyricsReadings()) return;
  const videoId = String(getAuthoritativeVideoId() || '');
  if (!videoId || !STATE.lines.length || !lyricsToolsPaneEl) return;
  closeLyricsToolsPane();
  const pane = lyricsToolsPaneEl;
  const lines = STATE.lines;
  lyricsToolsPaneMode = 'readings';
  pane.hidden = false;
  const editor = document.createElement('div');
  editor.className = 'ytmls-reading-editor';
  const heading = document.createElement('div');
  heading.className = 'ytmls-tools-heading';
  heading.textContent = 'ふりがなを編集';
  const note = document.createElement('p');
  note.textContent = '行を選んで、読みを書き直します。空にして保存すると、その行のふりがなを消せます。';
  const form = document.createElement('form');
  form.id = 'ytmls-reading-form';
  const select = document.createElement('select');
  select.id = 'ytmls-reading-line';
  const lineLabel = document.createElement('label');
  lineLabel.htmlFor = select.id;
  lineLabel.textContent = '編集する行';
  lines.forEach((line, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `${index + 1}. ${editableLineText(line)}`;
    select.appendChild(option);
  });
  const reading = document.createElement('textarea');
  reading.id = 'ytmls-reading-text';
  reading.rows = 2;
  reading.placeholder = 'この行の読みを入力';
  reading.maxLength = 1000;
  const label = document.createElement('label');
  label.htmlFor = reading.id;
  label.textContent = 'この行のふりがな';
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = '保存';
  save.className = 'ytmls-tool-button ytmls-reading-primary';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = '自動の読みに戻す';
  const preview = document.createElement('div');
  preview.className = 'ytmls-reading-preview';
  preview.setAttribute('aria-label', '保存後のふりがなプレビュー');
  const previewLabel = document.createElement('div');
  previewLabel.className = 'ytmls-reading-field-label';
  previewLabel.textContent = 'プレビュー';
  const saved = document.createElement('div');
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.textContent = '読み込み中…';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '閉じる';
  close.dataset.paneClose = 'true';
  close.addEventListener('click', closeLyricsToolsPane);
  reset.className = close.className = 'ytmls-tool-button';
  const actions = document.createElement('div');
  actions.className = 'ytmls-reading-actions';
  save.classList.add('ytmls-actions-end');
  actions.append(reset, close, save);
  const lineField = document.createElement('div');
  lineField.className = 'ytmls-reading-field';
  lineField.append(lineLabel, select);
  const inputField = document.createElement('div');
  inputField.className = 'ytmls-reading-field';
  inputField.append(label, reading);
  const previewField = document.createElement('div');
  previewField.className = 'ytmls-reading-field';
  previewField.append(previewLabel, preview);
  const readingFields = document.createElement('div');
  readingFields.className = 'ytmls-reading-fields';
  readingFields.append(inputField, previewField);
  const messages = document.createElement('div');
  messages.className = 'ytmls-reading-messages';
  messages.append(saved, status);
  form.append(lineField, readingFields, messages, actions);
  editor.append(heading, note, form);
  pane.append(editor);
  form.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeLyricsToolsPane();
    }
  });
  const current = () =>
    form.isConnected && STATE.lines === lines && String(getAuthoritativeVideoId() || '') === videoId;
  let loadedEntries;
  let entries;
  let tokenizer = null;
  let dictionary = null;
  save.disabled = reset.disabled = select.disabled = reading.disabled = true;
  try {
    const results = await Promise.allSettled([
      loadManualReadings(videoId),
      getJapaneseReadingTokenizer(),
      getEnglishReadings(lines.map(line => editableLineText(line)))
    ]);
    if (results[0].status === 'rejected') throw results[0].reason;
    loadedEntries = results[0].value;
    entries = loadedEntries;
    tokenizer = results[1].status === 'fulfilled' ? results[1].value : null;
    dictionary = results[2].status === 'fulfilled' ? results[2].value : null;
  } catch (_) {
    if (current()) status.textContent = '読み込みに失敗しました。閉じてから再度お試しください。';
    return;
  }
  if (!current()) return;
  // Preserve legacy corrections on other identical lines when editing only one row.
  entries = entries.flatMap(e =>
    !e
      ? []
      : e.lineIndex !== undefined || !lines.some(line => editableLineText(line) === e.text)
        ? [e]
        : lines.flatMap((line, lineIndex) => (editableLineText(line) === e.text ? [{...e, lineIndex}] : []))
  );
  entries = entries.map(e =>
    e.occurrence !== undefined ||
    !Number.isInteger(e.lineIndex) ||
    editableLineText(lines[e.lineIndex] || {}) !== e.text
      ? e
      : {...e, occurrence: lines.slice(0, e.lineIndex).filter(line => editableLineText(line) === e.text).length}
  );
  const textForLine = () => editableLineText(lines[Number(select.value)]);
  const occurrenceForLine = () =>
    lines.slice(0, Number(select.value)).filter(line => editableLineText(line) === textForLine()).length;
  const belongs = e =>
    e &&
    e.text === textForLine() &&
    (e.occurrence !== undefined
      ? e.occurrence === occurrenceForLine()
      : e.lineIndex === undefined || e.lineIndex === Number(select.value));
  let previewAutomatic = [];
  const showPreview = () => {
    const text = textForLine();
    const manual =
      STATE.readingJapanese || STATE.readingEnglish
        ? [{lineIndex: Number(select.value), start: 0, end: text.length, reading: reading.value.trim()}]
        : [];
    const ranges = layoutManualLineReadings(
      text,
      manual,
      STATE.readingJapanese !== false,
      STATE.readingEnglish !== false,
      previewAutomatic
    );
    putReadingParts(preview, text, 0, ranges);
  };
  reading.addEventListener('input', showPreview);
  let previewGeneration = 0;
  const update = async () => {
    const generation = ++previewGeneration;
    reading.disabled = save.disabled = true;
    const text = textForLine();
    let automatic = [];
    try {
      automatic = [
        ...(tokenizer ? japaneseReadingRanges(text, await tokenizer.tokenize(text)) : []),
        ...(dictionary ? englishReadingRanges(text, dictionary) : [])
      ].sort((a, b) => a.start - b.start);
      automatic = automatic.filter((r, i, all) => !all.slice(0, i).some(p => p.end > r.start));
    } catch (_) {}
    if (generation !== previewGeneration || !current()) return;
    reading.disabled = save.disabled = false;
    const ranges = mergeManualReadings(text, automatic, entries, true, true, Number(select.value), occurrenceForLine());
    const full = entries.findLast(e => belongs(e) && e.start === 0 && e.end === text.length);
    reading.value = full
      ? full.reading
      : readingPartsForFragment(text, 0, ranges)
          .map(p => p.reading || p.text)
          .join('');
    previewAutomatic = automatic;
    showPreview();
    saved.textContent = entries.some(belongs) ? '手動の読みを保存済み' : '自動の読みを表示中。自由に書き直せます。';
  };
  if (STATE.currentIndex >= 0 && STATE.currentIndex < lines.length) select.value = String(STATE.currentIndex);
  reset.disabled = select.disabled = false;
  await update();
  status.textContent = '';
  select.addEventListener('change', () => {
    update();
    status.textContent = '';
  });
  async function persist(next) {
    if (!current()) {
      status.textContent = '曲や歌詞が変わりました。編集画面を開き直してください。';
      return;
    }
    if (next.length > 2000) {
      status.textContent = '保存できる修正件数を超えました。';
      return;
    }
    save.disabled = reset.disabled = select.disabled = reading.disabled = true;
    try {
      const info = STATE.activeBaseInfo || STATE.activeSearchInfo || {};
      await sendUserDataMutation({
        action: 'entry',
        key: 'ytmlsManualReadingsV256',
        videoId,
        expectedEntries: loadedEntries,
        entry: next.length
          ? {entries: next, title: info.title || '', artist: info.artist || '', updatedAt: Date.now()}
          : null
      });
      loadedEntries = entries = next;
      if (current()) {
        await update();
        status.textContent = '保存しました。表示設定がONの読み仮名に反映します。';
        refreshLyricsReadings();
        if (typeof showSavedPop === 'function') showSavedPop();
      }
    } catch (error) {
      if (current()) status.textContent = error.message || '保存できませんでした。もう一度お試しください。';
    } finally {
      save.disabled = reset.disabled = select.disabled = reading.disabled = false;
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (save.disabled) return;
    const text = textForLine();
    if (!text) {
      status.textContent = '文字のある行を選んでください。';
      return;
    }
    const next = entries.filter(e => !belongs(e));
    next.push({
      text,
      occurrence: occurrenceForLine(),
      lineIndex: Number(select.value),
      start: 0,
      end: text.length,
      reading: reading.value.trim()
    });
    persist(next);
  });
  reset.addEventListener('click', () => persist(entries.filter(e => !belongs(e))));
  reading.focus();
}
