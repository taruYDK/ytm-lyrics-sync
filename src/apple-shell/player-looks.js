// ---------- The Now Playing page in one of four forms (設定の「再生画面の形」) ----------
// now: the top bar as on every page. under: title and controls under the artwork. cards: two glass
// cards. blend: the artwork melts into the window.
// Nothing is built twice: while the page is open, the top bar's own parts (title, position, controls,
// volume) are laid out in their new places (player-looks.css). Here only the places are worked out,
// from the window's size, and given as lengths. A window too small for a form keeps the usual page.
const LOOK_NAMES = ['under', 'cards', 'blend'];
// width, height: the window. side: what the sidebar covers. video: '' (the artwork), 'fit', 'full'.
// Returns null when there is no room.
function playerLookPlaces(look, {width, height, side = 0, video = '', next = false}) {
  const wide = width - side;
  if (!LOOK_NAMES.includes(look) || wide < 980 || height < 560) return null;
  const round = Math.round;
  const between = (low, value, high) => Math.max(low, Math.min(high, value));
  const wideVideo = video === 'fit';
  const noArt = video === 'full';
  const buttons = 246; // 歌詞候補, "…" and the account, at the right end of the tabs' line
  if (look === 'under') {
    const lyrics = round(wide * 0.48);
    const room = height - 346; // the tabs above, the title and the controls below
    const w = round(
      wideVideo
        ? between(320, Math.min(lyrics - 88, (room * 16) / 9), 760)
        : between(230, Math.min(lyrics - 120, room), noArt ? 420 : 640)
    );
    const h = noArt ? 0 : wideVideo ? round((w * 9) / 16) : w;
    const all = h + 238;
    return {
      side,
      x: side + (noArt ? 44 : round((lyrics - w) / 2)),
      y: noArt ? height - all - 24 : Math.max(72, round((height - all) / 2) + 8),
      w,
      h,
      lyricsX: side + lyrics,
      lyricsY: 84,
      lyricsW: wide - lyrics - 28,
      lyricsH: height - 84,
      tabs: width - buttons * 2
    };
  }
  if (look === 'cards') {
    const edge = height < 680 ? 16 : 28;
    const inner = height - edge * 2;
    const foot = next && inner >= 600 ? 306 : 232; // title, controls, volume, next song
    const room = inner - 48 - foot;
    const most = wide - edge * 2 - 72 - (430 + buttons); // the other card keeps room for its line
    const w = round(
      wideVideo
        ? between(230, Math.min(wide * 0.36, (room * 16) / 9, most), 640)
        : between(230, Math.min(wide * 0.3, room, most), noArt ? 340 : 560)
    );
    const h = noArt ? 0 : wideVideo ? round((w * 9) / 16) : w;
    const all = h + foot;
    const cardH = noArt ? all + 40 : inner;
    const cardY = height - edge - cardH;
    const cardW = w + 52;
    // Over the video the lyrics lie on its shade, not on a card.
    const half = side + Math.min(round(wide * 0.47), wide - edge - buttons - 408);
    const lyrics = Math.max(side + edge + cardW + 20, noArt ? half : 0);
    const tabs = width - edge - buttons - lyrics - 68;
    return {
      side,
      x: side + edge + 26,
      y: cardY + round((cardH - all) / 2),
      w,
      h,
      cardX: side + edge,
      cardY,
      cardW,
      cardH,
      edge,
      lyricsX: lyrics + 32,
      lyricsY: edge + 84,
      lyricsW: width - edge - lyrics - 44,
      lyricsH: inner - 84,
      tabs,
      // ⌄, and the tabs 48px after it: from the lyrics' own edge, or as near as 歌詞候補 leaves room for.
      headX: Math.min(lyrics + 44, width - edge - buttons - 48 - Math.min(348, tabs)),
      next: foot === 306
    };
  }
  const lyrics = round(wide * 0.55);
  const low = 100; // the position, the controls and the volume along the bottom
  const videoW = round(Math.min(lyrics - 84, ((height - low - 176) * 16) / 9));
  const videoH = round((videoW * 9) / 16);
  return {
    side,
    x: side + 44,
    y: height - low,
    w: wide - 88,
    h: 0,
    artX: wideVideo ? side + 44 : 0,
    artY: wideVideo ? 72 + round((height - low - 176 - videoH) / 2) : 0,
    artW: wideVideo ? videoW : side + round(wide * 0.625),
    artH: wideVideo ? videoH : height,
    lyricsX: side + lyrics,
    lyricsY: 84,
    lyricsW: wide - lyrics - 28,
    lyricsH: height - 84 - low - 8,
    tabs: width - buttons - side - 74
  };
}
const LOOK_LENGTHS = {
  side: 'side',
  headX: 'head-x',
  x: 'x',
  y: 'y',
  w: 'w',
  h: 'h',
  artX: 'art-x',
  artY: 'art-y',
  artW: 'art-w',
  artH: 'art-h',
  cardX: 'card-x',
  cardY: 'card-y',
  cardW: 'card-w',
  cardH: 'card-h',
  edge: 'edge',
  lyricsX: 'lyrics-x',
  lyricsY: 'lyrics-y',
  lyricsW: 'lyrics-w',
  lyricsH: 'lyrics-h'
};
let lookPlaces = null;
const playerLook = () => root.dataset.ytmlsLook || '';
function putLook(el, places) {
  for (const [key, name] of Object.entries(LOOK_LENGTHS)) {
    const next = places?.[key] === undefined ? '' : `${places[key]}px`;
    if (el.style.getPropertyValue(`--look-${name}`) === next) continue;
    if (next) el.style.setProperty(`--look-${name}`, next);
    else el.style.removeProperty(`--look-${name}`);
  }
}
function setLookData(key, value) {
  if ((root.dataset[key] || '') === value) return;
  if (value) root.dataset[key] = value;
  else delete root.dataset[key];
}
// Kept while the page is closed too: it closes in the form it had, and opens in it at once.
function fitPlayerLook() {
  const layout = layoutEl();
  const page = layout?.querySelector(':scope > ytmusic-player-page');
  const wantedLook = root.dataset.ytmlsPlayerLook || '';
  const shown = page && shell && active() && root.classList.contains('ytmls-am') && LOOK_NAMES.includes(wantedLook);
  if (!shown) {
    clearPlayerLook(page);
    return;
  }
  const player = page.querySelector('#main-panel > ytmusic-player');
  const mode = player?.getAttribute('player-ui-state');
  // Closed, the video has left the page (its small player): the place it had is kept.
  if (mode === 'MINIPLAYER' && playerLook() === wantedLook) return;
  const video = !player?.hasAttribute('video-mode')
    ? ''
    : root.dataset.ytmlsVideoStyle === 'full' && innerWidth >= 936
      ? 'full'
      : 'fit';
  updateUpNext(wantedLook);
  lookPlaces = playerLookPlaces(wantedLook, {
    width: document.documentElement.clientWidth,
    height: innerHeight,
    side: options.autohide ? 0 : parseFloat(root.style.getPropertyValue('--ytmls-am-side')) || 0,
    video,
    next: !ui.upnext.hidden
  });
  if (!lookPlaces) {
    clearPlayerLook(page);
    return;
  }
  makeLookBack(page);
  // YouTube Music's own boxes between the page and its two columns take no part.
  for (const part of page.querySelectorAll('#main-panel, #side-panel')) {
    for (let el = part.parentElement; el && el !== page; el = el.parentElement) {
      if (!el.hasAttribute('data-ytmls-look-wrap')) el.setAttribute('data-ytmls-look-wrap', '');
    }
  }
  putLook(shell, lookPlaces);
  putLook(page, lookPlaces);
  // The page may start lower than the window: its parts are placed from the window's top all the same.
  const top = `${-Math.round(page.offsetTop)}px`;
  if (page.style.getPropertyValue('--look-top') !== top) page.style.setProperty('--look-top', top);
  const tabs = page.querySelector('#side-panel tp-yt-paper-tabs');
  const count = tabs
    ? [...tabs.querySelectorAll('tp-yt-paper-tab')].filter(tab => !tab.hidden && !tab.matches('.ytmls-tab-hidden'))
        .length
    : 3;
  const tabsWide = `${Math.min((count || 3) * 114 + 6, lookPlaces.tabs)}px`;
  if (page.style.getPropertyValue('--look-tabs') !== tabsWide) page.style.setProperty('--look-tabs', tabsWide);
  setLookData('ytmlsLookVideo', video);
  setLookData('ytmlsLookNext', lookPlaces.next ? 'on' : '');
  const toggle = page.querySelector('ytmusic-av-toggle');
  const noToggle = !toggle || root.dataset.ytmlsAvHidden === 'true' || getComputedStyle(toggle).display === 'none';
  setLookData('ytmlsLookAv', noToggle ? '' : wantedLook === 'under' && lookPlaces.w >= 400 ? 'title' : 'volume');
  if (playerLook() === wantedLook) return;
  setLookData('ytmlsLook', wantedLook);
  scrollTextGeneration++;
  hideTip();
  hidePeek();
}
function clearPlayerLook(page) {
  if (!playerLook()) return;
  lookPlaces = null;
  for (const key of ['ytmlsLook', 'ytmlsLookVideo', 'ytmlsLookNext', 'ytmlsLookAv']) setLookData(key, '');
  scrollTextGeneration++;
  if (shell) putLook(shell, null);
  if (!page) return;
  putLook(page, null);
  page.style.removeProperty('--look-top');
  page.style.removeProperty('--look-tabs');
  for (const el of page.querySelectorAll('[data-ytmls-look-wrap]')) el.removeAttribute('data-ytmls-look-wrap');
  page.querySelector(':scope > .ytmls-am-look-back')?.remove();
}
// The glass cards, or the shade over the melted artwork: behind the page's own parts.
function makeLookBack(page) {
  if (page.querySelector(':scope > .ytmls-am-look-back')) return;
  const back = document.createElement('div');
  back.className = 'ytmls-am-look-back';
  back.setAttribute('aria-hidden', 'true');
  back.append(document.createElement('i'), document.createElement('i'));
  page.append(back);
}
// In the page's forms the small labels are above what they belong to (below there is no room).
const tipAbove = el =>
  playerLook() && root.classList.contains('ytmls-am-page-open') && el.closest('#ytmls-am')
    ? el.getBoundingClientRect().top - 30
    : null;

// ---------- 次の曲 on the card ----------
function buildUpNext() {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'ytmls-am-upnext';
  el.hidden = true;
  el.innerHTML = '<img alt=""><span><small>次の曲</small><b></b></span>';
  el.addEventListener('click', () => {
    const tabs = layoutEl()?.querySelectorAll('ytmusic-player-page #side-panel tp-yt-paper-tab');
    tabs?.[0]?.click();
  });
  ui.upnext = el;
  return el;
}
let upNextAt = -Infinity;
let upNextSong = '';
// Read from the queue when the song changes, and every few seconds (the queue may be reordered).
function updateUpNext(look) {
  if (!ui.upnext) return;
  if (look !== 'cards') {
    ui.upnext.hidden = true;
    upNextAt = -Infinity;
    return;
  }
  const now = performance.now();
  const song = ui.title?.textContent || '';
  if (song === upNextSong && now - upNextAt < 3000) return;
  upNextSong = song;
  upNextAt = now;
  const next = nextInQueue();
  if (ui.upnext.hidden !== !next) ui.upnext.hidden = !next;
  if (!next) return;
  const [img, text] = ui.upnext.children;
  const art = /^(https|data):/.test(next.art) ? next.art : '';
  if (img.hidden !== !art) img.hidden = !art;
  if (art && img.getAttribute('src') !== art) img.setAttribute('src', art);
  const name = next.artist ? `${next.title} — ${next.artist}` : next.title;
  if (text.lastElementChild.textContent !== name) text.lastElementChild.textContent = name;
  const label = `次の曲：${name}（次のコンテンツを開く）`;
  if (ui.upnext.getAttribute('aria-label') !== label) ui.upnext.setAttribute('aria-label', label);
}
