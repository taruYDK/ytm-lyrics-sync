// ---------- Listening history (その他 → ツール → 聴いた記録) ----------
// While a song plays, how long it was heard is counted on this computer only (nothing is sent):
// chrome.storage.local ytmlsListeningV1 = {songs: {videoId: {t, a, last}}, days: {'YYYY-MM-DD':
// {videoId: [plays, seconds, lyricPlays]}}}. A song counts as played once 30 seconds (or half of a
// shorter song) have been heard since it started; lyricPlays counts the plays during which this
// extension showed its lyrics (older entries have only the first two). Recording can be turned off
// (ytmlsListeningEnabled).
const LISTENING_KEY = 'ytmlsListeningV1', LISTENING_ENABLED_KEY = 'ytmlsListeningEnabled';
const LISTENING_KEEP_DAYS = 400, LISTENING_MAX_SONGS = 3000;
let listeningEnabled = true;
let listeningSession = null; // {videoId, heard, counted}
let listeningPending = {days: {}, songs: {}};
let listeningLastTick = 0, listeningLastFlush = 0, listeningTimer = 0;

function listeningDay(date = new Date()) {
 return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function listeningNowPlaying() {
 const media = getVideoElement();
 if (!media || media.paused || media.ended || !STATE.enabled) return null;
 const id = String(getAuthoritativeVideoId() || '');
 if (!/^[\w-]{6,20}$/.test(id)) return null;
 const info = typeof getTrackInfo === 'function' ? getTrackInfo() : null;
 const sameSong = info && String(info.videoId || id) === id;
 return {id, title: String((sameSong && info.title) || '').slice(0, 300), artist: String((sameSong && info.artist) || '').slice(0, 300), duration: getAuthoritativeDuration(media), time: getAuthoritativePlaybackTime(media)};
}
function listeningTick() {
 const now = Date.now();
 const step = listeningLastTick ? Math.min(10, (now - listeningLastTick) / 1000) : 0;
 listeningLastTick = now;
 if (!listeningEnabled) return;
 const playing = listeningNowPlaying();
 if (!playing) return;
 // A new play: another song, or the same one started again from its beginning (repeat, played again).
 const startedAgain = listeningSession && listeningSession.videoId === playing.id && Number.isFinite(playing.time) &&
  Number.isFinite(listeningSession.time) && playing.time < 8 && listeningSession.time > playing.time + 15;
 if (!listeningSession || listeningSession.videoId !== playing.id || startedAgain) listeningSession = {videoId: playing.id, heard: 0, counted: false};
 listeningSession.time = playing.time;
 if (step <= 0) return;
 listeningSession.heard += step;
 const day = (listeningPending.days[listeningDay()] ||= {});
 const entry = (day[playing.id] ||= [0, 0, 0]);
 entry[1] += step;
 // Lyrics shown for this song at some point of this play (the panel, fullscreen or mini player).
 if (STATE.hasLyricsResult && STATE.lines?.length && String(STATE.displayedVideoId || '') === playing.id) listeningSession.lyrics = true;
 const needed = Number.isFinite(playing.duration) && playing.duration > 0 ? Math.min(30, playing.duration / 2) : 30;
 if (!listeningSession.counted && listeningSession.heard >= needed) { listeningSession.counted = true; entry[0] += 1; listeningSession.lyricsCounted = false; noteListeningStarted(); }
 if (listeningSession.counted && listeningSession.lyrics && !listeningSession.lyricsCounted) { listeningSession.lyricsCounted = true; entry[2] = (entry[2] || 0) + 1; }
 if (playing.title) listeningPending.songs[playing.id] = {t: playing.title, a: playing.artist, last: now};
 if (now - listeningLastFlush > 30000) void flushListening();
}
// The first time a play is recorded, say so once (where the record is and how to stop it).
const LISTENING_NOTICE_KEY = 'ytmlsListeningNoticeShown';
let listeningNoticeChecked = false;
function noteListeningStarted() {
 if (listeningNoticeChecked) return;
 listeningNoticeChecked = true;
 try {
  chrome.storage.local.get({[LISTENING_NOTICE_KEY]: false}, data => {
   if (chrome.runtime.lastError || data?.[LISTENING_NOTICE_KEY]) return;
   chrome.storage.local.set({[LISTENING_NOTICE_KEY]: true});
   if (typeof showTranslationNotice === 'function') showTranslationNotice('聴いた曲をこのパソコンの中だけに記録しています（送信しません）。その他 → ツール → 聴いた記録 で見る・止める・消すことができます');
  });
 } catch (_) {}
}
// Adds what was counted here to what is stored (another tab may have written meanwhile).
// One at a time: two at once could both read the old record, and the second write then lost the
// first one's counts.
let listeningFlushChain = Promise.resolve();
let listeningClearGeneration = 0;
function flushListening() {
 const run = listeningFlushChain.then(flushListeningNow, flushListeningNow);
 listeningFlushChain = run.catch(() => {});
 return run;
}
function flushListeningNow() {
 listeningLastFlush = Date.now();
 const pending = listeningPending;
 if (!Object.keys(pending.days).length && !Object.keys(pending.songs).length) return Promise.resolve();
 listeningPending = {days: {}, songs: {}};
 const generation = listeningClearGeneration;
 return new Promise(resolve => {
  try {
   chrome.storage.local.get({[LISTENING_KEY]: {}}, data => {
    // (Not kept when the record was cleared meanwhile.)
    if (chrome.runtime.lastError) { if (generation === listeningClearGeneration) mergeListeningBack(pending); resolve(); return; }
    let stored;
    try { stored = mergeListening(data[LISTENING_KEY], pending); }
    catch (_) { if (generation === listeningClearGeneration) mergeListeningBack(pending); resolve(); return; }
    // Cleared while this was being read: what was read is no longer wanted.
    if (generation !== listeningClearGeneration) { resolve(); return; }
    chrome.storage.local.set({[LISTENING_KEY]: stored}, () => { if (chrome.runtime.lastError && generation === listeningClearGeneration) mergeListeningBack(pending); resolve(); });
   });
  } catch (_) { if (generation === listeningClearGeneration) mergeListeningBack(pending); resolve(); }
 });
}
function mergeListeningBack(pending) {
 // Kept for the next try.
 listeningPending = mergeListening(listeningPending, pending, false);
}
function mergeListening(base, add, prune = true) {
 const isMap = value => value && typeof value === 'object' && !Array.isArray(value);
 if (!isMap(base)) base = {};
 const out = {songs: {}, days: {}};
 // Song entries that are not objects are dropped (one could stop every later save for good).
 for (const [id, song] of Object.entries(isMap(base.songs) ? base.songs : {})) if (isMap(song)) out.songs[id] = song;
 for (const [day, songs] of Object.entries(isMap(base.days) ? base.days : {})) if (isMap(songs)) out.days[day] = {...songs};
 for (const [day, songs] of Object.entries(add.days || {})) {
  const target = (out.days[day] ||= {});
  for (const [id, value] of Object.entries(songs || {})) {
   // A malformed stored entry counts as nothing rather than stopping the whole record.
   const [plays = 0, seconds = 0, lyricPlays = 0] = Array.isArray(value) ? value.map(n => Number(n) || 0) : [];
   const old = Array.isArray(target[id]) ? target[id].map(n => Number(n) || 0) : [0, 0, 0];
   target[id] = [old[0] + plays, Math.round((old[1] + seconds) * 10) / 10, (old[2] || 0) + lyricPlays];
  }
 }
 Object.assign(out.songs, add.songs || {});
 if (prune) {
  const days = Object.keys(out.days).sort();
  for (const day of days.slice(0, Math.max(0, days.length - LISTENING_KEEP_DAYS))) delete out.days[day];
  const ids = Object.keys(out.songs);
  if (ids.length > LISTENING_MAX_SONGS) {
   ids.sort((a, b) => (out.songs[a].last || 0) - (out.songs[b].last || 0));
   for (const id of ids.slice(0, ids.length - LISTENING_MAX_SONGS)) delete out.songs[id];
  }
 }
 return out;
}
// Songs and artists of a period ('week' = the last 7 days, 'month' = the last 30, 'all').
function listeningSummary(data, period, today = new Date()) {
 const days = Object.entries((data && data.days) || {});
 const from = period === 'all' ? '' : listeningDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (period === 'week' ? 6 : 29)));
 const songs = new Map();
 let seconds = 0, plays = 0, lyricPlays = 0, activeDays = 0;
 for (const [day, entries] of days) {
  if (day < from) continue;
  let heardThatDay = false;
  for (const [id, value] of Object.entries(entries && typeof entries === 'object' ? entries : {})) {
   // A malformed stored entry counts as nothing (it used to break the whole pane).
   if (!Array.isArray(value)) continue;
   const [p = 0, secs = 0, lp = 0] = value.map(n => Number(n) || 0);
   const song = songs.get(id) || {videoId: id, plays: 0, seconds: 0};
   song.plays += p; song.seconds += secs; seconds += secs; plays += p; lyricPlays += lp;
   if (secs >= 1) heardThatDay = true;
   songs.set(id, song);
  }
  if (heardThatDay) activeDays++;
 }
 const meta = (data && data.songs) || {};
 const list = [...songs.values()].map(song => ({...song, title: meta[song.videoId]?.t || '', artist: meta[song.videoId]?.a || ''}))
  .filter(song => song.seconds >= 1)
  .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds);
 const artists = new Map();
 for (const song of list) {
  const name = String(song.artist || '').split(/\s*(?:,|、|&|＆|feat\.?|ft\.)\s*/i)[0].trim();
  if (!name) continue;
  const artist = artists.get(name) || {name, plays: 0, seconds: 0};
  artist.plays += song.plays; artist.seconds += song.seconds;
  artists.set(name, artist);
 }
 return {seconds, plays, lyricPlays, activeDays, songs: list, artists: [...artists.values()].sort((a, b) => b.seconds - a.seconds)};
}
function listeningDuration(seconds) {
 if (seconds < 60) return '1分未満';
 const minutes = Math.round(seconds / 60);
 if (minutes < 60) return `${minutes}分`;
 return `${Math.floor(minutes / 60)}時間${minutes % 60 ? `${minutes % 60}分` : ''}`;
}
async function openListeningPane() {
 if (!lyricsToolsPaneEl) return;
 await flushListening();
 closeLyricsToolsPane();
 lyricsToolsPaneMode = 'listening';
 const pane = lyricsToolsPaneEl; pane.hidden = false;
 const heading = document.createElement('div'); heading.className = 'ytmls-tools-heading'; heading.textContent = '聴いた記録';
 const tabs = document.createElement('div'); tabs.className = 'ytmls-listening-tabs'; tabs.setAttribute('role', 'tablist');
 const body = document.createElement('div'); body.className = 'ytmls-listening-body';
 const note = document.createElement('p'); note.className = 'ytmls-listening-note';
 note.textContent = 'このパソコンの中だけに記録しています（どこにも送りません）。30秒以上聴いた曲を1回と数えます。';
 const options = document.createElement('div'); options.className = 'ytmls-listening-options';
 const record = practiceField(options, '記録する', 'checkbox', listeningEnabled);
 const actions = document.createElement('div'); actions.className = 'ytmls-reading-actions';
 const clear = practiceButton(actions, '記録を消す', () => {});
 const close = practiceButton(actions, '閉じる', closeLyricsToolsPane); close.classList.add('ytmls-tools-close');
 pane.append(heading, tabs, body, note, options, actions);
 let data = {};
 try { data = await new Promise(resolve => chrome.storage.local.get({[LISTENING_KEY]: {}}, d => resolve((d && d[LISTENING_KEY]) || {}))); } catch (_) {}
 if (lyricsToolsPaneMode !== 'listening') return;
 let period = 'week';
 const render = () => {
  for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.period === period));
  const summary = listeningSummary(mergeListening(data, listeningPending, false), period);
  body.replaceChildren();
  if (summary.seconds < 60) {
   const total = document.createElement('div'); total.className = 'ytmls-listening-total';
   total.textContent = 'まだ記録がありません';
   body.append(total);
  } else {
   // A row of small numbers: plays, time, plays with the lyrics on screen, days with music.
   const tiles = document.createElement('dl'); tiles.className = 'ytmls-listening-tiles';
   const tile = (value, label, description) => {
    const box = document.createElement('div'); box.className = 'ytmls-listening-tile';
    if (description) box.setAttribute('aria-description', description);
    const dd = document.createElement('dd'); dd.textContent = value;
    const dt = document.createElement('dt'); dt.textContent = label;
    box.append(dt, dd); tiles.append(box);
   };
   tile(`${summary.plays}回`, '再生', `${summary.songs.length}曲`);
   tile(listeningDuration(summary.seconds), '聴いた時間');
   tile(`${summary.lyricPlays}回`, '歌詞と一緒に', '歌詞を表示しながら聴いた回数（記録を始めてから数えています）');
   tile(`${summary.activeDays}日`, '聴いた日');
   body.append(tiles);
  }
  const section = (title, items, make) => {
   if (!items.length) return;
   const label = document.createElement('div'); label.className = 'ytmls-listening-label'; label.textContent = title;
   const list = document.createElement('ol'); list.className = 'ytmls-listening-list';
   for (const item of items) list.append(make(item));
   body.append(label, list);
  };
  section('よく聴いた曲 TOP 5', summary.songs.slice(0, 5), song => {
   const li = document.createElement('li');
   const button = document.createElement('button'); button.type = 'button'; button.className = 'ytmls-listening-song';
   const name = document.createElement('span'); name.className = 'ytmls-listening-name'; name.textContent = song.title || song.videoId;
   const who = document.createElement('span'); who.className = 'ytmls-listening-artist'; who.textContent = song.artist;
   const count = document.createElement('span'); count.className = 'ytmls-listening-count'; count.textContent = `${song.plays}回・${listeningDuration(song.seconds)}`;
   button.append(name, who, count);
   button.addEventListener('click', () => { if (typeof playSongFromFinder === 'function') playSongFromFinder(song.videoId); });
   li.append(button); return li;
  });
  section('よく聴いたアーティスト', summary.artists.slice(0, 5), artist => {
   const li = document.createElement('li'); li.className = 'ytmls-listening-artist-row';
   const name = document.createElement('span'); name.className = 'ytmls-listening-name'; name.textContent = artist.name;
   const count = document.createElement('span'); count.className = 'ytmls-listening-count'; count.textContent = listeningDuration(artist.seconds);
   li.append(name, count); return li;
  });
 };
 for (const [key, label] of [['week', '今週'], ['month', '今月'], ['all', 'すべて']]) {
  const b = document.createElement('button'); b.type = 'button'; b.role = 'tab'; b.dataset.period = key; b.textContent = label; b.className = 'ytmls-tool-button';
  b.addEventListener('click', () => { period = key; render(); });
  tabs.append(b);
 }
 record.addEventListener('change', () => { try { chrome.storage.local.set({[LISTENING_ENABLED_KEY]: record.checked}); } catch (_) {} });
 clear.addEventListener('click', () => {
  if (!window.confirm('聴いた記録をすべて消します。よろしいですか？')) return;
  listeningPending = {days: {}, songs: {}}; data = {};
  // In the same line as the writes: a write already on its way (which read the old record) must
  // not bring the cleared record back after the removal.
  listeningClearGeneration++;
  const clearing = listeningFlushChain.then(() => new Promise(resolve => {
   try { chrome.storage.local.remove(LISTENING_KEY, () => { void chrome.runtime.lastError; resolve(); }); } catch (_) { resolve(); }
  }));
  listeningFlushChain = clearing.catch(() => {});
  render();
 });
 render();
}
function initListeningHistory() {
 try {
  chrome.storage.local.get({[LISTENING_ENABLED_KEY]: true}, data => { if (!chrome.runtime.lastError) listeningEnabled = data[LISTENING_ENABLED_KEY] !== false; });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[LISTENING_ENABLED_KEY]) listeningEnabled = changes[LISTENING_ENABLED_KEY].newValue !== false; });
 } catch (_) {}
 clearInterval(listeningTimer);
 listeningTimer = setInterval(listeningTick, 5000);
 addEventListener('pagehide', () => { void flushListening(); });
 document.addEventListener('visibilitychange', () => { if (document.hidden) void flushListening(); });
}
function ensureListeningControl() {
 const group = lyricsToolsEl?.querySelector('#ytmls-storage-menu');
 if (!group || group.querySelector('#ytmls-listening')) return;
 const button = practiceButton(group, '聴いた記録', () => {
  const more = lyricsToolsEl.querySelector('#ytmls-more'); if (more) closeMoreMenu(more);
  void openListeningPane();
 });
 button.id = 'ytmls-listening'; button.dataset.icon = 'chart';
 // Before 歌詞を共有.
 const share = group.querySelector('#ytmls-share-lyrics');
 if (share) share.before(button);
}
