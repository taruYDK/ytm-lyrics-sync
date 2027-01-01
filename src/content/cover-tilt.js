// ---------- ジャケットが立体に傾く ----------
// With the mouse on the large cover (the Now Playing page, or a whole one in the fullscreen view) it leans a
// little towards the pointer, and a light goes over it with the pointer, like the posters of Apple TV. Only
// while the mouse is there: nothing runs otherwise. The lean is the property rotate, so the cover's own
// transform (smaller while paused) stays as it is.
const TILT_DEGREES = 5.5;
const TILT_PACE = 18; // higher: sooner there
let coverTilt = null; // {cover, light, rect, x, y, toX, toY, frame}

function tiltCoverAt(event) {
  const page = practiceCoverAt(event);
  if (page) return page;
  const box = practiceFullscreen;
  const cover = event.target === box?.querySelector('.ytmls-full-cover') ? event.target : null;
  return cover && !box.inert && !box.melt ? cover : null;
}
function startCoverTilt(cover) {
  const rect = cover.getBoundingClientRect();
  const light = document.createElement('div');
  light.className = 'ytmls-cover-light';
  light.setAttribute('aria-hidden', 'true');
  light.append(document.createElement('i'));
  // In the page's the cover is a box with the picture in it; in the fullscreen view it is the picture.
  const picture = cover.matches('img');
  const host = cover.parentElement;
  if (picture) {
    for (const [side, at] of [
      ['left', 'offsetLeft'],
      ['top', 'offsetTop'],
      ['width', 'offsetWidth'],
      ['height', 'offsetHeight']
    ]) {
      light.style[side] = `${cover[at]}px`;
    }
    host.append(light);
    host.style.perspectiveOrigin = `${cover.offsetLeft + cover.offsetWidth / 2}px ${cover.offsetTop + cover.offsetHeight / 2}px`;
  } else {
    cover.append(light);
  }
  host.classList.add('ytmls-cover-tilting');
  coverTilt = {
    cover,
    host,
    light,
    picture,
    rect,
    x: 0,
    y: 0,
    on: 0,
    toX: 0,
    toY: 0,
    toOn: 1,
    speed: {x: 0, y: 0, on: 0},
    frame: 0
  };
}
// At once, before the cover is measured or flies to another place.
function stopCoverTilt() {
  const tilt = coverTilt;
  if (!tilt) return;
  coverTilt = null;
  cancelAnimationFrame(tilt.frame);
  tilt.light.remove();
  tilt.cover.style.removeProperty('rotate');
  tilt.host.style.removeProperty('perspective-origin');
  tilt.host.classList.remove('ytmls-cover-tilting');
}
// Pressed, on the way to the fullscreen view: measured as it lies, but seen to lie down in a moment, not at once.
function straightenCoverTilt() {
  const tilt = coverTilt;
  stopCoverTilt();
  // (rotate: pressed before it had begun to lean there is nothing to straighten.)
  if (!tilt?.rotate || tilt.picture || !tilt.cover.isConnected || !playerFeedbackEnabled()) return;
  const {cover, host, light} = tilt;
  const timing = {duration: 110, easing: 'ease-out'};
  // (Before the next picture is drawn, after it is measured.)
  requestAnimationFrame(() => {
    if (coverTilt) return;
    host.classList.add('ytmls-cover-tilting');
    cover.append(light);
    light.animate([{}, {opacity: 0}], {...timing, fill: 'forwards'});
    const done = () => {
      light.remove();
      if (coverTilt?.host !== host) host.classList.remove('ytmls-cover-tilting');
    };
    const [x, y, z, angle] = tilt.rotate.split(' ');
    cover.animate([{rotate: tilt.rotate}, {rotate: `${x} ${y} ${z} 0deg`}], timing).finished.then(done, done);
  });
}
function drawCoverTilt(time) {
  const tilt = coverTilt;
  if (!tilt) return;
  tilt.frame = 0;
  // As fast on a 144 Hz screen as on a 60 Hz one.
  const passed = tilt.time ? Math.min(50, time - tilt.time) : 16;
  tilt.time = time;
  // It sets off and arrives softly (a spring that does not swing).
  const fade = Math.exp((-TILT_PACE * passed) / 1000);
  const {speed} = tilt;
  const step = (key, to) => {
    const off = tilt[key] - to;
    const push = ((speed[key] + TILT_PACE * off) * passed) / 1000;
    tilt[key] = to + (off + push) * fade;
    speed[key] = (speed[key] - TILT_PACE * push) * fade;
    if (Math.abs(tilt[key] - to) < 0.002 && Math.abs(speed[key]) < 0.05) {
      tilt[key] = to;
      speed[key] = 0;
    }
  };
  step('x', tilt.toX);
  step('y', tilt.toY);
  step('on', tilt.toOn);
  if (!tilt.toOn && !tilt.x && !tilt.y && !tilt.on) {
    stopCoverTilt();
    return;
  }
  const {x, y} = tilt;
  const rotate = `${-y} ${x} 0 ${Math.min(1, Math.hypot(x, y)) * TILT_DEGREES}deg`;
  tilt.cover.style.rotate = tilt.rotate = rotate;
  if (tilt.picture) tilt.light.style.rotate = rotate;
  tilt.light.style.opacity = String(tilt.on);
  tilt.light.firstElementChild.style.transform = `translate(${x * 50}%, ${y * 50}%) scale(2)`;
  if (x !== tilt.toX || y !== tilt.toY || tilt.on !== tilt.toOn) tilt.frame = requestAnimationFrame(drawCoverTilt);
  else tilt.time = 0;
}
function leaveCoverTilt() {
  const tilt = coverTilt;
  if (!tilt || !tilt.toOn) return;
  Object.assign(tilt, {toX: 0, toY: 0, toOn: 0});
  tilt.frame ||= requestAnimationFrame(drawCoverTilt);
}
function moveCoverTilt(event) {
  if (event.pointerType !== 'mouse') return;
  // (Most moves are elsewhere on the page.)
  const over = event.target?.closest?.('ytmusic-player, .ytmls-full-head');
  const cover = over && !event.buttons && playerFeedbackEnabled() ? tiltCoverAt(event) : null;
  if (!cover) {
    leaveCoverTilt();
    return;
  }
  if (coverTilt && (coverTilt.cover !== cover || !coverTilt.light.isConnected)) stopCoverTilt();
  if (!coverTilt) startCoverTilt(cover);
  const {rect} = coverTilt;
  const from = (at, start, size) => Math.max(-1, Math.min(1, ((at - start) / size) * 2 - 1));
  coverTilt.toX = from(event.clientX, rect.left, rect.width);
  coverTilt.toY = from(event.clientY, rect.top, rect.height);
  coverTilt.toOn = 1;
  coverTilt.frame ||= requestAnimationFrame(drawCoverTilt);
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pointermove', moveCoverTilt, {passive: true});
  // It gives way under the press.
  window.addEventListener('pointerdown', leaveCoverTilt, {passive: true, capture: true});
  window.addEventListener('blur', leaveCoverTilt);
  document.documentElement?.addEventListener?.('pointerleave', leaveCoverTilt);
}
