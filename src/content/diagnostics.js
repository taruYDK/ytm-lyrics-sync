function diagnosticSnapshot() {
  let version = 'unknown';
  try {
    // The name shown (3.8.4-dev for a development build), else the number.
    version = chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version || version;
  } catch (_) {}
  const videoId = String(getAuthoritativeVideoId() || STATE.displayedVideoId || '');
  const player = getFreshPlayerSnapshot();
  return {
    version,
    health: lyricsHealthState(),
    videoId: videoId || 'none',
    provider: STATE.source || 'none',
    sync: STATE.syncLevel || 'none',
    candidates: STATE.lyricCandidates.length,
    offsetPoints: videoId ? getTrackTimingPoints(videoId).length : 0,
    playerSource: String((player && player.timeSource) || (getVideoElement() ? 'media' : 'none')),
    pinned: Boolean(getPinnedLyricsEntry(videoId)),
    local: Boolean(getLocalLyricsEntry(videoId))
  };
}

// The diagnostics, short by default: the song, the lyrics, the next song's look-ahead and the
// timings. The long lines about YouTube Music's page layout (written to find layout problems) only
// with "詳しい情報をコピー".
function diagnosticText(snapshot = diagnosticSnapshot(), detailed = false) {
  const basic = [
    `Extension: ${snapshot.version}`,
    `State: ${snapshot.health.label}`,
    `Video ID: ${snapshot.videoId}`,
    `Provider: ${snapshot.provider}`,
    `Sync: ${snapshot.sync}`,
    `Candidates: ${snapshot.candidates}`,
    `Offset points: ${snapshot.offsetPoints}`,
    `Player source: ${snapshot.playerSource}`,
    `Pinned lyrics: ${snapshot.pinned ? 'yes' : 'no'}`,
    `Local lyrics: ${snapshot.local ? 'yes' : 'no'}`
  ];
  if (!detailed) {
    return [
      ...basic,
      `Next lyrics: ${typeof prefetchDiagnostics === 'function' ? prefetchDiagnostics() : 'n/a'}`,
      `Perf: ${typeof perfProbeDiagnostics === 'function' ? perfProbeDiagnostics() : 'n/a'}`,
      `Heavy hint: ${typeof perfProbeHint === 'function' ? perfProbeHint() : '-'}`
    ].join('\n');
  }
  return [
    ...basic,
    `Glass lens: ${typeof glassLensDiagnostics === 'function' ? glassLensDiagnostics() : 'n/a'}`,
    `Guide layout: ${guideLayoutDiagnostics()}`,
    `Player page layout: ${playerPageLayoutDiagnostics()}`,
    `Mac toolbar: ${macToolbarDiagnostics()}`,
    `Next lyrics: ${typeof prefetchDiagnostics === 'function' ? prefetchDiagnostics() : 'n/a'}`,
    `Player size: ${playerSizeDiagnostics()}`,
    `Video place: ${videoPlaceDiagnostics()}`,
    `Mac pages: ${macPagesDiagnostics()}`,
    `Volume: ${(() => {
      try {
        return globalThis.ytmlsVolumeMemory?.debugLine() || 'n/a';
      } catch (error) {
        return `error ${String(error?.message || error).slice(0, 80)}`;
      }
    })()}`,
    `Video quality: ${STATE.videoQuality ? `playing=${STATE.videoQuality.playing || '-'} best=${STATE.videoQuality.best || '-'} setting=${STATE.videoQuality.on ? 'on' : 'off'} asked=${STATE.videoQuality.asked ?? '-'}${STATE.videoQuality.still ? ' paused' : ''}` : '-'}`,
    `Song level: ${(() => {
      const l = STATE.levelInfo;
      if (!l) return 'n/a';
      const db = Number.isFinite(l.db) ? `${l.db > 0 ? '+' : ''}${l.db.toFixed(1)}dB` : 'unknown';
      const gain = Number(l.gain) || 1;
      return `${l.on === false ? 'off' : 'on'} loudness=${db} gain=${gain.toFixed(2)} (${gain > 0 ? (20 * Math.log10(gain) >= 0 ? '+' : '') + (20 * Math.log10(gain)).toFixed(1) : '?'}dB) audio=${l.state}`;
    })()}`,
    `Toolbar progress: ${(() => {
      try {
        return typeof globalThis.ytmlsToolbarProgressDebug === 'function'
          ? globalThis.ytmlsToolbarProgressDebug()
          : 'n/a';
      } catch (error) {
        return `error ${String(error?.message || error).slice(0, 80)}`;
      }
    })()}`,
    `Toast: ${toastDiagnostics()}`,
    `Song menu: ${
      globalThis.ytmlsSongMenuDebug ||
      (() => {
        try {
          return globalThis.ytmlsNoteSongMenu?.() || 'none in the page';
        } catch (error) {
          return `error ${String(error?.message || error).slice(0, 80)}`;
        }
      })()
    }`,
    `Perf: ${typeof perfProbeDiagnostics === 'function' ? perfProbeDiagnostics() : 'n/a'}`,
    `Heavy hint: ${typeof perfProbeHint === 'function' ? perfProbeHint() : '-'}`
  ].join('\n');
}

// How YouTube Music sized the cover on the Now Playing page (reported: the cover's size changed
// from song to song). The player element and its frame, their own style attributes, YouTube
// Music's attributes, and the size variables set on the page.
function playerSizeDiagnostics() {
  const page = document.querySelector('ytmusic-app-layout > ytmusic-player-page') || ytmPart('ytmusic-player-page');
  if (!page) return 'none';
  const box = el => {
    if (!el) return '-';
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)} css:${cs.width}/${cs.height} max:${cs.maxWidth}/${cs.maxHeight} pad:${cs.padding} tf:${cs.transform === 'none' ? '-' : cs.transform.slice(0, 40)}`;
  };
  const attrs = el =>
    el
      ? [...el.attributes]
          .filter(a => !/^(class|style|id|role|tabindex|aria-)/.test(a.name))
          .map(a => `${a.name}=${String(a.value).slice(0, 24)}`)
          .join(',')
      : '-';
  const vars = el => {
    const out = [];
    for (const name of el?.style || []) {
      if (/player|width|height|size|video/i.test(name)) {
        out.push(`${name}:${el.style.getPropertyValue(name).trim().slice(0, 30)}`);
      }
    }
    return out.join(',') || '-';
  };
  const main = page.querySelector('#main-panel');
  const player = page.querySelector('#main-panel > ytmusic-player, ytmusic-player');
  const art = player?.querySelector('#song-image');
  const img = art?.querySelector('img');
  // The lyrics column on the right and what it shows (the video is kept clear of it).
  const side = page.querySelector('#side-panel');
  const at = el => {
    if (!el) return '-';
    const r = el.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`;
  };
  // The form of the page asked for and in use, the boxes around the two columns, and what is in the
  // lyrics' one (reported: all three tabs empty, the column had gone below the window).
  const {ytmlsPlayerLook: wanted = '-', ytmlsColumn: column} = document.documentElement.dataset;
  const part = el => {
    const cs = getComputedStyle(el);
    return `${el.localName}${el.id ? '#' + el.id : ''}(${at(el)} ${cs.display} ${cs.position} ${cs.overflowY})`;
  };
  const boxes = [];
  for (let el = side; el && boxes.length < 5; el = el === page ? null : el.parentElement) boxes.push(part(el));
  const around = boxes.join(' < ') || '-';
  const inSide = side ? [...side.children].slice(0, 6).map(part).join(' ; ') : '-';
  return `window=${innerWidth}x${innerHeight} page=[${box(page)} attrs:${attrs(page)} vars:${vars(page)}] main=[${box(main)}] player=[${box(player)} attrs:${attrs(player)} style:${String(player?.getAttribute('style') || '-').slice(0, 120)}] art=[${box(art)} style:${String(art?.getAttribute('style') || '-').slice(0, 80)}] img=[${img ? `${Math.round(img.getBoundingClientRect().width)} natural:${img.naturalWidth}x${img.naturalHeight} shown:${(String(img.currentSrc || img.src || '').match(/=(?:w|s)(\d+)/) || [])[1] || '?'}px sharp:${img.dataset.ytmlsSharp ? 'yes' : 'no'}` : '-'}] side=[${box(side)}] sideTabs=[${at(side?.querySelector('tp-yt-paper-tabs'))}] sideLyrics=[${at(side?.querySelector('#ytmls-panel'))}] form=${wanted}/${column || 'off'} around=[${around}] inSide=[${inSide}]`;
}

// Where the video is, and each element between it and the player (reported: half its height too low).
function videoPlaceDiagnostics() {
  const player = document.querySelector('ytmusic-player-page #main-panel > ytmusic-player');
  const video = player?.querySelector('video');
  if (!video) return 'none';
  const parts = [];
  for (let el = video; el; el = el === player ? null : el.parentElement) {
    const cs = getComputedStyle(el);
    const moved = [cs.transform, cs.translate].filter(value => value && value !== 'none').join('/') || '-';
    parts.push(
      `${elementName(el)}(${rectText(el.getBoundingClientRect())} ${cs.position} top:${cs.top} margin:${cs.marginTop} pad:${cs.paddingTop} moved:${moved})`
    );
  }
  return `mode=${player.hasAttribute('video-mode') ? 'video' : 'song'} natural=${video.videoWidth}x${video.videoHeight} fit=${getComputedStyle(video).objectFit}/${getComputedStyle(video).objectPosition} ${parts.join(' < ')}`;
}

// YouTube Music's notification popups (the Mac-style screen restyles them): their element names,
// which YouTube changes now and then. They stay in the page, hidden, after they close.
function toastDiagnostics() {
  try {
    const name = el =>
      `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${[...el.classList]
        .slice(0, 3)
        .map(c => '.' + c)
        .join('')}`;
    const tree = (el, depth) =>
      name(el) +
      (depth && el.children.length
        ? `{${[...el.children]
            .slice(0, 6)
            .map(child => tree(child, depth - 1))
            .join(',')}}`
        : '');
    const toasts = [
      ...document.querySelectorAll(
        'tp-yt-paper-toast, ytmusic-notification-action-renderer, yt-notification-action-renderer, [role=alert]'
      )
    ].slice(0, 3);
    if (!toasts.length) return 'none';
    return toasts
      .map(el => {
        const style = getComputedStyle(el);
        return `${tree(el, 3)} parent=${el.parentElement ? name(el.parentElement) : '-'} shown=${style.display !== 'none' && style.visibility !== 'hidden'} bg=${style.backgroundColor}`;
      })
      .join(' ; ')
      .slice(0, 1500);
  } catch (error) {
    return `error ${String(error?.message || error).slice(0, 80)}`;
  }
}
// ---- What paints around the Now Playing artwork ----
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const styleHasBackground = cs =>
  cs.backgroundColor !== TRANSPARENT || cs.backgroundImage !== 'none' || (cs.backdropFilter || 'none') !== 'none';
function paintingPseudos(el) {
  return ['::before', '::after'].filter(name => {
    const cs = getComputedStyle(el, name);
    return cs && !['none', 'normal'].includes(cs.content) && cs.display !== 'none' && styleHasBackground(cs);
  });
}
const elementTag = el => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`;
function elementName(el) {
  const classes = typeof el.className === 'string' && el.className ? el.className.trim().split(/\s+/) : [];
  return elementTag(el) + (classes.length ? `.${classes.slice(0, 2).join('.')}` : '');
}
const rectSize = r => `${Math.round(r.width)}x${Math.round(r.height)}`;
const rectText = r => `${rectSize(r)}@${Math.round(r.left)},${Math.round(r.top)}`;

function artBoxDiagnostics() {
  const box = document.querySelector('ytmusic-player-page ytmusic-player #song-image');
  if (!box) return 'none';
  const img = box.querySelector('img');
  const art = img?.getBoundingClientRect();
  const around = [];
  const end = box.closest('ytmusic-player')?.parentElement;
  for (let el = box; el && el !== end; el = el.parentElement) around.push(el);
  around.push(...box.querySelectorAll('*'));
  const painted = [
    ...around
      .filter(el => {
        const cs = getComputedStyle(el);
        return el !== img && (styleHasBackground(cs) || cs.boxShadow !== 'none');
      })
      .map(el => {
        const color = getComputedStyle(el).backgroundColor;
        return `${elementTag(el)} ${rectSize(el.getBoundingClientRect())} bg:${color}`;
      }),
    ...around.flatMap(el => paintingPseudos(el).map(name => `${elementTag(el)}${name}`))
  ].slice(0, 5);
  // The point just left of the artwork, halfway down.
  const x = art ? Math.max(1, art.left - 14) : 0;
  const y = art ? art.top + art.height / 2 : 0;
  const side = art ? document.elementsFromPoint(x, y).slice(0, 8).map(sideElementText) : [];
  const covering = art
    ? [...document.querySelectorAll('body *')]
        .filter(el => el !== img && coversPoint(el, x, y))
        .slice(0, 8)
        .map(coveringElementText)
    : [];
  const list = (parts, separator) => parts.join(separator) || 'none';
  return `[img ${art ? rectText(art) : '-'} painted: ${list(painted, ' ; ')} left-of-art: ${list(side, ' > ')} covering: ${list(covering, ' ; ')}]`;
}

function sideElementText(el) {
  const cs = getComputedStyle(el);
  const bits = [
    cs.backgroundColor !== TRANSPARENT ? `bg:${cs.backgroundColor}` : '',
    cs.backgroundImage !== 'none' ? 'bgimg' : '',
    cs.backdropFilter && cs.backdropFilter !== 'none' ? 'backdrop' : '',
    cs.boxShadow !== 'none' ? 'shadow' : '',
    cs.filter !== 'none' ? `filter:${cs.filter.slice(0, 24)}` : '',
    cs.opacity !== '1' ? `op:${cs.opacity}` : ''
  ].filter(Boolean);
  return `${elementName(el)}(${rectText(el.getBoundingClientRect())})${bits.length ? `{${bits.join(',')}}` : ''}`;
}

function coversPoint(el, x, y) {
  const r = el.getBoundingClientRect();
  if (!(r.left <= x && r.right >= x && r.top <= y && r.bottom >= y) || r.width > innerWidth * 0.8) return false;
  const cs = getComputedStyle(el);
  if (cs.visibility === 'hidden' || cs.display === 'none') return false;
  return (
    styleHasBackground(cs) ||
    cs.boxShadow !== 'none' ||
    ['VIDEO', 'CANVAS', 'IMG'].includes(el.tagName) ||
    paintingPseudos(el).length > 0
  );
}

function coveringElementText(el) {
  const cs = getComputedStyle(el);
  const backdrop = (cs.backdropFilter || 'none') !== 'none' ? ' backdrop' : '';
  const shadow = cs.boxShadow !== 'none' ? ' shadow' : '';
  const rect = rectText(el.getBoundingClientRect());
  return `${elementName(el)}(${rect} pe:${cs.pointerEvents} op:${cs.opacity} bg:${cs.backgroundColor}${backdrop}${shadow})`;
}

// Mac-style screen: how many of YouTube Music's parts that the Apple-style rules target are on the
// page (counts and tag names only), to see which ones the real page uses.
function macPagesDiagnostics() {
  try {
    const count = selector => document.querySelectorAll(selector).length;
    const queue = document.querySelector('ytmusic-player-queue-item');
    const menu = document.querySelector('ytmusic-menu-popup-renderer');
    return [
      `queueItems=${count('ytmusic-player-queue-item')}`,
      queue
        ? `queueItem=[${['song-title', 'byline', 'duration'].map(c => `${c}:${queue.querySelector('.' + c) ? 'y' : 'n'}`).join(',')} selected:${count('ytmusic-player-queue-item[selected]')} state:${queue.getAttribute('play-button-state') || '-'}]`
        : 'queueItem=none',
      `shelfHeaders=${count('ytmusic-carousel-shelf-basic-header-renderer')}`,
      `twoRow=${count('ytmusic-two-row-item-renderer')}`,
      `listRows=${count('ytmusic-responsive-list-item-renderer')}`,
      `chips=${count('ytmusic-chip-cloud-chip-renderer')}`,
      `playButtons=${count('ytmusic-item-thumbnail-overlay-renderer ytmusic-play-button-renderer')}`,
      `headers=${['ytmusic-responsive-header-renderer', 'ytmusic-detail-header-renderer', 'ytmusic-immersive-header-renderer', 'ytmusic-visual-header-renderer'].map(n => `${n.replace(/^ytmusic-|-header-renderer$/g, '')}:${count(n)}`).join(',')}`,
      `pageButtons=[filled:${count(':is(ytmusic-browse-response, ytmusic-search-page) .yt-spec-button-shape-next--filled')} tonal:${count(':is(ytmusic-browse-response, ytmusic-search-page) .yt-spec-button-shape-next--tonal')} outline:${count(':is(ytmusic-browse-response, ytmusic-search-page) .yt-spec-button-shape-next--outline')}]`,
      `cardShelf=${count('ytmusic-card-shelf-renderer')}`,
      `autoplay=${(() => {
        const t = [
          ...document.querySelectorAll(
            'ytmusic-player-page tp-yt-paper-toggle-button, ytmusic-player-page [role="switch"]'
          )
        ];
        return t.length
          ? `${t.length}:${t.map(x => (x.hasAttribute('checked') || x.getAttribute('aria-pressed') === 'true' ? 'on' : 'off')).join('/')}`
          : 'none';
      })()}`,
      `albumPills=${document.querySelectorAll('.ytmls-am-album-actions').length}`,
      // What paints behind the Now Playing artwork (a pale box was reported around it).
      `artBox=${artBoxDiagnostics()}`,
      `page=${(() => {
        const pg = document.querySelector('ytmusic-app-layout > ytmusic-player-page');
        if (!pg) return 'none';
        const cs = getComputedStyle(pg);
        const r = pg.getBoundingClientRect();
        return `[${cs.position} left:${cs.left} ml:${cs.marginLeft} pl:${cs.paddingLeft} x:${Math.round(r.left)} w:${Math.round(r.width)} shift:${pg.style.getPropertyValue('--ytmls-am-page-shift') || '-'}]`;
      })()}`,
      `dropdown=${(() => {
        const open = [...document.querySelectorAll('tp-yt-iron-dropdown')].find(
          d => d.offsetParent !== null || getComputedStyle(d).display !== 'none'
        );
        const inner = open?.querySelector('.dropdown-content > *, #contentWrapper > * > *');
        return inner
          ? `${inner.localName}>${[...new Set([...inner.querySelectorAll('*')].map(el => el.localName).filter(n => /^(ytmusic|tp-yt)-/.test(n)))].slice(0, 6).join('/')}`
          : 'closed';
      })()}`,
      `menu=${
        menu
          ? `${menu.parentElement?.localName || '-'} items:${[...new Set([...menu.querySelectorAll('[class], *')].map(el => el.localName).filter(n => /^ytmusic-.*item/.test(n)))].join('/')} rows:${[
              ...menu.querySelectorAll(
                'ytmusic-menu-navigation-item-renderer, ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer, ytmusic-menu-service-item-download-renderer'
              )
            ]
              .filter(el => el.offsetParent !== null)
              .map(el => {
                const inner = el.querySelector('tp-yt-paper-item, a');
                return `${Math.round(el.getBoundingClientRect().height)}${inner ? '/' + inner.localName + ':' + Math.round(inner.getBoundingClientRect().height) : ''}`;
              })
              .join(
                ','
              )} box:${Math.round(menu.getBoundingClientRect().width)}x${Math.round(menu.getBoundingClientRect().height)} scroll:${menu.scrollHeight}/${menu.scrollWidth} edges:${(() => {
              const out = [];
              for (let el = menu; el && el !== document.body; el = el.parentElement) {
                const cs = getComputedStyle(el);
                const bits = [
                  cs.borderTopWidth !== '0px' && cs.borderTopStyle !== 'none'
                    ? 'border:' + cs.borderTopWidth + ' ' + cs.borderTopColor
                    : '',
                  cs.boxShadow !== 'none' ? 'shadow:' + cs.boxShadow.slice(0, 60) : '',
                  cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px' ? 'outline' : '',
                  cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? 'bg:' + cs.backgroundColor : ''
                ].filter(Boolean);
                if (bits.length) out.push(el.localName + (el.id ? '#' + el.id : '') + '{' + bits.join(',') + '}');
              }
              return out.join(' < ') || 'none';
            })()}`
          : 'closed'
      }`
    ].join(' ');
  } catch (_) {
    return 'error';
  }
}

// Mac-style screen (apple-shell.js): for each playback button, whether YouTube Music's own button
// was found, and what is actually under our button (something on top would take the clicks).
function macToolbarDiagnostics() {
  try {
    if (!document.getElementById('ytmls-am')) return 'off';
    const bar = ytmBar();
    const describe = el =>
      el
        ? `${el.localName}${el.id ? '#' + el.id : ''}${el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : ''}`
        : 'none';
    return (
      [
        ['play', '#play-pause-button, .ytmusicPlayerControlsPlayPauseButton'],
        ['prev', '.previous-button, .ytmusicPlayerControlsPreviousButton'],
        ['next', '.next-button, .ytmusicPlayerControlsNextButton'],
        ['shuffle', '.shuffle, .ytmusicPlayerControlsShuffleButton'],
        ['repeat', '.repeat, .ytmusicPlayerControlsRepeatButton']
      ]
        .map(([name, selector]) => {
          const ours = document.querySelector(`#ytmls-am .ytmls-am-${name}`);
          const native = bar?.querySelector(selector);
          let hit = 'hidden';
          const rect = ours?.getBoundingClientRect();
          if (rect?.width) {
            const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            hit = top && (top === ours || ours.contains(top)) ? 'ok' : describe(top);
          }
          return `${name}: native=${native ? describe(native) : 'missing'} hit=${hit}`;
        })
        .join('; ') +
      '; shuffle: ' +
      (() => {
        // How YouTube Music's shuffle button shows on / off (attribute names and values; no titles of songs).
        const el = bar?.querySelector('.shuffle, .ytmusicPlayerControlsShuffleButton');
        if (!el) return 'missing';
        const attrs = el2 =>
          el2
            ? [...el2.attributes]
                .filter(a => a.name !== 'style')
                .map(a => `${a.name}=${String(a.value).slice(0, 40)}`)
                .join(' ')
            : '-';
        return `[${attrs(el)}] inner[${attrs(el.querySelector('button'))}]`;
      })() +
      '; gap: ' +
      (() => {
        // What sits in the space between the sidebar and the toolbar (a strip was reported there).
        const side = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ytmls-am-side')) || 0;
        return [-10, -4, 2, 8]
          .map(dx => `${dx}=${describe(document.elementFromPoint(Math.max(0, side + dx), 30))}`)
          .join(',');
      })()
    );
  } catch (_) {
    return 'error';
  }
}

// How the Now Playing page is built (to find the comments): tab labels, the page's columns, and
// anything whose tag or id says "comment". Element names, ids, classes and sizes only.
function playerPageLayoutDiagnostics() {
  try {
    const page = ytmPart('ytmusic-player-page');
    if (!page) return 'no player page';
    const box = el => {
      const r = el.getBoundingClientRect();
      return `${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)}`;
    };
    const describe = el =>
      `${el.localName}${el.id ? '#' + el.id : ''}${el.classList.length ? '.' + [...el.classList].slice(0, 3).join('.') : ''}(${box(el)})`;
    // The boxes around a part, up to the page (at most four).
    const chainOf = el => {
      const chain = [];
      for (let p = el.parentElement; p && p !== page && chain.length < 4; p = p.parentElement) chain.push(describe(p));
      return chain.join(' < ');
    };
    const tabs = [...page.querySelectorAll('tp-yt-paper-tab')].map(
      tab =>
        `${tab.textContent.replace(/\s+/g, ' ').trim().slice(0, 12)}${tab.classList.contains('ytmls-tab-hidden') ? '[hidden]' : ''}`
    );
    const columns = [...(page.querySelector('#content, .content') || page).children].map(describe);
    const comments = [];
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT);
    for (let el = walker.nextNode(); el && comments.length < 6; el = walker.nextNode()) {
      if (el.closest('#ytmls-panel')) continue;
      if (/comment/i.test(el.localName) || /comment/i.test(el.id || '')) {
        comments.push(`${describe(el)} < ${chainOf(el)}`);
      }
    }
    const av = page.querySelector('ytmusic-av-toggle');
    const avText = av
      ? `mode=${av.getAttribute('playback-mode') || '-'} disabled=${av.hasAttribute('toggle-disabled')} buttons=${[...av.querySelectorAll('.song-button, .video-button')].map(b => `${describe(b)}[pressed=${b.getAttribute('aria-pressed') || '-'} disabled=${b.disabled || b.hasAttribute('disabled')} aria-disabled=${b.getAttribute('aria-disabled') || '-'}] in ${describe(b.parentElement)}`).join(' , ')} inside=${chainOf(av)}`
      : 'none';
    // The glass bead on the tabs: which tab is chosen, which one the bead is over, and how many tab bars exist.
    const bars = [...page.querySelectorAll('tp-yt-paper-tabs')];
    const thumb = page.querySelector('.ytmls-tabs-segment .ytmls-seg-thumb');
    const tabEls = [...page.querySelectorAll('tp-yt-paper-tab')];
    const chosen = tabEls
      .map((tab, i) =>
        (tab.getAttribute('aria-selected') === 'true' ? 'a' : '') + (tab.classList.contains('iron-selected') ? 'i' : '')
          ? i
          : -1
      )
      .filter(i => i >= 0);
    let beadAt = '-';
    if (thumb && !thumb.hidden) {
      const t = thumb.getBoundingClientRect();
      const mid = t.left + t.width / 2;
      let best = Infinity;
      tabEls.forEach((tab, i) => {
        const r = tab.getBoundingClientRect();
        const d = Math.abs(r.left + r.width / 2 - mid);
        if (d < best) {
          best = d;
          beadAt = i;
        }
      });
    }
    const bead = `bars=${bars.length}(${bars.map(b => (typeof b.checkVisibility === 'function' ? (b.checkVisibility() ? 'v' : 'h') : '?') + (b.classList.contains('ytmls-tabs-glass') ? 'g' : '')).join(',')}) chosen=${chosen.join('+') || 'none'} beadAt=${beadAt} thumb=${thumb ? (thumb.hidden ? 'hidden' : 'shown') : 'none'} thumbs=${page.querySelectorAll('.ytmls-seg-thumb').length} groups=${page.querySelectorAll('.ytmls-tabs-segment').length} under=${tabEls.findIndex(t => t.classList.contains('ytmls-seg-under'))} lens=${document.querySelector('.ytmls-tabs-segment')?.dataset.lens || '-'}`;
    return `tabs=[${tabs.join(' | ')}] bead=[${bead}] columns=[${columns.join(', ')}] comments=[${comments.join(' ; ') || 'none'}] av=[${avText}]`;
  } catch (_) {
    return 'error';
  }
}

// How YouTube Music builds its side menu, to style it without guessing: element names, ids, slots,
// classes and sizes only (never titles such as playlist names).
function guideLayoutDiagnostics() {
  try {
    const describe = el => {
      if (!el?.localName) return '?';
      const cls =
        typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.') : '';
      const attrs = ['slot', 'active', 'mini', 'collapsed', 'opened', 'persistent', 'hidden']
        .filter(a => el.hasAttribute?.(a))
        .map(a => `[${a}]`)
        .join('');
      return `${el.localName}${el.id ? '#' + el.id : ''}${cls ? '.' + cls : ''}${el.getAttribute?.('slot') ? `{slot=${el.getAttribute('slot')}}` : ''}${attrs}`;
    };
    const chain = el => {
      const parts = [];
      for (let n = el; n && n.localName !== 'ytmusic-app-layout' && parts.length < 9; n = n.parentElement) {
        const r = n.getBoundingClientRect?.();
        parts.push(`${describe(n)}(${r ? Math.round(r.width) + 'x' + Math.round(r.height) : ''})`);
      }
      return parts.reverse().join(' > ');
    };
    const inner = (el, depth = 0) => {
      if (!el || depth > 2) return '';
      const kids = [...el.children]
        .slice(0, 4)
        .map(c => describe(c) + (c.children.length && depth < 2 ? '{' + inner(c, depth + 1) + '}' : ''));
      return kids.join(',');
    };
    const layout = document.querySelector('ytmusic-app-layout');
    const layoutAttrs = layout
      ? [...layout.attributes]
          .map(a => a.name)
          .filter(n => /guide|drawer|mini/.test(n))
          .join(',')
      : 'none';
    const entries = [
      ...document.querySelectorAll('ytmusic-guide-entry-renderer, ytmusic-mini-guide-entry-renderer')
    ].filter(e => e.getBoundingClientRect().width > 0);
    const first = entries[0];
    return [
      `layout[${layoutAttrs}]`,
      `renderers=${[...document.querySelectorAll('ytmusic-guide-renderer, ytmusic-mini-guide-renderer')].map(r => describe(r) + (r.getBoundingClientRect().width ? '' : '(hidden)')).join('|') || 'none'}`,
      `visibleEntries=${entries.length}`,
      first ? `entry: ${chain(first)}` : 'entry: none',
      first ? `entryInside: ${inner(first)}` : '',
      ...['guide-renderer', 'mini-guide-renderer'].map(id => {
        const r = document.getElementById(id);
        if (!r) return `${id}: none`;
        const box = r.getBoundingClientRect();
        return `${id}(${Math.round(box.width)}x${Math.round(box.height)}): ${inner(r)}`;
      }),
      `sections: ${[...document.querySelectorAll('#guide-renderer ytmusic-guide-section-renderer')].map(sec => `[${[...sec.children].map(describe).join(',')}]`).join(' ') || 'none'}`
    ]
      .filter(Boolean)
      .join(' ; ');
  } catch (e) {
    return 'error ' + (e?.message || e);
  }
}

// What is said above the copy buttons: a name at the left, its value at the right. The song's id is for
// the developer and only in the copied text.
function diagnosticsSummaryRows({health, sync, provider, candidates}) {
  const timed = health.key === 'synced' && sync !== 'none' ? `・${syncLevelShortLabel(sync)}ごと` : '';
  return [
    ['状態', health.label + timed],
    ['歌詞', provider === 'none' ? 'なし' : provider],
    ['候補', `${candidates}件`]
  ];
}
function updateDiagnosticsSummary() {
  if (!diagnosticsSummaryEl) return;
  const snapshot = diagnosticSnapshot();
  const rows = diagnosticsSummaryRows(snapshot);
  if (!diagnosticsSummaryEl.firstChild) {
    for (const [name] of rows) {
      diagnosticsSummaryEl.append(
        panelPart('div', {}, panelPart('dt', {textContent: name}), panelPart('dd', {textContent: ''}))
      );
    }
  }
  const values = diagnosticsSummaryEl.querySelectorAll('dd');
  rows.forEach(([, value], i) => {
    if (values[i].textContent !== value) values[i].textContent = value;
  });
  if (diagnosticsSummaryEl.dataset.state !== snapshot.health.key) {
    diagnosticsSummaryEl.dataset.state = snapshot.health.key;
  }
}

async function copyDiagnostics(detailed = false) {
  const text = diagnosticText(diagnosticSnapshot(), detailed);
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch (_) {}
  if (!copied) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      copied = document.execCommand('copy');
    } catch (_) {}
    textarea.remove();
  }
  const button = detailed ? diagnosticsDetailButtonEl : diagnosticsCopyButtonEl;
  if (!button) return;
  const original = detailed ? '詳しい情報をコピー' : '診断情報をコピー';
  button.textContent = copied ? 'コピーしました' : 'コピーできませんでした';
  window.setTimeout(() => {
    button.textContent = original;
  }, 1800);
}
