// The extension's settings in the middle of the page (from the lyrics menu's 設定). Chrome always
// opens the toolbar popup under its icon, so the same settings page (popup.html) is shown here in a
// frame over a dimmed page instead. It closes with ×, Escape (also from inside the frame, which
// posts a message) or a click on the dimmed page. Over the fullscreen lyrics too, which stay open.
let settingsOverlayEl = null;
function closeSettingsOverlay() {
  const el = settingsOverlayEl;
  if (!el) return;
  settingsOverlayEl = null;
  el.classList.remove('is-open');
  const done = () => el.remove();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else setTimeout(done, 220);
  removeEventListener('keydown', settingsOverlayKey, true);
  // Opened over the fullscreen lyrics: their keys (Escape, Space) work again at once.
  if (practiceFullscreen && !practiceFullscreen.inert) practiceFullscreen.focus({preventScroll: true});
}
function settingsOverlayKey(event) {
  if (event.key === 'Escape' && settingsOverlayEl) {
    event.preventDefault();
    event.stopPropagation();
    closeSettingsOverlay();
  }
}
function openSettingsOverlay() {
  if (settingsOverlayEl) return;
  let url = '';
  try {
    url = chrome.runtime.getURL('popup/popup.html?embedded=1');
  } catch (_) {
    return;
  }
  const el = document.createElement('div');
  el.id = 'ytmls-settings-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '設定');
  const sheet = document.createElement('div');
  sheet.className = 'ytmls-settings-sheet';
  const frame = document.createElement('iframe');
  frame.src = url;
  frame.setAttribute('aria-label', '設定');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ytmls-settings-close';
  close.setAttribute('aria-label', '閉じる');
  // Drawn, not the × character: the character sat off centre in the circle (its glyph box differs
  // from font to font).
  close.innerHTML =
    '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
  close.addEventListener('click', closeSettingsOverlay);
  sheet.append(frame, close);
  el.append(sheet);
  el.addEventListener('click', event => {
    if (event.target === el) closeSettingsOverlay();
  });
  document.body.append(el);
  settingsOverlayEl = el;
  addEventListener('keydown', settingsOverlayKey, true);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
  frame.addEventListener(
    'load',
    () => {
      try {
        frame.focus();
      } catch (_) {}
    },
    {once: true}
  );
}
// Escape pressed inside the settings frame (popup-embed.js).
addEventListener('message', event => {
  let origin = '';
  try {
    origin = new URL(chrome.runtime.getURL('')).origin;
  } catch (_) {
    return;
  }
  if (event.origin === origin && event.data && event.data.type === 'ytmls-settings-close') closeSettingsOverlay();
});
