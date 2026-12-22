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
function buildFullscreenNowPlaying(box) {
  const head = box.querySelector('.ytmls-full-head');
  if (!head) return;
  box.classList.add('ytmls-full-mac');
  const now = document.createElement('section');
  now.className = 'ytmls-full-now';
  now.setAttribute('aria-label', '再生中');
  head.replaceWith(now);
  now.append(head);

  const progress = document.createElement('div');
  progress.className = 'ytmls-full-progress';
  progress.setAttribute('role', 'slider');
  progress.setAttribute('aria-label', '再生位置');
  progress.tabIndex = 0;
  progress.innerHTML =
    '<span class="ytmls-full-progress-track"><span class="ytmls-full-progress-fill"></span></span><span class="ytmls-full-progress-times"><span class="ytmls-full-elapsed">0:00</span><span class="ytmls-full-remaining"></span></span>';
  let seeking = false;
  const ratioAt = event => {
    const rect = progress.querySelector('.ytmls-full-progress-track').getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  };
  const seekTo = ratio => {
    const media = getVideoElement();
    const duration = getAuthoritativeDuration(media);
    if (!Number.isFinite(duration) || duration <= 0) return;
    const id = getAuthoritativeVideoId();
    if (id) requestPlayerSeek(id, ratio * duration);
    else if (media) media.currentTime = ratio * duration;
  };
  progress.addEventListener('pointerdown', event => {
    seeking = true;
    progress.setPointerCapture?.(event.pointerId);
    progress.classList.add('is-seeking');
    progress.style.setProperty('--progress', String(ratioAt(event)));
    event.preventDefault();
  });
  progress.addEventListener('pointermove', event => {
    if (seeking) progress.style.setProperty('--progress', String(ratioAt(event)));
  });
  const finish = event => {
    if (!seeking) return;
    seeking = false;
    progress.classList.remove('is-seeking');
    seekTo(ratioAt(event));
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
      seekTo(Math.min(1, Math.max(0, (time + step) / duration)));
    }
  });
  box.nowSeeking = () => seeking;
  // Over the bar: the time and the lyric sung at that point, like the top bar's tip (apple-shell.js,
  // same look), above the track and right of the pointer so the pointer does not cover it.
  const tip = document.createElement('div');
  tip.className = 'ytmls-am-tip is-beside ytmls-full-tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.innerHTML = '<span class="ytmls-am-tip-time"></span><span class="ytmls-am-tip-lyric"></span>';
  box.append(tip);
  const showTip = event => {
    const media = getVideoElement();
    const duration = getAuthoritativeDuration(media);
    if (!Number.isFinite(duration) || duration <= 0) {
      tip.classList.remove('is-on');
      return;
    }
    const ratio = ratioAt(event);
    const time = ratio * duration;
    let lyric = '';
    try {
      lyric = globalThis.ytmlsLyricAt?.(time, duration) || '';
    } catch (_) {}
    const [timeEl, lyricEl] = tip.children;
    const text = fullscreenNowTime(time);
    if (timeEl.textContent !== text) timeEl.textContent = text;
    if (lyricEl.textContent !== lyric) lyricEl.textContent = lyric;
    lyricEl.hidden = !lyric;
    tip.classList.toggle('has-lyric', Boolean(lyric));
    const track = progress.querySelector('.ytmls-full-progress-track').getBoundingClientRect();
    const x = track.left + track.width * ratio;
    const gap = 32;
    const width = tip.offsetWidth;
    tip.style.left = `${Math.round(x + gap + width <= innerWidth - 8 ? x + gap : Math.max(8, x - gap - width))}px`;
    tip.style.top = `${Math.round(track.top - tip.offsetHeight - 10)}px`;
    tip.classList.add('is-on');
  };
  progress.addEventListener('pointermove', showTip);
  progress.addEventListener('pointerdown', showTip);
  progress.addEventListener('pointerleave', () => {
    if (!seeking) tip.classList.remove('is-on');
  });
  const hideTipAfterSeek = event => {
    if (!progress.matches(':hover')) tip.classList.remove('is-on');
    else showTip(event);
  };
  progress.addEventListener('pointerup', hideTipAfterSeek);
  progress.addEventListener('pointercancel', () => tip.classList.remove('is-on'));

  const transport = document.createElement('div');
  transport.className = 'ytmls-full-transport';
  const control = (name, label, fn) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ytmls-full-transport-${name}`;
    button.setAttribute('aria-label', label);
    button.innerHTML = fullscreenNowIcon(name);
    button.addEventListener('click', fn);
    transport.append(button);
    return button;
  };
  const run = name => () => {
    const controls = fullscreenNowControls();
    if (controls) {
      controls.transport[name]();
      return;
    }
    const media = getVideoElement();
    if (name === 'play' && media) {
      if (media.paused) media.play();
      else media.pause();
    }
  };
  // Shuffle and repeat at the two ends, like the Mac's full screen player (only with the Mac-style
  // screen's controls, which know how to press YouTube Music's own).
  const after = name => () => {
    run(name)();
    setTimeout(() => updateFullscreenNowPlaying(box, true), 250);
    setTimeout(() => updateFullscreenNowPlaying(box, true), 900);
  };
  if (fullscreenNowControls()?.transport?.shuffle) box.nowShuffle = control('shuffle', 'シャッフル', after('shuffle'));
  control('prev', '前へ', run('prev'));
  box.nowPlayButton = control('play', '再生', run('play'));
  control('next', '次へ', run('next'));
  if (fullscreenNowControls()?.transport?.repeat) box.nowRepeat = control('repeat', 'リピート', after('repeat'));

  now.append(progress, transport);
  const volume = fullscreenNowControls()?.createVolumeControl?.('ytmls-full-volume');
  if (volume) now.append(volume);
  // The next song of the queue, one quiet line under the controls (hidden when there is none).
  const upNext = document.createElement('p');
  upNext.className = 'ytmls-full-next';
  upNext.hidden = true;
  now.append(upNext);
  // A hairline along the bottom of the screen showing how far the song has got. It shows only while
  // the controls have faded away (ytmls-full-idle), so the end of the song can still be seen from
  // the corner of the eye. Off with the setting 全画面の進み具合の線 (sync fullscreenProgressLine).
  const timeline = document.createElement('div');
  timeline.className = 'ytmls-full-timeline';
  timeline.setAttribute('aria-hidden', 'true');
  box.append(timeline);
  box.nowTimeline = timeline;
  // The pointer near the bottom edge: the hairline stays, grows a little thicker over a faint full
  // track, and a press there jumps to that point of the song (ytmls-full-near-bottom, apple-shell.css).
  const timelineHit = document.createElement('div');
  timelineHit.className = 'ytmls-full-timeline-hit';
  timelineHit.setAttribute('aria-hidden', 'true');
  timelineHit.addEventListener('pointerdown', event => {
    if (box.dataset.timeline === 'off' || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = timelineHit.getBoundingClientRect();
    seekTo(Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))));
  });
  box.append(timelineHit);
  const nearBottom = event => {
    const near = event.type !== 'pointerleave' && event.clientY >= box.getBoundingClientRect().bottom - 48;
    if (box.classList.contains('ytmls-full-near-bottom') !== near) box.classList.toggle('ytmls-full-near-bottom', near);
  };
  box.addEventListener('pointermove', nearBottom, {passive: true});
  box.addEventListener('pointerleave', nearBottom, {passive: true});
  // Like the Mac's full screen player: the controls (and the pointer) fade away after a few still
  // seconds and come back as soon as the mouse moves or a key is pressed. Not while one is in use.
  // The timer lives on the box so closing can stop it (it kept itself going after the close and
  // held the closed full screen in memory).
  const wake = () => {
    if (box.classList.contains('ytmls-full-idle')) box.classList.remove('ytmls-full-idle');
    clearTimeout(box.idleTimer);
    // Closing makes the view inert first (practice.js closePracticeFullscreen, which also stops this
    // timer). Not "is it the open view": the first call comes while it is being built, before it is.
    if (box.inert) return;
    box.idleTimer = setTimeout(() => {
      if (box.inert || !box.isConnected) return;
      // Looked for inside, not matched with a :has() on the view: matching a :has() there marks it for the
      // browser to check again at every change inside, which restyled all of its lyrics each time.
      if (
        seeking ||
        box.querySelector('.ytmls-full-size:hover, .ytmls-full-now:hover, .ytmls-full-corner:hover, :focus-visible')
      ) {
        wake();
        return;
      }
      box.classList.add('ytmls-full-idle');
    }, 3000);
  };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel']) {
    box.addEventListener(type, wake, {passive: true});
  }
  // With the controls faded (ytmls-full-idle), the artwork and title glide down by half of what
  // faded under them, so what is left sits in the middle of the screen (apple-shell.css). The
  // distance is measured only when the left side changes size (not on every idle).
  // Off with the setting 止まったらジャケットを真ん中へ (sync fullscreenIdleCenter).
  if (typeof ResizeObserver === 'function') {
    // Sizes as laid out (offsetHeight), not as shown: measured on screen, the glide already down (a
    // change while idle) or the no-lyrics glide's scale made the distance too short.
    box.nowCenterObserver = new ResizeObserver(() => {
      const shift = `${Math.max(0, Math.round((now.offsetHeight - head.offsetHeight) / 2))}px`;
      if (now.style.getPropertyValue('--ytmls-idle-shift') !== shift) {
        now.style.setProperty('--ytmls-idle-shift', shift);
      }
      // On the view too: a song without lyrics moves its note (in the list, beside this column) up by it.
      if (box.style.getPropertyValue('--ytmls-idle-shift') !== shift) {
        box.style.setProperty('--ytmls-idle-shift', shift);
      }
    });
    box.nowCenterObserver.observe(now);
  }
  wake();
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
  const next = current ? items.slice(items.indexOf(current) + 1).find(item => text(item, '.song-title')) : null;
  if (!next) return '';
  const artist = text(next, '.byline').split(/[•·]/)[0].trim();
  return `${text(next, '.song-title')}${artist ? ` — ${artist}` : ''}`;
}
function updateFullscreenNowPlaying(box, now = false) {
  const progress = box.querySelector('.ytmls-full-progress');
  if (!progress) return;
  // Once a second or so (the loop runs five times a second): the next song, shuffle and repeat.
  if (now || !(box.nowSlowAt > performance.now())) {
    box.nowSlowAt = performance.now() + 1000;
    const upNext = box.querySelector('.ytmls-full-next');
    if (upNext) {
      const next = fullscreenNextSong();
      const label = next ? `次の曲：${next}` : '';
      if (upNext.textContent !== label) upNext.textContent = label;
      if (upNext.hidden !== !next) upNext.hidden = !next;
    }
    const controls = fullscreenNowControls();
    if (box.nowShuffle && controls) {
      const on = Boolean(controls.shuffleOn?.());
      if (box.nowShuffle.hidden !== !controls.hasShuffle?.()) box.nowShuffle.hidden = !controls.hasShuffle?.();
      if (box.nowShuffle.classList.contains('is-active') !== on) box.nowShuffle.classList.toggle('is-active', on);
      const label = `シャッフル：${on ? 'オン' : 'オフ'}`;
      if (box.nowShuffle.getAttribute('aria-label') !== label) {
        box.nowShuffle.setAttribute('aria-label', label);
        box.nowShuffle.setAttribute('aria-pressed', String(on));
      }
    }
    if (box.nowRepeat && controls) {
      const mode = controls.repeatMode?.() || 'off';
      if (box.nowRepeat.hidden !== !controls.hasRepeat?.()) box.nowRepeat.hidden = !controls.hasRepeat?.();
      if (box.nowRepeat.dataset.mode !== mode) {
        box.nowRepeat.dataset.mode = mode;
        box.nowRepeat.innerHTML = fullscreenNowIcon(mode === 'one' ? 'repeatOne' : 'repeat');
        box.nowRepeat.classList.toggle('is-active', mode !== 'off');
        box.nowRepeat.setAttribute('aria-pressed', String(mode !== 'off'));
      }
      const label = {off: 'リピート：オフ', all: 'リピート：すべて', one: 'リピート：1曲'}[mode];
      if (box.nowRepeat.getAttribute('aria-label') !== label) {
        box.nowRepeat.setAttribute('aria-label', label);
      }
    }
  }
  const media = getVideoElement();
  const duration = getAuthoritativeDuration(media);
  const time = getAuthoritativePlaybackTime(media);
  const known = Number.isFinite(duration) && duration > 0 && Number.isFinite(time);
  if (!box.nowSeeking?.()) {
    const ratio = (known ? Math.min(1, Math.max(0, time / duration)) : 0).toFixed(4);
    if (progress.style.getPropertyValue('--progress') !== ratio) progress.style.setProperty('--progress', ratio);
    // Moved by the compositor (a transform), five times a second with a short linear glide between.
    const line = box.nowTimeline;
    const scale = `scaleX(${ratio})`;
    if (line && line.style.transform !== scale) line.style.transform = scale;
  }
  const timelineOn = STATE.fullscreenProgressLine === false ? 'off' : 'on';
  if (box.dataset.timeline !== timelineOn) box.dataset.timeline = timelineOn;
  const idleCenter = STATE.fullscreenIdleCenter === false ? 'off' : 'on';
  if (box.dataset.idleCenter !== idleCenter) box.dataset.idleCenter = idleCenter;
  const elapsed = known ? fullscreenNowTime(time) : '0:00';
  const remaining = known ? `-${fullscreenNowTime(duration - time)}` : '';
  const elapsedEl = progress.querySelector('.ytmls-full-elapsed');
  const remainingEl = progress.querySelector('.ytmls-full-remaining');
  if (elapsedEl.textContent !== elapsed) elapsedEl.textContent = elapsed;
  if (remainingEl.textContent !== remaining) remainingEl.textContent = remaining;
  const valueText = known ? `${elapsed} / ${fullscreenNowTime(duration)}` : '';
  if (progress.getAttribute('aria-valuetext') !== valueText) progress.setAttribute('aria-valuetext', valueText);
  const playing = Boolean(media && !media.paused);
  const button = box.nowPlayButton;
  // On the view too, for the styles of the paused look (without :has(), which restyled every lyric).
  if (box.dataset.playing !== String(playing)) box.dataset.playing = String(playing);
  if (button && button.dataset.playing !== String(playing)) {
    button.dataset.playing = String(playing);
    button.innerHTML = fullscreenNowIcon(playing ? 'pause' : 'play');
    const label = playing ? '一時停止' : '再生';
    button.setAttribute('aria-label', label);
  }
}
