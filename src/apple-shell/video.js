// The video: in a frame on the Now Playing page, over the whole window behind the fullscreen lyrics
// (設定の「動画を画面いっぱいに出す」; いつも: on the page too).
// In the frame: as wide as the room between the page's left column and the lyrics, in the middle of
// it. Worked out from the two columns, never from the video's own place: that moved with each
// change, and the video shrank step by step after it had come up.
// 画面いっぱい: behind the lyrics over the whole window (apple-shell.css); here only its place is
// put right, as the page may start below the top bar.
// Sizes are taken from the layout, so the page's opening motion (a scale) does not change them.
const VIDEO_GAP = 32;
const VIDEO_VARS = [
  '--ytmls-am-video-max',
  '--ytmls-am-video-left',
  '--ytmls-am-video-x',
  '--ytmls-am-video-y',
  '--ytmls-am-av-x',
  '--ytmls-am-av-y'
];
// 広告: YouTube Music shows it as a video, also on a song. On the page it is always in the frame, so that
// its own buttons (広告をスキップ) can be seen and pressed: over the whole window they lay under the lyrics.
// Under the fullscreen lyrics nothing changes for it.
const adPlaying = player => Boolean(player?.hasAttribute('is-advertisement-playing'));
// '' (the artwork), 'fit' or 'full'.
function videoForm(player) {
  const video = Boolean(player?.hasAttribute('video-mode'));
  const ad = adPlaying(player);
  if (!video && !ad) return '';
  // Until the view is gone, not only until it begins to close: the video shrinks back after that.
  const view = Boolean(document.getElementById('ytmls-fullscreen'));
  if (ad && !(video && view)) return 'fit';
  return view || root.dataset.ytmlsVideoStyle === 'full' ? 'full' : 'fit';
}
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
  if (next !== wasFull && !frameBefore && root.classList.contains('ytmls-fullscreen-open')) {
    // Under the fullscreen lyrics the change is a soft one of its own (fullscreen-video.js).
    if (next && waitForPicture(page, player)) return;
    const press = takeVideoPress();
    const still = next ? null : press?.still || videoStill(player?.querySelector('video'));
    inView = globalThis.ytmlsFullscreenVideoChange?.(next, still);
    if (!inView) videoPress = press;
  }
  root.classList.toggle('ytmls-am-video-full', next);
  inView?.();
  if (!shown) {
    put({});
    if (wasFull && !inView) shrinkVideo(page, player);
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
    const box = player.getBoundingClientRect();
    const was = name => parseFloat(page.style.getPropertyValue(name)) || 0;
    put({
      '--ytmls-am-video-x': was('--ytmls-am-video-x') - box.left,
      '--ytmls-am-video-y': was('--ytmls-am-video-y') - box.top,
      ...avToggleCorner(page, was)
    });
    if (!wasFull) {
      wakeAvToggle();
      // Moved away from under the press: its bead is there at once, the lifted drop not left behind.
      page.querySelector('ytmusic-av-toggle .av-toggle')?.glassSegment?.sync(false);
    }
    if (!wasFull && frameBefore) openVideo(player, frameBefore);
    else if (!wasFull && !inView) growVideo(page, player);
    return;
  }
  if (wasFull && !inView) queueMicrotask(() => frameVideo(player));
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
// 曲／動画 over 画面いっぱい: from the middle of the picture into the corner, under the top bar's
// buttons and on one line with the tabs. It fades while the mouse rests (data-ytmls-rest).
function avToggleCorner(page, was) {
  if (playerLook()) return {};
  const box = page.querySelector('ytmusic-av-toggle .av-toggle')?.getBoundingClientRect();
  const left = document.querySelector('.ytmls-am-toolbar .ytmls-am-left')?.getBoundingClientRect().left;
  const tabs = page.querySelector('#side-panel tp-yt-paper-tabs')?.getBoundingClientRect();
  if (!box?.width || !Number.isFinite(left) || !tabs?.height) return {};
  return {
    '--ytmls-am-av-x': was('--ytmls-am-av-x') + left - box.left,
    '--ytmls-am-av-y': was('--ytmls-am-av-y') + tabs.top + tabs.height / 2 - box.top - box.height / 2
  };
}
let avRestTimer = 0;
let avWokenAt = -Infinity;
function wakeAvToggle() {
  const toggle = document.querySelector('ytmusic-player-page ytmusic-av-toggle');
  clearTimeout(avRestTimer);
  if (!toggle) return;
  avWokenAt = performance.now();
  if (toggle.hasAttribute('data-ytmls-rest')) toggle.removeAttribute('data-ytmls-rest');
  avRestTimer = setTimeout(() => {
    if (!root.classList.contains('ytmls-am-video-full')) return;
    if (toggle.matches(':hover') || toggle.querySelector(':focus-visible')) wakeAvToggle();
    else toggle.setAttribute('data-ytmls-rest', '');
  }, 2500);
}
for (const type of ['pointermove', 'pointerdown', 'pointerup', 'keydown']) {
  document.addEventListener(
    type,
    event => {
      if (!root.classList.contains('ytmls-am-video-full') || root.classList.contains('ytmls-fullscreen-open')) return;
      // A finger where it is hidden: it comes back after the tap, which would press it otherwise.
      if (event.pointerType === 'touch' && document.querySelector('ytmusic-av-toggle[data-ytmls-rest]')) {
        if (type === 'pointerup') setTimeout(wakeAvToggle, 400);
        return;
      }
      if (performance.now() - avWokenAt > 200) wakeAvToggle();
    },
    {capture: true, passive: true}
  );
}
// The fullscreen lyrics open (their view is in the page, not drawn yet) or are gone (practice-fullscreen.js).
let frameBefore = null; // the video's frame as the view opens
globalThis.ytmlsFullscreenVideoSync = () => {
  const page = layoutEl()?.querySelector(':scope > ytmusic-player-page');
  if (!page) return;
  const player = page.querySelector('#main-panel > ytmusic-player');
  if (document.getElementById('ytmls-fullscreen') && player?.hasAttribute('video-mode')) {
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
  videoMode.observe(root, {attributes: true, attributeFilter: ['data-ytmls-video-style', 'data-ytmls-player-look']});
}
// ---------- 曲 ⇄ 動画, 画面いっぱい ----------
// 動画 grows out of the cover's place until it fills the window; 曲 sends it back there. Only when
// the switch was just pressed (the next song, or a page opened on a video, simply changes), and not
// with 画面のアニメーション off.
const VIDEO_EASE = 'cubic-bezier(0.3, 0.7, 0.2, 1)';
let videoPress = null; // what the page looked like at the press
let stopVideoMotion = null;
document.addEventListener(
  'click',
  event => {
    const button = event.target?.closest?.('ytmusic-av-toggle :is(.song-button, .video-button)');
    if (!button) return;
    videoPress = null;
    if (!root.classList.contains('ytmls-am') || motionStill()) return;
    if (root.dataset.ytmlsVideoStyle !== 'full' || root.dataset.ytmlsAvHidden === 'true') return;
    const page = button.closest('ytmusic-player-page');
    const press = {at: performance.now()};
    if (button.classList.contains('song-button')) {
      if (root.classList.contains('ytmls-am-video-full')) press.still = videoStill(page?.querySelector('video'));
    } else {
      const image = page?.querySelector('ytmusic-player:not([video-mode]) #song-image img');
      const box = image?.getBoundingClientRect();
      if (box?.width > 40) {
        press.cover = image.currentSrc || image.src;
        press.box = {left: box.left, top: box.top, width: box.width, height: box.height};
      }
    }
    videoPress = press;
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
// The window cut down to the cover's place, and how small the picture is there to fill it.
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
// Something laid over the window inside the page (which may start lower and moves its children).
function videoLayer(page, el, box, zIndex) {
  const at = page.getBoundingClientRect();
  el.className = 'ytmls-am-video-layer';
  Object.assign(el.style, {
    left: `${box.left - at.left}px`,
    top: `${box.top - at.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    zIndex
  });
  page.append(el);
  return el;
}
function growVideo(page, player) {
  stopVideoMotion?.();
  const press = takeVideoPress();
  const video = player.querySelector('video');
  if (!press?.box || !video) return;
  // Until the video has a picture the cover stays where it was, instead of a black window.
  const cover = document.createElement('img');
  cover.src = press.cover;
  cover.alt = '';
  videoLayer(page, cover, press.box, '0');
  const running = [player.animate([{opacity: 0}, {opacity: 0}], {duration: 6000})];
  let frame = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    stopVideoMotion = null;
    cancelAnimationFrame(frame);
    for (const motion of running) motion.cancel();
    cover.remove();
  };
  stopVideoMotion = stop;
  const from = performance.now();
  const wait = () => {
    if (!(video.readyState >= 2 && video.videoWidth) && performance.now() - from < 2500) {
      frame = requestAnimationFrame(wait);
      return;
    }
    const small = videoAtCover(press.box);
    const timing = {duration: 520, easing: VIDEO_EASE};
    running.shift().cancel();
    const open = player.animate([{clipPath: small.clip}, {clipPath: 'inset(0px round 0px)'}], timing);
    running.push(
      open,
      video.animate(
        [
          {scale: small.scale, transformOrigin: small.origin},
          {scale: 1, transformOrigin: small.origin}
        ],
        timing
      ),
      player.animate([{opacity: 0}, {opacity: 1}], {...timing, pseudoElement: '::after'}),
      cover.animate([{opacity: 1}, {opacity: 0}], {duration: 160, fill: 'forwards'})
    );
    open.onfinish = stop;
  };
  frame = requestAnimationFrame(wait);
}
// Out of the page's frame, behind the fullscreen lyrics, and back into it.
function openVideo(player, box) {
  stopVideoMotion?.();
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
function frameVideo(player) {
  const box = player.getBoundingClientRect();
  if (!player.hasAttribute('video-mode') || !(box.width > 40) || !box.height || motionStill()) return;
  const scale = Math.max(innerWidth / box.width, innerHeight / box.height);
  const x = innerWidth / 2 - box.left - box.width / 2;
  const y = innerHeight / 2 - box.top - box.height / 2;
  player.animate(
    [
      {translate: `${x}px ${y}px`, scale, transformOrigin: '50% 50%'},
      {translate: '0px 0px', scale: 1, transformOrigin: '50% 50%'}
    ],
    {duration: 420, easing: VIDEO_EASE}
  );
}
function shrinkVideo(page, player) {
  stopVideoMotion?.();
  const press = takeVideoPress();
  const image = player?.querySelector('#song-image img');
  const box = image?.getBoundingClientRect();
  if (!press?.still || !(box?.width > 40) || !layoutEl()?.hasAttribute('player-page-open')) return;
  const small = videoAtCover(box);
  const timing = {duration: 420, easing: VIDEO_EASE, fill: 'forwards'};
  // The picture and its shade shrink as one: a frame in which the cut runs behind shows no dark edge.
  const layer = document.createElement('div');
  const picture = document.createElement('div');
  picture.append(press.still);
  layer.append(picture);
  videoLayer(page, layer, {left: 0, top: 0, width: innerWidth, height: innerHeight}, '-1');
  const running = [
    layer.animate([{clipPath: 'inset(0px round 0px)'}, {clipPath: small.clip}], timing),
    picture.animate(
      [
        {scale: 1, transformOrigin: small.origin},
        {scale: small.scale, transformOrigin: small.origin}
      ],
      timing
    ),
    // The shade over the lyrics' side goes with it.
    picture.animate([{opacity: 1}, {opacity: 0}], {duration: 420, pseudoElement: '::after', fill: 'forwards'}),
    // The cover comes up over the last of it (the player, as the picture's own opacity is fixed by
    // a style rule).
    player.animate([{opacity: 0}, {opacity: 0, offset: 0.6}, {opacity: 1}], {duration: 420})
  ];
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    stopVideoMotion = null;
    for (const motion of running) motion.cancel();
    layer.remove();
  };
  stopVideoMotion = stop;
  running[0].onfinish = stop;
}
