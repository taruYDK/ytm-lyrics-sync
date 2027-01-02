// ---------- now playing ----------
// YouTube Music's own arrow opens and closes the playing screen; without it, its player bar does.
function pressPageToggle() {
  if (!press(barButton('page'))) playerBar()?.click();
}
function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function updateProgress() {
  const media = video;
  if (!ui.progressFill || !media) return;
  const {time, duration} = playbackPosition();
  const ratio = Number.isFinite(duration) && duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
  // Written only when it changes: this runs every frame while a song plays, and setting even the
  // same text replaces the text and makes the browser lay the page out again on every frame
  // (a big YouTube Music page made that the main cost of playing).
  // (A thousandth of the bar is half a pixel. Under the fullscreen lyrics it is not seen at all.)
  // (Number: the browser gives 0.120 back as 0.12, and the two never matched.)
  const transform = `scaleX(${Number(ratio.toFixed(3))})`;
  if (root.classList.contains('ytmls-fullscreen-still')) return;
  if (!seeking && ui.progressFill.style.transform !== transform) ui.progressFill.style.transform = transform;
  const elapsed = formatTime(time);
  if (ui.elapsed.textContent !== elapsed) setText(ui.elapsed, elapsed);
  const remaining = Number.isFinite(duration) && duration > 0 ? `-${formatTime(duration - time)}` : '';
  if (ui.remaining.textContent !== remaining) setText(ui.remaining, remaining);
  updateLcdLyric(time, duration);
}

// The lyric being sung, one line under the title, while the Now Playing page (and so the lyrics)
// is closed: browsing the home page or a playlist, the words can still be followed. A new line
// slides up into place. Only with timed lyrics of the playing song (ytmlsLyricAt, content.js).
function updateLcdLyric(time, duration) {
  if (!ui.lyric || !ui.lcd) return;
  let text = '';
  if (!root.classList.contains('ytmls-am-page-open') && !root.classList.contains('ytmls-fullscreen-open')) {
    try {
      text = String(globalThis.ytmlsLyricAt?.(time, duration) || '');
    } catch (_) {}
  }
  const on = Boolean(text);
  if (ui.lcd.classList.contains('has-lyric') !== on) ui.lcd.classList.toggle('has-lyric', on);
  if (!on || ui.lyric.textContent === text) return;
  const first = !ui.lyric.textContent;
  ui.lyric.textContent = text;
  if (
    first ||
    typeof ui.lyric.animate !== 'function' ||
    root.classList.contains('ytmls-extra-motion-disabled') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  ui.lyric.animate(
    [
      {transform: 'translateY(70%)', opacity: 0},
      {transform: 'none', opacity: 1}
    ],
    {duration: 320, easing: 'cubic-bezier(.2, .9, .3, 1)'}
  );
}

function progressLoop(...args) {
  const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
  try {
    return progressLoopMeasured(...args);
  } finally {
    if (started) globalThis.ytmlsPerfAdd?.('toolbar progress frames', performance.now() - started);
  }
}
function progressLoopMeasured() {
  progressFrame = 0;
  progressTimer = 0;
  updateProgress();
  // Five times a second is enough: the bar moves about a pixel a second and the times change once a
  // second. Every frame (60 times a second) was work that happened only while a song played.
  if (video && !video.paused && !document.hidden && root.classList.contains('ytmls-am')) {
    progressTimer = setTimeout(() => {
      progressTimer = 0;
      progressFrame = requestAnimationFrame(progressLoop);
    }, 200);
  }
}
function startProgress() {
  if (!progressFrame && !progressTimer) progressFrame = requestAnimationFrame(progressLoop);
}

// Icons that change shape the way Apple's do: the old one shrinks away, then the new one grows in its
// place with a small overshoot (from = how it leaves: 'shrink', or a direction for 次へ/前へ). One after
// the other: ‖ and ▶ seen at once were a blur of both.
// Both lie in the button's one grid cell for the moment; the old one is removed after.
function swapIcon(button, html, from = 'shrink') {
  const old = button.querySelector(':scope > svg:not(.ytmls-icon-old)');
  button.querySelectorAll(':scope > .ytmls-icon-old').forEach(el => el.remove());
  if (!old || motionStill() || typeof old.animate !== 'function') {
    button.innerHTML = html;
    return;
  }
  // Pressed again before it had grown in: it leaves from as it is now.
  const {transform, opacity} = getComputedStyle(old);
  old.classList.add('ytmls-icon-old');
  old.setAttribute('aria-hidden', 'true');
  button.insertAdjacentHTML('beforeend', html);
  const icon = button.lastElementChild;
  const shift = from === 'next' ? 7 : from === 'prev' ? -7 : 0;
  const out = shift
    ? [
        {transform: 'none', opacity: 1},
        {transform: `translateX(${shift}px)`, opacity: 0}
      ]
    : [
        {transform, opacity},
        {transform: 'scale(.55)', opacity: 0}
      ];
  const into = shift
    ? [
        {transform: `translateX(${-shift}px)`, opacity: 0},
        {transform: 'none', opacity: 1}
      ]
    : [
        {transform: 'scale(.55)', opacity: 0},
        {transform: 'scale(1.07)', opacity: 1, offset: 0.55},
        {transform: 'none', opacity: 1}
      ];
  const leave = shift
    ? {duration: 180, easing: 'cubic-bezier(.4, 0, .9, .5)', fill: 'forwards'}
    : {duration: 90, easing: 'ease-in', fill: 'forwards'};
  old.animate(out, leave).onfinish = () => old.remove();
  icon.animate(into, {
    duration: shift ? 300 : 260,
    delay: shift ? 60 : 85,
    easing: 'cubic-bezier(.2, .9, .3, 1)',
    fill: 'backwards'
  });
}
// Between two songs the player stands still for a moment (the end of one, the next one loading). Nobody
// stopped it: it still counts as playing for up to 2 s, or ‖ turned to ▶ and back on every song, and the
// artwork shrank and grew with it.
let betweenAt = -Infinity;
let skipAt = -Infinity; // 前へ／次へ pressed
let stillKnown = false; // why it stands still is known (its event has come)
let countsAsPlaying = false;
function songPlaying() {
  if (!video) return false;
  if (!video.paused) {
    stillKnown = false;
    countsAsPlaying = true;
  } else if (countsAsPlaying) {
    const now = performance.now();
    // Looked at before the event came, which says why: that takes a moment only.
    if (!stillKnown) noteBetween(now - 1800);
    countsAsPlaying = now - betweenAt < 2000;
  }
  return countsAsPlaying;
}
// The next song is on its way: it ended, another is being loaded, or 前へ／次へ was pressed just now
// (前へ may only start the same song again: that is known in a moment).
function betweenSongs() {
  const now = performance.now();
  return now - betweenAt < 1500 || now - skipAt < 400;
}
function noteBetween(at) {
  stillKnown = true;
  betweenAt = at;
}
function noteStill(type) {
  const now = performance.now();
  // A stop by hand shows at once.
  if (type === 'pause') noteBetween(video.ended || now - skipAt < 1500 ? now : -Infinity);
  // A new song put into the player: no "pause" is sent for it.
  else if (type === 'emptied' && video.paused) noteBetween(now);
}
function updatePlayState() {
  if (!ui.play) return;
  const playing = songPlaying();
  // Only when it changes: refresh() calls this every 700ms, and replacing the icon each time
  // rebuilt the SVG and made the browser recheck styles and layout of the toolbar.
  if (ui.play.dataset.playing !== String(playing)) {
    const first = !ui.play.dataset.playing;
    ui.play.dataset.playing = String(playing);
    if (first) ui.play.innerHTML = playing ? ICONS.pause : ICONS.play;
    else swapIcon(ui.play, playing ? ICONS.pause : ICONS.play);
    ui.play.setAttribute('aria-label', playing ? '一時停止' : '再生');
  }
  // The Now Playing page's artwork floats up while a song plays and settles back when paused
  // (apple-shell.css). Only once something has been seen playing or paused (no media: unchanged).
  if (video) root.classList.toggle('ytmls-am-paused', !playing);
  if (video && !video.paused) startProgress();
  else updateProgress();
}

function bindVideo() {
  const media = currentVideo();
  if (media === video) return;
  if (video) {
    for (const type of ['play', 'pause', 'timeupdate', 'durationchange', 'emptied']) {
      video.removeEventListener(type, onMediaEvent);
    }
  }
  video = media;
  if (video) {
    // Another player for the next song.
    if (video.paused) noteBetween(performance.now());
    for (const type of ['play', 'pause', 'timeupdate', 'durationchange', 'emptied']) {
      video.addEventListener(type, onMediaEvent);
    }
  }
  if (video && !video.ytmlsSeekWatch) {
    video.ytmlsSeekWatch = true;
    video.addEventListener('seeked', () => {
      songChange.at = 0;
    });
  }
  updatePlayState();
}
function onMediaEvent(event) {
  if (['play', 'pause', 'emptied'].includes(event.type)) {
    noteStill(event.type);
    updatePlayState();
    globalThis.ytmlsFullscreenPlayState?.();
  } else updateProgress();
}

// Long titles and artist lines glide sideways under the pointer, like the Mac's now-playing
// display (the full text, then back), instead of staying cut off with "…".
let scrollTextGeneration = 0;
addEventListener('resize', () => {
  scrollTextGeneration += 1;
});
function setScrollingText(holder, text) {
  let inner = holder.firstElementChild;
  if (!inner) {
    inner = document.createElement('span');
    inner.className = 'ytmls-am-scroll';
    holder.replaceChildren(inner);
  }
  // Measured again only when the text or the window changes (reading the width every refresh made
  // the browser lay the page out each time).
  if (inner.textContent === text && holder.dataset.measuredFor === String(scrollTextGeneration)) return;
  if (inner.textContent !== text) inner.textContent = text;
  holder.dataset.measuredFor = String(scrollTextGeneration);
  // Read just after the next frame is drawn, when the page's layout is already done: read inside the
  // frame, it made the browser lay the page out early (on every song change, with the new song's
  // parts all changing). Only the hover glide uses it, a moment later is fine.
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (!inner.isConnected) return;
      const over = inner.scrollWidth - holder.clientWidth;
      holder.classList.toggle('is-long', over > 2);
      holder.style.setProperty('--ytmls-am-scroll', `${-Math.ceil(Math.max(0, over))}px`);
      holder.style.setProperty('--ytmls-am-scroll-time', `${Math.min(14, Math.max(4, over / 28 + 3)).toFixed(1)}s`);
    }, 0)
  );
}
// A new song in the now-playing display: the old title and artist slide up and away while the new
// ones come up from below, instead of the text simply changing. A copy of the old text is laid over
// the same place for the slide (the LCD clips it) and removed after. Not for the first song, nor
// with アニメーション off or reduced motion.
let lcdTitle = '';
// Songs changing quickly one after another (skipping through a list): the text and artwork simply
// change, without their slide and crossfade each time (that was work on every skip for nothing seen).
// The new song's artwork is crossfaded only within a moment of a calm title change (songAnimUntil).
let lastTitleChangeAt = -Infinity;
let songAnimUntil = 0;
function slideNowPlaying(title) {
  // (A moment with no title between two songs is not a song: the slide goes from the last one.)
  if (!title) return;
  const was = lcdTitle;
  lcdTitle = title;
  const info = ui.title?.parentElement;
  if (!was || was === title || !info || motionStill() || typeof info.animate !== 'function') return;
  const now = performance.now();
  const calm = now - lastTitleChangeAt > 700;
  lastTitleChangeAt = now;
  songAnimUntil = calm ? now + 1500 : 0;
  if (!calm) {
    info.parentElement.querySelectorAll(':scope > .ytmls-am-info-old').forEach(old => old.remove());
    return;
  }
  info.parentElement.querySelectorAll(':scope > .ytmls-am-info-old').forEach(old => old.remove());
  const old = info.cloneNode(true);
  old.classList.add('ytmls-am-info-old');
  old.removeAttribute('id');
  old.setAttribute('aria-hidden', 'true');
  old.inert = true;
  info.after(old);
  old.animate(
    [
      {transform: 'none', opacity: 1},
      {transform: 'translateY(-14px)', opacity: 0}
    ],
    {duration: 260, easing: 'cubic-bezier(.4, 0, .9, .4)', fill: 'forwards'}
  ).onfinish = () => old.remove();
  info.animate(
    [
      {transform: 'translateY(14px)', opacity: 0},
      {transform: 'none', opacity: 1}
    ],
    {duration: 460, delay: 60, easing: 'cubic-bezier(.3, 1.3, .5, 1)', fill: 'backwards'}
  );
}
// A new song's artwork in the now-playing display: the old picture stays on top until the new one
// has loaded, then fades away while the new one settles in from a slight zoom.
function swapArtwork(art) {
  const had = ui.art.getAttribute('src');
  ui.art.parentElement?.querySelectorAll(':scope > .ytmls-am-art-old').forEach(el => el.remove());
  if (
    !had ||
    ui.art.hidden ||
    motionStill() ||
    typeof ui.art.animate !== 'function' ||
    performance.now() > songAnimUntil
  ) {
    ui.art.setAttribute('src', art);
    return;
  }
  const old = ui.art.cloneNode();
  old.classList.add('ytmls-am-art-old');
  old.removeAttribute('id');
  old.alt = '';
  old.setAttribute('aria-hidden', 'true');
  ui.art.after(old);
  ui.art.setAttribute('src', art);
  const settle = () => {
    if (!old.isConnected) return;
    old.animate([{opacity: 1}, {opacity: 0}], {duration: 320, easing: 'ease-out', fill: 'forwards'}).onfinish = () =>
      old.remove();
    ui.art.animate([{transform: 'scale(1.12)'}, {transform: 'none'}], {
      duration: 520,
      easing: 'cubic-bezier(.2, .8, .3, 1)'
    });
  };
  const loaded = typeof ui.art.decode === 'function' ? ui.art.decode() : Promise.resolve();
  Promise.race([loaded, new Promise(resolve => setTimeout(resolve, 1500))]).then(settle, settle);
}
function updateNowPlaying() {
  if (!ui.lcd) return;
  const bar = playerBar();
  const title = bar?.querySelector(BAR_TITLE)?.textContent.trim() || '';
  const byline = (bar?.querySelector(BAR_BYLINE)?.textContent || '')
    .split(/[•·]/)
    .map(part => part.trim())
    .filter(Boolean);
  const subtitle = byline.slice(0, 2).join(' — ');
  const img = bar?.querySelector('img.image, .thumbnail-image-wrapper img, img');
  const art = img?.currentSrc || img?.src || '';
  ui.lcd.classList.toggle('is-empty', !title);
  const liked = isLiked();
  setHidden(ui.star, !likeButton());
  ui.star.classList.toggle('is-on', liked);
  if (ui.star.dataset.on !== String(liked)) {
    // Turned on by a press here: a small pop (not when a new song is simply already a favourite).
    const pop = liked && ui.star.dataset.on === 'false' && Date.now() - Number(ui.star.dataset.pressedAt || 0) < 3000;
    ui.star.dataset.on = String(liked);
    if (pop) {
      ui.star.classList.remove('is-pop');
      void ui.star.offsetWidth;
      ui.star.classList.add('is-pop');
    }
    ui.star.innerHTML = liked ? ICONS.starFilled : ICONS.star;
    ui.star.setAttribute('aria-pressed', String(liked));
  }
  syncVolumeControls();
  slideNowPlaying(title);
  setScrollingText(ui.title, title);
  setScrollingText(ui.subtitle, subtitle);
  if (art && ui.art.getAttribute('src') !== art) swapArtwork(art);
  setHidden(ui.art, !art || !title);
  for (const name of ['shuffle', 'repeat']) setHidden(ui[name], !barButton(name));
  syncShuffleRepeat();
  const avatar = q('ytmusic-nav-bar ytmusic-settings-button img');
  const avatarSrc = avatar?.currentSrc || avatar?.src || '';
  if (avatarSrc && /^https:/.test(avatarSrc)) {
    let img = ui.account.querySelector('img');
    if (!img) {
      img = document.createElement('img');
      img.alt = '';
      ui.account.replaceChildren(img);
    }
    if (img.getAttribute('src') !== avatarSrc) img.setAttribute('src', avatarSrc);
  } else if (!ui.account.firstElementChild) {
    ui.account.innerHTML = ICONS.account;
  }
  setHidden(ui.account, !q('ytmusic-nav-bar ytmusic-settings-button'));
}

// The title, artist and artwork change here the moment YouTube Music's own bar has the new song, not
// up to 0.7 s later at the next refresh.
let barWatch = null;
let watchedBar = [];
function watchBar() {
  if (typeof MutationObserver === 'undefined') return;
  const bar = playerBar();
  const parts = [BAR_TITLE, BAR_BYLINE, 'img.image, .thumbnail-image-wrapper img, img'].map(part =>
    bar?.querySelector(part)
  );
  if (barWatch && parts.every((el, i) => el === watchedBar[i])) return;
  watchedBar = parts;
  barWatch?.disconnect();
  barWatch = new MutationObserver(() => {
    updateNowPlaying();
    // The queue moves on about the same time, before or after this.
    for (const wait of [0, 200]) setTimeout(() => updateUpNext(root.dataset.ytmlsPlayerLook || ''), wait);
  });
  const [title, byline, img] = parts;
  for (const text of [title, byline]) {
    if (text) barWatch.observe(text, {childList: true, characterData: true, subtree: true});
  }
  if (img) barWatch.observe(img, {attributes: true, attributeFilter: ['src']});
}

// 次の曲・前の曲をのぞく: resting the mouse on the toolbar's 次へ / 前へ shows that song (artwork, title,
// artist) on a small glass card under it. Read from the queue (the song after or before the one playing)
// only when it shows; nothing when the queue has none there.
let peekEl = null;
let peekTimer = 0;
let peekAnchor = null;
function besideInQueue(step) {
  const queue = document.querySelector('ytmusic-player-queue') || document;
  // The video version of each song sits next to it, hidden (#counterpart-renderer): not a next song.
  const items = [...queue.querySelectorAll('ytmusic-player-queue-item')].filter(
    item => !item.closest('#counterpart-renderer')
  );
  const at = items.findIndex(item => item.hasAttribute('selected'));
  let next = at >= 0 ? items[at + step] : null;
  // すべてリピート: after the last song of the queue comes its first, not the suggestions under it.
  const suggested = item => Boolean(item?.closest('#automix-contents'));
  if (step > 0 && at > 0 && repeatMode() === 'all' && !suggested(items[at]) && (!next || suggested(next)))
    next = items[0];
  const title = next?.querySelector('.song-title')?.textContent.trim();
  if (!title) return null;
  const artist = (next.querySelector('.byline')?.textContent || '').split(/[•·]/)[0].trim();
  const img = next.querySelector('img');
  return {title, artist, art: img?.currentSrc || img?.src || ''};
}
function hidePeek() {
  clearTimeout(peekTimer);
  peekEl?.classList.remove('is-on');
}
// 前へ goes back to the start of the song first, once it has played for more than five seconds
// (YouTube Music's own rule): only the second press is the song before.
const RESTART_AFTER = 5;
function peekLabel(step, title) {
  if (step > 0) return '次に再生';
  const place = globalThis.ytmlsSkipBackPlace?.(title);
  if (place) return `前の曲（${formatTime(place)} から）`;
  return playbackPosition().time > RESTART_AFTER ? '2回押すと前の曲' : '前の曲';
}
function showPeek(anchor, step) {
  // On the card the next song is always there (player-looks.js).
  if (step > 0 && ui.upnext?.offsetWidth) return;
  const next = besideInQueue(step);
  if (!next || !anchor.isConnected) return;
  if (!peekEl || !peekEl.isConnected) {
    peekEl = document.createElement('div');
    peekEl.className = 'ytmls-am-peek';
    peekEl.setAttribute('aria-hidden', 'true');
    peekEl.innerHTML =
      '<img alt=""><div><div class="ytmls-am-peek-label"></div><div class="ytmls-am-peek-title"></div><div class="ytmls-am-peek-artist"></div></div>';
    document.body.append(peekEl);
  }
  const [img, text] = peekEl.children;
  img.hidden = !/^https:/.test(next.art);
  if (!img.hidden && img.getAttribute('src') !== next.art) img.setAttribute('src', next.art);
  text.children[0].textContent = peekLabel(step, next.title);
  text.children[1].textContent = next.title;
  text.children[2].textContent = next.artist;
  text.children[2].hidden = !next.artist;
  const rect = anchor.getBoundingClientRect();
  const width = peekEl.offsetWidth;
  peekEl.style.left = `${Math.round(Math.min(innerWidth - width - 8, Math.max(8, rect.left + rect.width / 2 - width / 2)))}px`;
  // Under the button, or above it where the window ends (player-looks.js).
  const below = rect.bottom + 16;
  const fits = below + peekEl.offsetHeight <= innerHeight - 8;
  peekEl.style.top = `${Math.round(fits ? below : rect.top - 12 - peekEl.offsetHeight)}px`;
  peekAnchor = anchor;
  peekEl.classList.add('is-on');
}
function bindPeek(el, step) {
  el.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => showPeek(el, step), 450);
  });
  for (const type of ['pointerleave', 'pointerdown']) el.addEventListener(type, hidePeek);
  return el;
}
function seekFromPointer(event) {
  const rect = ui.progress.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  ui.progressFill.style.transform = `scaleX(${ratio})`;
  // Where the glass knob sits while the bar is held (apple-shell.css, スイッチとスライダーのガラスの動き).
  ui.progress.style.setProperty('--ytmls-seek', ratio.toFixed(4));
  return ratio;
}
// The time at the pointer, under the LCD: while the pointer is over the progress bar or drags it.
function progressTip(event, hideAfter = 0) {
  const {duration} = playbackPosition();
  if (!Number.isFinite(duration) || duration <= 0) {
    hideTip();
    return;
  }
  const rect = ui.progress.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  const lcd = ui.lcd.getBoundingClientRect();
  // The lyric sung at that point (content.js), beside the pointer so the pointer does not hide it.
  let lyric = '';
  try {
    lyric = globalThis.ytmlsLyricAt?.(ratio * duration, duration) || '';
  } catch (_) {}
  const y = tipAbove(ui.progress) ?? lcd.bottom + 6;
  showTip(formatTime(ratio * duration), rect.left + rect.width * ratio, y, hideAfter, ui.progress, {
    lyric,
    beside: true
  });
}
function bindProgress() {
  let held = null;
  ui.progress.addEventListener('pointerleave', () => {
    if (!seeking) hideTip();
  });
  ui.progress.addEventListener('pointerdown', event => {
    const {duration} = playbackPosition();
    if (event.button !== 0) return;
    if (!Number.isFinite(duration) || duration <= 0) return;
    seeking = true;
    held = barPlace(ui.progress);
    ui.progress.setPointerCapture?.(event.pointerId);
    ui.progress.classList.add('is-seeking');
    seekFromPointer(event);
    progressTip(event);
    event.preventDefault();
  });
  ui.progress.addEventListener('pointermove', event => {
    if (seeking && barMoved(ui.progress, held)) finish(event);
    else if (seeking) seekFromPointer(event);
    if (event.pointerType !== 'touch' || seeking) progressTip(event);
  });
  const finish = event => {
    if (!seeking) return;
    seeking = false;
    ui.progress.classList.remove('is-seeking');
    // Broken off (the browser took the touch over, or the bar went elsewhere): the song stays where it is.
    if (event.type === 'pointercancel' || barMoved(ui.progress, held)) {
      updateProgress();
      hideTip();
      return;
    }
    const ratio = seekFromPointer(event);
    const {duration} = playbackPosition();
    if (Number.isFinite(duration) && duration > 0) seekPlayback(ratio * duration);
    updateProgress();
    if (event.pointerType === 'touch' || !ui.progress.matches(':hover')) {
      progressTip(event, 600);
    }
  };
  ui.progress.addEventListener('pointerup', finish);
  ui.progress.addEventListener('pointercancel', finish);
}

// Open the Now Playing page and, if asked, one of its tabs (lyrics / up next).
function playerPageOpen() {
  return Boolean(layoutEl()?.hasAttribute('player-page-open'));
}
// The page behind, laid out and the pictures in view decoded, before the Now Playing page closes
// over it. Begun as soon as the pointer comes onto the now-playing display (toolbar.js): begun at
// the press, the page stood still for a moment before it moved. Kept for a few seconds.
let behindReady = null;
let behindReadyAt = -Infinity;
function readyBehind() {
  if (behindReady && performance.now() - behindReadyAt < 4000) return behindReady;
  let pictures = [];
  try {
    const behind = behindPage();
    void behind?.offsetHeight;
    pictures = [...(behind?.querySelectorAll('img') || [])]
      .filter(img => {
        if (!(img.currentSrc || img.src) || img.complete === false) return false;
        const r = img.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      })
      .slice(0, 48);
  } catch (_) {}
  behindReadyAt = performance.now();
  behindReady = Promise.allSettled(pictures.map(img => img.decode?.()));
  return behindReady;
}
// Close the Now Playing page (YouTube Music's own ⌄ button sits in its hidden player bar).
function closePlayerPage() {
  if (!playerPageOpen()) return false;
  // The pages behind are not drawn while it is open (content-visibility, apple-shell.css). Bring
  // them back first, while the page still covers them, and close two frames later: drawing a big
  // home page in the first frame of the closing motion made it stutter.
  // The first closes were still heavy: the page behind had to be laid out again and its pictures
  // decoded in the middle of the motion (nothing of it was ready yet). So that work is done first,
  // while the Now Playing page still covers it: its layout at once, and the pictures in view decoded
  // (at most a short wait), and only then does the page start to close.
  markPageMoving();
  requestAnimationFrame(() => {
    Promise.race([readyBehind(), new Promise(resolve => setTimeout(resolve, 100))]).then(() =>
      requestAnimationFrame(() => {
        // The motion's light styles last from here (the wait above came out of their time).
        markPageMoving();
        if (playerPageOpen()) pressPageToggle();
      })
    );
  });
  return true;
}
// Opening and closing in other ways (YouTube Music's own buttons, Esc): mark the motion at once,
// not at the next refresh, so the moving background rests for all of it.
// (watchPlayerPage's observer on the layout does it, along with fitting the page.)
// The now-playing display opens the Now Playing page, and closes it again, like the Mac.
// YouTube Music opens its account menu under its own (hidden) avatar, far from ours: the menu is
// placed under our account button instead, its right edge lined up with the button's
// (apple-shell.css reads these two numbers). Measured when the button is pressed and on resizing.
function placeAccountMenu() {
  const box = document.querySelector('#ytmls-am .ytmls-am-account')?.getBoundingClientRect();
  if (!box?.width) return;
  root.style.setProperty('--ytmls-am-account-top', `${Math.round(box.bottom + 8)}px`);
  root.style.setProperty('--ytmls-am-account-right', `${Math.max(8, Math.round(innerWidth - box.right))}px`);
}
addEventListener('resize', () => {
  if (root.style.getPropertyValue('--ytmls-am-account-top')) placeAccountMenu();
});
// Closing: YouTube Music hides its menus at once (display: none on their dropdown). The moment it
// does, the dropdown is kept showing for 200 ms (not clickable) while the menu shrinks back the way
// it grew and fades; then it is let go. Opened again meanwhile, the closing is dropped. For the
// account menu (watched from the first time our account button opens it) and the song menus (⋮ and
// right click; watched from the first click that opens one).
const MENU_CLOSE_MS = 200;
const watchedDropdowns = new WeakSet();
// tries: the first time, YouTube Music builds the menu a moment after the press (it loads it).
function watchMenuClosing(menuSelector, tries = 8) {
  const dropdown = [...document.querySelectorAll('tp-yt-iron-dropdown')].find(d => d.querySelector(menuSelector));
  if (!dropdown) {
    if (tries > 0) setTimeout(() => watchMenuClosing(menuSelector, tries - 1), 150);
    return;
  }
  if (watchedDropdowns.has(dropdown)) return;
  watchedDropdowns.add(dropdown);
  let open = dropdown.style.display !== 'none';
  let closing = null;
  dropdown.ytmlsMenuClosing = () => Boolean(closing);
  const finish = () => {
    const run = closing;
    closing = null;
    run?.animation.cancel();
    dropdown.style.removeProperty('pointer-events');
  };
  // While it closes, our display (block, important) holds it: YouTube Music changing other styles
  // keeps it, its own display over ours means it was opened again (or hidden again: held on).
  const held = () =>
    dropdown.style.display === 'block' && dropdown.style.getPropertyPriority('display') === 'important';
  new MutationObserver(() => {
    const hidden = dropdown.style.display === 'none';
    if (closing) {
      if (hidden) {
        dropdown.style.setProperty('display', 'block', 'important');
      } else if (!held()) {
        finish();
        open = true;
      }
      return;
    }
    if (!hidden) {
      if (!open && menuSelector === 'ytmusic-menu-popup-renderer') {
        // The button that opened it (pressed just before), for closing it with a second press.
        songMenuOpener = lastPress && performance.now() - lastPress.at < 1500 ? lastPress.el : null;
        requestAnimationFrame(() => requestAnimationFrame(() => noteSongMenu(dropdown)));
      }
      open = true;
      return;
    }
    if (!open) return;
    open = false;
    const menu = dropdown.querySelector(menuSelector);
    const still =
      root.classList.contains('ytmls-extra-motion-disabled') || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!menu || still || typeof menu.animate !== 'function') return;
    closing = {animation: null};
    dropdown.style.setProperty('display', 'block', 'important');
    dropdown.style.pointerEvents = 'none';
    closing.animation = menu.animate(
      [
        {opacity: 1, transform: 'none'},
        {opacity: 0, transform: 'scale(.9) translateY(-6px)'}
      ],
      {duration: MENU_CLOSE_MS, easing: 'cubic-bezier(.4, 0, .7, .2)', fill: 'forwards'}
    );
    const run = closing;
    run.animation.onfinish = () => {
      if (closing !== run) return;
      finish();
      dropdown.style.display = 'none';
    };
  }).observe(dropdown, {attributes: true, attributeFilter: ['style']});
}
// For 診断情報 (Song menu:): what the last song menu held when it opened, its rows (name, height,
// text) and any part that takes room with no text in it (an empty gap was reported in the menu).
function noteSongMenu(dropdown) {
  try {
    const menu = (dropdown || document).querySelector('ytmusic-menu-popup-renderer');
    if (!menu) return;
    const name = el =>
      `${el.localName}${el.id ? `#${el.id}` : ''}${[...el.classList]
        .slice(0, 2)
        .map(c => `.${c}`)
        .join('')}`;
    const tree = (el, depth) =>
      name(el) +
      (depth && el.children.length
        ? `{${[...el.children]
            .slice(0, 5)
            .map(child => tree(child, depth - 1))
            .join(',')}}`
        : '');
    const h = el => Math.round(el.getBoundingClientRect().height);
    const list = menu.querySelector('tp-yt-paper-listbox, #items, [role="menu"], [role="listbox"]') || menu;
    const rows = [...list.children].map(
      el => `${name(el)}:${h(el)}:${(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 8) || '∅'}`
    );
    const empty = [...menu.querySelectorAll('*')]
      .filter(
        el =>
          el.localName !== 'yt-icon' && h(el) >= 12 && !(el.textContent || '').trim() && !el.querySelector('svg, img')
      )
      .filter((el, _, all) => !all.includes(el.parentElement))
      .slice(0, 4)
      .map(el => {
        const cs = getComputedStyle(el);
        return `${tree(el, 2)} h=${h(el)} disp=${cs.display} minh=${cs.minHeight} pad=${cs.padding} hidden=${el.hidden} style=${String(el.getAttribute('style') || '-').slice(0, 60)} parent=${name(el.parentElement)}`;
      });
    return (globalThis.ytmlsSongMenuDebug =
      `${dropdown ? 'opened' : 'now (not seen opening)'} in=${menu.parentElement ? name(menu.parentElement) : '-'}<${menu.closest('tp-yt-iron-dropdown') ? 'iron-dropdown' : 'no iron-dropdown'}> rows=[${rows.join(' | ')}] empty=[${empty.join(' ; ') || 'none'}]`.slice(
        0,
        2500
      ));
  } catch (error) {
    return (globalThis.ytmlsSongMenuDebug = `error ${String(error?.message || error).slice(0, 80)}`);
  }
}
// The song menus open from YouTube Music's own ⋮ buttons and right clicks: after a click, once,
// until their dropdown is found (then nothing more is looked up).
// For the diagnostics when no opening was seen: the menu as it is in the page now.
globalThis.ytmlsNoteSongMenu = () => noteSongMenu(null);
// YouTube Music builds the menu a little after the press (the first time it loads it): looked for
// a few times after a click (a query of the page's few dropdowns each time); once found, its
// closing is watched, and each time it is seen open its rows are noted for the diagnostics.
let songMenuDropdown = null;
let songMenuOpener = null;
let lastPress = null;
let closeByToggle = false;
const findSongMenu = event => {
  const el = event?.target?.closest?.('button, yt-icon-button, tp-yt-paper-icon-button, [role="button"]');
  if (el) lastPress = {el, at: performance.now()};
  if (!root.classList.contains('ytmls-am')) return;
  for (const wait of [60, 350, 900]) {
    setTimeout(() => {
      const dropdown = [...document.querySelectorAll('tp-yt-iron-dropdown')].find(d =>
        d.querySelector('ytmusic-menu-popup-renderer')
      );
      if (!dropdown) return;
      if (songMenuDropdown !== dropdown) {
        songMenuDropdown = dropdown;
        watchMenuClosing('ytmusic-menu-popup-renderer', 0);
        // Found already open (its first opening, before it was watched): opened by this press.
        if (dropdown.style.display !== 'none') songMenuOpener = lastPress?.el || null;
      }
      if (dropdown.style.display !== 'none' && dropdown.getClientRects().length) noteSongMenu(dropdown);
    }, wait);
  }
};
document.addEventListener('click', findSongMenu, true);
document.addEventListener('contextmenu', findSongMenu, true);
// A second press on the ⋮ button that opened a song menu closes it (it closed for a moment and then
// opened again). The press is kept from YouTube Music (it would open the menu again) and the menu
// is closed the way a press elsewhere closes it: YouTube Music's own "tap outside", sent to the page.
const songMenuShown = () =>
  songMenuDropdown?.isConnected && songMenuDropdown.style.display !== 'none' && !songMenuDropdown.ytmlsMenuClosing?.();
addEventListener(
  'pointerdown',
  event => {
    closeByToggle =
      event.button === 0 &&
      root.classList.contains('ytmls-am') &&
      songMenuShown() &&
      Boolean(songMenuOpener?.isConnected && songMenuOpener.contains(event.target));
  },
  true
);
// (Touch events only stopped: their listeners on the window are passive, a preventDefault there
// only warns.)
const swallow = event => {
  if (closeByToggle && event.isTrusted) {
    event.stopImmediatePropagation();
    if (event.type.startsWith('mouse')) event.preventDefault();
  }
};
for (const type of ['mousedown', 'mouseup', 'touchstart', 'touchend']) addEventListener(type, swallow, true);
// A press let go off the button gives no click: the mark goes with that press (else a later click,
// even from the keyboard, would have been taken as the second press).
const dropToggle = () => {
  if (closeByToggle) {
    setTimeout(() => {
      closeByToggle = false;
    }, 0);
  }
};
addEventListener('pointerup', dropToggle, true);
addEventListener('pointercancel', dropToggle, true);
addEventListener(
  'click',
  event => {
    if (!closeByToggle || !event.isTrusted) return;
    closeByToggle = false;
    event.stopImmediatePropagation();
    event.preventDefault();
    const dropdown = songMenuDropdown;
    try {
      document.body.dispatchEvent(new CustomEvent('tap', {bubbles: true, composed: true}));
    } catch (_) {}
    try {
      document.body.dispatchEvent(new MouseEvent('click', {bubbles: true, composed: true}));
    } catch (_) {}
    // Still open (the page did not take it): hidden here, the closing animation still plays.
    setTimeout(() => {
      if (dropdown === songMenuDropdown && songMenuShown()) dropdown.style.display = 'none';
    }, 120);
  },
  true
);
function togglePlayerPage() {
  if (!closePlayerPage()) openPlayerPage();
}
function openPlayerPage() {
  const layout = layoutEl();
  const open = layout?.hasAttribute('player-page-open');
  // As on closing: the "moving" styles (no blur while it moves) first, the press two frames later,
  // so their work is not done in the first frame of the motion.
  if (!open) {
    markPageMoving();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!layoutEl()?.hasAttribute('player-page-open')) {
          pressPageToggle();
        }
      })
    );
  }
}
