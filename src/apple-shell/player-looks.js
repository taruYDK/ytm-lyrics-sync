// ---------- The Now Playing page in one of four forms (設定の「再生画面の形」) ----------
// now: the top bar as on every page. under: title and controls under the artwork. cards: two glass
// cards. blend: the artwork melts into the window.
// The lyrics' column (tabs, 歌詞候補, lyrics) is the same in all four: its place and the size of its
// letters come from the window alone, so changing the form moves nothing there.
// Nothing is built twice: while the page is open, the top bar's own parts (title, position, controls,
// volume) are laid out in their new places (player-looks.css). Here only the places are worked out,
// from the window's size, and given as lengths. A window too small for this keeps the narrow page.
const LOOK_NAMES = ['under', 'cards', 'blend'];
// Where the lyrics' column begins: 47.1% of the window (so in fullscreen too, apple-shell.css).
const LYRICS_AT = 0.471;
// width, height: the window. side: what the sidebar covers. video: '' (the artwork), 'fit', 'full'.
// Returns null when there is no room.
function playerLookPlaces(look, {width, height, side = 0, video = '', next = false}) {
  const wide = width - side;
  if (!(look === 'now' || LOOK_NAMES.includes(look)) || wide < 980 || height < 560) return null;
  const round = Math.round;
  const between = (low, value, high) => Math.max(low, Math.min(high, value));
  const wideVideo = video === 'fit';
  const noArt = video === 'full';
  const edge = height < 680 ? 16 : 28;
  const lyrics = round(wide * LYRICS_AT);
  const end = round(between(24, wide / 30, 48)); // from the column to the window's right side
  const lyricsY = 126; // under the top bar (52px), the tabs and the line with the lyrics' source
  const lyricsH = height - lyricsY - edge;
  const column = {
    side,
    lyricsX: side + lyrics,
    lyricsY,
    lyricsW: wide - lyrics - end,
    lyricsH,
    // As wide as the lyrics in the usual form, beside 歌詞候補 and "…" (140px) in the others.
    tabs: wide - lyrics - end - (look === 'now' ? 12 : 160),
    // The letters: 32px at 960px, as fullscreen's (3.7vw at its usual 90%), fewer of them in a low window.
    text: round(between(1, Math.min(wide / 960, height / 450), 2.7) * 1000) / 1000
  };
  if (look === 'now') {
    // cover: YouTube Music's own size for it. Left to the room below it, it grew step by step.
    const cover = between(230, Math.min(lyrics - 88, height - 360), 800);
    return {...column, mainX: side + 44, mainW: lyrics - 88, gap: 44, cover};
  }
  if (look === 'under') {
    const room = height - 346; // the tabs above, the title and the controls below
    const w = round(
      wideVideo
        ? between(320, Math.min(lyrics - 88, (room * 16) / 9), 960)
        : between(230, Math.min(lyrics - 88, room), noArt ? 420 : 800)
    );
    const h = noArt ? 0 : wideVideo ? round((w * 9) / 16) : w;
    const all = h + 238;
    return {
      ...column,
      x: side + (noArt ? 44 : round((lyrics - w) / 2)),
      y: noArt ? height - all - 24 : Math.max(68, round((height - all) / 2) + 8),
      w,
      h
    };
  }
  if (look === 'cards') {
    const top = 56; // ⌄ and the account are above the cards
    const inner = height - top - edge;
    const foot = next && inner >= 600 ? 306 : 232; // title, controls, volume, next song
    const cardW = noArt ? Math.min(392, lyrics - 52 - edge) : lyrics - 52 - edge;
    const w = cardW - 52;
    const room = inner - 48 - foot;
    const artW = noArt ? 0 : round(wideVideo ? Math.min(w, (room * 16) / 9) : Math.min(w, room));
    const h = wideVideo ? round((artW * 9) / 16) : artW;
    const all = h + foot;
    const cardH = noArt ? all + 40 : inner;
    const cardY = height - edge - cardH;
    const x = side + edge + 26;
    const y = cardY + round((cardH - all) / 2);
    return {
      ...column,
      x,
      y,
      w,
      h,
      // In the middle of the card, which is as wide as the space before the lyrics.
      ...(noArt ? {} : {artX: x + round((w - artW) / 2), artY: y, artW, artH: h}),
      cardX: side + edge,
      cardY,
      cardW,
      cardH,
      edge,
      next: foot === 306
    };
  }
  const low = 100; // the position, the controls and the volume along the bottom
  const videoW = round(Math.min(lyrics - 88, ((height - low - 176) * 16) / 9));
  const videoH = round((videoW * 9) / 16);
  return {
    ...column,
    // It ends above the controls; the line being sung stays where it is in the other forms (tracking.js).
    lyricsH: height - lyricsY - low - 8,
    shorter: low + 8 - edge,
    x: side + 44,
    y: height - low,
    w: wide - 88,
    h: 0,
    artX: wideVideo ? side + 44 : 0,
    artY: wideVideo ? 72 + round((height - low - 176 - videoH) / 2) : 0,
    artW: wideVideo ? videoW : side + round(wide * 0.6),
    artH: wideVideo ? videoH : height
  };
}
const LOOK_LENGTHS = {
  side: 'side',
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
  lyricsH: 'lyrics-h',
  shorter: 'shorter',
  mainX: 'main-x',
  mainW: 'main-w',
  cover: 'cover',
  gap: 'gap'
};
let lookPlaces = null;
// The form and window for which the page did not take its places (checkPlayerLook): not tried again.
let lookMissedAt = '';
let lookMissedSince = 0;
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
const setLength = (el, name, value) => {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};
// Kept while the page is closed too: it closes in the form it had, and opens in it at once.
function fitPlayerLook() {
  const layout = layoutEl();
  const page = layout?.querySelector(':scope > ytmusic-player-page');
  const wantedLook = root.dataset.ytmlsPlayerLook || '';
  const known = wantedLook === 'now' || LOOK_NAMES.includes(wantedLook);
  if (!page || !shell || !active() || !root.classList.contains('ytmls-am') || !known) {
    clearPlayerLook(page);
    return;
  }
  const player = page.querySelector('#main-panel > ytmusic-player');
  const mode = player?.getAttribute('player-ui-state');
  // Closed, the video has left the page (its small player): the place it had is kept.
  if (mode === 'MINIPLAYER' && root.dataset.ytmlsColumn === wantedLook) return;
  const video = videoForm(player);
  updateUpNext(wantedLook);
  const places = playerLookPlaces(wantedLook, {
    width: document.documentElement.clientWidth,
    height: innerHeight,
    side: options.autohide ? 0 : parseFloat(root.style.getPropertyValue('--ytmls-am-side')) || 0,
    video,
    next: !ui.upnext.hidden
  });
  const at = `${wantedLook} ${innerWidth}x${innerHeight}`;
  if (!places || lookMissedAt === at) {
    clearPlayerLook(page);
    return;
  }
  // YouTube Music's own boxes between the page and its two columns take no part.
  for (const part of page.querySelectorAll('#main-panel, #side-panel')) {
    for (let el = part.parentElement; el && el !== page; el = el.parentElement) {
      if (!el.hasAttribute('data-ytmls-look-wrap')) el.setAttribute('data-ytmls-look-wrap', '');
    }
  }
  putLook(page, places);
  setLength(page, '--ytmls-look-text', String(places.text));
  // The page may start lower than the window: its parts are placed from the window's top all the same.
  setLength(page, '--look-top', `${-Math.round(page.offsetTop)}px`);
  const tabs = page.querySelector('#side-panel tp-yt-paper-tabs');
  const count = tabs
    ? [...tabs.querySelectorAll('tp-yt-paper-tab')].filter(tab => !tab.hidden && !tab.matches('.ytmls-tab-hidden'))
        .length
    : 3;
  const tabsW = wantedLook === 'now' ? places.tabs : Math.min((count || 3) * 114 + 6, places.tabs);
  setLength(page, '--look-tabs', `${tabsW}px`);
  setLookData('ytmlsShorter', places.shorter ? String(places.shorter) : '');
  setLookData('ytmlsColumn', wantedLook);
  if (wantedLook === 'now') {
    clearLookForm(page);
    checkPlayerLook(page, places, at);
    return;
  }
  lookPlaces = places;
  makeLookBack(page);
  putLook(shell, lookPlaces);
  setLookData('ytmlsLookVideo', video);
  setLookData('ytmlsLookNext', lookPlaces.next ? 'on' : '');
  const toggle = page.querySelector('ytmusic-av-toggle');
  // The box it is in (YouTube Music's own) does not decide its place.
  for (let el = toggle?.parentElement; el && el !== page && el.id !== 'main-panel'; el = el.parentElement) {
    if (!el.hasAttribute('data-ytmls-look-holder')) el.setAttribute('data-ytmls-look-holder', '');
  }
  const noToggle = !toggle || root.dataset.ytmlsAvHidden === 'true' || !toggle.checkVisibility();
  setLookData('ytmlsLookAv', noToggle ? '' : wantedLook === 'under' && lookPlaces.w >= 400 ? 'title' : 'volume');
  if (playerLook() !== wantedLook) {
    setLookData('ytmlsLook', wantedLook);
    scrollTextGeneration++;
    hideTip();
    hidePeek();
  }
  checkPlayerLook(page, places, at);
}
// YouTube Music may change its page. When the lyrics' column is still not where it should be half a
// second later, the page gets YouTube Music's own places back: better than one with nothing in it.
function checkPlayerLook(page, places, at) {
  const now = performance.now();
  // Not under the fullscreen lyrics: the page is not laid out there (over the video its column is set
  // aside by itself, content-visibility), which looked like a miss, and the form was gone for good.
  if (root.classList.contains('ytmls-fullscreen-open') || !lookMissed(page, places)) lookMissedSince = 0;
  else if (!lookMissedSince) lookMissedSince = now;
  else if (now - lookMissedSince > 500) {
    lookMissedAt = at;
    lookMissedSince = 0;
    clearPlayerLook(page);
  }
}
// Measured without the page's opening motion (offsets).
function lookMissed(page, places) {
  const side = page.querySelector('#side-panel');
  if (!side?.offsetParent) return false; // not shown now
  let x = 0;
  let y = page.offsetTop;
  for (let el = side; el && el !== page; el = el.offsetParent) {
    x += el.offsetLeft;
    y += el.offsetTop;
  }
  const tools = side.querySelector('#ytmls-tools');
  return (
    Math.abs(x - places.lyricsX) > 8 ||
    Math.abs(y - places.lyricsY) > 8 ||
    side.offsetHeight < 100 ||
    Boolean(tools?.offsetParent && tools.offsetParent !== page)
  );
}
// Back to the usual form: the top bar's parts at home, the artwork in the page's own column.
function clearLookForm(page) {
  if (!playerLook()) return;
  lookPlaces = null;
  for (const key of ['ytmlsLook', 'ytmlsLookVideo', 'ytmlsLookNext', 'ytmlsLookAv']) setLookData(key, '');
  scrollTextGeneration++;
  if (shell) putLook(shell, null);
  page?.querySelector(':scope > .ytmls-am-look-back')?.remove();
  for (const el of page?.querySelectorAll('[data-ytmls-look-holder]') || []) {
    el.removeAttribute('data-ytmls-look-holder');
  }
}
function clearPlayerLook(page) {
  clearLookForm(page);
  if (!root.dataset.ytmlsColumn) return;
  setLookData('ytmlsColumn', '');
  setLookData('ytmlsShorter', '');
  if (!page) return;
  putLook(page, null);
  for (const name of ['--look-top', '--look-tabs', '--ytmls-look-text']) page.style.removeProperty(name);
  for (const el of page.querySelectorAll('[data-ytmls-look-wrap]')) el.removeAttribute('data-ytmls-look-wrap');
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
  // The queue has not moved on to the new song yet: looked at again the next time, not 3 s later.
  if (next?.title === song) upNextAt = -Infinity;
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
