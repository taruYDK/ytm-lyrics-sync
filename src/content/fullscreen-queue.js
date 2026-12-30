// ---------- 全画面歌詞：次のコンテンツ ----------
// YouTube Music's queue slides in from the right when the pointer rests at the window's right edge, as the
// sidebar does at the left one (apple-shell page.js), and goes when the pointer leaves it. A press on a song
// plays it. The list is made only when it is opened, from the page's own (which is not drawn behind the
// view), and looked over about once a second while it is open.
const QUEUE_EDGE_PX = 6;
const QUEUE_HANDLE_PX = 90; // the pointer this near the edge: the handle shows
const QUEUE_STILL_MS = 100;
const QUEUE_LEAVE_MS = 320;

function addFullscreenQueue(box) {
  // The thin handle at the edge shows where it is; also for the keyboard and touch.
  const handle = fullscreenPart('button', 'ytmls-full-queue-edge');
  handle.type = 'button';
  handle.setAttribute('aria-label', '次のコンテンツ');
  handle.setAttribute('aria-expanded', 'false');
  handle.addEventListener('click', event => {
    if (box.queue) return;
    openFullscreenQueue(box);
    if (event.detail || !box.queue) return;
    box.queue.byKeys = true;
    (box.queue.list.querySelector('[aria-current]') || box.queue.list.firstChild)?.focus();
  });
  box.queueHandle = handle;
  box.append(handle);
  // A press beside the list closes it, as with a menu (the press still does what it does there).
  box.addEventListener('pointerdown', event => {
    if (box.queue && !event.target.closest?.('.ytmls-full-queue')) closeFullscreenQueue(box);
  });
  const wait = {show: 0, hide: 0};
  const cancel = which => {
    clearTimeout(wait[which]);
    wait[which] = 0;
  };
  box.addEventListener(
    'pointermove',
    event => {
      if (event.pointerType === 'touch') return;
      const fromEdge = innerWidth - event.clientX;
      const near = String(fromEdge <= QUEUE_HANDLE_PX);
      if (handle.dataset.near !== near) handle.dataset.near = near;
      if (box.queue) {
        cancel('show');
        const beside = event.clientX < box.queue.panel.offsetLeft - 32;
        if (!beside || event.buttons) cancel('hide');
        else {
          wait.hide ||= setTimeout(() => {
            wait.hide = 0;
            leaveFullscreenQueue(box);
          }, QUEUE_LEAVE_MS);
        }
        return;
      }
      cancel('hide');
      const atEdge = fromEdge <= QUEUE_EDGE_PX;
      if (!atEdge) box.queueRests = false;
      // Not beside 閉じる in the corner, with a button held (the lyrics' scroll bar) or a menu open.
      if (!atEdge || box.queueRests || event.buttons || event.clientY < 64 || box.moreMenu?.open) {
        cancel('show');
        return;
      }
      // With two screens the pointer crosses this edge on its way to the other: only once it has stopped.
      if (Math.abs(event.movementX || 0) > 2 || Math.abs(event.movementY || 0) > 2) cancel('show');
      wait.show ||= setTimeout(() => {
        wait.show = 0;
        if (practiceFullscreen === box && !box.inert && !box.queue && fullscreenQueueItems().length) {
          openFullscreenQueue(box);
        }
      }, QUEUE_STILL_MS);
    },
    {passive: true}
  );
  // Out of the window: no show on the way out, and an open one goes.
  box.addEventListener('pointerleave', () => {
    cancel('show');
    cancel('hide');
    handle.dataset.near = 'false';
    leaveFullscreenQueue(box);
  });
}
// The pointer left it: one opened with the keyboard stays.
function leaveFullscreenQueue(box) {
  if (box.queue && !box.queue.byKeys) closeFullscreenQueue(box);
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
  box.queue = {panel, left, list, signature: '', pictures: new Map()};
  box.queueHandle.setAttribute('aria-expanded', 'true');
  updateFullscreenQueue(box);
  // The playing song near the top, with the one before it still in sight.
  const now = list.querySelector('[aria-current]');
  if (now) list.scrollTop = now.offsetTop - now.offsetHeight;
  if (!playerFeedbackEnabled()) return;
  panel.animate([{transform: 'translateX(calc(100% + 24px))'}, {transform: 'none'}], {
    duration: 460,
    easing: 'cubic-bezier(.16, 1, .3, 1)'
  });
  cascadeFullscreenQueue(list);
}
// While the glass slides in, the songs in sight follow it one after another, each a little after the one
// above, and settle softly.
function cascadeFullscreenQueue(list) {
  const top = list.scrollTop;
  const bottom = top + list.clientHeight;
  const seen = [...list.children].filter(row => row.offsetTop + row.offsetHeight > top && row.offsetTop < bottom);
  seen.forEach((row, index) => {
    row.animate(
      [
        {opacity: 0, transform: 'translateX(72px)'},
        {opacity: 1, transform: 'none'}
      ],
      {duration: 480, delay: 60 + index * 28, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards'}
    );
  });
}
function closeFullscreenQueue(box) {
  const panel = box.queue?.panel;
  if (!panel) return;
  // (Opened with the keyboard: back to the handle. With the mouse: the view takes the keys, Space plays and pauses.)
  if (panel.contains(document.activeElement)) (box.queue.byKeys ? box.queueHandle : box).focus({preventScroll: true});
  box.queue = null;
  box.queueRests = true; // the pointer, still at the edge, does not bring it back at once
  box.queueHandle.setAttribute('aria-expanded', 'false');
  panel.inert = true;
  if (!playerFeedbackEnabled()) {
    panel.remove();
    return;
  }
  const gone = () => panel.remove();
  panel
    .animate([{transform: 'none'}, {transform: 'translateX(calc(100% + 24px))'}], {
      duration: 280,
      easing: 'cubic-bezier(.5, 0, .75, .4)',
      fill: 'forwards'
    })
    .finished.then(gone, gone);
}

// Called about once a second with the view's slow round (fullscreen-now.js): made anew only when the
// songs or the playing one are others.
function updateFullscreenQueue(box) {
  const items = fullscreenQueueItems();
  // Nothing in it (yet): no handle for an empty list.
  setHiddenIfNew(box.queueHandle, !items.length);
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
