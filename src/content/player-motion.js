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
function flashSeekLine(row) {
  if (!row || !playerFeedbackEnabled()) return;
  if (seekFlash) {
    seekFlash.row.classList.remove('ytmls-seek-flash');
    seekFlash.sheen.remove();
    seekFlash.animation.cancel();
  }
  if (typeof row.append !== 'function') return;
  const sheen = document.createElement('span');
  sheen.className = 'ytmls-seek-sheen';
  sheen.setAttribute('aria-hidden', 'true');
  const light = document.createElement('i');
  sheen.append(light);
  row.classList.add('ytmls-seek-flash');
  row.append(sheen);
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
  seekFlash = {row, sheen, animation};
  // (scale: added to the wave's translate, nothing replaced.)
  if (typeof row.animate === 'function') {
    row.animate([{scale: '1'}, {scale: '.97', offset: 0.3}, {scale: '1'}], {
      duration: 380,
      easing: 'cubic-bezier(.3, .7, .4, 1)'
    });
  }
  const release = () => {
    sheen.remove();
    if (seekFlash?.animation !== animation) return;
    row.classList.remove('ytmls-seek-flash');
    seekFlash = null;
  };
  animation.finished.then(release, release);
}
