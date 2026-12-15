// ---------- アウトロで次の曲を予告 ----------
// When the lyrics dim after the last sung line (tracking.js setLyricsOutro), a small glass card
// under them shows the next song in the queue: its artwork, title and artist, and the first line
// of its lyrics when they were already looked up ahead (lyrics-prefetch.js; no new requests).
// Nothing with 1 曲リピート (the same song comes again), when the queue has no next song, or with
// the setting 曲の終わりに次の曲を表示 off (sync outroNextSong).
let outroNextToken = 0;
let outroNextSong = null;

function outroRepeatsOne() {
 const bar = document.querySelector('ytmusic-player-bar');
 const attr = String(bar?.getAttribute('repeat-mode') || '').toUpperCase();
 if (attr) return attr === 'ONE';
 const button = bar?.querySelector('.repeat');
 const label = button?.getAttribute('title') || button?.getAttribute('aria-label') || '';
 return /1|one|１/i.test(label);
}

function outroFirstLine(videoId) {
 // Looked up ahead, or (not looked up: they win anyway) the song's own saved or pinned lyrics.
 const result = (typeof readPrefetchedLyrics === 'function' ? readPrefetchedLyrics(videoId) : null) ||
  (typeof localLyricsResult === 'function' ? localLyricsResult(videoId) : null) ||
  (typeof getPinnedLyricsEntry === 'function' ? getPinnedLyricsEntry(videoId)?.result : null);
 const line = (Array.isArray(result?.lines) ? result.lines : []).find(item => String(item?.text || '').trim());
 return line ? String(line.text).replace(/\s+/g, ' ').trim() : '';
}

async function showOutroNext(on) {
 const token = ++outroNextToken;
 if (!on) { outroNextSong = null; hideOutroNextCards(); return; }
 if (!STATE.enabled || STATE.outroNextSong === false || outroRepeatsOne() || typeof nextQueueSong !== 'function' || typeof requestQueueIds !== 'function') return;
 const trackKey = STATE.lastTrackKey;
 let song = null;
 try { song = nextQueueSong(await requestQueueIds()); } catch (_) { song = null; }
 if (token !== outroNextToken || !STATE.lyricsOutro || STATE.lastTrackKey !== trackKey || !song) return;
 outroNextSong = {...song, line: outroFirstLine(song.videoId)};
 placeOutroNextCards();
}

function buildOutroNextCard() {
 const card = document.createElement('div');
 card.className = 'ytmls-outro-next';
 card.setAttribute('aria-hidden', 'true');
 const img = document.createElement('img');
 img.alt = ''; img.decoding = 'async';
 const text = document.createElement('div');
 text.className = 'ytmls-outro-next-text';
 for (const name of ['label', 'title', 'line']) {
  const row = document.createElement('div');
  row.className = 'ytmls-outro-next-' + name;
  text.append(row);
 }
 text.firstChild.textContent = '次の曲';
 card.append(img, text);
 return card;
}

// Puts the card in the lyrics panel and, when open, the fullscreen view (it runs every frame from
// the fullscreen view's tracking: it does nothing once the card is there).
function placeOutroNextCards() {
 const song = outroNextSong;
 if (!song) return;
 const hosts = [typeof panelEl !== 'undefined' ? panelEl : null, typeof practiceFullscreen !== 'undefined' ? practiceFullscreen : null];
 for (const host of hosts) {
  if (!host?.isConnected) continue;
  let card = host.querySelector(':scope > .ytmls-outro-next');
  if (card?.dataset.song === song.videoId && !card.classList.contains('is-leaving')) continue;
  card?.remove();
  card = buildOutroNextCard();
  card.dataset.song = song.videoId;
  const [img, text] = card.children;
  img.hidden = !/^https:/.test(song.art || '');
  if (!img.hidden) img.src = song.art;
  text.children[1].textContent = song.artist ? `${song.title} — ${song.artist}` : song.title;
  text.children[2].textContent = song.line ? `「${song.line}」` : '';
  text.children[2].hidden = !song.line;
  host.append(card);
  // On the next frame, so the rise and fade-in run from the hidden state.
  requestAnimationFrame(() => { if (card.isConnected) card.classList.add('is-on'); });
 }
}

function hideOutroNextCards() {
 for (const card of document.querySelectorAll('.ytmls-outro-next')) {
  if (card.classList.contains('is-leaving')) continue;
  card.classList.add('is-leaving');
  card.classList.remove('is-on');
  setTimeout(() => card.remove(), 400);
 }
}
