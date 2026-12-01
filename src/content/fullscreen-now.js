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
 // The next song of the queue, one quiet line under the controls (hidden when there is none).
 const upNext = document.createElement('p');
 upNext.className = 'ytmls-full-next';
 upNext.hidden = true;
 now.append(upNext);
 // Opened by itself with the Now Playing page: a way to that page, leaving it open.
 if (box.dataset.auto === 'true') {
  const toPage = document.createElement('button');
  toPage.type = 'button';
  toPage.className = 'ytmls-full-to-page';
  toPage.textContent = 'いつもの再生画面へ';
  toPage.addEventListener('click', () => { box.dataset.auto = 'false'; closePracticeFullscreen(); });
  box.querySelector('.ytmls-full-size')?.append(toPage);
 }
 // The position, playback and volume under the artwork are always shown. The rest (close, text size
 // and alignment, and the way to the Now Playing page) comes out when the mouse goes to the top
 // edge, and goes a few seconds after it leaves. Elsewhere nothing comes out. A key brings it out.
 // Hidden controls still take the pointer: going to where one is brings it out.
 const sides = ['top'];
 const timers = {};
 let cursorTimer = 0;
 const holding = () => box.matches(':has(.ytmls-full-size:hover, .ytmls-full-corner:hover, :focus-visible)');
 const show = side => {
  box.classList.add(`ytmls-full-show-${side}`);
  clearTimeout(timers[side]);
  const hide = () => { if (practiceFullscreen !== box) return; if (holding()) { timers[side] = setTimeout(hide, 1200); return; } box.classList.remove(`ytmls-full-show-${side}`); };
  timers[side] = setTimeout(hide, 2600);
 };
 const sidesAt = event => {
  const h = box.clientHeight || innerHeight;
  const y = event.clientY, target = event.target;
  const found = [];
  if (y < h * .14 || target?.closest?.('.ytmls-full-size, .ytmls-full-corner')) found.push('top');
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
// The next song of the queue (次に再生): the item after the playing one.
function fullscreenNextSong() {
 const text = (el, selector) => String(el?.querySelector(selector)?.textContent || '').replace(/\s+/g, ' ').trim();
 const items = [...document.querySelectorAll('ytmusic-player-queue-item')];
 const title = STATE.lastDisplayedTitle || '';
 const marked = items.filter(item => item.hasAttribute('selected'));
 const current = marked.find(item => title && text(item, '.song-title') === title) || marked[0];
 const next = current ? items.slice(items.indexOf(current) + 1).find(item => text(item, '.song-title')) : null;
 if (!next) return '';
 const artist = text(next, '.byline').split(/[•·]/)[0].trim();
 return `${text(next, '.song-title')}${artist ? ` — ${artist}` : ''}`;
}
function updateFullscreenNowPlaying(box) {
 const progress = box.querySelector('.ytmls-full-progress');
 if (!progress) return;
 // The next song: looked up once a second or so (the loop runs five times a second).
 const upNext = box.querySelector('.ytmls-full-next');
 if (upNext && !(box.nextCheckAt > performance.now())) {
  box.nextCheckAt = performance.now() + 1000;
  const next = fullscreenNextSong();
  const label = next ? `次の曲：${next}` : '';
  if (upNext.textContent !== label) upNext.textContent = label;
  if (upNext.hidden !== !next) upNext.hidden = !next;
 }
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
