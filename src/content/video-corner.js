// ---------- 再生画面の動画：右下の全画面ボタンとダブルクリック ----------
// A press on the video stops and starts it, as everywhere, so (unlike the cover) it cannot open the
// fullscreen lyrics. A button in its corner, there while the pointer is on the video, and a double click do.
let videoCornerButton = null;

function videoCornerFrame() {
  if (!STATE.enabled || practiceFullscreen) return null;
  return document.querySelector(
    'ytmusic-app-layout[player-page-open]:not([player-fullscreened]) ytmusic-player-page ytmusic-player[video-mode]:not([is-advertisement-playing])'
  );
}
function keepVideoCorner() {
  const frame = videoCornerFrame();
  if (!frame) {
    videoCornerButton?.remove();
    return;
  }
  if (!videoCornerButton) {
    videoCornerButton = document.createElement('button');
    videoCornerButton.type = 'button';
    videoCornerButton.className = 'ytmls-video-corner';
    videoCornerButton.setAttribute('aria-label', '全画面で表示');
    videoCornerButton.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>';
  }
  if (videoCornerButton.parentElement !== frame) frame.append(videoCornerButton);
}
// On the window, ahead of YouTube Music's own: a press on the button must not stop the video as well, and
// its double click has a fullscreen of its own, without the lyrics.
function startVideoCorner() {
  const inButton = event => Boolean(videoCornerButton && event.composedPath().includes(videoCornerButton));
  const take = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!practiceFullscreen) openPracticeFullscreen();
  };
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick']) {
    window.addEventListener(type, event => inButton(event) && event.stopImmediatePropagation(), true);
  }
  // The browser selects a word at a double press, the nearest one when there is none under it, and Edge
  // then shows its small menu for selected text over the fullscreen lyrics.
  window.addEventListener(
    'mousedown',
    event => {
      const place = 'ytmusic-player-page ytmusic-player, #ytmls-fullscreen';
      if (event.detail > 1 && STATE.enabled && event.target.closest?.(place) && !event.target.closest('input')) {
        event.preventDefault();
      }
    },
    true
  );
  window.addEventListener('click', event => event.button === 0 && inButton(event) && take(event), true);
  window.addEventListener(
    'dblclick',
    event => {
      const frame = videoCornerFrame();
      if (event.button === 0 && frame && event.composedPath().includes(frame)) take(event);
    },
    true
  );
}
