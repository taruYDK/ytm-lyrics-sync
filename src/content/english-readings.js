// ---------- Your own English readings (その他 → 歌詞の検索・編集 → 英語の読みを登録) ----------
// A word → katakana list that takes the place of the dictionary's reading in every song
// (readings.js getEnglishReadings). Kept in chrome.storage.sync (follows the browser's sign-in to
// other computers, and is part of the backup) as {word: reading}.
const ENGLISH_READINGS_KEY = 'englishReadingOverrides';
const ENGLISH_READINGS_MAX = 200;
let englishReadingOverrides = {};
let englishReadingOverridesRevision = 0;
let englishReadingOverridesLoaded = false;

function englishReadingWordKey(word) {
 return String(word || '').trim().toLowerCase().replaceAll('’', "'");
}
function validEnglishReadingWord(word) {
 return /^[a-z]+(?:'[a-z]+)*$/.test(word) && word.length <= 40 && !['__proto__', 'constructor', 'prototype'].includes(word);
}
// Katakana (hiragana is turned into katakana); '' when it is not a reading.
function cleanEnglishReading(reading) {
 const value = String(reading || '').normalize('NFKC').trim()
  .replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60))
  .replace(/\s+/g, '');
 return value && value.length <= 40 && /^[ァ-ヺー・ヽヾ]+$/.test(value) ? value : '';
}
function setEnglishReadingOverrides(value) {
 const next = {};
 if (value && typeof value === 'object') {
  for (const [word, reading] of Object.entries(value)) {
   const key = englishReadingWordKey(word), clean = cleanEnglishReading(reading);
   if (validEnglishReadingWord(key) && clean) next[key] = clean;
  }
 }
 englishReadingOverrides = next;
 englishReadingOverridesRevision++;
}
function loadEnglishReadingOverrides() {
 if (englishReadingOverridesLoaded) return Promise.resolve(englishReadingOverrides);
 return new Promise(resolve => {
  try {
   chrome.storage.sync.get({[ENGLISH_READINGS_KEY]: {}}, data => {
    // (A change that arrived first, from another tab, is newer: kept.)
    if (!chrome.runtime.lastError && !englishReadingOverridesLoaded) { setEnglishReadingOverrides(data?.[ENGLISH_READINGS_KEY]); englishReadingOverridesLoaded = true; }
    resolve(englishReadingOverrides);
   });
  } catch (_) { resolve(englishReadingOverrides); }
 });
}
function initEnglishReadingOverrides() {
 void loadEnglishReadingOverrides();
 try {
  chrome.storage.onChanged.addListener((changes, area) => {
   if (area !== 'sync' || !changes[ENGLISH_READINGS_KEY]) return;
   setEnglishReadingOverrides(changes[ENGLISH_READINGS_KEY].newValue);
   englishReadingOverridesLoaded = true;
   if (typeof refreshLyricsReadings === 'function') void refreshLyricsReadings();
  });
 } catch (_) {}
}
function saveEnglishReadingOverrides(next) {
 return new Promise((resolve, reject) => {
  try {
   chrome.storage.sync.set({[ENGLISH_READINGS_KEY]: next}, () => {
    const error = chrome.runtime.lastError;
    if (error) reject(new Error(/QUOTA/i.test(error.message || '') ? '登録できる量を超えました。使わない読みを削除してください。' : '保存できませんでした。もう一度お試しください。'));
    else { setEnglishReadingOverrides(next); resolve(); }
   });
  } catch (error) { reject(error); }
 });
}

async function openEnglishReadingsPane() {
 if (!lyricsToolsPaneEl) return;
 closeLyricsToolsPane();
 lyricsToolsPaneMode = 'english-readings';
 const pane = lyricsToolsPaneEl; pane.hidden = false;
 const heading = document.createElement('div'); heading.className = 'ytmls-tools-heading'; heading.textContent = '英語の読みを登録';
 const note = document.createElement('p'); note.className = 'ytmls-english-note';
 note.textContent = '単語ごとにカタカナの読みを登録すると、すべての曲で辞書の読みの代わりに使います。空にすると辞書の読みに戻ります。';
 const status = document.createElement('p'); status.className = 'ytmls-english-status'; status.setAttribute('role', 'status'); status.textContent = '読み込み中…';
 const list = document.createElement('div'); list.className = 'ytmls-english-list';
 const addRow = document.createElement('div'); addRow.className = 'ytmls-english-add';
 const newWord = document.createElement('input'); newWord.type = 'text'; newWord.placeholder = '英単語'; newWord.setAttribute('aria-label', '登録する英単語'); newWord.maxLength = 40;
 const newReading = document.createElement('input'); newReading.type = 'text'; newReading.placeholder = 'カタカナの読み'; newReading.setAttribute('aria-label', '登録する読み'); newReading.maxLength = 40;
 const add = practiceButton(addRow, '追加', () => {}); addRow.prepend(newWord, newReading);
 const actions = document.createElement('div'); actions.className = 'ytmls-reading-actions';
 const save = practiceButton(actions, '保存', () => {}); save.classList.add('ytmls-reading-primary');
 const close = practiceButton(actions, '閉じる', closeLyricsToolsPane); close.classList.add('ytmls-tools-close');
 pane.append(heading, note, status, list, addRow, actions);

 await loadEnglishReadingOverrides();
 if (lyricsToolsPaneMode !== 'english-readings' || !pane.contains(list)) return;
 // The words of this song first (with the dictionary's reading as the hint), then the others saved.
 const songWords = [...new Set(STATE.lines.flatMap(line => Array.from(String(editableLineText(line) || '').matchAll(/[A-Za-z]+(?:['’][A-Za-z]+)*/g), m => englishReadingWordKey(m[0]))))]
  .filter(validEnglishReadingWord).slice(0, 120);
 let automatic = {};
 if (songWords.length) { try { automatic = await getEnglishReadings([songWords.join(' ')], {raw: true}); } catch (_) {} }
 if (lyricsToolsPaneMode !== 'english-readings' || !pane.contains(list)) return;
 const rows = new Map(); // word → input
 const addWordRow = (word, value, hint, section) => {
  if (rows.has(word)) { if (value) rows.get(word).value = value; return rows.get(word); }
  const row = document.createElement('label'); row.className = 'ytmls-english-row';
  const name = document.createElement('span'); name.className = 'ytmls-english-word'; name.textContent = word; name.lang = 'en';
  const input = document.createElement('input'); input.type = 'text'; input.value = value || ''; input.placeholder = hint || '（辞書に読みなし）'; input.maxLength = 40;
  input.setAttribute('aria-label', `${word} の読み`);
  row.append(name, input); section.append(row); rows.set(word, input);
  return input;
 };
 const section = (title) => { const box = document.createElement('div'); box.className = 'ytmls-english-section'; const label = document.createElement('div'); label.className = 'ytmls-english-section-title'; label.textContent = title; box.append(label); list.append(box); return box; };
 const songSection = songWords.length ? section('この曲の英単語') : null;
 for (const word of songWords) addWordRow(word, englishReadingOverrides[word], automatic[word], songSection);
 const others = Object.keys(englishReadingOverrides).filter(word => !songWords.includes(word)).sort();
 const savedSection = section('ほかに登録済みの読み');
 for (const word of others) addWordRow(word, englishReadingOverrides[word], '', savedSection);
 const updateStatus = () => { savedSection.hidden = !savedSection.querySelector('.ytmls-english-row'); };
 updateStatus();
 status.textContent = songWords.length ? '' : 'この曲には英単語がありません。下の欄から単語を追加できます。';
 add.addEventListener('click', () => {
  const word = englishReadingWordKey(newWord.value), reading = cleanEnglishReading(newReading.value);
  if (!validEnglishReadingWord(word)) { status.textContent = '英単語はアルファベットで入力してください。'; return; }
  if (!reading) { status.textContent = '読みはカタカナ（またはひらがな）で入力してください。'; return; }
  addWordRow(word, reading, '', savedSection).focus();
  newWord.value = newReading.value = ''; updateStatus();
  status.textContent = '「保存」を押すと登録されます。';
 });
 save.addEventListener('click', async () => {
  const next = {};
  for (const [word, input] of rows) {
   if (!input.value.trim()) continue;
   const reading = cleanEnglishReading(input.value);
   if (!reading) { status.textContent = `「${word}」の読みはカタカナ（またはひらがな）で入力してください。`; input.focus(); return; }
   next[word] = reading;
  }
  if (Object.keys(next).length > ENGLISH_READINGS_MAX) { status.textContent = `登録できるのは ${ENGLISH_READINGS_MAX} 語までです。`; return; }
  save.disabled = true; status.textContent = '保存中…';
  try { await saveEnglishReadingOverrides(next); for (const [word, input] of rows) if (next[word]) input.value = next[word]; status.textContent = `保存しました（${Object.keys(next).length} 語）。読み仮名に反映します。`; void refreshLyricsReadings(); }
  catch (error) { status.textContent = error.message; }
  finally { save.disabled = false; }
 });
}
// Opened from the furigana editor (ふりがな編集 → 英語の読みを登録), not from the menu.
function englishReadingsButton() {
 const button = document.createElement('button');
 button.type = 'button'; button.className = 'ytmls-tool-button'; button.id = 'ytmls-english-readings';
 button.textContent = '英語の読みを登録';
 button.setAttribute('aria-description', '単語ごとのカタカナ読みを登録して、すべての曲で使います');
 button.addEventListener('click', () => { void openEnglishReadingsPane(); });
 return button;
}
