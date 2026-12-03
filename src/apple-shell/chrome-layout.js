  // ---------- where YouTube Music's chrome sits ----------
  function visibleRect(el) {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.right > 0 ? rect : null;
  }
  // Where YouTube Music's bar and side menu are changes only when the window or the side menu
  // changes: measured again then (resize, the menu's attributes, a layout follow), otherwise reused
  // for a few seconds. Measuring every 700ms made the browser lay the (large) page out each time.
  let measured = null, measuredAt = 0, measureObserver = null;
  function invalidateMeasure() { measured = null; }
  addEventListener('resize', invalidateMeasure);
  function measure() {
    const now = performance.now();
    if (measured && now - measuredAt < 5000) return {...measured};
    if (!measureObserver && typeof MutationObserver === 'function' && q('tp-yt-app-drawer#guide')) {
      measureObserver = new MutationObserver(invalidateMeasure);
      for (const el of [q('tp-yt-app-drawer#guide'), layoutEl(), q('ytmusic-app')].filter(Boolean)) {
        measureObserver.observe(el, {attributes: true, attributeFilter: ['opened', 'persistent', 'guide-collapsed', 'mini-guide-visible', 'player-page-open', 'player-fullscreened', 'is-bauhaus-sidenav-enabled']});
      }
    }
    const result = measureNow();
    if (result) { measured = result; measuredAt = now; }
    return result && {...result};
  }
  function measureNow() {
    const navRect = visibleRect(q('ytmusic-nav-bar'));
    if (!navRect || navRect.height < 32 || !playerBar()) return null;
    let side = 0;
    const drawer = q('tp-yt-app-drawer#guide');
    if (drawer?.hasAttribute('opened') && drawer.hasAttribute('persistent')) {
      const rect = visibleRect(drawer.querySelector('#contentContainer') || drawer);
      if (rect && rect.left <= 1) side = Math.max(side, rect.right);
    }
    for (const selector of ['#mini-guide', 'div#mini-col', 'ytmusic-guide-renderer#mini-guide-renderer', 'ytmusic-mini-guide-renderer']) {
      const rect = visibleRect(q(selector));
      if (rect && rect.left <= 1) side = Math.max(side, rect.right);
    }
    return {top: Math.round(navRect.bottom), side: Math.round(Math.min(side, 420))};
  }

