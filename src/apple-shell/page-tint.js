// ---------- アルバムの色がページに広がる ----------
// Opening an album's or a playlist's page, its cover's colour lies over the top of the window, thinner and
// thinner further down. Over the moving background (the playing song's), under everything of the page.
// Worked out once for each cover, from a picture of 60 px; nothing is done while it stays.
let tint = null; // {art, layer}: the page's now (layer null: no colour, or not known yet)

// The colour of the cover's colourful parts (its average went grey or brown with two colours), as dark as
// white text needs it. '' for a cover without colour.
function tintColor(data) {
  let weight = 0;
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [data[i], data[i + 1], data[i + 2]];
    const high = Math.max(...rgb);
    const chroma = (high - Math.min(...rgb)) / 255;
    const w = chroma * chroma;
    weight += w;
    rgb.forEach((c, n) => (sum[n] += c * w));
  }
  if (weight / (data.length / 4) < 0.006) return '';
  const rgb = sum.map(c => c / weight);
  const linear = rgb.map(c => (c / 255) ** 2.2);
  const light = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const dim = Math.min(1.6, (0.08 / Math.max(light, 0.001)) ** (1 / 2.2));
  return rgb.map(c => Math.min(255, Math.round(c * dim))).join(' ');
}
function removePageTint(at = tint) {
  if (at === tint) tint = null;
  const layer = at?.layer;
  if (!layer) return;
  const gone = () => layer.remove();
  if (motionStill()) gone();
  else layer.animate([{}, {opacity: 0}], {duration: 500, easing: 'ease', fill: 'forwards'}).finished.then(gone, gone);
}
function updatePageTint() {
  const img = albumHeader()?.querySelector(':is(ytmusic-thumbnail-renderer, #thumbnail, .thumbnail) img');
  const src = img ? img.currentSrc || img.src || '' : '';
  // (Its picture not there yet: what the page before had stays for that moment.)
  if (img && !isPicture(src)) return;
  // (The same cover in another size is the same.)
  const art = src.replace(/=w\d+-h\d+.*$/, '');
  if (art === (tint?.art || '')) return;
  removePageTint();
  if (!art) return;
  const own = (tint = {art, layer: null});
  const picture = new Image();
  picture.crossOrigin = 'anonymous';
  picture.onload = () => {
    if (tint !== own) return;
    let color = '';
    try {
      const probe = document.createElement('canvas');
      probe.width = probe.height = 16;
      const ctx = probe.getContext('2d', {willReadFrequently: true});
      ctx.drawImage(picture, 0, 0, 16, 16);
      color = tintColor(ctx.getImageData(0, 0, 16, 16).data);
    } catch {
      // Its pixels may not be read: the page stays as it is.
    }
    if (!color) return;
    const layer = document.createElement('div');
    layer.className = 'ytmls-am-tint';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.setProperty('--tint', color);
    own.layer = layer;
    document.body.append(layer);
    if (motionStill()) return;
    layer.animate(
      [
        {opacity: 0, transform: 'scaleY(.55)'},
        {opacity: 1, transform: 'none'}
      ],
      {duration: 900, easing: 'cubic-bezier(.2, .7, .2, 1)'}
    );
  };
  picture.src = src.replace(/=w\d+-h\d+/, '=w60-h60');
}
