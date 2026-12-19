  // ---------- The cover, sharper ----------
  // YouTube Music gives the Now Playing page a 544px cover and shows it larger (634px and more on a
  // big window), so it looked soft. The same cover at 1200px is loaded, and only once it has loaded
  // is it offered through srcset: src (YouTube Music's own, watched by the crossfade and others) is
  // left as it is, and the shown size stays the same (the density descriptor keeps 544px as its
  // size). A new song takes the old srcset off at once (before it is drawn), and the next large
  // cover comes in when it has loaded. Off with the extension: put back as it was.
  const SHARP_COVER_PX = 1200;
  // The same picture at px wide, for YouTube Music's sized cover addresses (=w544-h544…, =s544…);
  // "" for others (video thumbnails and the like).
  function largeCoverUrl(url, px = SHARP_COVER_PX) {
    const text = String(url || "");
    if (!/^https:\/\/(?:lh\d+|yt\d+)\.googleusercontent\.com\//.test(text) && !/^https:\/\/yt\d+\.ggpht\.com\//.test(text)) return "";
    const sized = text.match(/=w(\d+)-h(\d+)((?:-[^/?#=]*)?)$/);
    if (sized) return Number(sized[1]) >= px ? "" : text.replace(/=w\d+-h\d+((?:-[^/?#=]*)?)$/, `=w${px}-h${px}$1`);
    const square = text.match(/=s(\d+)((?:-[^/?#=]*)?)$/);
    if (square) return Number(square[1]) >= px ? "" : text.replace(/=s\d+((?:-[^/?#=]*)?)$/, `=s${px}$1`);
    return "";
  }
  function coverPixelWidth(url) {
    const match = String(url || "").match(/=(?:w|s)(\d+)/);
    return match ? Number(match[1]) : 0;
  }
  let sharpCoverImg = null, sharpCoverObserver = null;
  function unsharpenCover(img) {
    if (!img) return;
    if (img.dataset.ytmlsSharp) img.removeAttribute("srcset");
    delete img.dataset.ytmlsSharp;
    delete img.dataset.ytmlsSharpFor;
  }
  function sharpenCover(img) {
    if (!img) return;
    const src = img.getAttribute("src") || "";
    if (img.dataset.ytmlsSharpFor === src) return;
    // Another song: the last large cover goes first, so it never shows over the new one.
    unsharpenCover(img);
    img.dataset.ytmlsSharpFor = src;
    // YouTube Music's own srcset, if it ever has one, is left alone.
    if (img.hasAttribute("srcset")) return;
    const large = largeCoverUrl(src), base = coverPixelWidth(src);
    if (!large || !base) return;
    const probe = new Image();
    probe.onload = () => {
      if (img.getAttribute("src") !== src || img.dataset.ytmlsSharpFor !== src || !STATE.enabled || img.hasAttribute("srcset")) return;
      // Six decimals: with four, 1200 / 2.2059 made its size 543.99 (read as 543), one short of 544.
      img.setAttribute("srcset", `${large} ${(SHARP_COVER_PX / base).toFixed(6)}x`);
      img.dataset.ytmlsSharp = "true";
    };
    probe.src = large;
  }
  function ensureSharpCover() {
    const img = document.querySelector?.("ytmusic-player #song-image img") || null;
    if (img !== sharpCoverImg) {
      sharpCoverObserver?.disconnect();
      unsharpenCover(sharpCoverImg);
      sharpCoverImg = img;
      if (img && typeof MutationObserver === "function") {
        sharpCoverObserver ||= new MutationObserver(() => { if (STATE.enabled) sharpenCover(sharpCoverImg); else unsharpenCover(sharpCoverImg); });
        sharpCoverObserver.observe(img, { attributes: true, attributeFilter: ["src"] });
      }
    }
    if (!img) return;
    if (STATE.enabled) sharpenCover(img);
    else unsharpenCover(img);
  }
