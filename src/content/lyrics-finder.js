// ---------- Find a song by its words (その他 → ツール → 歌詞から曲を探す) ----------
// Searches the lyrics this browser already has: songs shown before (the lyrics cache, about the
// last 150), pinned lyrics and lyrics added by hand. Nothing is sent anywhere. A result plays that
// song (through YouTube Music's own navigation, player-bridge.js 'play-video').
const LYRICS_FINDER_MAX_RESULTS = 30;

// Folded for comparing: full-width/half-width, case, katakana → hiragana, no spaces or marks.
function lyricsFinderFold(text) {
 return String(text || '').normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60))
  .replace(/[\s\p{P}\p{S}]/gu, '');
}
function lyricsFinderLineText(line) {
 if (!line) return '';
 if (typeof line.text === 'string' && line.text) return line.text;
 return Array.isArray(line.words) ? line.words.map(word => word.text || '').join('') : '';
}
// Every song with lyrics here: {videoId, title, artist, lines: [text]}, one per song.
function lyricsFinderSongs() {
 const songs = new Map();
 const known = id => (typeof practiceData === 'object' && practiceData?.[id]) || {};
 const add = (videoId, title, artist, lines, rank) => {
  const id = String(videoId || '');
  if (!/^[\w-]{6,20}$/.test(id) || !lines.length) return;
  const old = songs.get(id);
  if (old && old.rank >= rank) { if (!old.title && title) { old.title = title; old.artist = artist; } return; }
  songs.set(id, {videoId: id, title: title || old?.title || known(id).title || '', artist: artist || old?.artist || known(id).artist || '', lines, rank});
 };
 for (const [key, entry] of STATE.lyricsCache || []) {
  const id = String(key).split('::')[2];
  if (!id || id === 'no-video-id' || !Array.isArray(entry?.lines)) continue;
  add(id, entry.title || '', entry.artist || '', entry.lines.map(lyricsFinderLineText).filter(Boolean), 1);
 }
 for (const [id, entry] of Object.entries(STATE.pinnedLyrics || {})) {
  if (Array.isArray(entry?.result?.lines)) add(id, entry.title, entry.artist, entry.result.lines.map(lyricsFinderLineText).filter(Boolean), 2);
 }
 for (const [id, entry] of Object.entries(STATE.localLyrics || {})) {
  if (typeof entry?.rawLrc !== 'string') continue;
  const lines = entry.rawLrc.split('\n').map(line => line.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim()).filter(Boolean);
  add(id, entry.title, entry.artist, lines, 3);
 }
 return [...songs.values()];
}
// The readings (kana) of each song's lines, so 「きみをまって」 finds 「君を待って」. Made once per
// song with the furigana dictionary, the whole song in one request.
const lyricsFinderReadings = new Map(); // videoId → [reading per line]
async function lyricsFinderPrepareReadings(songs, onProgress = () => {}) {
 let tokenizer;
 try { tokenizer = await getJapaneseReadingTokenizer(); } catch (_) { return; }
 let done = 0;
 for (const song of songs) {
  if (lyricsFinderReadings.has(song.videoId) || !song.lines.some(text => /\p{Script=Han}/u.test(text))) { done++; continue; }
  const text = song.lines.join('\n').slice(0, 3900);
  try {
   const tokens = await tokenizer.tokenize(text);
   const reading = tokens.map(token => /\p{Script=Han}/u.test(token.surface_form || '') && token.reading && token.reading !== '*' ? token.reading : (token.surface_form || '')).join('');
   lyricsFinderReadings.set(song.videoId, reading.split('\n').map(lyricsFinderFold));
  } catch (_) { lyricsFinderReadings.set(song.videoId, []); }
  if (++done % 10 === 0) onProgress(done);
 }
}
// Songs whose lyrics hold the words (or, after those, whose name does), best first.
function findSongsByLyrics(query, songs = lyricsFinderSongs()) {
 const needle = lyricsFinderFold(query);
 if (needle.length < 2) return [];
 const found = [];
 for (const song of songs) {
  const readings = lyricsFinderReadings.get(song.videoId) || [];
  const line = song.lines.find((text, i) => lyricsFinderFold(text).includes(needle) || (readings[i] || '').includes(needle));
  if (line) { found.push({...song, line, score: 2}); continue; }
  if (lyricsFinderFold(`${song.title}${song.artist}`).includes(needle)) found.push({...song, line: song.lines[0] || '', score: 1});
 }
 return found.sort((a, b) => b.score - a.score).slice(0, LYRICS_FINDER_MAX_RESULTS);
}
function playSongFromFinder(videoId) {
 const id = String(videoId || '');
 if (!/^[\w-]{6,20}$/.test(id)) return;
 const watch = () => location.assign(`/watch?v=${encodeURIComponent(id)}`);
 // Playing it (or at least on its page) by now: YouTube Music took the move.
 const arrived = () => String(getAuthoritativeVideoId() || '') === id || new URLSearchParams(location.search).get('v') === id;
 let answered = false;
 const stop = typeof ytmlsBridge !== 'undefined' ? ytmlsBridge.listen(message => {
  if (message?.type !== 'play-video-result' || message.payload?.videoId !== id) return;
  answered = true; stop?.();
  if (!message.payload.ok) { watch(); return; }
  // Sent, but YouTube Music may have ignored it: then open the song's page after all.
  setTimeout(() => { if (!arrived()) watch(); }, 4000);
 }) : null;
 if (stop) sendToPlayerBridge({type: 'play-video', payload: {videoId: id}});
 setTimeout(() => { if (!answered) { stop?.(); if (!arrived()) watch(); } }, stop ? 1500 : 0);
}
function openLyricsFinderPane() {
 if (!lyricsToolsPaneEl) return;
 closeLyricsToolsPane();
 lyricsToolsPaneMode = 'finder';
 const pane = lyricsToolsPaneEl; pane.hidden = false;
 const heading = document.createElement('div'); heading.className = 'ytmls-tools-heading'; heading.textContent = '歌詞から曲を探す';
 const form = document.createElement('form'); form.className = 'ytmls-finder-form';
 const input = document.createElement('input'); input.type = 'text'; input.enterKeyHint = 'search'; input.placeholder = '覚えている歌詞の一部'; input.setAttribute('aria-label', '覚えている歌詞の一部'); input.maxLength = 200;
 form.append(input);
 const status = document.createElement('p'); status.className = 'ytmls-finder-status'; status.setAttribute('role', 'status');
 const results = document.createElement('div'); results.className = 'ytmls-finder-results';
 const actions = document.createElement('div'); actions.className = 'ytmls-reading-actions';
 const close = practiceButton(actions, '閉じる', closeLyricsToolsPane); close.classList.add('ytmls-tools-close');
 pane.append(heading, form, status, results, actions);
 const songs = lyricsFinderSongs();
 const idle = `これまでに表示・保存した ${songs.length} 曲の歌詞から探します（このパソコンの中だけで探します）。`;
 status.textContent = idle;
 const render = () => {
  const query = input.value.trim();
  results.replaceChildren();
  if (lyricsFinderFold(query).length < 2) { status.textContent = idle; return; }
  const found = findSongsByLyrics(query, songs);
  status.textContent = found.length ? `${found.length} 曲見つかりました` : '見つかりませんでした。別の言葉でお試しください。';
  for (const song of found) {
   const item = document.createElement('button'); item.type = 'button'; item.className = 'ytmls-finder-item';
   const name = document.createElement('span'); name.className = 'ytmls-finder-name'; name.textContent = song.title || '（曲名不明）';
   const who = document.createElement('span'); who.className = 'ytmls-finder-artist'; who.textContent = song.artist || '';
   const line = document.createElement('span'); line.className = 'ytmls-finder-line'; line.textContent = song.line;
   item.append(name, who, line);
   if (song.videoId === String(getAuthoritativeVideoId() || '')) { item.disabled = true; item.setAttribute('aria-description', '再生中の曲'); }
   item.addEventListener('click', () => { status.textContent = `「${song.title || song.videoId}」を再生します…`; playSongFromFinder(song.videoId); });
   results.append(item);
  }
 };
 let timer = 0;
 input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 150); });
 // Readings come in the background; the results are looked at again as they arrive.
 void lyricsFinderPrepareReadings(songs, () => { if (pane.contains(input) && input.value.trim()) render(); })
  .then(() => { if (pane.contains(input) && input.value.trim()) render(); });
 form.addEventListener('submit', event => { event.preventDefault(); clearTimeout(timer); render(); results.querySelector('.ytmls-finder-item:not(:disabled)')?.focus(); });
 requestAnimationFrame(() => input.focus({preventScroll: true}));
}
function ensureLyricsFinderControl() {
 const group = lyricsToolsEl?.querySelector('#ytmls-storage-menu');
 if (!group || group.querySelector('#ytmls-lyrics-finder')) return;
 const button = practiceButton(group, '歌詞から曲を探す', () => {
  const more = lyricsToolsEl.querySelector('#ytmls-more'); if (more) closeMoreMenu(more);
  openLyricsFinderPane();
 });
 button.id = 'ytmls-lyrics-finder'; button.dataset.icon = 'quote';
 // After the sleep timer, before the listening history and sharing.
 const before = group.querySelector('#ytmls-listening, #ytmls-share-lyrics');
 if (before) before.before(button);
}
