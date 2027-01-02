// 歌詞シンクロ - light styles
// MAIN world. One rule of YouTube Music's own styles, for the width of a dialog, reads
//   :has(> [role='dialog'] …) [dialog]:not(…)
// and so asks every element around a dialog, up to <html>, what it has inside. From the first dialog
// made (also a hidden one: most pages make one), the browser then styled the whole page anew whenever
// anything was added or removed anywhere: 0.1 s each time, seconds while a page scrolled. The same rule
// is kept for the one place where YouTube Music puts its dialogs. Done as the stylesheet arrives: once an
// element is marked, it stays so until the page is reloaded.
(() => {
  'use strict';
  const PLACE = 'ytmusic-popup-container';
  function lighten(sheet) {
    try {
      for (const rule of sheet.cssRules) {
        const selector = rule.selectorText;
        if (selector?.startsWith(':has(') && selector.includes('[dialog]')) rule.selectorText = PLACE + selector;
      }
    } catch (_) {
      // A stylesheet of another site cannot be read: left as it is.
    }
  }
  for (const sheet of document.styleSheets) lighten(sheet);
  // (On the document: the load of a stylesheet does not reach the window.)
  document.addEventListener(
    'load',
    event => {
      if (event.target?.tagName === 'LINK' && event.target.sheet) lighten(event.target.sheet);
    },
    true
  );
})();
