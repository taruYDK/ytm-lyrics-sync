// ---------- 長いリスト：今の曲へ ----------
// A small button at the foot of 次のコンテンツ, or of a playlist's or album's page, while the playing song's row
// is scrolled out of sight. A press brings the row back. Whether it is in sight the browser says by itself
// (IntersectionObserver): nothing runs while the list scrolls.
const TO_CURRENT_LOOK_MS = 900;
const TO_CURRENT_BAR = 72; // the top bar, or its height: a row under it is not in sight
let toCurrent = null; // {button, row, watcher}
let toCurrentAt = 0;

// The list on screen now, if any.
function toCurrentList() {
  const layout = STATE.enabled && document.querySelector('ytmusic-app-layout');
  if (!layout || document.documentElement.classList.contains('ytmls-fullscreen-open')) return null;
  if (layout.hasAttribute('player-page-open')) {
    return isLyricsViewVisible() ? null : layout.querySelector('ytmusic-player-page ytmusic-player-queue');
  }
  if (!/^\/(playlist$|browse\/(MPRE|VL))/.test(location.pathname)) return null;
  return layout.querySelector('ytmusic-browse-response:not([hidden])');
}
function toCurrentRow(list) {
  if (list.localName === 'ytmusic-player-queue') {
    return [...list.querySelectorAll('ytmusic-player-queue-item[selected]')].find(
      item => !item.closest('#counterpart-renderer')
    );
  }
  // YouTube Music marks the row, but not always (the video of the song plays): then by the song's address.
  const id = getAuthoritativeVideoId();
  const mark = list.querySelector(
    'ytmusic-responsive-list-item-renderer ytmusic-play-button-renderer:is([play-button-state="playing"], [play-button-state="paused"])'
  );
  const link =
    mark ||
    (/^[\w-]{11}$/.test(id)
      ? list.querySelector(`ytmusic-responsive-list-item-renderer a[href*="watch?v=${id}"]`)
      : null);
  return link?.closest('ytmusic-responsive-list-item-renderer');
}
function toCurrentScroller(row) {
  for (let el = row.parentElement; el && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return document.scrollingElement;
}
function goToCurrent() {
  const row = toCurrent?.row;
  if (!row?.isConnected) return;
  // (Not scrollIntoView: that also moved what the list stands in.)
  const scroller = toCurrentScroller(row);
  const whole = scroller === document.scrollingElement;
  const box = whole ? {top: 0, height: innerHeight} : scroller.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  scroller.scrollTo({
    top: scroller.scrollTop + at.top - box.top - (box.height - at.height) / 2,
    behavior: playerFeedbackEnabled() ? 'smooth' : 'instant'
  });
}
function createToCurrent() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ytmls-to-current';
  button.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>今の曲へ';
  button.addEventListener('click', goToCurrent);
  document.body.append(button);
  const watcher = new IntersectionObserver(
    entries => {
      const {isIntersecting, boundingClientRect: at, rootBounds} = entries.at(-1);
      // No size: the list itself is gone from the screen.
      if (isIntersecting || !at.width) showToCurrent(false);
      else showToCurrent(true, at, at.top > (rootBounds?.height ?? innerHeight) / 2);
    },
    {rootMargin: `-${TO_CURRENT_BAR}px 0px 0px 0px`}
  );
  // The Now Playing page opens over the list, or closes: gone before that is drawn, not at the next look.
  const layout = document.querySelector('ytmusic-app-layout');
  if (layout) {
    new MutationObserver(() => watchToCurrent(null)).observe(layout, {
      attributes: true,
      attributeFilter: ['player-page-open']
    });
  }
  return {button, watcher, row: null};
}
function showToCurrent(on, at, down) {
  const {button} = toCurrent;
  if (on) {
    // At the foot of the list: over YouTube Music's player bar where that is at the window's foot.
    const list = toCurrentScroller(toCurrent.row);
    const bar = document.querySelector('ytmusic-player-bar')?.getBoundingClientRect();
    const foot = Math.min(
      innerHeight,
      list === document.scrollingElement ? Infinity : list.getBoundingClientRect().bottom,
      bar?.height && bar.bottom >= innerHeight - 2 ? bar.top : Infinity
    );
    button.style.left = `${Math.round(at.left + at.width / 2)}px`;
    button.style.bottom = `${Math.round(innerHeight - foot + 20)}px`;
    button.classList.toggle('is-down', down);
  }
  button.classList.toggle('is-on', on);
  button.inert = !on;
}
// With the regular tick. What is on screen costs a look at a few marks; the row is looked for once a second.
function updateToCurrent() {
  const list = toCurrentList();
  if (!list) {
    watchToCurrent(null);
    return;
  }
  const now = performance.now();
  const lost = toCurrent?.row && !toCurrent.row.isConnected;
  if (now - toCurrentAt < TO_CURRENT_LOOK_MS && !lost) return;
  toCurrentAt = now;
  watchToCurrent(toCurrentRow(list) || null);
}
function watchToCurrent(row) {
  if ((toCurrent?.row ?? null) === row) return;
  toCurrent ||= createToCurrent();
  toCurrent.watcher.disconnect();
  toCurrent.row = row;
  if (row) toCurrent.watcher.observe(row);
  else showToCurrent(false);
}
addEventListener('resize', () => {
  // Placed anew for the new size.
  if (toCurrent?.row) watchToCurrent(null);
});
