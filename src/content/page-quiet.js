// ---------- 再生画面：触っていない間は歌詞だけにする ----------
// The Now Playing page left alone for a few seconds while a song with lyrics plays: the tabs, the lyrics'
// buttons and the corners fade away (player-looks.css, ytmls-page-quiet), as the controls do in fullscreen.
// Any movement, press or key brings them back at once. Setting quietPage.
const PAGE_QUIET_MS = 4000;
const PAGE_QUIET_IN_USE =
  '#ytmls-more[open], #ytmls-tools-pane:not([hidden]), #ytmls-track-offset-popover:not([hidden]), .ytmls-tabs-segment[data-dragging], tp-yt-paper-dialog[opened], tp-yt-iron-dropdown:not([aria-hidden="true"]):not([style*="display: none"]) :is(ytmusic-multi-page-menu-renderer, ytmusic-menu-popup-renderer), ytmusic-player-page #side-panel tp-yt-paper-tabs :focus-visible, #ytmls-tools :focus-visible, #ytmls-am .ytmls-am-toolbar :focus-visible';
let pageTouchedAt = 0;
let pagePointerAt = '';
let pageQuietUntil = 0;

function pageMayBeQuiet() {
  const root = document.documentElement.classList;
  if (!STATE.enabled || !STATE.quietPage) return false;
  if (!root.contains('ytmls-am-page-open') || root.contains('ytmls-fullscreen-open')) return false;
  const media = getVideoElement();
  if (!media || (media.paused && !fullscreenNowControls()?.songPlaying?.())) return false;
  // Without lyrics the buttons are what is needed: searching, adding.
  return STATE.lines.length > 0 && isLyricsViewVisible() && !document.querySelector(PAGE_QUIET_IN_USE);
}
// Stopped in the middle of the song (not the stop between two songs, at its start or its end).
function pausedMidSong() {
  const media = getVideoElement();
  if (!media?.paused || fullscreenNowControls()?.songPlaying?.()) return false;
  return media.currentTime > 1 && media.duration - media.currentTime > 1;
}
function wakePage() {
  pageTouchedAt = performance.now();
  pageQuietUntil = 0;
  document.documentElement.classList.remove('ytmls-page-quiet');
}
// With the regular tick.
function keepPageQuiet() {
  const now = performance.now();
  const root = document.documentElement.classList;
  if (pageMayBeQuiet()) {
    if (now - pageTouchedAt < PAGE_QUIET_MS) return;
    // Between two songs the lyrics are away for a moment: the buttons do not blink in for that.
    pageQuietUntil = now + 2500;
    if (!root.contains('ytmls-page-quiet')) root.add('ytmls-page-quiet');
  } else if (
    root.contains('ytmls-page-quiet') &&
    (!STATE.enabled || !STATE.quietPage || now > pageQuietUntil || pausedMidSong())
  ) {
    wakePage();
  }
}
function watchPageTouched() {
  const moved = event => {
    // A move the browser makes up when something changes under a still pointer is none.
    const at = `${event.clientX},${event.clientY}`;
    if (at === pagePointerAt) return;
    pagePointerAt = at;
    wakePage();
  };
  document.addEventListener('pointermove', moved, {capture: true, passive: true});
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    document.addEventListener(type, wakePage, {capture: true, passive: true});
  }
}
watchPageTouched();
