  // ---------- keeping it in place ----------
  function active() {
    return settingsLoaded && wanted && extensionEnabled && !document.fullscreenElement && !layoutEl()?.hasAttribute('player-fullscreened');
  }

  let lastSide = 0;
  let sideGoneSince = 0;
  // Follow the side menu every frame for a short while (after the sidebar switch).
  function followLayout(ms) {
    const until = performance.now() + ms;
    const step = () => { invalidateMeasure(); refresh(); if (performance.now() < until) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
