  // ---------- lyrics panel / mini player (content.js: side-lyrics.js) ----------
  // While the Now Playing page is open it already shows the lyrics, so the button picks its tab;
  // otherwise it opens the lyrics panel on the right, like the Mac.
  function toggleLyricsView() {
    const side = globalThis.ytmlsSideLyrics;
    if (layoutEl()?.hasAttribute('player-page-open') || !side) { side?.toggle(false); openPlayerPage('lyrics'); return; }
    if (side.toggle()) toggleQueuePanel(false);
    syncViewButtons();
  }

