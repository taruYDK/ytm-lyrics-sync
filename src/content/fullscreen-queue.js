// ---------- 全画面歌詞：次のコンテンツ ----------
// A button beside "…" opens YouTube Music's queue over the lyrics; a press on a song plays it. The list is
// made only when it is opened, from the page's own (which is not drawn behind the view), and looked over
// about once a second while it is open.
const FULLSCREEN_QUEUE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5h16M4 12h9M4 17.5h9M17 11.8v7l4.6-3.5z"/></svg>';

function addFullscreenQueue(box, corner) {
  const button = fullscreenPart('button', 'ytmls-full-close ytmls-full-queue-button');
  button.type = 'button';
  button.setAttribute('aria-label', '次のコンテンツ');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = FULLSCREEN_QUEUE_ICON;
  button.addEventListener('click', () => {
    if (box.queue) closeFullscreenQueue(box);
    else openFullscreenQueue(box);
  });
  box.queueButton = button;
  corner.append(button);
  // A press beside the list closes it, as with a menu (the press still does what it does there).
  box.addEventListener('pointerdown', event => {
    if (box.queue && !event.target.closest?.('.ytmls-full-queue, .ytmls-full-queue-button')) closeFullscreenQueue(box);
  });
}

// The songs of the page's queue: not the hidden video version that follows each.
function fullscreenQueueItems() {
  return [...document.querySelectorAll('ytmusic-player-queue-item')].filter(
    item => !item.closest('#counterpart-renderer')
  );
}
function openFullscreenQueue(box) {
  if (box.moreMenu?.open) box.moreMenu.open = false;
  const panel = fullscreenPart('section', 'ytmls-full-queue');
  panel.setAttribute('aria-label', '次のコンテンツ');
  const head = fullscreenPart('header', 'ytmls-full-queue-head');
  const name = fullscreenPart('h2', '');
  name.textContent = '次のコンテンツ';
  const left = fullscreenPart('span', '');
  head.append(name, left);
  const list = fullscreenPart('div', 'ytmls-full-queue-list');
  panel.append(head, list);
  box.append(panel);
  box.queue = {panel, left, list, signature: '', covers: new Map()};
  box.queueButton.setAttribute('aria-expanded', 'true');
  updateFullscreenQueue(box);
  // The playing song near the top, with the one before it still in sight.
  const now = list.querySelector('[aria-current]');
  if (now) list.scrollTop = now.offsetTop - now.offsetHeight;
  glassMorph(panel, box.queueButton);
  if (playerFeedbackEnabled()) cascadeFullscreenQueue(list);
}
// While the glass opens out of the button, the songs in sight come in one after another, each a little
// after the one above, and settle softly.
function cascadeFullscreenQueue(list) {
  const top = list.scrollTop;
  const bottom = top + list.clientHeight;
  const seen = [...list.children].filter(row => row.offsetTop + row.offsetHeight > top && row.offsetTop < bottom);
  seen.forEach((row, index) => {
    row.animate(
      [
        {opacity: 0, transform: 'translate(26px, 14px) scale(.96)'},
        {opacity: 1, transform: 'none'}
      ],
      {duration: 480, delay: 90 + index * 34, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards'}
    );
  });
}
function closeFullscreenQueue(box) {
  const panel = box.queue?.panel;
  if (!panel) return;
  if (panel.contains(document.activeElement)) box.queueButton.focus({preventScroll: true});
  box.queue = null;
  box.queueButton.setAttribute('aria-expanded', 'false');
  panel.inert = true;
  glassMorph(panel, box.queueButton, {closing: true, onDone: () => panel.remove()});
}

// Called about once a second with the view's slow round (fullscreen-now.js): made anew only when the
// songs or the playing one are others.
function updateFullscreenQueue(box) {
  const items = fullscreenQueueItems();
  // Nothing in it (yet): no button to an empty list.
  setHiddenIfNew(box.queueButton, !items.length);
  const queue = box.queue;
  if (!queue) return;
  if (!items.length) {
    closeFullscreenQueue(box);
    return;
  }
  const head = document.querySelector('ytmusic-queue-header-renderer');
  setTextIfNew(queue.left, head ? queueLeftNow(head) : '');
  const text = (item, selector) => (item.querySelector(selector)?.textContent || '').replace(/\s+/g, ' ').trim();
  // (The suggestions can hold a second marked song: the first one marked is the one playing.)
  const at = items.findIndex(item => item.hasAttribute('selected'));
  const songs = items.map((item, index) => ({
    item,
    playing: index === at,
    title: text(item, '.song-title'),
    artist: text(item, '.byline').split(/[•·]/)[0].trim(),
    time: text(item, '.duration'),
    suggested: Boolean(item.closest('#automix-contents'))
  }));
  const signature = JSON.stringify(
    songs.map(({title, artist, playing, suggested}) => [title, artist, playing, suggested])
  );
  if (signature === queue.signature) return;
  queue.signature = signature;
  const scrolled = queue.list.scrollTop;
  const focused = [...queue.list.querySelectorAll('button')].indexOf(document.activeElement);
  const rows = [];
  queue.pictures = new Map();
  for (const song of songs) {
    if (song.suggested && !rows.some(row => row.matches('.ytmls-full-queue-part'))) {
      const part = fullscreenPart('p', 'ytmls-full-queue-part');
      part.textContent = '自動再生';
      rows.push(part);
    }
    rows.push(fullscreenQueueRow(box, song));
  }
  queue.list.replaceChildren(...rows);
  queue.list.scrollTop = scrolled;
  if (focused >= 0) queue.list.querySelectorAll('button')[focused]?.focus({preventScroll: true});
  void addFullscreenQueuePictures(queue);
}
function fullscreenQueueRow(box, song) {
  const row = fullscreenPart('button', 'ytmls-full-queue-song');
  row.type = 'button';
  if (song.playing) row.setAttribute('aria-current', 'true');
  const picture = fullscreenPart('img', '');
  picture.alt = '';
  picture.loading = 'lazy';
  picture.decoding = 'async';
  picture.style.visibility = 'hidden';
  picture.addEventListener('load', () => picture.style.removeProperty('visibility'));
  box.queue.pictures.set(song.item, picture);
  const name = fullscreenPart('span', 'ytmls-full-queue-name');
  const title = fullscreenPart('b', '');
  title.textContent = song.title;
  const artist = fullscreenPart('span', '');
  artist.textContent = song.artist;
  name.append(title, artist);
  const time = fullscreenPart('time', '');
  time.textContent = song.time;
  row.append(picture, name, time);
  // YouTube Music's own ▶ on the song: a press on the rest of its row does nothing.
  row.addEventListener('click', () => {
    if (song.playing) return;
    song.item.querySelector('ytmusic-play-button-renderer')?.click();
    for (const wait of [150, 600]) {
      setTimeout(() => {
        if (practiceFullscreen === box && !box.inert) updateFullscreenQueue(box);
      }, wait);
    }
  });
  return row;
}
// From the songs' own data, through the bridge: the page loads its pictures only when it shows the list.
async function addFullscreenQueuePictures(queue) {
  const {pictures} = queue;
  const known = await requestQueueIds();
  if (queue.pictures !== pictures) return;
  const items = [...document.querySelectorAll('ytmusic-player-queue-item')];
  items.forEach((item, index) => {
    const src = (known?.length === items.length && known[index]?.thumb) || item.querySelector('img')?.src || '';
    const picture = pictures.get(item);
    if (picture && /^(https|data|blob):/.test(src)) picture.src = src;
  });
}
