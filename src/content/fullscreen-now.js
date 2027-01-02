// ---------- 全画面歌詞ビュー：Mac の「再生中」画面 ----------
// Left: large artwork, title and artist, the song position, playback buttons and volume.
// Right: the lyrics. Buttons go through apple-shell.js (YouTube Music's own hidden buttons and
// the player's volume); without it they fall back to the <video>.
function fullscreenNowControls() {
  return globalThis.ytmlsAppleControls || null;
}
function fullscreenNowIcon(name) {
  const icons = fullscreenNowControls()?.icons;
  if (icons?.[name]) return icons[name];
  const paths = {
    play: '<path d="M8 5.2v13.6l11-6.8z"/>',
    pause: '<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>',
    prev: '<path d="M11.5 6v12L3.5 12zm9 0v12l-8-6z"/>',
    next: '<path d="M12.5 6v12l8-6zm-9 0v12l8-6z"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${paths[name] || ''}</svg>`;
}
function fullscreenNowTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function fullscreenNowPart(tag, className, attributes = {}, html = '') {
  const el = document.createElement(tag);
  el.className = className;
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  el.innerHTML = html;
  return el;
}

// The parts hang on the view (box.now…), so updateFullscreenNowPlaying finds them and closing can stop them.
function buildFullscreenNowPlaying(box) {
  const head = box.querySelector('.ytmls-full-head');
  if (!head) return;
  box.classList.add('ytmls-full-mac');
  const now = fullscreenNowPart('section', 'ytmls-full-now', {'aria-label': '再生中'});
  head.replaceWith(now);
  now.append(head);
  addFullscreenStar(box, head);
  const progress = createFullscreenProgress(box);
  addFullscreenProgressTip(box, progress, progress.querySelector('.ytmls-full-progress-track'));
  now.append(progress, createFullscreenTransport(box));
  const volume = fullscreenNowControls()?.createVolumeControl?.('ytmls-full-volume');
  const foot = fullscreenNowPart('div', 'ytmls-full-foot');
  if (volume) foot.append(volume);
  foot.append(createFullscreenVideoButtons(box));
  now.append(foot);
  // The next song of the queue, one quiet line under the controls (hidden when there is none).
  const upNext = fullscreenNowPart('p', 'ytmls-full-next');
  upNext.hidden = true;
  now.append(upNext);
  addFullscreenTimeline(box);
  fadeFullscreenControlsWhenStill(box);
  measureFullscreenIdleShift(box, now, head);
  box.wakeControls();
  updateFullscreenNowPlaying(box);
  const loop = () => {
    if (practiceFullscreen !== box || box.inert) return;
    updateFullscreenNowPlaying(box);
    // Five times a second, not every frame: the bar and the times barely move between frames.
    box.nowTimer = setTimeout(() => {
      box.nowFrame = requestAnimationFrame(loop);
    }, 200);
  };
  box.nowFrame = requestAnimationFrame(loop);
}

// How far along an element the pointer is: 0 (left end) to 1.
function pointerRatio(event, element) {
  const rect = element.getBoundingClientRect();
  return Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
}

function fullscreenSeekTo(ratio) {
  const media = getVideoElement();
  const duration = getAuthoritativeDuration(media);
  if (!Number.isFinite(duration) || duration <= 0) return;
  const id = getAuthoritativeVideoId();
  if (id) requestPlayerSeek(id, ratio * duration);
  else if (media) media.currentTime = ratio * duration;
}

// The song position: press or drag, or ← → for 5 seconds.
function createFullscreenProgress(box) {
  const progress = fullscreenNowPart(
    'div',
    'ytmls-full-progress',
    {role: 'slider', 'aria-label': '再生位置'},
    '<span class="ytmls-full-progress-track"><span class="ytmls-full-progress-fill"></span></span><span class="ytmls-full-progress-times"><span class="ytmls-full-elapsed">0:00</span><span class="ytmls-full-remaining"></span></span>'
  );
  progress.tabIndex = 0;
  const track = progress.querySelector('.ytmls-full-progress-track');
  let seeking = false;
  box.nowSeeking = () => seeking;
  const show = event => progress.style.setProperty('--progress', String(pointerRatio(event, track)));
  progress.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    seeking = true;
    progress.setPointerCapture?.(event.pointerId);
    progress.classList.add('is-seeking');
    show(event);
    event.preventDefault();
  });
  progress.addEventListener('pointermove', event => {
    if (seeking) show(event);
  });
  const finish = event => {
    if (!seeking) return;
    seeking = false;
    progress.classList.remove('is-seeking');
    // Broken off (the browser took the touch over): the song stays where it is, and so does the bar.
    if (event.type === 'pointercancel') updateFullscreenNowPlaying(box);
    else fullscreenSeekTo(pointerRatio(event, track));
  };
  progress.addEventListener('pointerup', finish);
  progress.addEventListener('pointercancel', finish);
  progress.addEventListener('keydown', event => {
    const step = {ArrowRight: 5, ArrowLeft: -5}[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const media = getVideoElement();
    const duration = getAuthoritativeDuration(media);
    const time = getAuthoritativePlaybackTime(media);
    if (Number.isFinite(duration) && duration > 0 && Number.isFinite(time)) {
      fullscreenSeekTo(Math.min(1, Math.max(0, (time + step) / duration)));
    }
  });
  return progress;
}

// Over the bar: the time and the lyric sung at that point, like the top bar's tip (apple-shell.js,
// same look), above the track and right of the pointer so the pointer does not cover it.
function addFullscreenProgressTip(box, progress, track) {
  const tip = fullscreenNowPart(
    'div',
    'ytmls-am-tip is-beside ytmls-full-tip',
    {'aria-hidden': 'true'},
    '<span class="ytmls-am-tip-time"></span><span class="ytmls-am-tip-lyric"></span>'
  );
  box.append(tip);
  const [timeEl, lyricEl] = tip.children;
  const hide = () => tip.classList.remove('is-on');
  const show = event => {
    const duration = getAuthoritativeDuration(getVideoElement());
    if (!Number.isFinite(duration) || duration <= 0) {
      hide();
      return;
    }
    const ratio = pointerRatio(event, track);
    const time = ratio * duration;
    let lyric = '';
    try {
      lyric = globalThis.ytmlsLyricAt?.(time, duration) || '';
    } catch (_) {}
    const text = fullscreenNowTime(time);
    if (timeEl.textContent !== text) timeEl.textContent = text;
    if (lyricEl.textContent !== lyric) lyricEl.textContent = lyric;
    lyricEl.hidden = !lyric;
    tip.classList.toggle('has-lyric', Boolean(lyric));
    const rect = track.getBoundingClientRect();
    const x = rect.left + rect.width * ratio;
    const gap = 32;
    const width = tip.offsetWidth;
    tip.style.left = `${Math.round(x + gap + width <= innerWidth - 8 ? x + gap : Math.max(8, x - gap - width))}px`;
    tip.style.top = `${Math.round(rect.top - tip.offsetHeight - 10)}px`;
    tip.classList.add('is-on');
  };
  progress.addEventListener('pointermove', show);
  progress.addEventListener('pointerdown', show);
  progress.addEventListener('pointerleave', () => {
    if (!box.nowSeeking()) hide();
  });
  progress.addEventListener('pointerup', event => {
    if (progress.matches(':hover')) show(event);
    else hide();
  });
  progress.addEventListener('pointercancel', hide);
}

function pressFullscreenTransport(name) {
  const controls = fullscreenNowControls();
  if (controls) {
    controls.transport[name]();
    return;
  }
  const media = getVideoElement();
  if (name !== 'play' || !media) return;
  if (media.paused) media.play();
  else media.pause();
}

// お気に入り beside the title, as on the page (only with the Mac-style screen, which knows how to press it).
function addFullscreenStar(box, head) {
  if (!fullscreenNowControls()?.toggleLike) return;
  const star = fullscreenNowPart('button', 'ytmls-full-star', {type: 'button', 'aria-label': 'お気に入り（高評価）'});
  star.hidden = true;
  star.addEventListener('click', () => {
    star.pressedAt = performance.now();
    fullscreenNowControls()?.toggleLike();
    for (const wait of [80, 250, 900]) setTimeout(() => updateFullscreenStar(box), wait);
  });
  star.addEventListener('animationend', () => star.classList.remove('is-pop'));
  box.nowStar = star;
  head.append(star);
}
function updateFullscreenStar(box) {
  const controls = fullscreenNowControls();
  const star = box.nowStar;
  if (!star || !controls) return;
  setHiddenIfNew(star, !controls.hasLike());
  const liked = String(controls.isLiked());
  if (star.dataset.on === liked) return;
  // Turned on by a press here: the small pop of the page's star.
  if (liked === 'true' && performance.now() - (star.pressedAt ?? -Infinity) < 3000) star.classList.add('is-pop');
  star.dataset.on = liked;
  star.innerHTML = fullscreenNowIcon(liked === 'true' ? 'starFilled' : 'star');
  star.setAttribute('aria-pressed', liked);
}

function createFullscreenTransport(box) {
  const transport = fullscreenNowPart('div', 'ytmls-full-transport');
  const add = (name, label, press = () => pressFullscreenTransport(name)) => {
    const attributes = {type: 'button', 'aria-label': label};
    const button = fullscreenNowPart('button', `ytmls-full-transport-${name}`, attributes, fullscreenNowIcon(name));
    button.addEventListener('click', press);
    transport.append(button);
    return button;
  };
  // Shuffle and repeat at the two ends, like the Mac's full screen player (only with the Mac-style
  // screen's controls, which know how to press YouTube Music's own).
  const addMode = (name, label) => {
    if (!fullscreenNowControls()?.transport?.[name]) return undefined;
    return add(name, label, () => {
      pressFullscreenTransport(name);
      for (const wait of [0, 160, 900]) setTimeout(() => updateFullscreenNowPlaying(box, true), wait);
    });
  };
  box.nowShuffle = addMode('shuffle', 'シャッフル');
  // 前へ／次へ: the arrows slide the way they skip, and a hold runs through the song, as in the toolbar.
  const addSkip = (name, label, direction) => {
    const button = add(name, label, () => {
      fullscreenNowControls()?.swapIcon?.(button, name, name);
      pressFullscreenTransport(name);
    });
    fullscreenNowControls()?.bindHoldScan?.(button, direction);
  };
  addSkip('prev', '前へ', -1);
  box.nowPlayButton = add('play', '再生');
  addSkip('next', '次へ', 1);
  box.nowRepeat = addMode('repeat', 'リピート');
  return transport;
}

// A hairline along the bottom of the screen showing how far the song has got. It shows only while
// the controls have faded away (ytmls-full-idle), so the end of the song can still be seen from
// the corner of the eye.
function addFullscreenTimeline(box) {
  box.nowTimeline = fullscreenNowPart('div', 'ytmls-full-timeline', {'aria-hidden': 'true'});
  // The pointer near the bottom edge: the hairline stays, grows a little thicker over a faint full
  // track, and a press there jumps to that point of the song (ytmls-full-near-bottom, apple-shell.css).
  const hit = fullscreenNowPart('div', 'ytmls-full-timeline-hit', {'aria-hidden': 'true'});
  hit.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    fullscreenSeekTo(pointerRatio(event, hit));
  });
  box.append(box.nowTimeline, hit);
  addFullscreenProgressTip(box, hit, hit);
  const nearBottom = event => {
    const near = event.type !== 'pointerleave' && event.clientY >= box.getBoundingClientRect().bottom - 48;
    if (box.classList.contains('ytmls-full-near-bottom') !== near) box.classList.toggle('ytmls-full-near-bottom', near);
  };
  box.addEventListener('pointermove', nearBottom, {passive: true});
  box.addEventListener('pointerleave', nearBottom, {passive: true});
}

// Like the Mac's full screen player: the controls (and the pointer) fade away after a few still
// seconds. They come back when the mouse comes near them or a key is pressed: moving it over the lyrics
// shows only the pointer (ytmls-full-pointer), and the artwork stays in the middle. Not while one is in use.
// The timer lives on the box so closing can stop it (it kept itself going after the close and
// held the closed full screen in memory).
function fadeFullscreenControlsWhenStill(box) {
  // Looked for inside, not matched with a :has() on the view: matching a :has() there marks it for the
  // browser to check again at every change inside, which restyled all of its lyrics each time.
  // The artwork is no control: the pointer rests on it after a press on the page's artwork opened the
  // view, and the controls stayed for good.
  const inUse = () =>
    box.nowSeeking() ||
    // (Resting on the corners' buttons, or focus left on them, is no use: they fade as well, data-still.)
    box.moreMenu?.open ||
    box.queue ||
    box.querySelector('.ytmls-full-now :focus-visible') ||
    (box.querySelector('.ytmls-full-now:hover') && !box.querySelector('.ytmls-full-cover:hover'));
  const wake = () => {
    if (box.classList.contains('ytmls-full-idle')) box.classList.remove('ytmls-full-idle', 'ytmls-full-pointer');
    clearTimeout(box.idleTimer);
    // Closing makes the view inert first (practice.js closePracticeFullscreen, which also stops this
    // timer). Not "is it the open view": the first call comes while it is being built, before it is.
    if (box.inert) return;
    box.idleTimer = setTimeout(() => {
      if (box.inert || !box.isConnected) return;
      if (inUse()) wake();
      else box.classList.add('ytmls-full-idle');
    }, 3000);
  };
  const NEAR = 48;
  const nearControls = event => {
    const now = box.querySelector('.ytmls-full-now');
    // A finger cannot come near first.
    if (!now || event.pointerType === 'touch') return true;
    const {clientX: x, clientY: y} = event;
    // The artwork stands outside the controls' box; melted into the window, it goes on under the lyrics.
    const lyrics = box.querySelector('.ytmls-full-list')?.getBoundingClientRect().left ?? Infinity;
    return [now, box.querySelector('.ytmls-full-cover')].some(el => {
      const {left, right: end, top, bottom} = el?.getBoundingClientRect() || {};
      const right = el === now ? end : Math.min(end, lyrics);
      return right > left && x >= left - NEAR && x <= right + NEAR && y >= top - NEAR && y <= bottom + NEAR;
    });
  };
  const pointed = event => {
    if (box.inert) return;
    if (!box.classList.contains('ytmls-full-idle') || nearControls(event)) {
      wake();
      return;
    }
    if (!box.classList.contains('ytmls-full-pointer')) box.classList.add('ytmls-full-pointer');
    clearTimeout(box.idleTimer);
    box.idleTimer = setTimeout(() => {
      // Resting on the "…" menu, say: the pointer stays.
      if (inUse()) pointed(event);
      else box.classList.remove('ytmls-full-pointer');
    }, 3000);
  };
  box.wakeControls = wake;
  box.addEventListener('keydown', wake, {passive: true});
  for (const type of ['pointermove', 'pointerdown', 'wheel']) box.addEventListener(type, pointed, {passive: true});
}

// With the controls faded (ytmls-full-idle), what stays (the artwork, with the title in the forms card
// and title) glides to the middle of the screen (--ytmls-idle-shift), and the note of a song without
// lyrics comes up to it (--ytmls-note-shift). Measured only when one of them changes size, not on every idle.
function measureFullscreenIdleShift(box, now, head) {
  if (typeof ResizeObserver !== 'function') return;
  const cover = head.querySelector('.ytmls-full-cover');
  const list = box.querySelector('.ytmls-full-list');
  // Places as laid out (offset…), not as shown: measured on screen, the glide already down (a change
  // while idle) or the no-lyrics glide's scale made the distance wrong.
  box.nowCenterObserver = new ResizeObserver(() => {
    const top = now.offsetTop + head.offsetTop;
    let down;
    if (cover?.offsetHeight && !box.melt) {
      const from = top + cover.offsetTop;
      // bar: the title goes with the bar (without lyrics it stands under the artwork, and stays).
      // card: the title moves up a little (apple-shell.css).
      const under = {bar: cover.offsetTop + cover.offsetHeight, card: head.offsetHeight - 16};
      const to =
        top +
        ((box.dataset.noLyrics === 'true' && box.dataset.look === 'bar' ? null : under[box.dataset.look]) ??
          head.offsetHeight);
      down = (box.clientHeight - from - to) / 2;
      const up = list ? list.offsetTop - to - down - 22 : 0;
      box.style.setProperty('--ytmls-note-shift', `${Math.max(0, Math.round(up))}px`);
    } else {
      // Over the video or the melted artwork only the title is left: down to where the controls ended.
      down = now.offsetHeight - head.offsetHeight - (box.dataset.look === 'card' ? 22 : 14);
    }
    box.style.setProperty('--ytmls-idle-shift', `${Math.round(down)}px`);
  });
  for (const el of [box, now, cover, list]) if (el) box.nowCenterObserver.observe(el);
}

// The next song of the queue (次に再生): the item after the playing one.
function fullscreenNextSong() {
  const text = (el, selector) =>
    String(el?.querySelector(selector)?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
  // Not the hidden video version that follows each song (#counterpart-renderer): the same song.
  const items = [...document.querySelectorAll('ytmusic-player-queue-item')].filter(
    item => !item.closest('#counterpart-renderer')
  );
  const title = STATE.lastDisplayedTitle || '';
  const marked = items.filter(item => item.hasAttribute('selected'));
  const current = marked.find(item => title && text(item, '.song-title') === title) || marked[0];
  let next = current ? items.slice(items.indexOf(current) + 1).find(item => text(item, '.song-title')) : null;
  // すべてリピート: after the last song of the queue comes its first, not the suggestions under it.
  const suggested = item => Boolean(item?.closest('#automix-contents'));
  if (current && !suggested(current) && (!next || suggested(next)) && outroRepeatMode() === 'all') {
    next = items[0] === current ? null : items[0];
  }
  if (!next) return '';
  const artist = text(next, '.byline').split(/[•·]/)[0].trim();
  return `${text(next, '.song-title')}${artist ? ` — ${artist}` : ''}`;
}
// Everything below runs five times a second: a value is written only when it is another one.
function setTextIfNew(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
function setAttributeIfNew(el, name, value) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
function setHiddenIfNew(el, hidden) {
  if (el.hidden !== hidden) el.hidden = hidden;
}
function setDataIfNew(el, name, value) {
  if (el.dataset[name] !== value) el.dataset[name] = value;
}

function updateFullscreenModes(box) {
  const controls = fullscreenNowControls();
  if (!controls) return;
  const {nowShuffle: shuffle, nowRepeat: repeat} = box;
  if (shuffle) {
    const on = Boolean(controls.shuffleOn?.());
    setHiddenIfNew(shuffle, !controls.hasShuffle?.());
    if (shuffle.classList.contains('is-active') !== on) shuffle.classList.toggle('is-active', on);
    setAttributeIfNew(shuffle, 'aria-label', `シャッフル：${on ? 'オン' : 'オフ'}`);
    setAttributeIfNew(shuffle, 'aria-pressed', String(on));
  }
  if (repeat) {
    const mode = controls.repeatMode?.() || 'off';
    setHiddenIfNew(repeat, !controls.hasRepeat?.());
    if (repeat.dataset.mode !== mode) {
      repeat.dataset.mode = mode;
      repeat.innerHTML = fullscreenNowIcon(mode === 'one' ? 'repeatOne' : 'repeat');
      repeat.classList.toggle('is-active', mode !== 'off');
      repeat.setAttribute('aria-pressed', String(mode !== 'off'));
    }
    const label = {off: 'リピート：オフ', all: 'リピート：すべて', one: 'リピート：1曲'}[mode];
    setAttributeIfNew(repeat, 'aria-label', label);
  }
}

function updateFullscreenTimes(box, progress, media) {
  const duration = getAuthoritativeDuration(media);
  const time = getAuthoritativePlaybackTime(media);
  const known = Number.isFinite(duration) && duration > 0 && Number.isFinite(time);
  if (!box.nowSeeking?.()) {
    const ratio = (known ? Math.min(1, Math.max(0, time / duration)) : 0).toFixed(4);
    if (progress.style.getPropertyValue('--progress') !== ratio) progress.style.setProperty('--progress', ratio);
    // Moved by the compositor (a transform), five times a second with a short linear glide between.
    const line = box.nowTimeline;
    const scale = `scaleX(${Number(ratio)})`; // read back without its last zeros
    if (line && line.style.transform !== scale) line.style.transform = scale;
  }
  const elapsed = known ? fullscreenNowTime(time) : '0:00';
  setTextIfNew(progress.querySelector('.ytmls-full-elapsed'), elapsed);
  setTextIfNew(progress.querySelector('.ytmls-full-remaining'), known ? `-${fullscreenNowTime(duration - time)}` : '');
  setAttributeIfNew(progress, 'aria-valuetext', known ? `${elapsed} / ${fullscreenNowTime(duration)}` : '');
}

function updateFullscreenNowPlaying(box, now = false) {
  const progress = box.querySelector('.ytmls-full-progress');
  if (!progress) return;
  // Once a second or so (the loop runs five times a second): the next song, shuffle and repeat.
  if (now || !(box.nowSlowAt > performance.now())) {
    box.nowSlowAt = performance.now() + 1000;
    const upNext = box.querySelector('.ytmls-full-next');
    if (upNext) {
      // Not at the end of the song too, while the card under the lyrics shows it.
      const next = box.querySelector(':scope > .ytmls-outro-next:not(.is-leaving)') ? '' : fullscreenNextSong();
      setTextIfNew(upNext, next ? `次の曲：${next}` : '');
      setHiddenIfNew(upNext, !next);
      setDataIfNew(box, 'next', String(Boolean(next)));
    }
    updateFullscreenStar(box);
    updateFullscreenModes(box);
    updateFullscreenVideoButtons(box);
    if (box.queueHandle) updateFullscreenQueue(box);
  }
  const media = getVideoElement();
  updateFullscreenTimes(box, progress, media);
  // The form of the title and the controls (全画面：操作の形), with the artwork and over the video alike.
  setDataIfNew(box, 'look', STATE.fullscreenVideoLook || 'bar');
  placeFullscreenCover(box);
  updateFullscreenPlayState(box);
}
function updateFullscreenPlayState(box) {
  const controls = fullscreenNowControls();
  const media = getVideoElement();
  // Between two songs it still counts as playing (now-playing.js, songPlaying).
  const playing = Boolean(media && (!media.paused || controls?.songPlaying?.()));
  // On the view too, for the styles of the paused look (without :has(), which restyled every lyric).
  setDataIfNew(box, 'playing', String(playing));
  const button = box.nowPlayButton;
  if (!button || button.dataset.playing === String(playing)) return;
  const first = !button.dataset.playing;
  button.dataset.playing = String(playing);
  const icon = playing ? 'pause' : 'play';
  if (!first && controls?.swapIcon) controls.swapIcon(button, icon);
  else button.innerHTML = fullscreenNowIcon(icon);
  button.setAttribute('aria-label', playing ? '一時停止' : '再生');
}
// The moment it is played or stopped (now-playing.js calls it), not up to 0.2 s later with the loop.
globalThis.ytmlsFullscreenPlayState = () => {
  if (practiceFullscreen && !practiceFullscreen.inert) updateFullscreenPlayState(practiceFullscreen);
};
