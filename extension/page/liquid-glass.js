// Liquid Glass: SVG lens filters that bend the backdrop near the edges of glass surfaces,
// like the rounded rim of a thick piece of glass. The CSS uses them only once
// html.ytmls-lg-lens is set, so a page without them keeps the plain blur.
(() => {
  'use strict';
  if (window.__ytmlsLiquidGlass) return;
  window.__ytmlsLiquidGlass = true;
  try {
    if (!CSS.supports('backdrop-filter', 'url(#ytmls-lg-lens) blur(1px)')) return;
  } catch (_) {
    return;
  }

  // Displacement map: red bends horizontally and green vertically. A full-range gradient
  // gives every edge its inward direction (corners included); a blurred mid-grey rounded
  // rectangle on top leaves the middle untouched, so the bend grows smoothly toward the rim.
  // hold < 1 lets part of the ramp through in the middle too: the whole lens magnifies a little.
  // hold 0 leaves the plain ramp: an even magnification over the whole lens (nothing smears).
  // yAmp < 1 weakens the vertical bend: Chrome measures the displacement against the lens's width
  // on both axes, so a wide, short lens needs about height / width here to magnify evenly.
  function lensMap(inset, radius, softness, hold = 1, yAmp = 1) {
    const hex = v => Math.round(v).toString(16).padStart(2, '0');
    const yTop = `#00${hex(127.5 + 127.5 * yAmp)}00`;
    const yBottom = `#00${hex(127.5 - 127.5 * yAmp)}00`;
    const size = 100 - inset * 2;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">` +
      `<defs><linearGradient id="x"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient>` +
      `<linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="${yTop}"/><stop offset="1" stop-color="${yBottom}"/></linearGradient>` +
      `<filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${softness}"/></filter></defs>` +
      `<rect width="100" height="100" fill="#000"/>` +
      `<rect width="100" height="100" fill="url(#x)"/>` +
      `<rect width="100" height="100" fill="url(#y)" style="mix-blend-mode:screen"/>` +
      (hold > 0
        ? `<rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${radius}" fill="#808000" fill-opacity="${hold}" filter="url(#b)"/>`
        : '') +
      `</svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  const NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, children = []) {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) if (value !== undefined) node.setAttribute(key, String(value));
    node.append(...children);
    return node;
  }
  const displace = scale =>
    el('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale,
      xChannelSelector: 'R',
      yChannelSelector: 'G'
    });

  function lensFilter(id, map, scale) {
    const base = {
      id,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      primitiveUnits: 'objectBoundingBox',
      'color-interpolation-filters': 'sRGB'
    };
    const image = el('feImage', {
      href: map,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      preserveAspectRatio: 'none',
      result: 'map'
    });
    return el('filter', base, [image, displace(scale)]);
  }

  function install() {
    if (document.getElementById('ytmls-lg-filters')) return;
    const svg = el('svg', {id: 'ytmls-lg-filters', 'aria-hidden': 'true', width: 0, height: 0}, [
      // Menus and panes: a narrow rim, so text in the middle stays straight.
      lensFilter('ytmls-lg-lens', lensMap(9, 14, 4), 0.07),
      // The drag drop (glass-segment.js): clear glass whose rim bends what is under it. The
      // middle stays flat, so labels under it stay readable.
      lensFilter('ytmls-lg-lens-drop', lensMap(12, 30, 7, 1, 0.45), 0.07)
    ]);
    svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none';
    document.documentElement.append(svg);
    document.documentElement.classList.add('ytmls-lg-lens');
  }
  install();
  // YouTube Music rebuilds parts of the page and may rewrite <html>'s classes: put the filters and
  // the class back if they are removed.
  new MutationObserver(() => {
    if (!document.getElementById('ytmls-lg-filters')) {
      install();
    } else if (!document.documentElement.classList.contains('ytmls-lg-lens')) {
      document.documentElement.classList.add('ytmls-lg-lens');
    }
  }).observe(document.documentElement, {childList: true, attributes: true, attributeFilter: ['class']});
})();
