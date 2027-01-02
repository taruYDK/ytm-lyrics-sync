// ---------- An album's or a playlist's cover flies to the page it opens, and back ----------
// Pressed on a page (home, search, an artist …), the picture goes on growing into the opened page's own
// one; 戻る shrinks it into its place in the list again. Only pictures of the same (square) shape, seen on
// the screen; when the page takes too long to come, it just shows as before. A copy flies (transform only),
// with the real picture unseen until it lands.
const FLIGHT_LINKS = 'a[href*="browse/MPRE"], a[href*="browse/VL"], a[href*="playlist?list="]';
const FLIGHT_ITEMS =
  'ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer, ytmusic-card-shelf-renderer';
const FLIGHT_HEADERS = 'ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer';
const FLIGHT_WAIT_MS = 900;
const FLIGHT_MS = 340;
const FLIGHT_FOLLOW_MS = 200;
let flightFrom = null; // the cover pressed: {src, img, rect, href, at, entry}
let flight = null; // on its way, or waiting for the page: {end}
// Pages opened this way, by their entry in the browser's history: where 戻る brings the cover back to.
const flightTrips = new Map();

const coverFlying = () => Boolean(flight);
const flightAllowed = () =>
  root.classList.contains('ytmls-am') && !motionStill() && !layoutEl()?.hasAttribute('player-page-open');
const historyEntry = () => globalThis.navigation?.currentEntry?.key || '';

// Where a picture is, when it is square and seen (all or most of it) on the screen; else null.
function flightRect(img, least) {
  if (!img?.isConnected || img.offsetParent === null) return null;
  const {left, top, width, height} = img.getBoundingClientRect();
  if (width < least || Math.abs(width - height) > width * 0.06) return null;
  const middle = top + height / 2;
  if (middle < 0 || middle > innerHeight || left + width / 2 < 0 || left + width / 2 > innerWidth) return null;
  return {left, top, width, height};
}
function flightRadius(img) {
  for (let el = img, i = 0; el && i < 5; el = el.parentElement, i++) {
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius);
    if (radius) return radius;
  }
  return 0;
}
const flightSource = img => img.currentSrc || img.src || '';

// The opened page's own cover: the largest picture of its header.
function openedCover() {
  let best = null;
  for (const header of document.querySelectorAll(FLIGHT_HEADERS)) {
    if (header.offsetParent === null) continue;
    for (const img of header.querySelectorAll('img')) {
      const rect = flightRect(img, 120);
      if (rect && (!best || rect.width > best.rect.width)) best = {img, rect};
    }
  }
  return best;
}
function listCover(href) {
  for (const link of document.querySelectorAll(`a[href="${CSS.escape(href)}"]`)) {
    if (link.offsetParent === null) continue;
    const img = link.closest(FLIGHT_ITEMS)?.querySelector('img');
    const rect = flightRect(img, 40);
    if (rect) return {img, rect};
  }
  return null;
}

// YouTube Music's own buttons on the cover (the pencil of one's own lists, a pointed card's ▶): alone in the
// air until the cover is there.
function coverButtons({img, rect}) {
  const box = img.closest(`${FLIGHT_HEADERS}, ${FLIGHT_ITEMS}`);
  return [...(box?.querySelectorAll('button, ytmusic-play-button-renderer') || [])].filter(button => {
    const {left, top, width, height} = button.getBoundingClientRect();
    const [x, y] = [left + width / 2 - rect.left, top + height / 2 - rect.top];
    return width > 0 && x > 0 && x < rect.width && y > 0 && y < rect.height;
  });
}

// The picture as it is on the screen now. A new <img>, though of the same address, is read and made ready in
// its own time: when the page changed fast, only its shadow was there for 3 frames.
function paintedCopy(img) {
  const {naturalWidth, naturalHeight} = img;
  const side = Math.min(naturalWidth, naturalHeight);
  if (!img.complete || !side) return null;
  const canvas = document.createElement('canvas');
  // Half as large again: a card's grows on its way.
  const shown = img.getBoundingClientRect().width * devicePixelRatio;
  canvas.width = canvas.height = Math.min(side, Math.ceil(shown * 1.5));
  const pen = canvas.getContext('2d');
  if (!pen || !canvas.width) return null;
  pen.imageSmoothingQuality = 'high';
  const [x, y] = [(naturalWidth - side) / 2, (naturalHeight - side) / 2];
  pen.drawImage(img, x, y, side, side, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// find: the place to go to, looked for at every frame until it is there. It flies at once (waiting for it
// to stand still was seen as a stop); should the place move just after, the copy goes along.
// leaving: the picture it starts from, still seen: the copy is shown from the moment that is gone. With no
// place to go to (戻る to a list that starts from its top again: the pressed card may be far below) it fades.
function flyCover(from, src, find, {leaving = null, painted = null} = {}) {
  flight?.end();
  const ghost = painted || document.createElement('img');
  ghost.className = 'ytmls-am-flight';
  ghost.setAttribute('aria-hidden', 'true');
  if (!painted) {
    ghost.alt = '';
    ghost.decoding = 'sync';
    ghost.src = src;
  }
  const lay = rect => {
    for (const side of ['left', 'top', 'width', 'height']) ghost.style[side] = `${rect[side]}px`;
  };
  lay(from);
  ghost.style.borderRadius = `${from.radius}px`;
  // All but unseen over the cover that is still there, until that is gone.
  if (leaving) ghost.style.opacity = '0.01';
  document.body.append(ghost);
  const started = performance.now();
  let frame = 0;
  const hidden = [];
  const hide = (el, soft) => {
    if (hidden.some(other => other.el === el)) return;
    hidden.push({el, soft, was: el.style.visibility});
    el.style.setProperty('visibility', 'hidden', 'important');
  };
  const show = () => {
    for (const {el, soft, was} of hidden.splice(0)) {
      if (was) el.style.visibility = was;
      else el.style.removeProperty('visibility');
      if (soft) el.animate([{opacity: 0}, {}], {duration: 200, easing: 'ease'});
    }
  };
  // Pressed, scrolled or gone on to another page meanwhile: the page is as it is, at once.
  const stops = ['wheel', 'pointerdown', 'keydown', 'resize'];
  const end = () => {
    if (flight !== run) return;
    flight = null;
    cancelAnimationFrame(frame);
    for (const type of stops) removeEventListener(type, end, true);
    show();
    const gone = () => ghost.remove();
    ghost.animate([{}, {opacity: 0}], {duration: 160, easing: 'ease', fill: 'forwards'}).finished.then(gone, gone);
  };
  const run = {end};
  flight = run;
  for (const type of stops) addEventListener(type, end, {capture: true, passive: true});

  const land = target => {
    const landed = performance.now();
    // The real one may still be loading: the copy stays over it for a moment.
    const check = () => {
      if (flight !== run) return;
      const {img} = target;
      if ((img.complete && isPicture(flightSource(img))) || performance.now() - landed > 1000) end();
      else frame = requestAnimationFrame(check);
    };
    check();
  };
  const go = target => {
    ghost.style.opacity = '';
    const {img, rect} = target;
    hide(img);
    lay(rect);
    const scale = from.width / rect.width;
    ghost.style.borderRadius = `${flightRadius(img)}px`;
    // Only the transform: with the corners' roundness in it too, the browser could not move it on its own, and
    // it stood still whenever the new page was busy.
    ghost.animate(
      [
        {transform: `translate(${from.left - rect.left}px, ${from.top - rect.top}px) scale(${scale})`},
        {transform: 'none'}
      ],
      {duration: FLIGHT_MS, easing: 'cubic-bezier(.3, .9, .3, 1)', fill: 'forwards'}
    ).onfinish = () => land(target);
    const begun = performance.now();
    const follow = () => {
      if (flight !== run || performance.now() - begun > FLIGHT_FOLLOW_MS) return;
      const now = flightRect(img, 40);
      if (!now) {
        end();
        return;
      }
      for (const button of coverButtons(target)) hide(button, true); // a ▶ that came since
      if (['left', 'top', 'width'].some(side => Math.abs(now[side] - rect[side]) >= 1)) lay(Object.assign(rect, now));
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
  };
  let leftAt = 0;
  const look = () => {
    if (flight !== run) return;
    const target = find();
    if (target) for (const button of coverButtons(target)) hide(button, true);
    if (leaving && !leftAt && leaving.offsetParent === null) {
      leftAt = performance.now();
      ghost.style.opacity = '';
    }
    if (target) go(target);
    else if (performance.now() - (leftAt || started) > (leftAt ? 120 : leaving ? 2500 : FLIGHT_WAIT_MS)) end();
    else frame = requestAnimationFrame(look);
  };
  look();
}

document.addEventListener(
  'click',
  event => {
    flightFrom = null;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    const link = target?.closest?.(FLIGHT_LINKS);
    const item = link?.closest(FLIGHT_ITEMS);
    if (!item || target.closest('button, ytmusic-play-button-renderer, ytmusic-menu-renderer') || !flightAllowed())
      return;
    const img = item.querySelector('img');
    const rect = flightRect(img, 40);
    if (!rect || !isPicture(flightSource(img))) return;
    // Not the page before, when that is an album's too: its cover stays until the new page is there. Asked now:
    // at the page change the new one may be drawn already, and was taken for it.
    const before = openedCover()?.img;
    flightFrom = {
      before,
      beforeSrc: before && flightSource(before),
      src: flightSource(img),
      painted: paintedCopy(img),
      img,
      rect: {...rect, radius: flightRadius(img)},
      href: link.getAttribute('href'),
      at: performance.now(),
      entry: historyEntry()
    };
  },
  true
);
addEventListener(
  'ytmls-page-changed',
  event => {
    const from = flightFrom;
    flightFrom = null;
    if (!from || !event.detail?.drawn || performance.now() - from.at > 4000 || !flightAllowed()) return;
    const entry = historyEntry();
    if (entry && entry !== from.entry) {
      flightTrips.set(entry, {back: from.entry, href: from.href});
      if (flightTrips.size > 40) flightTrips.delete(flightTrips.keys().next().value);
    }
    const now = flightRect(from.img, 40); // scrolled a little since
    flyCover(
      {...from.rect, ...now},
      from.src,
      () => {
        const cover = openedCover();
        return cover && (cover.img !== from.before || flightSource(cover.img) !== from.beforeSrc) ? cover : null;
      },
      {painted: from.painted}
    );
  },
  true
);
globalThis.navigation?.addEventListener?.('currententrychange', event => {
  flight?.end();
  const trip = event.navigationType === 'traverse' && flightTrips.get(event.from?.key);
  if (!trip || trip.back !== historyEntry() || !flightAllowed()) return;
  const cover = openedCover();
  if (!cover || !isPicture(flightSource(cover.img))) return;
  const from = {...cover.rect, radius: flightRadius(cover.img)};
  flyCover(from, flightSource(cover.img), () => listCover(trip.href), {
    leaving: cover.img,
    painted: paintedCopy(cover.img)
  });
});
