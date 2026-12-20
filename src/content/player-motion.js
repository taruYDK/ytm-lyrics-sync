  function playerFeedbackEnabled() {
    const root = document.documentElement;
    return STATE.enabled && !root.classList.contains('ytmls-extra-motion-disabled') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // New lyrics come in line by line: the lines on screen rise into place one after another, each a
  // little after the one above (on top of the crossfade). Measured two frames later, once the list
  // has scrolled to the current line. Only translate and a filter opacity: the lines' own scale
  // and the wave (which adds its translate) are left alone.
  function staggerLyricsIn(scroller) {
    if (!scroller || typeof requestAnimationFrame !== 'function' || !playerFeedbackEnabled()) return;
    const token = (scroller.ytmlsStaggerToken || 0) + 1;
    scroller.ytmlsStaggerToken = token;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (scroller.ytmlsStaggerToken !== token || !scroller.isConnected || !playerFeedbackEnabled()) return;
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
        line.animate([{offset: 0, translate: '0 22px', filter: 'opacity(0)'}],
          {duration: 560, delay: step * 42, easing: 'cubic-bezier(.2, .8, .3, 1)', fill: 'backwards', composite: 'add'});
        step++;
      }
    }));
  }

  let seekFlash = null;
  function flashSeekLine(row) {
    if (!row || !playerFeedbackEnabled()) return;
    if (seekFlash) {
      seekFlash.effect.target.classList.remove('ytmls-seek-flash');
      seekFlash.cancel();
    }
    row.classList.add('ytmls-seek-flash');
    const animation = row.animate([
      { transform: 'translateX(0)', opacity: 0 },
      { opacity: 1, offset: 0.18 },
      { transform: 'translateX(250%)', opacity: 0 }
    ], { pseudoElement: '::after', duration: 420, easing: 'ease-out' });
    seekFlash = animation;
    // A small bounce of the line itself (scale: added to the wave's translate, nothing replaced).
    if (typeof row.animate === 'function') row.animate([{scale: '1'}, {scale: '1.025', offset: .35}, {scale: '1'}], {duration: 360, easing: 'cubic-bezier(.3, .7, .4, 1)'});
    const release = () => {
      if (seekFlash !== animation) return;
      row.classList.remove('ytmls-seek-flash');
      seekFlash = null;
    };
    animation.finished.then(release, release);
  }
