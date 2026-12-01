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
 const paths = {play: '<path d="M8 5.2v13.6l11-6.8z"/>', pause: '<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>', prev: '<path d="M11.5 6v12L3.5 12zm9 0v12l-8-6z"/>', next: '<path d="M12.5 6v12l8-6zm-9 0v12l8-6z"/>'};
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
 progress.innerHTML = '<span class="ytmls-full-progress-track"><span class="ytmls-full-progress-fill"></span></span><span class="ytmls-full-progress-times"><span class="ytmls-full-elapsed">0:00</span><span class="ytmls-full-remaining"></span></span>';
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
 progress.addEventListener('pointerdown', event => { seeking = true; progress.setPointerCapture?.(event.pointerId); progress.classList.add('is-seeking'); progress.style.setProperty('--progress', String(ratioAt(event))); event.preventDefault(); });
 progress.addEventListener('pointermove', event => { if (seeking) progress.style.setProperty('--progress', String(ratioAt(event))); });
 const finish = event => { if (!seeking) return; seeking = false; progress.classList.remove('is-seeking'); seekTo(ratioAt(event)); };
 progress.addEventListener('pointerup', finish);
 progress.addEventListener('pointercancel', finish);
 progress.addEventListener('keydown', event => {
  const step = {ArrowRight: 5, ArrowLeft: -5}[event.key];
  if (step === undefined) return;
  event.preventDefault(); event.stopPropagation();
  const media = getVideoElement(), duration = getAuthoritativeDuration(media), time = getAuthoritativePlaybackTime(media);
  if (Number.isFinite(duration) && duration > 0 && Number.isFinite(time)) seekTo(Math.min(1, Math.max(0, (time + step) / duration)));
 });
 box.nowSeeking = () => seeking;

 const transport = document.createElement('div');
 transport.className = 'ytmls-full-transport';
 const control = (name, label, fn) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `ytmls-full-transport-${name}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = fullscreenNowIcon(name);
  button.addEventListener('click', fn);
  transport.append(button);
  return button;
 };
 const run = name => () => {
  const controls = fullscreenNowControls();
  if (controls) { controls.transport[name](); return; }
  const media = getVideoElement();
  if (name === 'play' && media) media.paused ? media.play() : media.pause();
 };
 control('prev', '前へ', run('prev'));
 box.nowPlayButton = control('play', '再生', run('play'));
 control('next', '次へ', run('next'));

 now.append(progress, transport);
 const volume = fullscreenNowControls()?.createVolumeControl?.('ytmls-full-volume');
 if (volume) now.append(volume);
 // The controls come out from the side the mouse goes to, and go again a few seconds after it
 // leaves: top edge → close, text size and alignment; bottom edge (or over the controls) →
 // position, playback and volume; right edge → the next songs and where the lyrics are from. In the
 // middle of the screen nothing comes out, so the lyrics stay alone. A key brings out everything.
 // Hidden controls still take the pointer: going to where one is brings it out.
 const info = document.createElement('aside');
 info.className = 'ytmls-full-info';
 info.setAttribute('aria-label', '曲の情報');
 box.append(info);
 const sides = ['top', 'bottom', 'right'];
 const timers = {};
 let cursorTimer = 0;
 const holding = side => seeking && side === 'bottom' || box.matches(`:has(${{top: '.ytmls-full-size:hover, .ytmls-full-corner:hover', bottom: '.ytmls-full-now:hover', right: '.ytmls-full-info:hover'}[side]})`) || box.matches(':has(:focus-visible)');
 const show = side => {
  if (side === 'right' && !box.classList.contains('ytmls-full-show-right')) updateFullscreenInfo(box);
  box.classList.add(`ytmls-full-show-${side}`);
  clearTimeout(timers[side]);
  const hide = () => { if (practiceFullscreen !== box) return; if (holding(side)) { timers[side] = setTimeout(hide, 1200); return; } box.classList.remove(`ytmls-full-show-${side}`); };
  timers[side] = setTimeout(hide, 2600);
 };
 const sidesAt = event => {
  const w = box.clientWidth || innerWidth, h = box.clientHeight || innerHeight;
  const x = event.clientX, y = event.clientY, target = event.target;
  const found = [];
  if (y < h * .14 || target?.closest?.('.ytmls-full-size, .ytmls-full-corner')) found.push('top');
  if (y > h * .8 || target?.closest?.('.ytmls-full-progress, .ytmls-full-transport, .ytmls-full-volume')) found.push('bottom');
  if (x > w * .86 || target?.closest?.('.ytmls-full-info')) found.push('right');
  return found;
 };
 const wake = event => {
  box.classList.remove('ytmls-full-idle');
  const pointer = event && (event.type === 'pointermove' || event.type === 'pointerdown') && Number.isFinite(event.clientX);
  // Scrolling the lyrics brings out nothing; a key brings out everything.
  (pointer ? sidesAt(event) : event?.type === 'wheel' ? [] : sides).forEach(show);
  // The pointer itself hides after a few still seconds, as before.
  clearTimeout(cursorTimer);
  const rest = () => {
   if (practiceFullscreen !== box) return;
   if (seeking || sides.some(side => box.classList.contains(`ytmls-full-show-${side}`))) { cursorTimer = setTimeout(rest, 1000); return; }
   box.classList.add('ytmls-full-idle');
  };
  cursorTimer = setTimeout(rest, 3000);
 };
 for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel']) box.addEventListener(type, wake, {passive: true});
 // Out at first for a moment, so it is clear what there is.
 wake();
 updateFullscreenNowPlaying(box);
 const loop = () => {
  if (practiceFullscreen !== box || box.inert) return;
  updateFullscreenNowPlaying(box);
  // Five times a second, not every frame: the bar and the times barely move between frames.
  box.nowTimer = setTimeout(() => { box.nowFrame = requestAnimationFrame(loop); }, 200);
 };
 box.nowFrame = requestAnimationFrame(loop);
}
// The right-hand panel: the next few songs of the queue (次に再生) and the lyrics' source.
function updateFullscreenInfo(box) {
 const info = box.querySelector('.ytmls-full-info');
 if (!info) return;
 const text = (el, selector) => String(el?.querySelector(selector)?.textContent || '').replace(/\s+/g, ' ').trim();
 const items = [...document.querySelectorAll('ytmusic-player-queue-item')];
 const title = STATE.lastDisplayedTitle || '';
 const marked = items.filter(item => item.hasAttribute('selected'));
 const current = marked.find(item => title && text(item, '.song-title') === title) || marked[0];
 const next = current ? items.slice(items.indexOf(current) + 1).filter(item => text(item, '.song-title')).slice(0, 4) : [];
 const heading = (label) => { const h = document.createElement('h2'); h.textContent = label; return h; };
 const parts = [heading('次に再生')];
 if (!next.length) { const p = document.createElement('p'); p.className = 'ytmls-full-info-empty'; p.textContent = '次の曲はありません'; parts.push(p); }
 for (const item of next) {
  const row = document.createElement('div'); row.className = 'ytmls-full-info-song';
  const img = item.querySelector('img'); const src = img?.currentSrc || img?.src || '';
  const pic = document.createElement('span'); pic.className = 'ytmls-full-info-art';
  if (/^https:/.test(src)) { const im = document.createElement('img'); im.alt = ''; im.src = src; pic.append(im); }
  const words = document.createElement('span'); words.className = 'ytmls-full-info-words';
  const t = document.createElement('b'); t.textContent = text(item, '.song-title');
  const a = document.createElement('span'); a.textContent = text(item, '.byline').split(/[•·]/)[0].trim();
  words.append(t, a); row.append(pic, words); parts.push(row);
 }
 parts.push(heading('歌詞'));
 const source = document.createElement('p'); source.className = 'ytmls-full-info-source';
 const sync = {word: '単語ごとに同期', syllable: '音節ごとに同期', line: '行ごとに同期'}[STATE.syncLevel] || '同期なし';
 source.textContent = `${STATE.source || '歌詞'} ・ ${sync}`;
 parts.push(source);
 info.replaceChildren(...parts);
}
function updateFullscreenNowPlaying(box) {
 const progress = box.querySelector('.ytmls-full-progress');
 if (!progress) return;
 const media = getVideoElement();
 const duration = getAuthoritativeDuration(media);
 const time = getAuthoritativePlaybackTime(media);
 const known = Number.isFinite(duration) && duration > 0 && Number.isFinite(time);
 if (!box.nowSeeking?.()) {
  const ratio = (known ? Math.min(1, Math.max(0, time / duration)) : 0).toFixed(4);
  if (progress.style.getPropertyValue('--progress') !== ratio) progress.style.setProperty('--progress', ratio);
 }
 const elapsed = known ? fullscreenNowTime(time) : '0:00';
 const remaining = known ? `-${fullscreenNowTime(duration - time)}` : '';
 const elapsedEl = progress.querySelector('.ytmls-full-elapsed'), remainingEl = progress.querySelector('.ytmls-full-remaining');
 if (elapsedEl.textContent !== elapsed) elapsedEl.textContent = elapsed;
 if (remainingEl.textContent !== remaining) remainingEl.textContent = remaining;
 const valueText = known ? `${elapsed} / ${fullscreenNowTime(duration)}` : '';
 if (progress.getAttribute('aria-valuetext') !== valueText) progress.setAttribute('aria-valuetext', valueText);
 const playing = Boolean(media && !media.paused);
 const button = box.nowPlayButton;
 if (button && button.dataset.playing !== String(playing)) {
  button.dataset.playing = String(playing);
  button.innerHTML = fullscreenNowIcon(playing ? 'pause' : 'play');
  const label = playing ? '一時停止' : '再生';
  button.title = label; button.setAttribute('aria-label', label);
 }
}
