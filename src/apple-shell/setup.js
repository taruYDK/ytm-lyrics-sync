  'use strict';
  const root = document.documentElement;
  const defaults = {appleShellEnabled: true, appleAmbientEnabled: true, appleSideAutohide: true, appleAlbumButtons: true};
  let wanted = true;
  // Parts of the screen that can be switched off in the settings.
  const options = {ambient: true, autohide: true, album: true};
  function readOptions(stored) {
    if ('appleAmbientEnabled' in stored) options.ambient = stored.appleAmbientEnabled !== false;
    if ('appleSideAutohide' in stored) options.autohide = stored.appleSideAutohide !== false;
    if ('appleAlbumButtons' in stored) options.album = stored.appleAlbumButtons !== false;
  }
  let settingsLoaded = false; // stay off until the saved switch is known (no flash when it is off)
  let extensionEnabled = true;
  let shell = null;
  const ui = {};
  let guideSignature = '';
  let escapeListenerAdded = false;
  // A shell that was removed or failed: what pointed into it is forgotten, so the next build starts
  // clean (the sidebar is filled again, the song banner is made again).
  function forgetShell() {
    shell?.remove();
    shell = null;
    guideSignature = '';
    lastLayout = '';
    ui.toast = null;
  }
  let lastLayout = '';
  let progressFrame = 0;
  let toolbarError = '';
  let seeking = false;
  let video = null;

  const svg = (body, filled = false) => `<svg viewBox="0 0 24 24" aria-hidden="true" ${filled ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'}>${body}</svg>`;
  const ICONS = {
    home: svg('<path d="M4 11 12 4.5 20 11v8a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>'),
    explore: svg('<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>'),
    library: svg('<path d="M5 4.5v15M9 4.5v15M13 5l4.5 14.5"/>'),
    samples: svg('<rect x="5.5" y="3.5" width="13" height="17" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>'),
    upgrade: svg('<path d="M12 3.5 14.4 9l5.6.5-4.3 3.7 1.3 5.6L12 15.9l-5 2.9 1.3-5.6L4 9.5 9.6 9z"/>'),
    liked: svg('<path d="M12 19.5s-7.5-4.4-7.5-9.7A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.2c0 5.3-7.5 9.7-7.5 9.7z"/>'),
    playlist: svg('<path d="M4.5 6.5h11M4.5 11h11M4.5 15.5h6"/><circle cx="16.5" cy="17" r="2"/><path d="M18.5 17V9.5l2-.8"/>'),
    item: svg('<circle cx="12" cy="12" r="3"/>'),
    search: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4.5 4.5"/>'),
    sidebar: svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9.5 5v14"/><path d="M5.8 8.5h1.6M5.8 11h1.6"/>'),
    menu: svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>'),
    play: svg('<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z"/>', true),
    pause: svg('<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>', true),
    prev: svg('<path d="M11.5 6.3v11.4a.6.6 0 0 1-1 .5L3.8 12.5a.6.6 0 0 1 0-1l6.7-5.7a.6.6 0 0 1 1 .5zm9 0v11.4a.6.6 0 0 1-1 .5l-6.7-5.7a.6.6 0 0 1 0-1l6.7-5.7a.6.6 0 0 1 1 .5z"/>', true),
    next: svg('<path d="M12.5 6.3v11.4a.6.6 0 0 0 1 .5l6.7-5.7a.6.6 0 0 0 0-1l-6.7-5.7a.6.6 0 0 0-1 .5zm-9 0v11.4a.6.6 0 0 0 1 .5l6.7-5.7a.6.6 0 0 0 0-1L4.5 5.8a.6.6 0 0 0-1 .5z"/>', true),
    shuffle: svg('<path d="M3.5 7h3.2c2 0 3.2 1 4.3 2.6l2 3c1 1.5 2.2 2.4 4.2 2.4h3.3M3.5 17h3.2c1.4 0 2.4-.5 3.3-1.4M14 8.4c.9-.9 1.9-1.4 3.2-1.4h3.3M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5"/>'),
    repeat: svg('<path d="M4.5 11V9.5a2.5 2.5 0 0 1 2.5-2.5h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5"/>'),
    // Repeat one: the same arrows with a small 1 in the middle, like Apple Music.
    repeatOne: svg('<path d="M4.5 11V9.5a2.5 2.5 0 0 1 2.5-2.5h12.5M17 4.5 19.5 7 17 9.5M19.5 13v1.5A2.5 2.5 0 0 1 17 17H4.5M7 19.5 4.5 17 7 14.5"/><path d="M10.9 10.5 12.5 9.3V14.7" stroke-width="1.8"/>'),
    lyrics: svg('<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8.5 10h1M8.5 12.8h1M12 10h3.5M12 12.8h3.5"/>'),
    queue: svg('<path d="M4.5 6.5h15M4.5 11h15M4.5 15.5h8"/><path d="m15.5 14 4 2.5-4 2.5z"/>'),
    note: svg('<path d="M9 18V6.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
    star: svg('<path d="M12 3.8 14.5 9l5.7.6-4.3 3.9 1.2 5.7L12 16.3l-5.1 2.9 1.2-5.7-4.3-3.9L9.5 9z"/>'),
    starFilled: svg('<path d="M12 3.8 14.5 9l5.7.6-4.3 3.9 1.2 5.7L12 16.3l-5.1 2.9 1.2-5.7-4.3-3.9L9.5 9z"/>', true),
    speaker: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
    speakerLow: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6"/>'),
    speakerMuted: svg('<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="m15.5 9.5 5 5M20.5 9.5l-5 5"/>'),
    miniplayer: svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><rect x="11.5" y="11.5" width="7" height="5.5" rx="1.2" fill="currentColor" stroke="none"/>'),
    account: svg('<circle cx="12" cy="9" r="3.5"/><path d="M5.5 19.5c1.2-3 3.7-4.5 6.5-4.5s5.3 1.5 6.5 4.5"/>'),
  };

  function iconFor(title, sectionIndex) {
    const t = String(title || '');
    if (/ホーム|^home$/i.test(t)) return 'home';
    if (/探索|explore/i.test(t)) return 'explore';
    if (/ライブラリ|library/i.test(t)) return 'library';
    if (/サンプル|samples/i.test(t)) return 'samples';
    if (/アップグレード|upgrade|premium/i.test(t)) return 'upgrade';
    if (/高評価|liked/i.test(t)) return 'liked';
    return sectionIndex > 0 ? 'playlist' : 'item';
  }

  const q = selector => document.querySelector(selector);
  const playerBar = () => q('ytmusic-player-bar');
  const layoutEl = () => q('ytmusic-app-layout');
  function barButton(selector) {
    const bar = playerBar();
    return bar ? bar.querySelector(selector) : null;
  }
  // Some of YouTube Music's buttons and queue items answer only to their own "tap". After a click,
  // watch for it to show (every 150ms) and send a tap only if nothing changed after 1.5 seconds,
  // so a slow page that did take the click is not toggled back.
  function tapIfUnchanged(el, changed) {
    let waited = 0;
    const check = () => {
      if (changed()) return;
      waited += 150;
      if (waited < 1500) { setTimeout(check, 150); return; }
      try { el.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {}
    };
    setTimeout(check, 150);
  }
  // Press one of YouTube Music's (hidden) buttons. If `changed` is given and nothing changed shortly
  // after the click, the button's own "tap" event is sent as well (its Polymer buttons listen for it).
  function press(el, changed) {
    if (!el) return false;
    const target = el.querySelector?.('button') || el;
    target.click();
    if (changed) tapIfUnchanged(el, changed);
    return true;
  }
