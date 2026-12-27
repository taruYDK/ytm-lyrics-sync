// ---------- アウトロで次の曲を予告 ----------
// When the lyrics dim after the last sung line (tracking.js setLyricsOutro), a small glass card
// under them shows the next song in the queue: its artwork, title and artist, and the first line
// of its lyrics when they were already looked up ahead (lyrics-prefetch.js; no new requests).
// Nothing with 1 曲リピート (the same song comes again), when the queue has no next song, or with
// the setting 曲の終わりに次の曲を表示 off (sync outroNextSong).
let outroNextToken = 0;
let outroNextSong = null;
let outroNextMisses = 0;
let outroRepeatSeen = '';

// 'one', 'all' or '' (off, or not known).
function outroRepeatMode() {
  const bar = document.querySelector('ytmusic-player-bar') || document.querySelector('ytmusic-miniplayer');
  const attr = String(bar?.getAttribute('repeat-mode') || '').toUpperCase();
  if (attr) return attr === 'ONE' ? 'one' : attr === 'ALL' ? 'all' : '';
  const button = bar?.querySelector('.repeat, .ytmusicPlayerControlsRepeatButton button');
  const label = button?.getAttribute('title') || button?.getAttribute('aria-label') || '';
  if (/1|one|１/i.test(label)) return 'one';
  return /すべて|全曲|\ball\b/i.test(label) ? 'all' : '';
}
function outroRepeatsOne() {
  return outroRepeatMode() === 'one';
}

function outroFirstLine(videoId) {
  // Looked up ahead, or (not looked up: they win anyway) the song's own saved or pinned lyrics.
  const result =
    (typeof readPrefetchedLyrics === 'function' ? readPrefetchedLyrics(videoId) : null) ||
    (typeof localLyricsResult === 'function' ? localLyricsResult(videoId) : null) ||
    (typeof getPinnedLyricsEntry === 'function' ? getPinnedLyricsEntry(videoId)?.result : null);
  const line = (Array.isArray(result?.lines) ? result.lines : []).find(item => String(item?.text || '').trim());
  return line ? String(line.text).replace(/\s+/g, ' ').trim() : '';
}

// Whether the next song has lyrics, as far as is known now: found ahead (or saved) → あり, looked
// up ahead and none found → なし, not looked up yet or still being looked up (or the look-ahead is
// off) → nothing shown. With the first line of its lyrics when found.
function outroLyricsKnown(videoId) {
  const line = outroFirstLine(videoId);
  const lyrics = line
    ? 'yes'
    : typeof prefetchFoundNoLyrics === 'function' && prefetchFoundNoLyrics(videoId)
      ? 'no'
      : '';
  return {line, lyrics};
}
// The look-ahead for the card's song ended while the card is shown (lyrics-prefetch.js): its first
// line and あり / なし are filled in where they are.
function refreshOutroNextLyrics(videoId) {
  const song = outroNextSong;
  if (!song || !videoId || song.videoId !== videoId) return;
  Object.assign(song, outroLyricsKnown(videoId));
  for (const card of document.querySelectorAll('.ytmls-outro-next:not(.is-leaving), .ytmls-am-upnext.is-outro')) {
    if (card.dataset.song === videoId) fillOutroNextLyrics(card, song);
  }
}
function fillOutroNextLyrics(card, song) {
  const line = card.querySelector?.('.ytmls-outro-next-line');
  if (line) {
    line.textContent = song.line ? `「${song.line}」` : '';
    line.hidden = !song.line;
  }
  const lyrics = card.lyricsTag;
  if (!lyrics) return;
  lyrics.hidden = !song.lyrics;
  lyrics.dataset.has = song.lyrics || '';
  lyrics.textContent = song.lyrics === 'yes' ? '歌詞あり' : song.lyrics === 'no' ? '歌詞なし' : '';
}

function clearOutroNext() {
  outroNextSong = null;
  outroNextMisses = 0;
  watchOutroCountdown(null);
  hideOutroNextCards();
}
function outroPlayingId() {
  return typeof getAuthoritativeVideoId === 'function' ? String(getAuthoritativeVideoId() || '') : '';
}
// Shows the card, or, with one already there, looks whether it is still right (checkSongEnd, about once a
// second): シャッフル or a changed queue puts another song on it, 1 曲リピート takes it away.
async function showOutroNext(on) {
  const token = ++outroNextToken;
  if (!on) {
    clearOutroNext();
    return;
  }
  outroNextTriedAt = performance.now();
  if (
    !STATE.enabled ||
    STATE.outroNextSong === false ||
    outroRepeatsOne() ||
    typeof nextQueueSong !== 'function' ||
    typeof requestQueueIds !== 'function'
  ) {
    if (outroNextSong) clearOutroNext();
    return;
  }
  const trackKey = STATE.lastTrackKey;
  const playing = outroPlayingId();
  let song = null;
  try {
    song = nextQueueSong(await requestQueueIds());
  } catch (_) {
    song = null;
  }
  // The song changing meanwhile: its card stays as it is, to fly to the big cover.
  if (token !== outroNextToken || !nextSongDue() || STATE.lastTrackKey !== trackKey || outroPlayingId() !== playing) {
    return;
  }
  if (!song) {
    // Once can be the queue being redrawn (シャッフル): the card goes only at the second time.
    if (outroNextSong && ++outroNextMisses > 1) clearOutroNext();
    return;
  }
  outroNextMisses = 0;
  if (typeof prefetchChangedNext === 'function') prefetchChangedNext(song.videoId);
  if (outroNextSong?.videoId === song.videoId) {
    // The form of the screen changed meanwhile (再生画面の形, a narrower window): to where it belongs now.
    if (Boolean(outroUpNextRow()) !== outroInUpNext) placeOutroNextCards();
    return;
  }
  const media = typeof getVideoElement === 'function' ? getVideoElement() : null;
  // Where the countdown bar starts: the moment the outro began (it fills up to the song's end). Another
  // song on the card does not start it anew.
  const time = typeof getAuthoritativePlaybackTime === 'function' ? Number(getAuthoritativePlaybackTime(media)) : NaN;
  const from = outroNextSong ? outroNextSong.from : time;
  if (outroNextSong) hideOutroTint();
  outroNextSong = {...song, ...outroLyricsKnown(song.videoId), from};
  watchOutroCountdown(media);
  placeOutroNextCards();
}

// The outro (STATE.lyricsOutro, tracking.js) starts after the last sung line, so some songs never had one
// and their card never came: without lyrics, with lyrics without times, and sung to the very end. For them
// the end of the song counts: the last 20 seconds, or the last 10 where there are lyrics to read (songs
// over 40 s). Only the card: the lyrics are not dimmed (data-outro stays off).
const NO_LYRICS_OUTRO_SECONDS = 20;
const LYRICS_END_SECONDS = 10;
let songEndNear = false;
let outroNextTriedAt = 0;
let songEndId = '';
let songEndIdSince = 0;
function nextSongDue() {
  return Boolean(STATE.lyricsOutro || songEndNear);
}
// The card and its colour go now (the extension turned off, the lines drawn anew).
function endNextSong() {
  if (!nextSongDue()) return;
  songEndNear = false;
  setLyricsOutro(false);
}
function checkSongEnd() {
  const media = typeof getVideoElement === 'function' ? getVideoElement() : null;
  const duration = Number(typeof getAuthoritativeDuration === 'function' ? getAuthoritativeDuration(media) : NaN);
  const time = Number(typeof getAuthoritativePlaybackTime === 'function' ? getAuthoritativePlaybackTime(media) : NaN);
  // Just after the song changes, the player can keep the last song's end time for a moment: that is not
  // this song's end (a card for the song after next came up and went).
  const id = typeof getAuthoritativeVideoId === 'function' ? String(getAuthoritativeVideoId() || '') : '';
  if (id !== songEndId) {
    songEndId = id;
    songEndIdSince = performance.now();
  }
  const settled = performance.now() - songEndIdSince > 3000;
  const seconds = STATE.lines?.length ? LYRICS_END_SECONDS : NO_LYRICS_OUTRO_SECONDS;
  const was = nextSongDue();
  songEndNear =
    settled &&
    Number.isFinite(duration) &&
    duration > 40 &&
    Number.isFinite(time) &&
    time >= duration - seconds &&
    time < duration;
  const due = nextSongDue();
  if (was === due) {
    // Due: looked at again every second (no card yet: the queue did not answer; or シャッフル was pressed),
    // and at once when リピート is pressed. Not while the song is changing.
    if (!due || !settled) return;
    if (outroRepeatMode() === outroRepeatSeen && performance.now() - outroNextTriedAt < 1000) return;
  }
  outroRepeatSeen = outroRepeatMode();
  void showOutroNext(due);
}

// ---------- 次の曲カードのジャケットが、大きいジャケットへ飛んでいく ----------
// The moment the song changes to the card's song (startOutroCoverFlight, called from the player
// snapshots in player-bridge.js, about 30 times a second), the card's cover itself takes off (it
// leaves the card) and grows into the big cover: the fullscreen view's when it is open, else the
// Now Playing page's. Meanwhile the big cover fades out, so its own switch to the new picture (and
// its crossfade copies) is not seen under it; once that picture is there the flying copy simply
// gives way to it. The copy uses a large version of the cover, loaded while the card shows.
// The card already gone (the outro ended a moment before the change): its place, noted as it went,
// is used for up to 3 s (a seek back starts no other song and the note runs out).
let outroCoverFlight = null;
let outroFlightRunning = null;
const outroLargeCovers = new Map(); // small cover address → a loaded Image of its large version
function preloadOutroLargeCover(src) {
  if (!src || outroLargeCovers.has(src) || typeof Image !== 'function' || typeof largeCoverUrl !== 'function') return;
  const large = largeCoverUrl(src);
  if (!large) return;
  const image = new Image();
  image.decoding = 'async';
  image.src = large;
  // Decoded now, so the flying copy can be drawn at once when the song changes.
  image.decode?.().catch(() => {});
  outroLargeCovers.set(src, image);
  if (outroLargeCovers.size > 6) outroLargeCovers.delete(outroLargeCovers.keys().next().value);
}
function outroCardPlace(card) {
  const img = card?.querySelector('img');
  if (
    !img ||
    img.hidden ||
    img.style.visibility === 'hidden' ||
    !img.complete ||
    !img.naturalWidth ||
    !card.dataset.song
  ) {
    return null;
  }
  const rect = img.getBoundingClientRect();
  const upNext = card.classList.contains('is-outro');
  if (rect.width < 16 || !(upNext || card.classList.contains('is-on'))) return null;
  return {
    videoId: card.dataset.song,
    rect,
    img,
    src: (upNext && card.dataset.art) || img.currentSrc || img.src,
    stays: upNext,
    radius: parseFloat(getComputedStyle(img).borderTopLeftRadius) || 9,
    fullscreen: Boolean(card.closest('#ytmls-fullscreen')),
    at: performance.now()
  };
}
function noteOutroCardForFlight(card) {
  const place = outroCardPlace(card);
  if (!place) return;
  // The fullscreen view's card wins over the hidden panel's (the one that can be seen).
  if (
    outroCoverFlight &&
    performance.now() - outroCoverFlight.at < 50 &&
    outroCoverFlight.fullscreen &&
    !place.fullscreen
  ) {
    return;
  }
  outroCoverFlight = place;
}
function outroFlightTarget() {
  const box = typeof practiceFullscreen !== 'undefined' ? practiceFullscreen : null;
  if (box?.isConnected && !box.inert) {
    const cover = box.querySelector('.ytmls-full-now .ytmls-full-cover');
    return cover ? {img: cover, host: cover} : null;
  }
  const player = document.querySelector('ytmusic-player-page ytmusic-player');
  if (!player || player.hasAttribute('video-mode')) return null;
  const img = player.querySelector('#song-image img');
  return img ? {img, host: player.querySelector('#song-image') || img} : null;
}
// Skipped on while a copy is still there: it is the picture of a song that is over.
function endOldOutroFlight(videoId) {
  if (videoId && outroFlightRunning && outroFlightRunning.videoId !== videoId) outroFlightRunning.finish();
}
function checkOutroCoverFlight() {
  if (outroCoverFlight && performance.now() - outroCoverFlight.at > 3000) outroCoverFlight = null;
  // The player's own latest word: the settled id (getAuthoritativeVideoId) follows a little later, and
  // named a song already skipped. Only as the song begins: later, a picture flew over a song well under way.
  const now = STATE.playerSnapshot;
  if (!outroCoverFlight || now?.videoId !== outroCoverFlight.videoId) return;
  if (Number(now.currentTime) > 1.2) outroCoverFlight = null;
  else startOutroCoverFlight(outroCoverFlight.videoId);
}
let outroFlownVideoId = '';
let outroFlownAt = 0;
// Where the flight starts: from the card while it is still showing (the usual case), else the place noted
// as it went (up to 3 seconds).
function outroFlightStart(videoId) {
  const fullscreen =
    typeof practiceFullscreen !== 'undefined' && practiceFullscreen?.isConnected && !practiceFullscreen.inert
      ? practiceFullscreen
      : null;
  const view = fullscreen || (typeof panelEl !== 'undefined' ? panelEl : null);
  const song = `[data-song="${CSS.escape(videoId)}"]`;
  const card =
    view?.querySelector?.(`:scope > .ytmls-outro-next${song}`) ||
    (fullscreen ? null : document.querySelector(`.ytmls-am-upnext.is-outro${song}`));
  const noted = outroCoverFlight;
  outroCoverFlight = null;
  return outroCardPlace(card) || (noted?.videoId === videoId && performance.now() - noted.at < 3000 ? noted : null);
}

function outroCoverShows(img, rect) {
  if (rect.width < 48 || rect.bottom <= 0 || rect.top >= innerHeight) return false;
  return getComputedStyle(img).visibility !== 'hidden';
}

// The copy that flies: it lies over the big cover, and starts moved and scaled onto the card's.
function createOutroGhost(from, target, to) {
  const large = outroLargeCovers.get(from.src);
  const ghost = document.createElement('img');
  ghost.className = 'ytmls-full-cover-flight';
  ghost.alt = '';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.src = large?.complete && large.naturalWidth ? large.src : from.src;
  Object.assign(ghost.style, {
    left: `${to.left}px`,
    top: `${to.top}px`,
    width: `${to.width}px`,
    height: `${to.height}px`,
    borderRadius: `${parseFloat(getComputedStyle(target.img).borderTopLeftRadius) || 12}px`,
    boxShadow: '0 18px 44px rgb(0 0 0 / .4)'
  });
  document.body.append(ghost);
  return ghost;
}

// The big cover fades out under the copy (its own change of picture is not seen). Set on the
// element with !important: music-glass.css keeps the page's cover at opacity 1 !important, which an
// animation cannot change. Gives back what shows it again.
function fadeOutUnderGhost({style}, relayout) {
  const opacity = style.getPropertyValue('opacity');
  const transition = style.getPropertyValue('transition');
  const putBack = (name, value) => (value ? style.setProperty(name, value) : style.removeProperty(name));
  style.setProperty('transition', 'opacity .26s ease', 'important');
  style.setProperty('opacity', '0', 'important');
  return () => {
    style.setProperty('transition', 'none', 'important');
    putBack('opacity', opacity);
    relayout();
    putBack('transition', transition);
  };
}

// The same picture at another size has another address: compared without its size.
function outroPicture(src) {
  const text = String(src || '');
  return /^https?:/.test(text) ? text.replace(/[?#].*$/, '').replace(/=[^/=]*$|\/[^/]*\.(?:jpe?g|webp)$/, '') : text;
}

function startOutroCoverFlight(videoId) {
  endOldOutroFlight(videoId);
  // Once per song change: the card's place noted as it goes (after the flight began) must not start a
  // second one. Only for a few seconds: the same song coming round again later (a playlist on repeat)
  // flies again.
  if (!videoId || outroFlightRunning?.videoId === videoId) return;
  if (outroFlownVideoId === videoId && performance.now() - outroFlownAt < 8000) return;
  const from = outroFlightStart(videoId);
  if (!from) return;
  outroFlownVideoId = videoId;
  outroFlownAt = performance.now();
  // Nor onto the artwork melted into the window (全画面：溶かす): as large as that, the copy flew
  // over the title and the controls.
  const view = typeof practiceFullscreen !== 'undefined' && practiceFullscreen?.isConnected ? practiceFullscreen : null;
  if (view?.melt) return;
  if (typeof playerFeedbackEnabled === 'function' && !playerFeedbackEnabled()) return;
  const target = outroFlightTarget();
  const to = target?.img.getBoundingClientRect();
  if (!to || !outroCoverShows(target.img, to)) return;

  const ghost = createOutroGhost(from, target, to);
  // The card's cover leaves the card (it is the one flying). 「カード」's own row goes on to the song after.
  if (from.img?.isConnected && !from.stays) from.img.style.visibility = 'hidden';
  const shownSrc = () => target.img.currentSrc || target.img.src || '';
  const startSrc = shownSrc();
  const run = {videoId};
  outroFlightRunning = run;
  const showCover = fadeOutUnderGhost(target.host, () => void target.host.offsetWidth);
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    showCover();
    ghost.remove();
    if (outroFlightRunning === run) outroFlightRunning = null;
  };
  run.finish = finish;
  // Landed: wait until the big cover shows the new picture (up to 1.2 s), then the copy gives way. Often
  // the page has changed it before the flight began: then there is nothing to wait for.
  const land = () => {
    const landedAt = performance.now();
    const check = () => {
      if (ended) return;
      const src = shownSrc();
      const isNew = src !== startSrc || outroPicture(src) === outroPicture(from.src);
      const changed = src && isNew && target.img.complete && target.img.naturalWidth;
      if (!changed && performance.now() - landedAt <= 1200) {
        requestAnimationFrame(check);
        return;
      }
      showCover();
      ghost
        .animate([{opacity: 1}, {opacity: 0}], {duration: 180, easing: 'ease', fill: 'forwards'})
        .finished.then(finish, finish);
    };
    check();
  };
  // Only transform (and opacity) move: the graphics card runs those even while the page is busy with
  // the new song. Its corners and shadow animated too before, which only the page itself can draw:
  // with the page busy at the song change, the flight stopped for a moment and jumped ("かくっ").
  const move = `translate(${from.rect.left - to.left}px,${from.rect.top - to.top}px)`;
  const scale = `scale(${from.rect.width / to.width},${from.rect.height / to.height})`;
  const flight = ghost.animate([{transform: `${move} ${scale}`}, {transform: 'none'}], {
    duration: 640,
    easing: 'cubic-bezier(.22, .9, .25, 1.02)',
    fill: 'forwards'
  });
  flight.finished.then(land, finish);
}

// ---------- 次の曲までのカウントダウンバー ----------
// A thin bar along the card's bottom fills up until the song ends and the next one starts. One
// linear animation of transform: scaleX per card, run by the browser; it is only lined up again
// when the playback changes (play, pause, seek, speed), not at every frame.
let outroCountdownMedia = null;
const OUTRO_COUNTDOWN_EVENTS = ['play', 'pause', 'seeked', 'ratechange'];
function watchOutroCountdown(media) {
  if (media === outroCountdownMedia) return;
  for (const type of OUTRO_COUNTDOWN_EVENTS) outroCountdownMedia?.removeEventListener(type, syncOutroCountdown);
  outroCountdownMedia = media || null;
  for (const type of OUTRO_COUNTDOWN_EVENTS) outroCountdownMedia?.addEventListener(type, syncOutroCountdown);
}
function syncOutroCountdown() {
  const song = outroNextSong;
  const bars = document.querySelectorAll(
    ':is(.ytmls-outro-next:not(.is-leaving), .ytmls-am-upnext.is-outro) .ytmls-outro-next-bar'
  );
  if (!bars.length) return;
  const media = typeof getVideoElement === 'function' ? getVideoElement() : null;
  const duration = typeof getAuthoritativeDuration === 'function' ? Number(getAuthoritativeDuration(media)) : NaN;
  const time = typeof getAuthoritativePlaybackTime === 'function' ? Number(getAuthoritativePlaybackTime(media)) : NaN;
  const total = duration - Number(song?.from);
  const usable = song && Number.isFinite(total) && total >= 1 && Number.isFinite(time);
  for (const bar of bars) {
    bar.hidden = !usable;
    if (!usable || typeof bar.animate !== 'function') continue;
    if (!bar.ytmlsCountdown || bar.ytmlsCountdownTotal !== total) {
      bar.ytmlsCountdown?.cancel();
      bar.ytmlsCountdown = bar.animate([{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {
        duration: total * 1000,
        easing: 'linear',
        fill: 'both'
      });
      bar.ytmlsCountdownTotal = total;
    }
    const animation = bar.ytmlsCountdown;
    animation.currentTime = Math.max(0, Math.min(total, time - song.from)) * 1000;
    const rate = Number(media?.playbackRate);
    animation.playbackRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    if (media?.paused) animation.pause();
    else animation.play();
  }
}

// Pressing the card plays that song now: like the fullscreen ⏭ (apple-shell.js's controls), else
// YouTube Music's own next button.
function playOutroNextNow() {
  try {
    const controls =
      typeof fullscreenNowControls === 'function' ? fullscreenNowControls() : globalThis.ytmlsAppleControls;
    if (controls?.transport?.next) {
      controls.transport.next();
      return;
    }
  } catch (_) {}
  document.querySelector('ytmusic-player-bar .next-button')?.click();
  document.querySelector('ytmusic-miniplayer .ytmusicPlayerControlsNextButton button')?.click();
}
function buildOutroNextCard() {
  const card = document.createElement('div');
  card.className = 'ytmls-outro-next';
  // A button: pressing it (or Enter / Space on it) goes to the next song at once.
  card.setAttribute?.('role', 'button');
  card.tabIndex = 0;
  card.addEventListener?.('click', event => {
    event.stopPropagation();
    if (card.classList.contains('is-on')) playOutroNextNow();
  });
  card.addEventListener?.('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    if (card.classList.contains('is-on')) playOutroNextNow();
  });
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  const text = document.createElement('div');
  text.className = 'ytmls-outro-next-text';
  for (const name of ['label', 'title', 'line']) {
    const row = document.createElement('div');
    row.className = 'ytmls-outro-next-' + name;
    text.append(row);
  }
  const label = document.createElement('span');
  label.textContent = '次の曲';
  const lyrics = document.createElement('span');
  lyrics.className = 'ytmls-outro-next-lyrics';
  lyrics.hidden = true;
  text.firstChild.append(label, lyrics);
  card.lyricsTag = lyrics;
  const bar = document.createElement('div');
  bar.className = 'ytmls-outro-next-bar';
  card.append(img, text, bar);
  return card;
}

// 「カード」の形 already has a 次の曲 row under its controls (player-looks.js): the same song is not said a
// second time under the lyrics. That row gets 歌詞あり／なし and the time left instead.
let outroInUpNext = false;
function outroUpNextRow() {
  if (typeof document === 'undefined' || document.documentElement?.dataset?.ytmlsLookNext !== 'on') return null;
  const row = document.querySelector('.ytmls-am-upnext');
  return row && !row.hidden ? row : null;
}
function markOutroUpNext(row, song) {
  if (row.dataset.song === song.videoId) return false;
  if (!row.lyricsTag) {
    row.lyricsTag = document.createElement('span');
    row.lyricsTag.className = 'ytmls-outro-next-lyrics';
    row.querySelector('small').append(row.lyricsTag);
    const bar = document.createElement('div');
    bar.className = 'ytmls-outro-next-bar';
    row.append(bar);
  }
  row.classList.add('is-outro');
  row.dataset.song = song.videoId;
  // Kept now: at the song change the row is already on the song after, and its picture would fly instead.
  // (From the queue's own answer: the row's picture may not have changed to this song yet.)
  row.dataset.art = song.art || row.querySelector('img')?.src || '';
  if (/^https:/.test(song.art || '')) preloadOutroLargeCover(song.art);
  fillOutroNextLyrics(row, song);
  return true;
}
function unmarkOutroUpNext(except = null) {
  for (const row of document.querySelectorAll('.ytmls-am-upnext.is-outro')) {
    if (row === except) continue;
    noteOutroCardForFlight(row);
    row.classList.remove('is-outro');
    delete row.dataset.song;
    row.lyricsTag.hidden = true;
    const bar = row.querySelector('.ytmls-outro-next-bar');
    bar.ytmlsCountdown?.cancel();
    bar.ytmlsCountdown = null;
    bar.hidden = true;
  }
}

// Puts the card in the lyrics panel and, when open, the fullscreen view (it runs every frame from
// the fullscreen view's tracking: it does nothing once the card is there).
function placeOutroNextCards() {
  const song = outroNextSong;
  if (!song) return;
  const row = outroUpNextRow();
  outroInUpNext = Boolean(row);
  unmarkOutroUpNext(row);
  let placed = Boolean(row && markOutroUpNext(row, song));
  const panel = typeof panelEl !== 'undefined' ? panelEl : null;
  if (row) removeOutroCard(panel?.querySelector(':scope > .ytmls-outro-next:not(.is-leaving)'));
  const hosts = [row ? null : panel, typeof practiceFullscreen !== 'undefined' ? practiceFullscreen : null];
  for (const host of hosts) {
    if (!host?.isConnected) continue;
    let card = host.querySelector(':scope > .ytmls-outro-next');
    if (card?.dataset.song === song.videoId && !card.classList.contains('is-leaving')) continue;
    card?.remove();
    card = buildOutroNextCard();
    card.dataset.song = song.videoId;
    const [img, text] = card.children;
    img.hidden = !/^https:/.test(song.art || '');
    if (!img.hidden) {
      img.src = song.art;
      preloadOutroLargeCover(song.art);
    }
    text.children[1].textContent = song.artist ? `${song.title} — ${song.artist}` : song.title;
    card.setAttribute?.('aria-label', `次の曲を今すぐ再生：${text.children[1].textContent}`);
    text.children[2].textContent = song.line ? `「${song.line}」` : '';
    text.children[2].hidden = !song.line;
    fillOutroNextLyrics(card, song);
    host.append(card);
    // On the next frame, so the rise and fade-in run from the hidden state.
    requestAnimationFrame(() => {
      if (card.isConnected) card.classList.add('is-on');
    });
    placed = true;
  }
  if (placed) {
    syncOutroCountdown();
    showOutroTint(song);
  }
}

// The outro, with the next song's card showing: that song's cover colour seeps faintly into the
// background from two corners (bottom left, top right), over a few seconds, so the change to its own
// background is already under way when the song changes. One colour from a tiny copy of the cover
// (none if the picture cannot be read, e.g. no CORS); faded away when the card goes.
let outroTintKey = '';
let outroTintColor = '';
function outroTintHosts() {
  const page = typeof document !== 'undefined' ? document.querySelector('ytmusic-player-page') : null;
  return [page, typeof practiceFullscreen !== 'undefined' ? practiceFullscreen : null].filter(
    host => host?.isConnected
  );
}
function placeOutroTint(host, color) {
  // Not one still fading away (re-entering the outro within its 1.4 s): that one is about to be removed.
  let tint = host.querySelector(':scope > .ytmls-next-tint:not(.is-leaving)');
  if (!tint) {
    tint = document.createElement('div');
    tint.className = 'ytmls-next-tint';
    tint.setAttribute('aria-hidden', 'true');
    // Right after the background layers (z-index -1 at the back), so it lies over them and under the rest.
    const after = [...host.children]
      .slice(0, 8)
      .filter(child => getComputedStyle(child).zIndex === '-1')
      .at(-1);
    if (after) after.after(tint);
    else host.prepend(tint);
  }
  tint.style.setProperty('--ytmls-next-tint', color);
  requestAnimationFrame(() => {
    if (tint.isConnected) tint.classList.add('is-on');
  });
}
function showOutroTint(song) {
  if (typeof Image !== 'function' || typeof document === 'undefined') return;
  if (document.documentElement?.classList.contains('ytmls-extra-motion-disabled')) return;
  if (!/^https:/.test(song?.art || '')) return;
  const key = `${song.videoId}|${song.art}`;
  if (key === outroTintKey) {
    if (outroTintColor) for (const host of outroTintHosts()) placeOutroTint(host, outroTintColor);
    return;
  }
  outroTintKey = key;
  outroTintColor = '';
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.decoding = 'async';
  image.onload = () => {
    if (outroTintKey !== key || !nextSongDue()) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 12;
      const ctx = canvas.getContext('2d', {willReadFrequently: true});
      ctx.drawImage(image, 0, 0, 12, 12);
      const data = ctx.getImageData(0, 0, 12, 12).data;
      // Weighted toward the colourful pixels, so a mostly white or black cover still gives its colour.
      let r = 0;
      let g = 0;
      let b = 0;
      let w = 0;
      for (let i = 0; i < data.length; i += 4) {
        const max = Math.max(data[i], data[i + 1], data[i + 2]);
        const min = Math.min(data[i], data[i + 1], data[i + 2]);
        const weight = 0.15 + (max - min) / 255;
        r += data[i] * weight;
        g += data[i + 1] * weight;
        b += data[i + 2] * weight;
        w += weight;
      }
      if (!w) return;
      outroTintColor = outroTintTone(r / w, g / w, b / w);
      if (!outroTintColor) return;
      for (const host of outroTintHosts()) placeOutroTint(host, outroTintColor);
    } catch (_) {
      /* a picture without CORS cannot be read: no tint */
    }
  };
  image.src = song.art;
}
// A colour that adds colour without washing the background out: a mostly white cover gave a near
// white that turned the background milky. Its hue kept, saturation at least 45%, lightness 35-55%;
// '' for a cover with hardly any colour.
function outroTintTone(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const l0 = (max + min) / 2;
  const s0 = d ? d / (1 - Math.abs(2 * l0 - 1)) : 0;
  // Hardly any colour (a white, grey or black cover): no tint at all, rather than grey haze.
  if (s0 < 0.15) return '';
  const s = Math.max(0.45, Math.min(1, s0));
  const l = Math.min(0.55, Math.max(0.35, l0));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [r1, g1, b1].map(value => Math.round((value + m) * 255)).join(' ');
}
function hideOutroTint() {
  outroTintKey = '';
  outroTintColor = '';
  if (typeof document?.querySelectorAll !== 'function') return;
  for (const tint of document.querySelectorAll('.ytmls-next-tint')) {
    if (tint.classList.contains('is-leaving')) continue;
    tint.classList.add('is-leaving');
    tint.classList.remove('is-on');
    setTimeout(() => tint.remove(), 1400);
  }
}

function removeOutroCard(card) {
  if (!card || card.classList.contains('is-leaving')) return;
  noteOutroCardForFlight(card);
  card.classList.add('is-leaving');
  card.classList.remove('is-on');
  setTimeout(() => card.remove(), 400);
}
function hideOutroNextCards() {
  hideOutroTint();
  unmarkOutroUpNext();
  for (const card of document.querySelectorAll('.ytmls-outro-next')) removeOutroCard(card);
}
