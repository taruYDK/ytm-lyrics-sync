// ---------- 次のコンテンツ：シャッフル・追加・削除で、曲の行が動く ----------
// YouTube Music keeps the rows and writes the other songs into them, all at once, about 0.4 s after the press.
// So where each song stood is remembered at the press, and when the songs change, the rows on the screen
// come from there. transform only, and only the rows in sight.
const SHUFFLE_BUTTONS =
  'ytmusic-player-bar .shuffle, ytmusic-player-bar .ytmusicPlayerControlsShuffleButton, ytmusic-miniplayer .ytmusicPlayerControlsShuffleButton';
const SHUFFLE_WAIT_MS = 3000;
// "キューに追加", "次に再生" and "キューから削除" in a song's menu: the same way, the rows below a song that
// went or came slide to their new places, and one that came in fades in where it is.
const SONG_MENU =
  'ytmusic-menu-popup-renderer :is(ytmusic-menu-service-item-renderer, ytmusic-menu-navigation-item-renderer)';
let shuffleWatch = null; // {observer, timer}
let shuffleSlides = []; // the last ones, maybe still on their way when shuffle is pressed again

function endShuffleWatch() {
  shuffleWatch?.observer.disconnect();
  clearTimeout(shuffleWatch?.timer);
  shuffleWatch = null;
}
// Each row with its song's name; the same song twice in the list is told apart by its turn.
function queueSongs() {
  const seen = new Map();
  return fullscreenQueueItems()
    .filter(row => !row.closest('#automix-contents'))
    .map(row => {
      const text = ['.song-title', '.byline', '.duration'].map(part => row.querySelector(part)?.textContent.trim());
      const name = text.join('\n');
      const turn = seen.get(name) || 0;
      seen.set(name, turn + 1);
      return {row, name, key: `${name}\n${turn}`};
    });
}
// The part of the window the list is seen in.
function queueFrame(row) {
  const box = row.closest('ytmusic-tab-renderer, #side-panel')?.getBoundingClientRect();
  return box && {top: Math.max(0, box.top), bottom: Math.min(innerHeight, box.bottom)};
}
// move: what to do with the rows once their songs have changed.
function watchQueue(move) {
  endShuffleWatch();
  const queue = document.querySelector('ytmusic-player-page ytmusic-player-queue');
  const page = document.querySelector('ytmusic-app-layout[player-page-open]');
  if (!queue?.offsetParent || !page || !playerFeedbackEnabled()) return;
  if (document.documentElement.classList.contains('ytmls-fullscreen-open')) return;
  const before = queueSongs();
  if (before.length < 2) return;
  const tops = before.map(({row}) => row.getBoundingClientRect().top);
  const places = new Map(before.map(({key}, i) => [key, tops[i]]));
  const stood = before.map(({name}, i) => ({name, top: tops[i]}));
  const order = before.map(song => song.key).join('\0');
  const observer = new MutationObserver(() => {
    const now = queueSongs();
    if (now.map(song => song.key).join('\0') === order) return;
    endShuffleWatch();
    move(now, places, stood);
  });
  observer.observe(queue, {childList: true, subtree: true, characterData: true});
  shuffleWatch = {observer, timer: setTimeout(endShuffleWatch, SHUFFLE_WAIT_MS)};
}
// The songs before and after the place the list was changed at are the same as they were.
function moveEditedRows(songs, places, stood) {
  const frame = songs[0] && queueFrame(songs[0].row);
  if (!frame) return;
  const more = songs.length - stood.length;
  const least = Math.min(songs.length, stood.length);
  let head = 0;
  while (head < least && songs[head].name === stood[head].name) head++;
  let tail = 0;
  while (tail < least - head && songs.at(-1 - tail).name === stood.at(-1 - tail).name) tail++;
  // Another list altogether (a mix started from the menu): nothing in it has a place to come from.
  if (head + tail < least) return;
  shuffleSlides.forEach(slide => slide.cancel());
  const timing = {duration: 380, easing: 'cubic-bezier(.3, .8, .3, 1)', fill: 'backwards'};
  shuffleSlides = [];
  for (let i = head; i < songs.length; i++) {
    const {row} = songs[i];
    const {top, bottom} = row.getBoundingClientRect();
    if (bottom < frame.top) continue;
    if (top > frame.bottom) break;
    const way = i < songs.length - tail ? null : stood[i - more].top - top;
    if (way === null) {
      shuffleSlides.push(row.animate([{opacity: 0, transform: 'translateX(20px)'}, {}], {...timing, delay: 90}));
    } else if (Math.abs(way) >= 1) {
      shuffleSlides.push(row.animate([{transform: `translateY(${way}px)`}, {}], timing));
    }
  }
}
function moveShuffledRows(songs, places) {
  const frame = songs[0] && queueFrame(songs[0].row);
  if (!frame) return;
  // Where the rows stand, not where the last shuffle's slide has them now.
  shuffleSlides.forEach(slide => slide.cancel());
  const moves = [];
  for (const {row, key} of songs) {
    const {top, bottom, height} = row.getBoundingClientRect();
    if (bottom < frame.top) continue;
    if (top > frame.bottom) break;
    const from = places.get(key);
    // From out of sight (or new to the list): from just past the edge it was at, and it fades in.
    const seen = from !== undefined && from + height > frame.top && from < frame.bottom;
    const start = seen ? from : from < frame.top ? frame.top - height : frame.bottom;
    const way = seen ? start - top : Math.max(-160, Math.min(160, start - top));
    if (Math.abs(way) >= 1) moves.push({row, way, seen});
  }
  shuffleSlides = moves.map(({row, way, seen}, i) =>
    row.animate(
      [
        {transform: `translateY(${way}px)`, opacity: seen ? 1 : 0.3},
        {opacity: 0.85, offset: 0.3},
        {transform: 'none', opacity: 1}
      ],
      {duration: 560, delay: Math.min(i, 12) * 14, easing: 'cubic-bezier(.3, .9, .25, 1)', fill: 'backwards'}
    )
  );
}

// ---------- 次のコンテンツ・歌詞・関連コンテンツ：中身も押した向きへ ----------
// The three tabs share one box, whose contents change a moment after the press (up to a quarter of a second):
// it is looked at until they have, and what came in slides a little from the side of its tab.
const TAB_WAIT_MS = 900;
let tabWatch = 0;
function shownTabContent() {
  // Not the whole lyrics panel: 歌詞候補 and "…" are placed from the page, and a moving box would take them along.
  const lyrics = document.querySelector('ytmusic-player-page #ytmls-list');
  if (lyrics?.checkVisibility()) return {name: 'lyrics', parts: [lyrics]};
  const box = document.querySelector('ytmusic-player-page #side-panel ytmusic-tab-renderer:not(.ytmls-replaced)');
  const parts = box ? [...box.children].filter(el => el.checkVisibility()) : [];
  return {name: parts.length ? box.getAttribute('page-type') || 'other' : '', parts};
}
function watchTabContent(tab) {
  const tabs = [...(tab.closest('tp-yt-paper-tabs, [role="tablist"]')?.querySelectorAll('tp-yt-paper-tab') || [])];
  const to = tabs.indexOf(tab);
  // The one shown now: ours over a tab that cannot be pressed counts as 歌詞 (external-tab.js).
  const at = tabs.findIndex(el =>
    externalLyricsOpen
      ? el === externalLyricsTab
      : el.getAttribute('aria-selected') === 'true' || el.classList.contains('iron-selected')
  );
  if (to < 0 || at < 0 || to === at) return;
  const before = shownTabContent().name;
  const token = ++tabWatch;
  const until = performance.now() + TAB_WAIT_MS;
  const look = () => {
    if (token !== tabWatch || performance.now() > until) return;
    const {name, parts} = shownTabContent();
    if (!name || name === before) {
      requestAnimationFrame(look);
      return;
    }
    // A tab's contents coming from the right would bring up a bar to scroll sideways for that moment.
    const timing = {duration: 340, easing: 'cubic-bezier(.2, .8, .3, 1)'};
    if (name !== 'lyrics') parts[0].parentElement.animate({overflowX: ['hidden', 'hidden']}, timing);
    for (const part of parts) {
      part.animate(
        [
          {transform: `translateX(${to > at ? 36 : -36}px)`, opacity: 0},
          {transform: 'none', opacity: 1}
        ],
        timing
      );
    }
  };
  requestAnimationFrame(look);
}
function startListMotion() {
  document.addEventListener(
    'click',
    event => {
      if (!playerFeedbackEnabled() || !(event.target instanceof Element)) return;
      if (event.target.closest(SHUFFLE_BUTTONS)) watchQueue(moveShuffledRows);
      else if (event.target.closest(SONG_MENU)) watchQueue(moveEditedRows);
      const tab = event.target.closest('ytmusic-player-page tp-yt-paper-tab');
      // Only a tab somebody pressed, not one the extension opens by itself (auto-open.js).
      if (tab && performance.now() - Math.max(linePress.at, tabKeyAt) < 1200) watchTabContent(tab);
    },
    true
  );
  document.addEventListener('keydown', () => (tabKeyAt = performance.now()), {capture: true, passive: true});
}
let tabKeyAt = -1e9;
