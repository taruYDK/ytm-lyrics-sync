// Labels centred by their ink, not by the font's line box.
// A button centres its line box, but where the letters sit inside that box depends on the font: with
// the Japanese fonts of Windows (Meiryo, Yu Gothic) and with a Latin font in front of a Japanese one,
// the letters came out a pixel or two high. Here each label's own letters are measured, in the font
// the browser really uses (canvas measureText), and the label is moved by the difference with
// position: relative (it changes nothing else: the button keeps its size and its background).
// Two things keep it sharp and even at any zoom (Windows at 125% or 150%): the letters end on a whole
// pixel of the screen, and labels of one kind (Japanese, or Latin and digits) share one measure, so
// buttons side by side have their letters on one line.
// Runs on YouTube Music (the lyrics panes, menu and pills) and on the settings and backup pages.
(() => {
  'use strict';
  if (globalThis.__ytmlsInkCenter) return;
  globalThis.__ytmlsInkCenter = true;

  // Buttons and pills whose text is centred in them. Their own text is wrapped in a span to move it.
  const BUTTONS = [
    '#ytmls-tools-pane :is(.ytmls-edit-actions, .ytmls-manual-actions, .ytmls-reading-actions, .ytmls-local-file-row) > button',
    '#ytmls-tools > .ytmls-tool-button',
    '#ytmls-helpful > button',
    '#ytmls-empty-actions > button',
    '#ytmls-more :is(.ytmls-menu-group > .ytmls-tool-button, .ytmls-diagnostic-details > summary, .ytmls-diagnostics-button)',
    '#ytmls-track-offset-popover :is(.ytmls-stepper > button, .ytmls-track-offset-reset-point, .ytmls-track-offset-add, .ytmls-track-offset-reset-all)',
    '#ytmls-fullscreen :is(.ytmls-full-group > button, .ytmls-full-return, .ytmls-full-av > button, .ytmls-full-lyrics-switch)',
    '#ytmls-reload-notice .ytmls-reload-go',
    // Settings and backup pages.
    '.update-check-button',
    '.segmented > button',
    'button.button',
    '.link-button',
    'button.more'
  ].join(', ');
  // Text elements that are moved themselves.
  const LABELS = [
    '#ytmls-more :is(.ytmls-menu-name, .ytmls-menu-value, .ytmls-resync-label)',
    '#ytmls-update-notice .ytmls-update-text',
    '.ytmls-am-pill > span',
    'ytmusic-player-page #side-panel tp-yt-paper-tab .tab-content'
  ].join(', ');
  const WRAP = 'ytmls-ink';

  const context = document.createElement('canvas').getContext('2d');
  const inks = new Map();
  // How far the letters' ink reaches above and below the baseline (px), from the canvas in the font
  // the browser uses (fallback fonts included). Measured at 100px and scaled: whole pixels at 13px
  // were too coarse. Of one letter for the label's kind, not of its own letters: 閉じる and 保存 side by
  // side were moved differently and stood a pixel apart.
  const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;
  function inkFor(style, label) {
    const text = JAPANESE.test(label) ? '国' : 'H';
    const size = parseFloat(style.fontSize) || 0;
    const font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
    const key = font + '\n' + text;
    let ink = inks.get(key);
    if (!ink) {
      try {
        context.font = font;
        const m = context.measureText(text);
        ink = {up: m.actualBoundingBoxAscent / 100, down: m.actualBoundingBoxDescent / 100};
      } catch (_) {
        ink = {up: 0, down: 0};
      }
      if (inks.size > 400) inks.clear();
      inks.set(key, ink);
    }
    return {up: ink.up * size, down: ink.down * size};
  }
  // Where the baseline really is on the page: a font in front of a Japanese one can put it somewhere
  // the font's own numbers do not say. An empty inline-block's bottom edge sits on the baseline.
  // One probe per label, all put in at once, all read, all taken out: one layout for all of them
  // (one at a time, each made the browser work out the lyrics area's styles again, some 35 times
  // when the "…" menu opened, and the menu came late).
  function makeProbe() {
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';
    return probe;
  }
  // What a label's move depends on: its text, its font and the size of it and its box. The same
  // again (a menu opened a second time) is not measured again.
  // (Started again when a font arrives: the same font name then draws other letters.)
  let measured = new WeakMap();
  // The fullscreen view is built anew each time it opens: the same button as before, by its name and its key.
  const alike = new Map();
  // First pass (reads only): the labels to measure, with what is needed for the move.
  function prepare(el, box) {
    const text = el.textContent.trim();
    if (!text || el.childElementCount || !box) return null;
    const rects = el.getClientRects();
    if (!rects.length || !rects[0].height) return null;
    // Over two lines (a narrow window): not moved, and an earlier move is taken back.
    if (rects.length > 1) return {top: 0};
    const style = getComputedStyle(el);
    if (parseFloat(style.fontSize) < 1) return null;
    const ink = inkFor(style, text);
    if (!ink.up && !ink.down) return null;
    const boxRect = box.getBoundingClientRect();
    const key = `${devicePixelRatio}|${text}|${style.font}|${Math.round(rects[0].width)}x${Math.round(rects[0].height)}|${Math.round(boxRect.width)}x${Math.round(boxRect.height)}`;
    const known = measured.get(el);
    if (known && known.key === key) return {top: known.top};
    const kind = `${box.id}|${box.className}|${key}`;
    if (!el.style.top && alike.has(kind)) {
      measured.set(el, {key, top: alike.get(kind)});
      return {top: alike.get(kind)};
    }
    // A menu still growing as it opens is measured smaller than it will be.
    const scale = (box.offsetHeight && boxRect.height / box.offsetHeight) || 1;
    return {ink, boxRect, scale, key, kind, now: parseFloat(el.style.top) || 0};
  }
  // Moves for the labels: the middle of the ink meets the middle of the box, with the baseline a whole
  // number of the screen's pixels below the box's top (the browser draws letters on whole pixels, so
  // it would round by itself, now up, now down). Nothing for a label that is not shown or holds others.
  function measureAll(pairs) {
    const jobs = pairs.map(([label, box]) => prepare(label, box));
    const probes = jobs.map((job, i) => (job && job.ink ? pairs[i][0].appendChild(makeProbe()) : null));
    const baselines = probes.map(probe => (probe ? probe.getBoundingClientRect().bottom : 0));
    for (const probe of probes) probe?.remove();
    return jobs.map((job, i) => {
      if (!job) return null;
      if (!job.ink) return job.top;
      const height = job.boxRect.height / job.scale;
      const baseline = (baselines[i] - job.boxRect.top) / job.scale - job.now;
      const wanted = height / 2 + (job.ink.up - job.ink.down) / 2;
      let top = Math.round((Math.round(wanted * devicePixelRatio) / devicePixelRatio - baseline) * 100) / 100;
      // Only a nudge: anything larger means the measure went wrong.
      if (Math.abs(top) > 4) top = 0;
      measured.set(pairs[i][0], {key: job.key, top});
      if (alike.size > 400) alike.clear();
      alike.set(job.kind, top);
      return top;
    });
  }
  function apply(el, top) {
    const value = top ? `${top}px` : '';
    if (el.style.top === value) return;
    if (value) {
      el.style.position = 'relative';
      el.style.top = value;
    } else {
      el.style.removeProperty('top');
      el.style.removeProperty('position');
    }
  }
  function wrap(button) {
    let label = [...button.children].find(child => child.classList.contains(WRAP));
    const loose = [...button.childNodes].filter(node => node.nodeType === 3 && node.data.trim());
    if (loose.length) {
      // Text set again (textContent) replaced the span: wrap the new text.
      if (!label) {
        label = document.createElement('span');
        label.className = WRAP;
      }
      loose[0].before(label);
      for (const node of loose) label.append(node);
    }
    return label || null;
  }
  function run(root = document) {
    if (!root.querySelectorAll) return;
    const pairs = [];
    // Hidden text (the A A A size buttons show their letter with CSS) is left alone. Asked for all of
    // them before the first is wrapped (no style calculation between each).
    const buttons = [...root.querySelectorAll(BUTTONS)].filter(
      button => !(parseFloat(getComputedStyle(button).fontSize) < 1)
    );
    for (const button of buttons) {
      const label = wrap(button);
      if (label) pairs.push([label, button]);
    }
    for (const label of root.querySelectorAll(LABELS)) {
      pairs.push([label, label.closest('button, a, summary, tp-yt-paper-tab, #ytmls-update-notice') || label]);
    }
    // All measures first, then all moves (no layout between each).
    const tops = measureAll(pairs);
    pairs.forEach(([label], i) => {
      if (tops[i] !== null) apply(label, tops[i]);
    });
    // Its own changes (the wrapping spans, the baseline probes) do not call it again.
    observer.takeRecords();
  }

  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      findRoots();
      run();
    });
  };
  // Only where these buttons live: on YouTube Music the lyrics panel, the timing pane, fullscreen and
  // the Mac-style toolbar (not the whole page, which YouTube Music changes all the time); on the
  // extension's own pages, the page. Only added or removed elements count, not class or style changes.
  // Added elements or text, and a menu, pane or section being opened or shown (measured only once shown).
  // Only changes that touch one of the buttons above: the lyrics, the status line and the rest of the
  // panel change all the time and are skipped.
  const ANY = `${BUTTONS}, ${LABELS}`;
  const touches = node => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return Boolean(el && (el.closest(ANY) || (node.nodeType === 1 && el.querySelector(ANY))));
  };
  const observer = new MutationObserver(records => {
    for (const record of records) {
      // A button shown by losing its own hidden attribute counts too (not only the ones inside).
      if (
        record.type === 'attributes'
          ? record.target.matches?.(ANY) || record.target.querySelector?.(ANY)
          : touches(record.target) || [...record.addedNodes].some(touches)
      ) {
        schedule();
        return;
      }
    }
  });
  const watched = new WeakSet();
  function watch(root) {
    if (!root || watched.has(root)) return;
    watched.add(root);
    observer.observe(root, {childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden']});
  }
  const onYouTubeMusic = location.hostname === 'music.youtube.com';
  const ROOTS =
    '#ytmls-panel, #ytmls-track-offset-popover, #ytmls-fullscreen, #ytmls-am, #ytmls-update-notice, #ytmls-reload-notice, .ytmls-am-album-actions, ytmusic-player-page #side-panel tp-yt-paper-tabs';
  function findRoots() {
    if (!onYouTubeMusic) {
      watch(document.body);
      return;
    }
    for (const root of document.querySelectorAll(ROOTS)) watch(root);
  }
  function start() {
    findRoots();
    run();
    // The panel, fullscreen and the timing pane are added later, and the lyrics panel goes inside
    // YouTube Music's own lyrics tab (not into the body): any added element that is one of them is
    // watched from then on (only a cheap check per added element, the page changes all the time).
    if (onYouTubeMusic) {
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType === 1 && node.matches(ROOTS) && !watched.has(node)) {
              schedule();
              return;
            }
          }
        }
      }).observe(document.body, {childList: true, subtree: true});
    }
    // Fonts arriving later (a web font, a slow system font) change the measure.
    document.fonts?.ready?.then(() => {
      inks.clear();
      measured = new WeakMap();
      alike.clear();
      run();
    });
    document.fonts?.addEventListener?.('loadingdone', () => {
      inks.clear();
      measured = new WeakMap();
      alike.clear();
      schedule();
    });
    // Another zoom, or a window moved to another screen: other pixels to end on.
    let ratio = devicePixelRatio;
    window.addEventListener('resize', () => {
      if (ratio === devicePixelRatio) return;
      ratio = devicePixelRatio;
      schedule();
    });
    // The update notice can go into YouTube Music's own top bar, which is not watched.
    for (const ms of [3000, 10000]) setTimeout(schedule, ms);
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, {once: true});
})();
