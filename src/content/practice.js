// Per-track display and fullscreen controls. Original timed rows remain authoritative.
const PRACTICE_NEAR_PX = 120; // how close the pointer must come to show the fullscreen corner buttons
const PRACTICE_KEY = 'ytmlsTrackDisplayV280';
// showTranslation: 和訳 for every song (the settings page); each song can still turn it on or off.
// fontSizePerSong: 文字サイズを曲ごとに覚える (the settings page): 小・中・大 then save for the song only.
const PRACTICE_GLOBAL_DEFAULTS = YTMLSSettings.defaults(
  'fontSize',
  'readingJapanese',
  'readingEnglish',
  'showTranslation',
  'fontSizePerSong'
);
let practiceData = {};
let practiceGlobal = {...PRACTICE_GLOBAL_DEFAULTS};
let practiceLocalReady = false;
let practiceSyncReady = false;
const practiceLoadErrors = {};
const practiceSettingsLoads = {};
let practiceTrack = '';
let practiceExtrasGeneration = 0;
let practiceFullscreen = null;
let practiceFullSignature = '';
let practiceFullIndex = -1;
const practiceRomajiCache = new Map();
function practiceVideoId() {
  return String(getAuthoritativeVideoId() || '');
}
function practiceEntry(id = practiceVideoId()) {
  return practiceData[id] || {};
}
// Settings chosen but not saved yet (shown at once; the save follows).
const practicePendingSettings = {};
// A value is pending until the save of its *last* press is done. Going by the value alone, 小 → 大 → 小
// pressed quickly dropped the last 小 when the first 小 was saved, and 大 showed for a moment.
const practicePressNumbers = {};
function holdPracticeSetting(id, key, value) {
  const name = `${id} ${key}`;
  const press = (practicePressNumbers[name] = (practicePressNumbers[name] || 0) + 1);
  practicePendingSettings[id] = {...(practicePendingSettings[id] || {}), [key]: value};
  // Call once saved: true when nothing was pressed since (the saved settings show it from here).
  return () => {
    if (practicePressNumbers[name] !== press) return false;
    delete practicePressNumbers[name];
    delete practicePendingSettings[id][key];
    if (!Object.keys(practicePendingSettings[id]).length) delete practicePendingSettings[id];
    return true;
  };
}
function practicePrefs() {
  const id = practiceVideoId();
  const prefs = {...practiceGlobal, ...(practiceEntry(id).settings || {}), ...(practicePendingSettings[id] || {})};
  // The text size is one for every song (小・中・大 in the menu and the settings page set it), unless
  // 文字サイズを曲ごとに覚える is on: then a song's own size (saved by 小・中・大) wins.
  if (!practiceGlobal.fontSizePerSong) prefs.fontSize = practiceGlobal.fontSize;
  // Global OFF suppresses readings without discarding the per-track preference.
  for (const key of ['readingJapanese', 'readingEnglish']) {
    prefs[key] = practiceGlobal[key] !== false && prefs[key] !== false;
  }
  return prefs;
}
function practiceCurrent(id, lines = STATE.lines) {
  return Boolean(
    id && id === practiceVideoId() && id === STATE.displayedVideoId && lines === STATE.lines && STATE.enabled
  );
}
// Only the fields this version uses, in the shape the storage check accepts. Entries saved by older
// versions can hold other fields; writing them back made the whole save fail for that song.
const PRACTICE_SETTING_TYPES = {
  fontSize: 'number',
  readingJapanese: 'boolean',
  readingEnglish: 'boolean',
  showTranslation: 'boolean',
  showRomaji: 'boolean'
};
function cleanPracticeEntry(entry) {
  const settings = {};
  for (const [key, value] of Object.entries((entry && typeof entry.settings === 'object' && entry.settings) || {})) {
    const type = PRACTICE_SETTING_TYPES[key];
    if (type === 'number' && Number.isFinite(value) && value >= 10 && value <= 100) settings[key] = value;
    else if (type === 'boolean' && typeof value === 'boolean') settings[key] = value;
  }
  return {
    title: String((entry && entry.title) || STATE.lastDisplayedTitle || ''),
    artist: String((entry && entry.artist) || STATE.lastDisplayedArtist || ''),
    settings,
    updatedAt: Date.now()
  };
}
async function savePracticeEntry(id, entry) {
  if (!id) throw Error('曲を読み込んでください');
  const data = await sendUserDataMutation({
    action: 'entry',
    key: PRACTICE_KEY,
    videoId: id,
    entry: cleanPracticeEntry(entry)
  });
  practiceData = data[PRACTICE_KEY] || practiceData;
  if (id === practiceVideoId()) {
    applyPracticePrefs();
    void refreshPracticeExtras();
  }
}
function applyPracticePrefs() {
  if (!practiceLocalReady || !practiceSyncReady) return;
  const id = practiceVideoId();
  if (!id) return;
  if (id !== practiceTrack) {
    practiceTrack = id;
    practiceFullSignature = '';
  }
  const prefs = practicePrefs();
  let changed = false;
  let readingsChanged = false;
  for (const k of ['fontSize', 'readingJapanese', 'readingEnglish']) {
    if (STATE[k] !== prefs[k]) {
      changed = true;
      if (k !== 'fontSize') readingsChanged = true;
      STATE[k] = prefs[k];
    }
  }
  if (changed) {
    applySettings();
    if (readingsChanged) void refreshLyricsReadings(true);
  }
}
function reportPracticeLoadError() {
  if (typeof lyricsToolsEl === 'undefined' || !lyricsToolsEl) return;
  const message = Object.values(practiceLoadErrors).join(' ');
  let notice = lyricsToolsEl.querySelector('#ytmls-practice-load-status');
  if (!notice && !message) return;
  if (!notice) {
    notice = document.createElement('span');
    notice.id = 'ytmls-practice-load-status';
    notice.setAttribute('role', 'status');
    lyricsToolsEl.append(notice);
  }
  if (notice.textContent !== message) notice.textContent = message;
  notice.hidden = !message;
}
function loadPracticeSettings(area) {
  if (practiceSettingsLoads[area]) return practiceSettingsLoads[area];
  const operation = new Promise(resolve => {
    const attempt = number => {
      const complete = (data, failure) => {
        if (failure) {
          practiceLoadErrors[area] =
            number < 3
              ? '曲別設定を読み込めませんでした。自動で再試行しています。'
              : '曲別設定を読み込めませんでした。ページを再読み込みしてください。';
          reportPracticeLoadError();
          if (number < 3) setTimeout(() => attempt(number + 1), [500, 1500, 3000][number]);
          else resolve(false);
          return;
        }
        delete practiceLoadErrors[area];
        if (area === 'local') {
          practiceData = data[PRACTICE_KEY] || {};
          practiceLocalReady = true;
        } else {
          practiceGlobal = {
            fontSize: Number(data.fontSize) || 32,
            readingJapanese: data.readingJapanese !== false,
            readingEnglish: data.readingEnglish !== false,
            showTranslation: data.showTranslation === true,
            fontSizePerSong: data.fontSizePerSong === true
          };
          practiceSyncReady = true;
        }
        reportPracticeLoadError();
        applyPracticePrefs();
        void refreshPracticeExtras();
        resolve(true);
      };
      try {
        chrome.storage[area].get(area === 'local' ? {[PRACTICE_KEY]: {}} : practiceGlobal, data => {
          const failure = chrome.runtime.lastError;
          complete(data || {}, failure);
        });
      } catch (error) {
        complete({}, error);
      }
    };
    attempt(0);
  });
  practiceSettingsLoads[area] = operation;
  void operation.then(() => {
    delete practiceSettingsLoads[area];
  });
  return operation;
}
function initPracticeStorage() {
  void loadPracticeSettings('local');
  void loadPracticeSettings('sync');
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[PRACTICE_KEY]) {
      practiceData = changes[PRACTICE_KEY].newValue || {};
      applyPracticePrefs();
      void refreshPracticeExtras();
    }
    if (area === 'sync') {
      for (const k of Object.keys(practiceGlobal)) {
        if (changes[k]) practiceGlobal[k] = changes[k].newValue ?? PRACTICE_GLOBAL_DEFAULTS[k];
      }
      applyPracticePrefs();
      if (changes.showTranslation) void refreshPracticeExtras();
      if (changes.fontSizePerSong && typeof ensurePracticeControls === 'function') ensurePracticeControls();
    }
  });
}
function practiceButton(body, label, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ytmls-tool-button';
  b.textContent = label;
  body.append(b);
  b.addEventListener('click', fn);
  return b;
}
let practiceSettingsSaveQueue = Promise.resolve();
function queuePracticeSettingsSave(operation) {
  const result = practiceSettingsSaveQueue.then(operation);
  practiceSettingsSaveQueue = result.catch(() => {});
  return result;
}
function handlePracticeLineKey(event, id, lines, row) {
  if (
    !['Enter', ' '].includes(event.key) ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.isComposing
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat || !practiceCurrent(id, lines)) return;
  if (event.key === 'Enter') row.click();
  else requestPlayerToggle(id);
}
function handlePracticeFullscreenSpace(event) {
  const box = practiceFullscreen;
  if (!box || event.key !== ' ') return;
  if (event.type === 'keyup') {
    if (!box.spaceHandled) return;
    box.spaceHandled = false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
  const target = event.target;
  if (
    target?.isContentEditable ||
    target?.closest?.(
      'input,textarea,select,[role="textbox"],.ytmls-full-close,.ytmls-full-size button,#ytmls-settings-overlay'
    )
  ) {
    return;
  }
  // Reached with the keyboard: Space presses the "…" menu's rows, the next-song card and 曲／動画／歌詞. After a click
  // on them it still plays and pauses.
  if (
    target?.matches?.(':focus-visible') &&
    target.closest('#ytmls-more, .ytmls-outro-next, .ytmls-full-video, .ytmls-full-queue, .ytmls-full-queue-edge')
  )
    return;
  box.spaceHandled = true;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.repeat || !STATE.enabled) return;
  const id = practiceVideoId();
  if (id) requestPlayerToggle(id);
}
function practiceSeek(index) {
  if (!practiceCurrent(STATE.displayedVideoId) || !listEl?.children[index]) return;
  listEl.children[index].click();
}
// The lines under each lyric: ローマ字 and 和訳. Each step stops as soon as the song, the lyrics or the list is
// another one (stillWanted), or a newer refresh has begun.
async function refreshPracticeExtras() {
  const token = ++practiceExtrasGeneration;
  const id = practiceVideoId();
  const lines = STATE.lines;
  const list = listEl;
  if (!list || !practiceCurrent(id, lines) || !practiceLocalReady || !practiceSyncReady) return;
  const stillWanted = () => token === practiceExtrasGeneration && practiceCurrent(id, lines) && list === listEl;
  const prefs = practicePrefs();
  // What stays is left as it is: taken out and put in again, the lines jumped each time.
  const off = [prefs.showRomaji ? '' : '.ytmls-romaji', prefs.showTranslation ? '' : '.ytmls-translation'];
  const gone = off.filter(Boolean).join();
  if (gone && list.querySelector?.(gone)) {
    if (!(await fadeLineParts(gone, stillWanted))) return;
    easeLyricsChange(list, () => list.querySelectorAll(gone).forEach(old => old.remove()));
  }
  if (prefs.showRomaji && !(await addRomajiLines(list, lines, stillWanted))) return;
  if (prefs.showTranslation && typeof prepareLyricsTranslation === 'function') {
    if (!(await addTranslationLines(list, lines, id, stillWanted))) return;
  }
  practiceFullSignature = '';
  scheduleTrackingRealignment();
}

// Together, a few times a second at most: every line's coming moves the ones below it.
function extraLinesFor(list, kind, lang = '') {
  let waiting = [];
  let putAt = performance.now();
  const put = () => {
    const lines = waiting.splice(0);
    putAt = performance.now();
    if (lines.length) easeLyricsChange(list, () => lines.forEach(([row, text]) => addExtraLine(row, kind, text, lang)));
  };
  const add = (row, text) => {
    if (row.querySelector(`.ytmls-${kind}`)?.textContent !== text) waiting.push([row, text]);
    if (performance.now() - putAt > 300) put();
  };
  return {add, put};
}
function addExtraLine(row, kind, text, lang = '') {
  row.querySelector(`.ytmls-${kind}`)?.remove();
  const el = document.createElement('span');
  el.className = `ytmls-extra ytmls-${kind}`;
  if (lang) el.lang = lang;
  el.textContent = text;
  // ローマ字 above 和訳.
  row.insertBefore(el, kind === 'romaji' ? row.querySelector('.ytmls-translation') : null);
}

async function romajiFor(text, tokenizer) {
  const known = practiceRomajiCache.get(text);
  if (known !== undefined) return known;
  const romaji = readingTokensToRomaji(await tokenizer.tokenize(text));
  practiceRomajiCache.set(text, romaji);
  if (practiceRomajiCache.size > 300) practiceRomajiCache.delete(practiceRomajiCache.keys().next().value);
  return romaji;
}

// false: no longer wanted (the same for addTranslationLines).
async function addRomajiLines(list, lines, stillWanted) {
  let tokenizer;
  try {
    tokenizer = await getJapaneseReadingTokenizer();
  } catch (_) {
    if (stillWanted()) {
      showLyricsReadingStatus('ローマ字辞書を読み込めませんでした。ページを再読み込みしてください。', {
        hideAfter: 8000
      });
    }
  }
  if (!stillWanted()) return false;
  if (!tokenizer) return true;
  const extras = extraLinesFor(list, 'romaji');
  for (let i = 0; i < lines.length; i++) {
    const row = list.children[i];
    const text = lines[i].text || '';
    if (!row || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) continue;
    try {
      const romaji = await romajiFor(text, tokenizer);
      if (!stillWanted()) return false;
      if (romaji) extras.add(row, romaji);
    } catch (_) {
      showLyricsReadingStatus('一部のローマ字を生成できませんでした', {hideAfter: 8000});
      if (!stillWanted()) return false;
    }
  }
  extras.put();
  return true;
}

async function addTranslationLines(list, lines, id, stillWanted) {
  const prep = await prepareLyricsTranslation(lines);
  if (!stillWanted()) return false;
  // On for every song (not this one by its own switch): a Japanese song, or one the browser cannot
  // translate, says nothing (that would show on every such song).
  const own =
    practiceEntry(id).settings?.showTranslation === true || practicePendingSettings[id]?.showTranslation === true;
  if (prep.error) {
    if (own) showTranslationNotice(prep.error);
    return true;
  }
  const extras = extraLinesFor(list, 'translation', 'ja');
  for (let i = 0; i < lines.length; i++) {
    const row = list.children[i];
    const text = lines[i]?.text || '';
    if (!row || !lyricsLineNeedsTranslation(text)) continue;
    let translated;
    try {
      translated = await translateLyricsLine(prep.source, text);
    } catch (_) {
      extras.put();
      sayTranslationFailed(prep, own);
      return true;
    }
    if (!stillWanted()) return false;
    if (translated && translated !== text) extras.add(row, translated);
  }
  extras.put();
  return true;
}

// Usually the language is not downloaded yet: that needs a click (the browser asks for one).
// On for every song: said once per language (the lyrics are refreshed several times per song).
function sayTranslationFailed(prep, own) {
  if (!own && translationAskedFor.has(prep.source)) return;
  translationAskedFor.add(prep.source);
  showTranslationNotice(
    prep.availability === 'available' ? '和訳の一部を作れませんでした' : '「…」メニューの「和訳」を入れ直してください'
  );
}
// A translation notice above the lyrics goes away by itself after a few seconds (unless it is a
// progress line that the next one replaces). It is not cleared if something else was said since.
let translationNoticeTimer = 0;
const translationAskedFor = new Set(); // languages already told about (on for every song)
function showTranslationNotice(text, keep = false) {
  // With the "…" menu open the line under its tiles says it, so no second copy under the buttons.
  const menuOpen = Boolean(lyricsToolsEl?.querySelector('#ytmls-more')?.open);
  showLyricsReadingStatus(menuOpen ? '' : text);
  showTranslationMenuNote(text);
  clearTimeout(translationNoticeTimer);
  if (keep) return;
  translationNoticeTimer = setTimeout(() => {
    const status = lyricsToolsEl?.querySelector('#ytmls-reading-status');
    if (status && status.textContent === text) showLyricsReadingStatus('');
    const note = lyricsToolsEl?.querySelector('#ytmls-translation-note');
    if (note && note.textContent === text) showTranslationMenuNote('');
  }, 5000);
}
// The same note as a line under the menu's tiles (和訳 is the last of them), for when the "…" menu is open and covers the one
// under the buttons.
function showTranslationMenuNote(text) {
  const tile = lyricsToolsEl?.querySelector('#ytmls-practice-controls > button[data-setting="showTranslation"]');
  if (!tile) return;
  let note = lyricsToolsEl.querySelector('#ytmls-translation-note');
  if (!note) {
    if (!text) return;
    note = document.createElement('span');
    note.id = 'ytmls-translation-note';
    note.className = 'ytmls-menu-sub';
    note.setAttribute('role', 'status');
    tile.after(note);
  }
  note.textContent = text;
  note.hidden = !text;
}
// From a click (the browser lets a page download a translation language only then): checks the
// lyrics' language and gets its translator ready, then shows the translations.
async function startLyricsTranslationFromClick(lines) {
  if (typeof prepareLyricsTranslation !== 'function') return;
  const prep = await prepareLyricsTranslation(lines);
  if (prep.error) {
    showTranslationNotice(prep.error);
    return;
  }
  const downloading = prep.availability !== 'available';
  if (downloading) {
    showTranslationNotice('和訳を準備中…（初回は少し時間がかかります）', true);
    lyricsTranslationProgress = loaded =>
      showTranslationNotice(`和訳をダウンロード中… ${Math.round(loaded * 100)}%`, true);
  }
  try {
    await lyricsTranslator(prep.source);
  } catch (_) {
    showTranslationNotice('和訳の準備ができませんでした。もう一度お試しください');
    return;
  } finally {
    lyricsTranslationProgress = null;
  }
  if (downloading) showTranslationNotice('和訳の準備ができました');
  void refreshPracticeExtras();
}
