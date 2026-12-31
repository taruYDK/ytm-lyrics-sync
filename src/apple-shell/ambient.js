// ---------- Moving artwork background (whole window and fullscreen lyrics) ----------
// Like the Mac's and iPhone's lyrics screen: the cover, blurred into a few large soft shapes that
// drift slowly. Light on the machine: each shape is blurred once per song into a small canvas
// (drawing only, no pixels are read), then only moved and turned (the compositor's work, no
// re-blurring while it moves). A new song fades in over the old one.
function largeArtwork(url) {
  if (!/^https:\/\//.test(url || '')) return '';
  return url
    .replace(/=w\d+-h\d+(-[^/?#]*)?$/, '=w544-h544-l90-rj')
    .replace(/\/(?:default|mqdefault|sddefault)\.jpg/, '/hqdefault.jpg');
}
function ambientHosts() {
  // The whole window (behind every page, like the Mac app's background; the Now Playing page is
  // see-through here, so it shows the same one), and again in the fullscreen lyrics, which cover
  // the window with their own backing.
  return [document.body, document.getElementById('ytmls-fullscreen')].filter(Boolean);
}
// Which part of the cover each shape shows (x, y of the crop's centre, 0–1).
const AMBIENT_CROPS = [
  [0.5, 0.5],
  [0.8, 0.2],
  [0.2, 0.8],
  [0.5, 0.5]
];
function paintAmbientShape(canvas, image, [cx, cy], tone = AMBIENT_TONE) {
  const size = 208;
  const radius = 64;
  const side = Math.min(image.naturalWidth, image.naturalHeight) * 0.7;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const sx = Math.max(0, Math.min(image.naturalWidth - side, image.naturalWidth * cx - side / 2));
  const sy = Math.max(0, Math.min(image.naturalHeight - side, image.naturalHeight * cy - side / 2));
  ctx.filter = `blur(10px) saturate(${tone.saturate}) brightness(${tone.brightness})`;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  ctx.drawImage(
    image,
    sx,
    sy,
    side,
    side,
    size / 2 - radius - 14,
    size / 2 - radius - 14,
    (radius + 14) * 2,
    (radius + 14) * 2
  );
  ctx.restore();
  // The clip's hard edge, softened by drawing the clipped shape again through the blur.
  const soft = document.createElement('canvas');
  soft.width = size;
  soft.height = size;
  const softCtx = soft.getContext('2d');
  softCtx.filter = 'blur(12px)';
  softCtx.drawImage(canvas, 0, 0);
  ctx.filter = 'none';
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(soft, 0, 0);
}
// The four shapes are drawn together into ONE small canvas (about a quarter of the window's size,
// stretched to fill it), twice a second, with the veil baked in. Before, each shape was
// its own window-sized layer moved by CSS, and the four large layers plus the veil had to be
// blended for every frame the page drew (scrolling, lyrics moving): the main cost on a big screen.
// Shape: [left, top, size] in vw (from the window's left/top; W and H are the window's width and
// height in vw), the motion's end [x, y in vw, turn in degrees, scale from, scale to], seconds,
// starting reversed, opacity.
const AMBIENT_SHAPES = [
  {at: (W, H) => [-15, -25, 100], to: [24, 14, 140, 1, 1.25], period: 46, reverse: false, alpha: 1},
  {at: (W, H) => [W - 75, -10, 100], to: [-22, 19, -160, 1.1, 0.9], period: 58, reverse: false, alpha: 1},
  {at: (W, H) => [5, H - 55, 100], to: [16, -24, 120, 0.95, 1.2], period: 52, reverse: false, alpha: 1},
  {at: (W, H) => [W - 70, H - 50, 80], to: [24, 14, 140, 1, 1.25], period: 64, reverse: true, alpha: 0.8}
];
// Twice a second: each new picture makes the browser draw the whole window again (everything over
// the background with it), and the shapes move so slowly under their blur that a step is not seen.
const AMBIENT_FPS = 2;
const AMBIENT_SCALE = 0.25;
// How the background is toned for this cover: the shapes' colour (saturation, brightness) and the
// dark veil over them. Most covers keep the usual tone. A strongly red cover is toned down: a vivid red over the whole window glares
// like nothing else. How red it is: each pixel's red above its green and blue (a pure red counts
// fully, orange and pink partly, yellow, white or grey not at all), averaged over the cover. Past a
// point, the shapes are less saturated and darker and the veil darker, the redder the more.
// A white cover (or a very pale one) keeps its colours under a darker veil, the whiter the darker:
// the background became a light grey that white text sank into. Every pixel's weakest
// channel says how white it is. Bright colours (yellow, light blue …) are not white, but get a
// little of the same veil by their brightness: the small texts were faint on them.
// Without access to the picture's pixels (no CORS), the usual tone.
const AMBIENT_TONE = {saturate: 1.8, brightness: 0.9, veil: 0.28};
// Over a bright background (a light cover, even after the background's dimming), the top bar's
// white icons and text lose contrast: the capsules then take a darker tint under them, the least
// that keeps them readable. A gap between the on and off levels keeps it from flickering between
// covers of nearly the same brightness.
function markBrightBackdrop(light) {
  // Unknown (a cover read without CORS, or no moving background): no tint rather than a stale one.
  if (typeof light !== 'number') {
    root.classList.remove('ytmls-am-bright-backdrop');
    return;
  }
  const bright = root.classList.contains('ytmls-am-bright-backdrop') ? light > 0.3 : light > 0.36;
  root.classList.toggle('ytmls-am-bright-backdrop', bright);
}
function ambientToneFor(image) {
  try {
    const size = 16;
    const probe = document.createElement('canvas');
    probe.width = size;
    probe.height = size;
    const ctx = probe.getContext('2d', {willReadFrequently: true});
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) return AMBIENT_TONE;
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size
    );
    const data = ctx.getImageData(0, 0, size, size).data;
    let red = 0;
    let white = 0;
    let luma = 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let i = 0; i < data.length; i += 4) {
      sr += data[i];
      sg += data[i + 1];
      sb += data[i + 2];
      red += Math.max(0, data[i] - Math.max(data[i + 1], data[i + 2])) / 255;
      white += Math.min(data[i], data[i + 1], data[i + 2]) / 255;
      luma += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    }
    const level = red / (size * size);
    const over = Math.max(0, level - 0.35);
    const round = n => Math.round(n * 100) / 100;
    // How bright the background ends up behind the top bar: the cover's brightness after the
    // background's own dimming (brightness filter, then the dark veil over it).
    const light = tone => round((luma / (size * size)) * tone.brightness * (1 - tone.veil));
    // The cover's average colour, darkened (white text stays readable over a white cover): laid
    // under the shapes, so the gaps between them and the window's edges take the cover's colour
    // instead of the dark backing.
    const n = size * size;
    const base = tone => `rgb(${[sr, sg, sb].map(c => Math.round((c / n) * tone.brightness * 0.6)).join(' ')})`;
    const pale = Math.max(0, white / n - 0.5, luma / n - 0.5);
    if (!over) {
      const tone = {...AMBIENT_TONE, veil: round(AMBIENT_TONE.veil + pale * 0.48), glare: round(level)};
      return {...tone, light: light(tone), base: base(tone)};
    }
    const tone = {
      saturate: round(Math.max(1.1, 1.8 - over * 1.2)),
      brightness: round(Math.max(0.65, 0.9 - over * 0.45)),
      veil: round(Math.min(0.55, 0.28 + over * 0.6)),
      glare: round(level)
    };
    return {...tone, light: light(tone), base: base(tone)};
  } catch (_) {
    return AMBIENT_TONE;
  }
}
// While the page or a list scrolls, the background holds still, so the scroll has the machine to
// itself (a long playlist fell behind the wheel); it carries on a moment after.
let ambientScrollUntil = 0;
// Only the person's scrolling: the lyrics scroll themselves on every line, and holding the
// background for each of those kept it from moving at all in a fast song.
// Scroll edge: once the page is scrolled away from its top, rows sink into a deeper shade as they
// reach the top bar (apple-shell.css). Only the page's own scroll counts, looked at once a frame.
let edgeQueued = false;
const markScrolled = event => {
  const target = event.target === document ? document.scrollingElement : event.target;
  if (edgeQueued || !target || (target !== document.scrollingElement && target.id !== 'content')) return;
  edgeQueued = true;
  requestAnimationFrame(() => {
    edgeQueued = false;
    const scrolled = (target.scrollTop || 0) > 8;
    if (root.classList.contains('ytmls-am-scrolled') !== scrolled) root.classList.toggle('ytmls-am-scrolled', scrolled);
  });
};
addEventListener('scroll', markScrolled, {capture: true, passive: true});
// After a page change the page may come back scrolled (Back to a playlist): checked on the next
// frame from where it actually is, not just cleared.
addEventListener(
  'ytmls-page-changed',
  () =>
    requestAnimationFrame(() => {
      const page = document.scrollingElement;
      const content = document.getElementById('content');
      const scrolled = Math.max(page?.scrollTop || 0, content?.scrollTop || 0) > 8;
      root.classList.toggle('ytmls-am-scrolled', scrolled);
    }),
  true
);
const holdAmbientForScroll = event => {
  const target = event?.target?.nodeType === 1 ? event.target : null;
  // Nor the scrolls the extension makes itself on a song change (the old list's crossfade copy,
  // the lyrics tab put back to the top).
  if (
    event?.type === 'scroll' &&
    (target?.closest?.('#ytmls-list, .ytmls-full-list, #ytmls-fullscreen, .ytmls-crossfade-old') ||
      target?.querySelector?.('#ytmls-panel'))
  ) {
    return;
  }
  ambientScrollUntil = performance.now() + 800;
};
addEventListener('wheel', holdAmbientForScroll, {capture: true, passive: true});
addEventListener('scroll', holdAmbientForScroll, {capture: true, passive: true});
addEventListener('touchmove', holdAmbientForScroll, {capture: true, passive: true});
const ambientLayers = new Set();
let ambientTimer = 0;
// The drift's own clock: it runs at full speed while a song plays, slows to a stop over about two
// seconds when it is paused (the screen settles with the sound), and picks up again on play.
let ambientClock = performance.now() / 1000;
let ambientClockAt = performance.now();
let ambientSpeed = 1;
function ambientSeconds() {
  const now = performance.now();
  const dt = Math.min(0.5, Math.max(0, (now - ambientClockAt) / 1000));
  ambientClockAt = now;
  const target = root.classList.contains('ytmls-am-paused') ? 0 : 1;
  ambientSpeed += (target - ambientSpeed) * Math.min(1, dt * 1.8);
  if (Math.abs(target - ambientSpeed) < 0.02) ambientSpeed = target;
  ambientClock += dt * ambientSpeed;
  return ambientClock;
}
// Paused and fully slowed down: nothing moves, so it is drawn like a still background.
const ambientResting = () => ambientSpeed === 0 && root.classList.contains('ytmls-am-paused');
function ambientStill() {
  return (
    root.classList.contains('ytmls-extra-motion-disabled') || matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
// 背景の明るさ (settings; a mark on the page): the light the veil lets through. Brighter only as far as the
// white texts stay readable (0.44: about 4.8 to 1): a cover that is light already stays as it is.
function ambientVeil(layer) {
  const veil = layer.ambientVeil || AMBIENT_TONE.veil;
  const light = layer.ambientLight;
  const choice = root.dataset.ytmlsBackdrop;
  let gain = 1;
  if (choice === 'dim') gain = 0.55;
  if (choice === 'bright') gain = typeof light === 'number' ? between(1, 0.44 / Math.max(light, 0.01), 1.39) : 1.15;
  return between(0, 1 - (1 - veil) * gain, 1);
}
const between = (low, value, high) => Math.max(low, Math.min(high, value));
// How bright it is behind the top bar then.
function ambientShownLight(layer) {
  const veil = layer.ambientVeil || AMBIENT_TONE.veil;
  const light = layer.ambientLight;
  return typeof light === 'number' ? (light * (1 - ambientVeil(layer))) / (1 - veil) : light;
}
document.addEventListener('ytmls-backdrop-light', () => {
  for (const layer of ambientLayers) {
    drawAmbient(layer, ambientStill() ? 0 : ambientClock);
    if (layer.parentElement === document.body) markBrightBackdrop(ambientShownLight(layer));
  }
});
function drawAmbient(layer, seconds) {
  const canvas = layer.ambientCanvas;
  const shapes = layer.ambientShapes;
  if (!canvas || !shapes) return;
  // Both hosts cover the window: its size, without asking the page for a layout every time.
  const rect = {width: innerWidth, height: innerHeight};
  if (!rect.width || !rect.height) return;
  const width = Math.max(64, Math.round(rect.width * AMBIENT_SCALE));
  const height = Math.max(36, Math.round(rect.height * AMBIENT_SCALE));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (layer.ambientBase) {
    ctx.fillStyle = layer.ambientBase;
    ctx.fillRect(0, 0, width, height);
  }
  const vw = width / 100;
  const W = 100;
  const H = height / vw;
  AMBIENT_SHAPES.forEach((shape, index) => {
    const sprite = shapes[index];
    if (!sprite) return;
    const cycle = seconds / shape.period;
    let f = cycle - Math.floor(cycle);
    if ((Math.floor(cycle) % 2 === 1) !== shape.reverse) f = 1 - f;
    const [left, top, size0] = shape.at(W, H);
    const size = Math.min(size0 * vw, 1800 * AMBIENT_SCALE);
    const [dx, dy, turn, s0, s1] = shape.to;
    ctx.save();
    ctx.globalAlpha = shape.alpha;
    ctx.translate((left + dx * f) * vw + size / 2, (top + dy * f) * vw + size / 2);
    ctx.rotate((turn * f * Math.PI) / 180);
    const scale = s0 + (s1 - s0) * f;
    ctx.scale(scale, scale);
    ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
    ctx.restore();
  });
  // The veil that keeps lyrics and controls readable over bright covers: the same everywhere, the
  // fullscreen lyrics' lighter one (the window's own used to be darker, .4).
  ctx.fillStyle = `rgb(0 0 0 / ${ambientVeil(layer)})`;
  ctx.fillRect(0, 0, width, height);
  if (layer.ambientReveal) cutAmbient(ctx, layer.ambientReveal, width, height);
}
// A new song's background spreads over the old one from the artwork, like ink: only what is within the
// circle stays, with a wide soft edge. Cut into the small canvas itself (a mask on the window would be
// worked out at full size for every frame).
const REVEAL_MS = 1150;
const REVEAL_EDGE = 0.45; // of the way across the window
function cutAmbient(ctx, {x, y, share}, width, height) {
  const across = Math.hypot(Math.max(x, 1 - x) * width, Math.max(y, 1 - y) * height);
  const edge = across * REVEAL_EDGE;
  const reach = Math.max(0.01, (across + edge) * share);
  const hole = ctx.createRadialGradient(x * width, y * height, Math.max(0, reach - edge), x * width, y * height, reach);
  hole.addColorStop(0, '#000');
  hole.addColorStop(0.5, 'rgb(0 0 0 / 0.5)');
  hole.addColorStop(1, 'transparent');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = hole;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
}
// The middle of the artwork now seen, in shares of the window; null when there is none (it fades in then).
function revealOrigin(host) {
  const seen = [
    host.id === 'ytmls-fullscreen' ? host.querySelector('.ytmls-full-cover') : null,
    layoutEl()?.hasAttribute('player-page-open') ? document.querySelector('ytmusic-player-page ytmusic-player') : null,
    ui.art
  ];
  for (const el of seen) {
    const box = el?.getBoundingClientRect();
    if (!box?.width || !box.height) continue;
    const at = (middle, whole) => between(0, middle / whole, 1);
    return {x: at(box.left + box.width / 2, innerWidth), y: at(box.top + box.height / 2, innerHeight), share: 0};
  }
  return null;
}
function revealAmbient(layer, host) {
  const view = document.getElementById('ytmls-fullscreen');
  const covered = host === document.body && view && !view.inert;
  const origin = ambientStill() || covered || document.hidden ? null : revealOrigin(host);
  if (!origin) return;
  layer.ambientReveal = origin;
  layer.classList.add('is-spreading');
  const from = performance.now();
  const step = () => {
    const passed = Math.min(1, (performance.now() - from) / REVEAL_MS);
    origin.share = 1 - (1 - passed) ** 2;
    if (passed === 1 || !layer.isConnected) {
      layer.ambientReveal = null;
      layer.classList.remove('is-spreading');
    }
    if (!layer.isConnected) return;
    drawAmbient(layer, ambientStill() ? 0 : ambientClock);
    if (passed < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function ambientTick(...args) {
  const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
  try {
    return ambientTickMeasured(...args);
  } finally {
    if (started) globalThis.ytmlsPerfAdd?.('moving background', performance.now() - started);
  }
}
function ambientTickMeasured() {
  ambientTimer = 0;
  for (const layer of ambientLayers) if (!layer.isConnected) ambientLayers.delete(layer);
  if (!ambientLayers.size) return;
  // Resting while the tab is hidden, while the Now Playing page opens or closes, and under a video
  // over the whole window (behind the fullscreen lyrics).
  const rest =
    document.hidden ||
    (root.classList.contains('ytmls-am-video-full') &&
      !root.classList.contains('ytmls-am-video-side') &&
      root.classList.contains('ytmls-am-page-open')) ||
    root.classList.contains('ytmls-am-page-moving') ||
    performance.now() < ambientScrollUntil;
  const seconds = ambientSeconds();
  const reduced = ambientStill();
  const still = reduced || ambientResting();
  // Coming to rest or starting again: draw every frame until it is still.
  if (!still) for (const layer of ambientLayers) layer.ambientDrawn = false;
  if (!rest) {
    // The window's own background is not drawn while the fullscreen lyrics cover it.
    const view = document.getElementById('ytmls-fullscreen');
    const covered = Boolean(view && !view.inert);
    for (const layer of ambientLayers) {
      if (covered && layer.parentElement === document.body) continue;
      if (!still || !layer.ambientDrawn) {
        drawAmbient(layer, reduced ? 0 : seconds);
        layer.ambientDrawn = true;
      }
    }
  }
  ambientTimer = setTimeout(() => requestAnimationFrame(ambientTick), still ? 1000 : 1000 / AMBIENT_FPS);
}
function startAmbient(layer) {
  ambientLayers.add(layer);
  layer.ambientDrawn = false;
  if (!ambientTimer) ambientTick();
}
addEventListener('resize', () => {
  for (const layer of ambientLayers) layer.ambientDrawn = false;
});
globalThis.ytmlsAmbientStats = () =>
  `ambientLayers=${ambientLayers.size}/${document.querySelectorAll('.ytmls-am-ambient').length} tone=${[...ambientLayers].map(layer => layer.dataset.tone || '-').join(' / ')}`;
function addAmbientLayer(host, art, top, ready = false) {
  const layer = document.createElement('div');
  layer.className = ready ? 'ytmls-am-ambient is-ready' : 'ytmls-am-ambient';
  layer.setAttribute('aria-hidden', 'true');
  layer.dataset.art = art;
  const canvas = document.createElement('canvas');
  canvas.className = 'ytmls-am-ambient-canvas';
  layer.append(canvas);
  layer.ambientCanvas = canvas;
  // Behind the page's content, above Music Glass's still backdrop (the same back layer).
  const after =
    top ||
    host.querySelector(
      ':scope > #music-glass-backdrop, :scope > .music-glass-surface, :scope > .ytmls-full-backdrop, :scope > .ytmls-full-aurora'
    );
  host.insertBefore(layer, after ? after.nextSibling : host.firstChild);
  return layer;
}
function useAmbientPicture(layer, from) {
  layer.ambientShapes = from.ambientShapes;
  layer.ambientVeil = from.ambientVeil;
  layer.ambientBase = from.ambientBase;
  layer.ambientLight = from.ambientLight;
  layer.dataset.tone = from.dataset.tone;
}
// The fullscreen lyrics open with the window's own background, the same picture at the same moment
// of its drift (practice-fullscreen.js, as the view is put on the page). They used to make theirs
// anew: another, darker still picture first, then nearly black, then the moving one over 1.2 s.
// Nothing is loaded or blurred for it: the shapes already drawn are used again.
globalThis.ytmlsAmbientOpen = box => {
  if (!options.ambient || !box?.isConnected || box.querySelector(':scope > .ytmls-am-ambient')) return;
  const from = [...document.body.querySelectorAll(':scope > .ytmls-am-ambient.is-ready')]
    .filter(layer => layer.ambientShapes)
    .at(-1);
  if (!from) return;
  const layer = addAmbientLayer(box, from.dataset.art, null, true);
  useAmbientPicture(layer, from);
  drawAmbient(layer, ambientStill() ? 0 : ambientClock);
  box.dataset.ambientReady = 'true';
  startAmbient(layer);
};
// As they close: the window's background, not drawn while covered, catches up before it is seen.
globalThis.ytmlsAmbientClose = () => {
  for (const layer of ambientLayers) {
    if (layer.parentElement === document.body) drawAmbient(layer, ambientStill() ? 0 : ambientClock);
  }
};
function placeAmbient(host, art) {
  const layers = [...host.querySelectorAll(':scope > .ytmls-am-ambient')];
  const top = layers.at(-1);
  if (top?.dataset.art === art) return;
  const layer = addAmbientLayer(host, art, top);
  const image = new Image();
  const paint = () => {
    if (!layer.isConnected) return;
    // Not in the middle of the page opening or closing: wait for it to settle.
    if (root.classList.contains('ytmls-am-page-moving')) {
      setTimeout(paint, 250);
      return;
    }
    // The window's and the fullscreen view's are the same picture: drawn for one, used by both.
    const twin = [...ambientLayers].find(other => other !== layer && other.dataset.art === art && other.ambientShapes);
    if (twin) {
      useAmbientPicture(layer, twin);
    } else {
      const tone = ambientToneFor(image);
      layer.ambientShapes = AMBIENT_CROPS.map(crop => {
        const sprite = document.createElement('canvas');
        paintAmbientShape(sprite, image, crop, tone);
        return sprite;
      });
      layer.ambientVeil = tone.veil;
      layer.ambientBase = tone.base || '';
      layer.ambientLight = tone.light;
      layer.dataset.tone = `glare=${tone.glare ?? '-'} light=${tone.light ?? '-'} sat=${tone.saturate} bright=${tone.brightness} veil=${tone.veil}`;
    }
    // Only the newest background decides (an older cover that finishes loading late does not).
    if ([...host.querySelectorAll(':scope > .ytmls-am-ambient')].at(-1) === layer) {
      markBrightBackdrop(ambientShownLight(layer));
    }
    if (top?.isConnected) revealAmbient(layer, host);
    startAmbient(layer);
    drawAmbient(layer, ambientStill() ? 0 : ambientClock);
    // The fullscreen lyrics get a mark of their own (apple-shell.css hides their still backdrop
    // with it): a :has() on the view made the browser style every lyric again at each change in it.
    // Only once this one has faded in: marked at its start, the view went nearly black until then.
    requestAnimationFrame(() => layer.classList.add('is-ready'));
    if (host.id === 'ytmls-fullscreen') {
      setTimeout(() => {
        if (layer.isConnected) host.dataset.ambientReady = 'true';
      }, 1250);
    }
    // The old background stays underneath until this one has faded in (1.2s), then fades out:
    // it never leaves before the new picture is there, so the window does not dim in between.
    setTimeout(() => {
      for (const old of host.querySelectorAll(':scope > .ytmls-am-ambient')) {
        if (old === layer || old.classList.contains('is-leaving')) continue;
        if (old.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_PRECEDING) continue; // a newer one
        old.classList.add('is-leaving');
        setTimeout(() => {
          old.remove();
          ambientLayers.delete(old);
        }, 1400);
      }
    }, 1250);
  };
  const whenIdle =
    typeof requestIdleCallback === 'function' ? fn => requestIdleCallback(fn, {timeout: 600}) : fn => setTimeout(fn, 0);
  image.onload = () => {
    // The picture is decoded away from the page's thread before it is drawn.
    const decoded = typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve();
    decoded.then(() => whenIdle(paint));
  };
  // A picture that cannot load: drop the new layer and keep the one already showing.
  // Asked with CORS first, so its pixels can be read for the tone (ambientToneFor); a picture
  // that will not come that way is loaded again without it (the usual veil then).
  image.onerror = () => {
    if (image.crossOrigin) {
      image.removeAttribute('crossorigin');
      image.src = art;
      return;
    }
    layer.remove();
    ambientLayers.delete(layer);
  };
  image.crossOrigin = 'anonymous';
  image.src = art;
}
// ---------- The cover changes with the song, like leafing through records ----------
// The old one leaves to the left and the new one comes from the right; the other way round for 前へ. Where
// the artwork is melted into the window it has no edges to move: the two crossfade there.
// A copy of the old picture is laid over the cover and fades out once the new one has loaded
// (YouTube Music swaps the picture at once, and shows nothing while the new one loads).
// Skipping through songs quickly (a change within 0.5s of the last): the cover just changes, no
// fade for each one in turn.
// Per picture (the Now Playing cover and the fullscreen one change together), and the fade already
// running carries on over the newest picture.
const lastCoverChangeAt = new WeakMap();
let coverWay = {at: -1e9, back: false};
let queueSong = null;
document.addEventListener?.(
  'click',
  event => {
    const button = event.target?.closest?.('button, yt-icon-button, tp-yt-paper-icon-button, [role="button"]');
    if (!button || !playerBar()?.contains(button)) return;
    for (const name of ['prev', 'next']) {
      const el = barButton(name);
      if (el && (el === button || el.contains(button) || button.contains(el))) {
        coverWay = {at: performance.now(), back: name === 'prev'};
      }
    }
  },
  true
);
// Went back in the queue: by the button just pressed, or else (a key of the keyboard, a song picked) by
// where the playing song stands now and stood before.
function songWentBack() {
  const now = performance.now();
  const before = queueSong;
  queueSong = document.querySelector('ytmusic-player-queue ytmusic-player-queue-item[selected]');
  if (now - coverWay.at < 4000) return coverWay.back;
  if (!before?.isConnected || !queueSong || before === queueSong) return false;
  coverWay = {at: now - 2500, back: Boolean(before.compareDocumentPosition(queueSong) & 2)};
  return coverWay.back;
}
// A picture laid exactly over the cover. In a box of its own when it slides: Music Glass holds the opacity
// of the pictures in there with !important, so they cannot fade in a motion, but a box around one can.
function coverCopy(img, src, boxed) {
  const picture = Object.assign(document.createElement('img'), {alt: '', decoding: 'sync', src});
  const copy = boxed ? document.createElement('div') : picture;
  copy.className = 'ytmls-cover-ghost';
  copy.setAttribute('aria-hidden', 'true');
  const style = getComputedStyle(img);
  picture.style.objectFit = style.objectFit;
  picture.style.borderRadius = style.borderRadius;
  if (boxed) {
    picture.style.width = picture.style.height = '100%';
    copy.append(picture);
  }
  for (const [side, at] of [
    ['left', 'offsetLeft'],
    ['top', 'offsetTop'],
    ['width', 'offsetWidth'],
    ['height', 'offsetHeight']
  ]) {
    copy.style[side] = `${img[at]}px`;
  }
  return copy;
}
// While the covers change places: the player does not cut them off at its edges, and YouTube Music does not
// hide them (it hides the cover for a moment, until the next song can be played).
const coverHolds = new WeakMap();
function holdCover(img, ms) {
  const player = img.closest('ytmusic-player');
  if (!player) return;
  clearTimeout(coverHolds.get(player));
  player.classList.toggle('ytmls-cover-sliding', ms > 0);
  if (ms)
    coverHolds.set(
      player,
      setTimeout(() => holdCover(img, 0), ms)
    );
}
const coverSlides = new WeakMap(); // cover → its newest slide's copy
function slideCovers(img, old, next) {
  const way = songWentBack() ? -1 : 1;
  // (The large picture did not load: the cover has the usual one by now.)
  const picture = next.firstElementChild;
  if (!picture.naturalWidth && picture.src !== img.src) picture.src = img.src;
  old.before(next);
  coverSlides.set(img, next);
  img.classList.add('ytmls-cover-unseen'); // until its copy has come to its place
  const timing = {easing: 'cubic-bezier(.4, 0, .5, 1)', fill: 'forwards'};
  old.animate([{}, {translate: `${-24 * way}% 0`, scale: '.9'}], {...timing, duration: 420});
  old.animate([{opacity: 1}, {opacity: 0}], {...timing, duration: 340});
  next.animate([{opacity: 0}, {opacity: 1}], {duration: 380, delay: 90, easing: 'ease-out', fill: 'backwards'});
  const landed = () => {
    if (coverSlides.get(img) !== next) return; // another song's covers came meanwhile
    coverSlides.delete(img);
    img.classList.remove('ytmls-cover-unseen');
    holdCover(img, 1500);
    next.remove();
    old.remove();
  };
  next
    .animate([{translate: `${24 * way}% 0`, scale: '.9'}, {}], {
      duration: 560,
      delay: 90,
      easing: 'cubic-bezier(.2, .85, .3, 1)',
      fill: 'backwards'
    })
    .finished.then(landed, landed);
}
// true: it slides.
function crossfadeImage(img, oldSrc) {
  if (!img?.isConnected || !oldSrc || oldSrc === img.getAttribute('src') || ambientStill()) return false;
  const host = img.parentElement;
  img.classList.remove('ytmls-cover-unseen');
  coverSlides.delete(img);
  host?.querySelectorAll(':scope > .ytmls-cover-ghost').forEach(old => old.remove());
  const now = performance.now();
  const quick = now - (lastCoverChangeAt.get(img) ?? -1e9) < 500;
  lastCoverChangeAt.set(img, now);
  if (quick || !host || !img.offsetWidth) return false;
  // Behind the fullscreen view it is not seen.
  if (root.classList.contains('ytmls-fullscreen-still') && !img.closest('#ytmls-fullscreen')) return false;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const slides = !img.closest('[data-melt="true"]') && typeof img.animate === 'function';
  const ghost = coverCopy(img, oldSrc, slides);
  if (slides) holdCover(img, 3500);
  host.append(ghost);
  // The new picture's copy tells when to start: the cover itself may still say the last song's large one is
  // loaded (cover-sharpen.js).
  const next = slides ? coverCopy(img, img.src, true) : null;
  let done = false;
  const change = () => {
    if (done || !ghost.isConnected) return;
    done = true;
    if (slides) {
      slideCovers(img, ghost, next);
      return;
    }
    requestAnimationFrame(() => {
      ghost.classList.add('is-leaving');
      setTimeout(() => ghost.remove(), 600);
    });
  };
  if (next) {
    next.firstElementChild.decode().then(change, change);
    setTimeout(change, 1500);
  } else if (img.complete && img.naturalWidth) {
    change();
  } else {
    img.addEventListener('load', change, {once: true});
    img.addEventListener('error', change, {once: true});
    setTimeout(change, 1500);
  }
  return slides;
}
globalThis.ytmlsCrossfadeImage = crossfadeImage;
const isPicture = src => /^(?:https?:|blob:|data:image\/(?!gif))/.test(src);
let coverWatched = null;
let coverObserver = null;
let coverShownSrc = '';
function watchCover() {
  const img = document.querySelector?.('ytmusic-player #song-image img');
  // Where the queue stands before its first change (songWentBack).
  queueSong ||= document.querySelector?.('ytmusic-player-queue ytmusic-player-queue-item[selected]');
  if (!img || img === coverWatched || typeof MutationObserver !== 'function') return;
  // YouTube Music puts an empty picture in before the next one: that is not a cover.
  coverObserver ||= new MutationObserver(() => {
    const src = coverWatched?.getAttribute('src') || '';
    if (src === coverShownSrc || !isPicture(src)) return;
    const old = coverShownSrc;
    coverShownSrc = src;
    crossfadeImage(coverWatched, old);
  });
  coverObserver.disconnect();
  coverWatched = img;
  coverShownSrc = isPicture(img.getAttribute('src') || '') ? img.getAttribute('src') : '';
  coverObserver.observe(img, {attributes: true, attributeFilter: ['src']});
}
function updateAmbient() {
  if (!options.ambient) {
    document.querySelectorAll('.ytmls-am-ambient').forEach(layer => layer.remove());
    document.getElementById?.('ytmls-fullscreen')?.removeAttribute('data-ambient-ready');
    markBrightBackdrop();
    return;
  }
  const img = playerBar()?.querySelector('img.image, .thumbnail-image-wrapper img, img');
  const art = largeArtwork(img?.currentSrc || img?.src || '');
  // No picture for a moment (while the next song loads): keep the last one instead of flashing.
  if (!art) return;
  // A new cover is drawn once it has stayed for a moment (0.4s): skipping through songs quickly,
  // each one drew a new background (load, shapes, fade) only to be replaced at once. The first
  // background, and a cover that stays, come as before.
  const now = performance.now();
  const shown = [...(document.body?.querySelectorAll(':scope > .ytmls-am-ambient') || [])].at(-1)?.dataset.art;
  if (shown && shown !== art) {
    if (art !== ambientPendingArt) {
      ambientPendingArt = art;
      ambientPendingSince = now;
    }
    if (now - ambientPendingSince < 400) {
      clearTimeout(ambientPendingTimer);
      ambientPendingTimer = setTimeout(updateAmbient, 420);
      return;
    }
  }
  ambientPendingArt = '';
  for (const host of ambientHosts()) placeAmbient(host, art);
}
let ambientPendingArt = '';
let ambientPendingSince = 0;
let ambientPendingTimer = 0;
