// The video: in a frame on the Now Playing page, over the whole window behind the fullscreen lyrics.
// In the frame: as wide as the room between the page's left column and the lyrics, in the middle of
// it. Worked out from the two columns, never from the video's own place: that moved with each
// change, and the video shrank step by step after it had come up.
// Over the window (apple-shell.css) only its place is put right here, as the page may start below the top bar.
// Sizes are taken from the layout, so the page's opening motion (a scale) does not change them.
const VIDEO_GAP = 32;
const VIDEO_VARS = [
  '--ytmls-am-video-max',
  '--ytmls-am-video-left',
  '--ytmls-am-video-x',
  '--ytmls-am-video-y',
  '--ytmls-am-video-w'
];
// 広告: YouTube Music shows it as a video, also on a song. On the page it is always in the frame, so that
// its own buttons (広告をスキップ) can be seen and pressed: over the whole window they lay under the lyrics.
// Under the fullscreen lyrics nothing changes for it.
const adPlaying = player => Boolean(player?.hasAttribute('is-advertisement-playing'));
// '' (the artwork), 'fit' or 'full'.
function videoForm(player) {
  const video = Boolean(player?.hasAttribute('video-mode'));
  if (!video && !adPlaying(player)) return '';
  // Until the view is gone, not only until it begins to close: the video shrinks back after that.
  const view = Boolean(document.getElementById('ytmls-fullscreen'));
  return video && view ? 'full' : 'fit';
}
// 全画面：動画の形 (sync fullscreenVideoPlace): where the video is behind the fullscreen lyrics. side: in a frame
// before the lyrics, above the controls. Without the lyrics (歌詞 off) it takes the whole window all the same.
let videoAt = null;
function fullscreenVideoAt() {
  const whole = {side: false, left: 0, top: 0, width: innerWidth, height: innerHeight};
  const view = document.getElementById('ytmls-fullscreen');
  if (root.dataset?.ytmlsVideoPlace !== 'left' || innerWidth < 980 || innerHeight < 560) return whole;
  if (view?.dataset.lyricsOff === 'true') return whole;
  const edge = innerWidth * 0.03;
  const top = 56; // A− / A+
  const room = innerHeight - top - (LEFT_VIDEO_FOOT[view?.dataset.look] || LEFT_VIDEO_FOOT.bar);
  const width = Math.round(Math.min(innerWidth * LYRICS_AT - 2 * edge, (room * 16) / 9));
  const height = Math.round((width * 9) / 16);
  const left = Math.round((innerWidth * LYRICS_AT - width) / 2);
  return {side: true, left, top: Math.round(top + (room - height) / 2), width, height};
}
// What the title and the controls of each form take at the bottom.
const LEFT_VIDEO_FOOT = {bar: 160, card: 290, title: 320};
// One mark for "the fullscreen lyrics are open over the page's video" (its rule hides everything around
// the video, and must not depend on the page being open: see apple-shell.css).
function markFullOverVideo() {
  const all = ['ytmls-am-video-full', 'ytmls-am-page-open', 'ytmls-fullscreen-open'];
  root.classList.toggle(
    'ytmls-full-over-video',
    all.every(name => root.classList.contains(name))
  );
}
globalThis.ytmlsMarkFullOverVideo = markFullOverVideo;
function fitVideo(page) {
  const main = page?.querySelector('#main-panel');
  const player = main?.querySelector(':scope > ytmusic-player');
  const put = values => {
    for (const name of VIDEO_VARS) {
      const now = page.style.getPropertyValue(name);
      const next = values[name] === undefined ? '' : `${Math.round(values[name])}px`;
      if (now === next || (next && Math.abs(parseFloat(now) - parseFloat(next)) < 2)) continue;
      if (next) page.style.setProperty(name, next);
      else page.style.removeProperty(name);
    }
  };
  if (!page) return;
  watchVideo(page, main, player);
  const layout = layoutEl();
  const form = videoForm(player);
  const shown = active() && form && !layout?.hasAttribute('player-fullscreened');
  // The page closing or closed: left as it is, or the video changed its size in the middle of the
  // closing motion.
  if (shown && !layout?.hasAttribute('player-page-open')) return;
  const full = form === 'full' && innerWidth >= 936;
  const wasFull = root.classList.contains('ytmls-am-video-full');
  const next = Boolean(shown && full);
  let inView = null;
  if (!next) pictureSince = 0;
  const atBefore = videoAt;
  if (next !== wasFull && !frameBefore && root.classList.contains('ytmls-fullscreen-open')) {
    // Under the fullscreen lyrics the change is a soft one of its own (fullscreen-video.js).
    if (next && waitForPicture(page, player)) return;
    const still = next ? null : takeVideoPress()?.still || videoStill(player?.querySelector('video'));
    inView = globalThis.ytmlsFullscreenVideoChange?.(next, still);
  }
  root.classList.toggle('ytmls-am-video-full', next);
  markFullOverVideo();
  videoAt = next ? fullscreenVideoAt() : null;
  root.classList.toggle('ytmls-am-video-side', Boolean(videoAt?.side));
  inView?.();
  if (!shown) {
    put({});
    return;
  }
  markVideoHolders(player);
  const pageBox = page.getBoundingClientRect();
  const scale = page.offsetWidth ? pageBox.width / page.offsetWidth : 1;
  if (!scale) return;
  if (full) {
    // While the page moves its place is not the final one: left as it is, right after it.
    if (root.classList.contains('ytmls-am-page-moving') || Math.abs(scale - 1) > 0.001) {
      if (!page.style.getPropertyValue(VIDEO_VARS[2])) put({[VIDEO_VARS[2]]: 0, [VIDEO_VARS[3]]: 0});
      return;
    }
    // On its way to its frame it is not where it will be: measured again after that.
    if (videoGlide?.playState === 'running') {
      if (atBefore?.side === videoAt.side) return;
      videoGlide.cancel();
    }
    const box = player.getBoundingClientRect();
    const was = name => parseFloat(page.style.getPropertyValue(name)) || 0;
    put({
      '--ytmls-am-video-x': was('--ytmls-am-video-x') - box.left + videoAt.left,
      '--ytmls-am-video-y': was('--ytmls-am-video-y') - box.top + videoAt.top,
      '--ytmls-am-video-w': videoAt.side ? videoAt.width : undefined
    });
    const from = wasFull ? (atBefore && atBefore.side !== videoAt.side ? atBefore : null) : frameBefore;
    if (from && videoAt.side) glideVideo(player, from);
    else if (from) openVideo(player, from);
    return;
  }
  if (wasFull && !inView) queueMicrotask(() => glideVideo(player, atBefore));
  // One of the page's forms gives the video its place (player-looks.css).
  if (playerLook()) {
    put({'--ytmls-am-video-max': lookPlaces?.artW ?? lookPlaces?.w});
    return;
  }
  const side = page.querySelector('#side-panel');
  const lefts = [side, side?.querySelector('tp-yt-paper-tabs'), side?.querySelector('#ytmls-panel')]
    .map(el => el?.getBoundingClientRect())
    .filter(box => box && box.width > 0)
    .map(box => box.left);
  const mainBox = main.getBoundingClientRect();
  const room = Math.min((Math.min(...lefts) - mainBox.left) / scale - VIDEO_GAP, mainBox.width / scale);
  // No column beside it (a narrow window puts the lyrics below): YouTube Music's own size.
  if (!lefts.length || room < 320) {
    put({});
    return;
  }
  // The room down to the page's bottom (not the column's own height: it follows the video's).
  const tall = (pageBox.bottom - mainBox.top) / scale - VIDEO_GAP;
  const width = Math.min(room, Math.max(180, tall) * (16 / 9));
  put({'--ytmls-am-video-max': width, '--ytmls-am-video-left': (room - width) / 2});
}
// The fullscreen lyrics open (their view is in the page, not drawn yet) or are gone (practice-fullscreen.js).
let frameBefore = null; // the video's frame as the view opens
// opening: false: only its place there changes.
globalThis.ytmlsFullscreenVideoSync = (opening = true) => {
  const page = layoutEl()?.querySelector(':scope > ytmusic-player-page');
  if (!page) return;
  const player = page.querySelector('#main-panel > ytmusic-player');
  if (opening && document.getElementById('ytmls-fullscreen') && player?.hasAttribute('video-mode')) {
    frameBefore = player.getBoundingClientRect();
  }
  try {
    fitPlayerLook();
    fitVideo(page);
  } finally {
    frameBefore = null;
  }
};
// Every element between the player and its video, for the style that puts them all in the player's place.
function markVideoHolders(player) {
  for (let el = player.querySelector('video')?.parentElement; el && el !== player; el = el.parentElement) {
    if (!el.hasAttribute('data-ytmls-video-holder')) el.setAttribute('data-ytmls-video-holder', '');
  }
}
// Under the fullscreen lyrics the artwork stays until the video has a picture (at most 2.5 s), instead
// of a black window.
let pictureSince = 0;
let pictureTimer = 0;
function waitForPicture(page, player) {
  const video = player.querySelector('video');
  const now = performance.now();
  pictureSince ||= now;
  const wait = video && !(video.readyState >= 2 && video.videoWidth) && now - pictureSince < 2500;
  clearTimeout(pictureTimer);
  if (wait) pictureTimer = setTimeout(() => fitVideo(page), 100);
  return Boolean(wait);
}
// The moment 動画 is chosen or a column changes its width, before it is drawn: the video comes up
// at its size at once (it was put right up to 0.7 s later, and seen shrinking).
let videoSizes = null;
let videoMode = null;
let watchedVideo = [];
function watchVideo(page, main, player) {
  const parts = [main, page.querySelector('#side-panel'), player].filter(Boolean);
  if (parts.length === watchedVideo.length && parts.every((el, i) => el === watchedVideo[i])) return;
  watchedVideo = parts;
  videoSizes?.disconnect();
  videoMode?.disconnect();
  if (typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return;
  const again = () => {
    fitPlayerLook();
    fitVideo(page);
  };
  videoSizes = new ResizeObserver(again);
  for (const el of parts) if (el !== player) videoSizes.observe(el);
  videoMode = new MutationObserver(again);
  if (player)
    videoMode.observe(player, {attributes: true, attributeFilter: ['video-mode', 'is-advertisement-playing']});
  videoMode.observe(root, {attributes: true, attributeFilter: ['data-ytmls-player-look', 'data-ytmls-video-place']});
}
// ---------- Between the frame and the whole window ----------
const VIDEO_EASE = 'cubic-bezier(0.3, 0.7, 0.2, 1)';
// 曲 pressed over the video: its last picture, which fades away in the fullscreen lyrics (fullscreen-video.js).
let videoPress = null;
document.addEventListener(
  'click',
  event => {
    const button = event.target?.closest?.('ytmusic-av-toggle :is(.song-button, .video-button)');
    if (!button) return;
    videoPress = null;
    if (!root.classList.contains('ytmls-am-video-full') || motionStill()) return;
    if (!button.classList.contains('song-button')) return;
    const video = button.closest('ytmusic-player-page')?.querySelector('video');
    videoPress = {at: performance.now(), still: videoStill(video)};
  },
  true
);
// The press that led to this change, once (YouTube Music may take some seconds to change over).
function takeVideoPress() {
  const press = videoPress;
  videoPress = null;
  return press && performance.now() - press.at < 8000 ? press : null;
}
// The picture on screen at the press: by the time the video goes, it has nothing to show any more.
function videoStill(video) {
  if (!video?.videoWidth) return null;
  try {
    const still = document.createElement('canvas');
    const scale = Math.min(1, 1280 / video.videoWidth);
    still.width = Math.round(video.videoWidth * scale);
    still.height = Math.round(video.videoHeight * scale);
    still.getContext('2d').drawImage(video, 0, 0, still.width, still.height);
    return still;
  } catch (_) {
    return null;
  }
}
// The window cut down to the frame's place, and how small the picture is there to fill it.
function videoAtCover(box) {
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const cut = [box.top, innerWidth - box.left - box.width, innerHeight - box.top - box.height, box.left];
  const scale = Math.max(
    box.width / 2 / x,
    box.width / 2 / (innerWidth - x),
    box.height / 2 / y,
    box.height / 2 / (innerHeight - y)
  );
  return {
    clip: `inset(${cut.map(n => `${Math.max(0, Math.round(n))}px`).join(' ')} round 12px)`,
    scale: Math.min(1, Math.max(0.1, scale)),
    origin: `${Math.round(x)}px ${Math.round(y)}px`
  };
}
// Out of the page's frame, behind the fullscreen lyrics, and back into it.
function openVideo(player, box) {
  const video = player.querySelector('video');
  if (!video || !(box.width > 40) || motionStill()) return;
  const small = videoAtCover(box);
  const timing = {duration: 460, easing: VIDEO_EASE};
  player.animate([{clipPath: small.clip}, {clipPath: 'inset(0px round 0px)'}], timing);
  video.animate(
    [
      {scale: small.scale, transformOrigin: small.origin},
      {scale: 1, transformOrigin: small.origin}
    ],
    timing
  );
}
let videoGlide = null;
// From another place, whole: into a frame.
function glideVideo(player, from) {
  const box = player.getBoundingClientRect();
  if (!player.hasAttribute('video-mode') || !(box.width > 40) || !box.height || !from || motionStill()) return;
  const scale = Math.max(from.width / box.width, from.height / box.height);
  const x = from.left + from.width / 2 - box.left - box.width / 2;
  const y = from.top + from.height / 2 - box.top - box.height / 2;
  videoGlide = player.animate(
    [
      {translate: `${x}px ${y}px`, scale, transformOrigin: '50% 50%'},
      {translate: '0px 0px', scale: 1, transformOrigin: '50% 50%'}
    ],
    {duration: 420, easing: VIDEO_EASE}
  );
}
