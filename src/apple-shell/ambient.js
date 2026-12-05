  // ---------- Moving artwork background (whole window and fullscreen lyrics) ----------
  // Like the Mac's and iPhone's lyrics screen: the cover, blurred into a few large soft shapes that
  // drift slowly. Light on the machine: each shape is blurred once per song into a small canvas
  // (drawing only, no pixels are read), then only moved and turned (the compositor's work, no
  // re-blurring while it moves). A new song fades in over the old one.
  function largeArtwork(url) {
    if (!/^https:\/\//.test(url || '')) return '';
    return url.replace(/=w\d+-h\d+(-[^/?#]*)?$/, '=w544-h544-l90-rj').replace(/\/(?:default|mqdefault|sddefault)\.jpg/, '/hqdefault.jpg');
  }
  function ambientHosts() {
    // The whole window (behind every page, like the Mac app's background; the Now Playing page is
    // see-through here, so it shows the same one), and again in the fullscreen lyrics, which cover
    // the window with their own backing.
    return [document.body, document.getElementById('ytmls-fullscreen')].filter(Boolean);
  }
  // Which part of the cover each shape shows (x, y of the crop's centre, 0–1).
  const AMBIENT_CROPS = [[.5, .5], [.8, .2], [.2, .8], [.5, .5]];
  function paintAmbientShape(canvas, image, [cx, cy]) {
    const size = 208, radius = 64, side = Math.min(image.naturalWidth, image.naturalHeight) * .7;
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const sx = Math.max(0, Math.min(image.naturalWidth - side, image.naturalWidth * cx - side / 2));
    const sy = Math.max(0, Math.min(image.naturalHeight - side, image.naturalHeight * cy - side / 2));
    ctx.filter = 'blur(10px) saturate(1.8) brightness(.9)';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
    ctx.save();
    ctx.clip();
    ctx.drawImage(image, sx, sy, side, side, size / 2 - radius - 14, size / 2 - radius - 14, (radius + 14) * 2, (radius + 14) * 2);
    ctx.restore();
    // The clip's hard edge, softened by drawing the clipped shape again through the blur.
    const soft = document.createElement('canvas');
    soft.width = size; soft.height = size;
    const softCtx = soft.getContext('2d');
    softCtx.filter = 'blur(12px)';
    softCtx.drawImage(canvas, 0, 0);
    ctx.filter = 'none';
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(soft, 0, 0);
  }
  // The four shapes are drawn together into ONE small canvas (about a quarter of the window's size,
  // stretched to fill it), about 12 times a second, with the veil baked in. Before, each shape was
  // its own window-sized layer moved by CSS, and the four large layers plus the veil had to be
  // blended for every frame the page drew (scrolling, lyrics moving): the main cost on a big screen.
  // Shape: [left, top, size] in vw (from the window's left/top; W and H are the window's width and
  // height in vw), the motion's end [x, y in vw, turn in degrees, scale from, scale to], seconds,
  // starting reversed, opacity.
  const AMBIENT_SHAPES = [
    {at: (W, H) => [-15, -25, 100], to: [24, 14, 140, 1, 1.25], period: 46, reverse: false, alpha: 1},
    {at: (W, H) => [W - 75, -10, 100], to: [-22, 19, -160, 1.1, .9], period: 58, reverse: false, alpha: 1},
    {at: (W, H) => [5, H - 55, 100], to: [16, -24, 120, .95, 1.2], period: 52, reverse: false, alpha: 1},
    {at: (W, H) => [W - 70, H - 50, 80], to: [24, 14, 140, 1, 1.25], period: 64, reverse: true, alpha: .8},
  ];
  const AMBIENT_FPS = 4, AMBIENT_SCALE = .25;
  const ambientLayers = new Set();
  let ambientTimer = 0;
  function ambientStill() {
    return root.classList.contains('ytmls-lyrics-motion-lightweight') || root.classList.contains('ytmls-extra-motion-disabled') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function drawAmbient(layer, seconds) {
    const canvas = layer.ambientCanvas, shapes = layer.ambientShapes;
    if (!canvas || !shapes) return;
    // Both hosts cover the window: its size, without asking the page for a layout 12 times a second.
    const rect = {width: innerWidth, height: innerHeight};
    if (!rect.width || !rect.height) return;
    const width = Math.max(64, Math.round(rect.width * AMBIENT_SCALE)), height = Math.max(36, Math.round(rect.height * AMBIENT_SCALE));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const vw = width / 100, W = 100, H = height / vw;
    if (layer.ambientBase) {
      ctx.globalAlpha = .65;
      ctx.drawImage(layer.ambientBase, 0, 0, width, height);
      ctx.globalAlpha = 1;
    }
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
      ctx.rotate(turn * f * Math.PI / 180);
      const scale = s0 + (s1 - s0) * f;
      ctx.scale(scale, scale);
      ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
      ctx.restore();
    });
    // The veil that keeps lyrics and controls readable over bright covers.
    const veil = ambientVeil(layer);
    ctx.fillStyle = `rgb(0 0 0 / ${veil})`;
    ctx.fillRect(0, 0, width, height);
    layer.ambientVeilDrawn = veil;
  }
  // The same everywhere: as light as with the Now Playing page open and in the fullscreen lyrics (the
  // user liked that one better). The other pages used to be darker (.4), and the window brightened
  // with a jump each time the Now Playing page opened.
  function ambientVeil() {
    return .28;
  }
  // The cover itself, blurred and darkened, under the drifting shapes (the fullscreen lyrics have
  // the same under their shapes, .ytmls-full-backdrop), so the colour reaches the gaps between them.
  function paintAmbientBase(canvas, image) {
    canvas.width = 96; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.filter = 'blur(5px) saturate(1.2) brightness(.55)';
    ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, -12, -12, 120, 120);
    ctx.filter = 'none';
  }
  function ambientTick(...args) {
   const started = globalThis.ytmlsPerfOn ? performance.now() : 0;
   try { return ambientTickMeasured(...args); } finally { if (started) globalThis.ytmlsPerfAdd?.('moving background', performance.now() - started); }
  }
  function ambientTickMeasured() {
    ambientTimer = 0;
    for (const layer of ambientLayers) if (!layer.isConnected) ambientLayers.delete(layer);
    if (!ambientLayers.size) return;
    // Resting while the tab is hidden, and while the Now Playing page opens or closes.
    const rest = document.hidden || root.classList.contains('ytmls-am-page-moving');
    const still = ambientStill();
    if (!rest) {
      const seconds = still ? 0 : performance.now() / 1000;
      // The window's own background is not drawn while the fullscreen lyrics cover it.
      const covered = Boolean(document.getElementById('ytmls-fullscreen'));
      for (const layer of ambientLayers) {
        if (covered && layer.parentElement === document.body) continue;
        if (!still || !layer.ambientDrawn || layer.ambientVeilDrawn !== ambientVeil(layer)) { drawAmbient(layer, seconds); layer.ambientDrawn = true; }
      }
    }
    ambientTimer = setTimeout(() => requestAnimationFrame(ambientTick), still ? 1000 : 1000 / AMBIENT_FPS);
  }
  function startAmbient(layer) {
    ambientLayers.add(layer);
    layer.ambientDrawn = false;
    if (!ambientTimer) ambientTick();
  }
  addEventListener('resize', () => { for (const layer of ambientLayers) layer.ambientDrawn = false; });
  globalThis.ytmlsAmbientStats = () => `ambientLayers=${ambientLayers.size}/${document.querySelectorAll('.ytmls-am-ambient').length}`;
  function placeAmbient(host, art) {
    const layers = [...host.querySelectorAll(':scope > .ytmls-am-ambient')];
    const top = layers.at(-1);
    if (top?.dataset.art === art) return;
    const layer = document.createElement('div');
    layer.className = 'ytmls-am-ambient';
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.art = art;
    const canvas = document.createElement('canvas');
    canvas.className = 'ytmls-am-ambient-canvas';
    layer.append(canvas);
    layer.ambientCanvas = canvas;
    // Behind the page's content, above Music Glass's still backdrop (the same back layer).
    const after = top || host.querySelector(':scope > #music-glass-backdrop, :scope > .music-glass-surface, :scope > .ytmls-full-backdrop, :scope > .ytmls-full-aurora');
    host.insertBefore(layer, after ? after.nextSibling : host.firstChild);
    const image = new Image();
    const paint = () => {
      if (!layer.isConnected) return;
      // Not in the middle of the page opening or closing: wait for it to settle.
      if (root.classList.contains('ytmls-am-page-moving')) { setTimeout(paint, 250); return; }
      layer.ambientShapes = AMBIENT_CROPS.map(crop => { const sprite = document.createElement('canvas'); paintAmbientShape(sprite, image, crop); return sprite; });
      // The window's background gets the blurred cover underneath too (the fullscreen lyrics have their own).
      if (host === document.body) { layer.ambientBase = document.createElement('canvas'); paintAmbientBase(layer.ambientBase, image); }
      startAmbient(layer);
      drawAmbient(layer, ambientStill() ? 0 : performance.now() / 1000);
      requestAnimationFrame(() => layer.classList.add('is-ready'));
      retireOldLayers();
    };
    // The old background goes only once the new one has painted; a cover that fails to load leaves
    // the old one in place (it used to be removed anyway, and that cover was never tried again).
    const retireOldLayers = () => {
      for (const old of layers) {
        if (!old.isConnected || old.classList.contains('is-leaving')) continue;
        old.classList.add('is-leaving');
        setTimeout(() => { old.remove(); ambientLayers.delete(old); }, 1400);
      }
    };
    image.onerror = () => { layer.remove(); ambientLayers.delete(layer); };
    // A load that neither arrives nor fails (a stalled connection) counts as failed after 20 s, so
    // the cover is tried again later instead of the background no longer following the song.
    setTimeout(() => { if (!loaded && layer.isConnected) image.onerror(); }, 20000);
    const whenIdle = typeof requestIdleCallback === 'function' ? fn => requestIdleCallback(fn, {timeout: 600}) : fn => setTimeout(fn, 0);
    let loaded = false; // loaded (a slow paint after it is not a failure)
    image.onload = () => {
      loaded = true;
      // The picture is decoded away from the page's thread before it is drawn.
      const decoded = typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve();
      decoded.then(() => whenIdle(paint));
    };
    image.src = art;
  }
  function updateAmbient() {
    if (!options.ambient) { document.querySelectorAll('.ytmls-am-ambient').forEach(layer => layer.remove()); return; }
    const img = playerBar()?.querySelector('img.image, .thumbnail-image-wrapper img, img');
    const art = largeArtwork(img?.currentSrc || img?.src || '');
    // No picture for a moment (while the next song loads): keep the last one instead of flashing.
    if (!art) return;
    for (const host of ambientHosts()) placeAmbient(host, art);
  }

