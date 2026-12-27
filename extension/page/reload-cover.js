// While what was there before a reload is put back (src/content/after-reload.js): on the Now Playing page
// and in the fullscreen lyrics, YouTube Music's page being built, the song at another place and the
// fullscreen opening late were all seen. A soft picture of the song's cover lies over them from the page's
// first frame, and fades away once everything is in its place.
(() => {
  'use strict';
  let note = null;
  try {
    // Only read here: after-reload.js takes it, with the same rules.
    note = JSON.parse(sessionStorage.getItem('ytmlsBeforeReload') || 'null');
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') note = null;
  } catch (_) {}
  if (!note || !(note.pageOpen || note.fullscreen) || !(Date.now() - note.at < 2 * 60 * 1000)) return;

  const LONGEST_MS = 4500;
  const cover = document.createElement('div');
  cover.id = 'ytmls-reload-cover';
  cover.setAttribute('aria-hidden', 'true');
  cover.style.cssText =
    'position:fixed;inset:0;z-index:2147483646;overflow:hidden;background:#0c0c0e;pointer-events:none;contain:strict';
  if (/^https:\/\/(?:[\w-]+\.)*(?:googleusercontent\.com|ggpht\.com|ytimg\.com)\//.test(note.cover || '')) {
    const picture = new Image();
    picture.alt = '';
    picture.decoding = 'sync';
    picture.style.cssText =
      'position:absolute;inset:-12%;width:124%;height:124%;object-fit:cover;filter:blur(70px) saturate(1.3) brightness(.5)';
    picture.src = note.cover;
    cover.append(picture);
  }
  document.documentElement.append(cover);

  let timer = 0;
  let leaving = false;
  function leave() {
    if (leaving) return;
    leaving = true;
    clearTimeout(timer);
    for (const type of ['pointerdown', 'keydown']) removeEventListener(type, pressed, true);
    document.removeEventListener('visibilitychange', countDown);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fade = cover.animate([{opacity: 1}, {opacity: 0}], {
      duration: still ? 0 : 420,
      easing: 'ease-in-out',
      fill: 'forwards'
    });
    // (A hidden tab's animations do not run.)
    fade.onfinish = () => cover.remove();
    setTimeout(() => cover.remove(), 700);
  }
  // Pressed something, or it takes long: the page as it is. Counted only while the tab is looked at.
  const pressed = event => {
    if (event.type === 'keydown' && (event.repeat || event.ctrlKey || event.metaKey || event.key === 'F5')) return;
    leave();
  };
  function countDown() {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(leave, LONGEST_MS);
  }
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, pressed, true);
  document.addEventListener('visibilitychange', countDown);
  countDown();
  globalThis.ytmlsReloadCover = {leave};
})();
