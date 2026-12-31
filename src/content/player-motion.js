function playerFeedbackEnabled() {
  const root = document.documentElement;
  return (
    STATE.enabled &&
    !root.classList.contains('ytmls-extra-motion-disabled') &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

// New lyrics come in line by line: the lines on screen rise into place one after another, each a
// little after the one above (on top of the crossfade). Measured two frames later, once the list
// has scrolled to the current line. Only translate and a filter opacity: the lines' own scale
// and the wave (which adds its translate) are left alone.
function staggerLyricsIn(scroller) {
  if (!scroller || typeof requestAnimationFrame !== 'function' || !playerFeedbackEnabled()) return;
  const token = (scroller.ytmlsStaggerToken || 0) + 1;
  scroller.ytmlsStaggerToken = token;
  // Not seen until they rise (lyrics-motion.css): shown for those two frames, they came, went and came again.
  scroller.classList?.add('ytmls-arriving');
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (scroller.ytmlsStaggerToken !== token) return;
      scroller.classList?.remove('ytmls-arriving');
      if (!scroller.isConnected || !playerFeedbackEnabled()) return;
      const box = scroller.getBoundingClientRect();
      if (!box.height) return;
      let step = 0;
      for (const line of scroller.children) {
        if (!line.classList.contains('ytmls-line') || typeof line.animate !== 'function') continue;
        const r = line.getBoundingClientRect();
        if (r.bottom < box.top) continue;
        if (r.top > box.bottom || step >= 10) break;
        // Both are added to what the line already has: the rise to any translate the wave gives
        // it, the fade (a filter opacity) to its own blur. The lines' opacity itself is set with
        // !important for the lines still to come, which an animation cannot change.
        line.animate([{offset: 0, translate: '0 22px', filter: 'opacity(0)'}], {
          duration: 560,
          delay: step * 42,
          easing: 'cubic-bezier(.2, .8, .3, 1)',
          fill: 'backwards',
          composite: 'add'
        });
        step++;
      }
    })
  );
}

// A pressed line sinks a little, and light spreads in it from where it was pressed. The light is its own
// small element for the moment it runs, not the line's ::after: the time shown over a line under the
// pointer is its ::after (and the plate behind it its ::before), and pressing a line sent that time flying.
let seekFlash = null;
let linePress = {x: 0, y: 0, at: -1e9};
if (typeof document !== 'undefined') {
  document.addEventListener?.(
    'pointerdown',
    event => {
      linePress = {x: event.clientX, y: event.clientY, at: performance.now()};
    },
    {capture: true, passive: true}
  );
}
// The box the light runs in, over the line (extra-motion.css); one at a time.
function lineSheen(row) {
  if (!row || typeof row.append !== 'function' || !playerFeedbackEnabled()) return null;
  if (seekFlash) {
    seekFlash.row.classList.remove('ytmls-seek-flash');
    seekFlash.sheen.remove();
    seekFlash.animation.cancel();
  }
  const sheen = document.createElement('span');
  sheen.className = 'ytmls-seek-sheen';
  sheen.setAttribute('aria-hidden', 'true');
  row.classList.add('ytmls-seek-flash');
  row.append(sheen);
  return sheen;
}
function runLineSheen(row, sheen, animation) {
  seekFlash = {row, sheen, animation};
  const release = () => {
    sheen.remove();
    if (seekFlash?.animation !== animation) return;
    row.classList.remove('ytmls-seek-flash');
    seekFlash = null;
  };
  animation.finished.then(release, release);
}
function flashSeekLine(row) {
  const sheen = lineSheen(row);
  if (!sheen) return;
  const light = document.createElement('i');
  sheen.append(light);
  // From the pointer; from the start of the line when it was a key.
  const box = sheen.getBoundingClientRect();
  const pressed = performance.now() - linePress.at < 1500;
  const inside = pressed && linePress.x >= box.left && linePress.x <= box.right;
  const x = inside ? linePress.x - box.left : 24;
  const y = inside ? Math.max(0, Math.min(box.height, linePress.y - box.top)) : box.height / 2;
  const reach = Math.max(120, Math.min(420, Math.max(x, box.width - x)));
  Object.assign(light.style, {
    left: `${x - reach}px`,
    top: `${y - reach}px`,
    width: `${reach * 2}px`,
    height: `${reach * 2}px`
  });
  const animation = light.animate(
    [
      {transform: 'scale(.08)', opacity: 0},
      {opacity: 1, offset: 0.2},
      {transform: 'none', opacity: 0}
    ],
    {duration: 620, easing: 'cubic-bezier(.2, .7, .4, 1)'}
  );
  // (scale: added to the wave's translate, nothing replaced.)
  if (typeof row.animate === 'function') {
    row.animate([{scale: '1'}, {scale: '.97', offset: 0.3}, {scale: '1'}], {
      duration: 380,
      easing: 'cubic-bezier(.3, .7, .4, 1)'
    });
  }
  runLineSheen(row, sheen, animation);
}

// 歌い出しで押して合わせる: one ring spreads from the start of the line the lyrics were put to.
function rippleTimedLine(row) {
  const sheen = lineSheen(row);
  if (!sheen) return;
  const ring = document.createElement('b');
  sheen.append(ring);
  runLineSheen(
    row,
    sheen,
    ring.animate(
      [
        {transform: 'scale(.1)', opacity: 0},
        {opacity: 1, offset: 0.15},
        {transform: 'none', opacity: 0}
      ],
      {duration: 900, easing: 'cubic-bezier(.2, .65, .4, 1)'}
    )
  );
}

// 歌詞の中を探す: the words looked for light up in the line for a moment. Where they are is measured, since a
// line may be split into words of its own, with readings over them; nothing in its text is touched.
function foundWordBoxes(row, key) {
  // The line's own text: not the readings (their boxes are higher up), ローマ字 or 和訳.
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, node =>
    node.parentElement.closest('rt, rp, .ytmls-extra') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  );
  // Each letter as it is compared, with where it stands in the page.
  let text = '';
  const places = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let at = 0;
    for (const letter of node.data) {
      const compared = lyricsFindKey(letter);
      for (let i = 0; i < compared.length; i++) places.push([node, at, at + letter.length]);
      text += compared;
      at += letter.length;
    }
  }
  const boxes = [];
  for (let at = text.indexOf(key); key && at >= 0; at = text.indexOf(key, at + key.length)) {
    const rects = [];
    for (const [node, from, to] of places.slice(at, at + key.length)) {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      rects.push(...range.getClientRects());
    }
    boxes.push(...joinedRects(rects));
  }
  return boxes;
}
// One box for each row of text they are on.
function joinedRects(rects) {
  const rows = [];
  for (const {left, top, right, bottom} of rects) {
    if (right - left < 1) continue;
    const same = rows.find(row => Math.min(row.bottom, bottom) - Math.max(row.top, top) > (bottom - top) / 2);
    if (!same) rows.push({left, top, right, bottom});
    else {
      same.left = Math.min(same.left, left);
      same.right = Math.max(same.right, right);
      same.top = Math.min(same.top, top);
      same.bottom = Math.max(same.bottom, bottom);
    }
  }
  return rows;
}
// Returns false when nothing was lit (the line then flashes as a pressed one does).
function lightFoundWord(row, key) {
  if (!row || !playerFeedbackEnabled() || typeof document.createRange !== 'function') return false;
  document.querySelectorAll('.ytmls-found-light').forEach(old => old.remove());
  const boxes = foundWordBoxes(row, key);
  if (!boxes.length || !row.offsetWidth) return false;
  const base = row.getBoundingClientRect();
  const scale = base.width / row.offsetWidth || 1; // the line being sung is a little larger
  const layer = document.createElement('span');
  layer.className = 'ytmls-found-light';
  layer.setAttribute('aria-hidden', 'true');
  for (const box of boxes) {
    const light = document.createElement('i');
    Object.assign(light.style, {
      left: `${(box.left - base.left) / scale}px`,
      top: `${(box.top - base.top) / scale}px`,
      width: `${(box.right - box.left) / scale}px`,
      height: `${(box.bottom - box.top) / scale}px`
    });
    layer.append(light);
  }
  row.classList.add('ytmls-found-line');
  row.append(layer);
  // It waits until the line has come to its place.
  const animation = layer.animate(
    [{opacity: 0}, {opacity: 1, offset: 0.15}, {opacity: 1, offset: 0.55}, {opacity: 0}],
    {
      duration: 1700,
      delay: 300,
      easing: 'ease-in-out',
      fill: 'backwards'
    }
  );
  const release = () => {
    layer.remove();
    if (!row.querySelector(':scope > .ytmls-found-light')) row.classList.remove('ytmls-found-line');
  };
  animation.finished.then(release, release);
  return true;
}
