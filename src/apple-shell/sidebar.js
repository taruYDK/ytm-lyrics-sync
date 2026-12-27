// ---------- where YouTube Music's chrome sits ----------
function visibleRect(el) {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.right > 0 ? rect : null;
}
// Where YouTube Music's bar and side menu are changes only when the window or the side menu
// changes: measured again then (resize, the menu's attributes, a layout follow), otherwise reused
// for a few seconds. Measuring every 700ms made the browser lay the (large) page out each time.
let measured = null;
let measuredAt = 0;
let measureObserver = null;
function invalidateMeasure() {
  measured = null;
}
addEventListener('resize', invalidateMeasure);
function measure() {
  const now = performance.now();
  if (measured && now - measuredAt < 5000) return {...measured};
  if (!measureObserver && typeof MutationObserver === 'function' && q('tp-yt-app-drawer#guide')) {
    measureObserver = new MutationObserver(invalidateMeasure);
    for (const el of [q('tp-yt-app-drawer#guide'), layoutEl(), q('ytmusic-app')].filter(Boolean)) {
      measureObserver.observe(el, {
        attributes: true,
        attributeFilter: [
          'opened',
          'persistent',
          'guide-collapsed',
          'mini-guide-visible',
          'player-page-open',
          'player-fullscreened',
          'is-bauhaus-sidenav-enabled'
        ]
      });
    }
  }
  const result = measureNow();
  if (result) {
    measured = result;
    measuredAt = now;
  }
  return result && {...result};
}
function measureNow() {
  const navRect = visibleRect(q('ytmusic-nav-bar'));
  // Not the player bar: some visitors have no <ytmusic-player-bar> (see playerBar), and this screen did
  // not come up at all.
  if (!navRect || navRect.height < 32 || !layoutEl()) return null;
  let side = 0;
  const drawer = q('tp-yt-app-drawer#guide');
  if (drawer?.hasAttribute('opened') && drawer.hasAttribute('persistent')) {
    const rect = visibleRect(drawer.querySelector('#contentContainer') || drawer);
    if (rect && rect.left <= 1) side = Math.max(side, rect.right);
  }
  for (const selector of [
    '#mini-guide',
    'div#mini-col',
    'ytmusic-guide-renderer#mini-guide-renderer',
    'ytmusic-mini-guide-renderer'
  ]) {
    const rect = visibleRect(q(selector));
    if (rect && rect.left <= 1) side = Math.max(side, rect.right);
  }
  return {top: Math.round(navRect.bottom), side: Math.round(Math.min(side, 420))};
}

// ---------- side menu ----------
function guideSections() {
  const renderer =
    q('ytmusic-guide-renderer#guide-renderer') ||
    q('ytmusic-guide-renderer#mini-guide-renderer') ||
    q('ytmusic-guide-renderer') ||
    q('ytmusic-mini-guide-renderer');
  if (!renderer) return [];
  let sections = [...renderer.querySelectorAll('ytmusic-guide-section-renderer')];
  if (!sections.length) sections = [renderer];
  return sections
    .map((section, sectionIndex) =>
      [...section.querySelectorAll('ytmusic-guide-entry-renderer, ytmusic-mini-guide-entry-renderer')]
        .map(entry => {
          const titleEl = entry.querySelector('.title-column .title, .title-group, .title');
          const title = (titleEl || entry).textContent.replace(/\s+/g, ' ').trim();
          return {entry, title, active: entry.hasAttribute('active'), icon: iconFor(title, sectionIndex)};
        })
        .filter(item => item.title)
    )
    .filter(items => items.length);
}

function renderGuide() {
  if (!ui.nav) return;
  const sections = guideSections();
  const signature = JSON.stringify(sections.map(items => items.map(item => [item.title, item.active])));
  if (signature === guideSignature) return;
  guideSignature = signature;
  // The highlight slides from the page that was selected to the new one (selection-glide.js).
  const was = ui.nav.querySelector('.ytmls-am-item.is-active')?.getBoundingClientRect();
  ui.nav.replaceChildren();
  sections.forEach((items, index) => {
    const group = document.createElement('div');
    group.className = 'ytmls-am-group';
    if (index > 0) {
      const heading = document.createElement('div');
      heading.className = 'ytmls-am-heading';
      heading.textContent = 'プレイリスト';
      group.append(heading);
    }
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ytmls-am-item';
      button.setAttribute('aria-label', item.title);
      if (item.active) {
        button.classList.add('is-active');
        button.setAttribute('aria-current', 'page');
      }
      button.innerHTML = `<span class="ytmls-am-item-icon" data-icon="${item.icon}">${ICONS[item.icon]}</span>`;
      const label = document.createElement('span');
      label.className = 'ytmls-am-item-label';
      label.textContent = item.title;
      button.append(label);
      button.addEventListener('click', () => {
        closeDrawer();
        // Going to a page from the sidebar also leaves the Now Playing page, so the page shows.
        closePlayerPage();
        press(item.entry.querySelector('tp-yt-paper-item') || item.entry);
      });
      group.append(button);
    }
    ui.nav.append(group);
  });
  const now = ui.nav.querySelector('.ytmls-am-item.is-active');
  if (was && now) globalThis.ytmlsGlide?.(ui.nav, was, now);
}

// Through the bridge first (player-bridge.js 'search'): YouTube Music moves to its results page
// itself. Then its own search field (the text and Enter). Opening the results address is the last
// way only: it reloads the page, which stops the music and, while playing, makes the page ask
// "サイトから移動しますか？".
let searchId = 0;
function runSearch(query) {
  const text = String(query || '').trim();
  if (!text) return;
  const id = ++searchId;
  closeDrawer();
  const onResults = () =>
    location.pathname.startsWith('/search') && new URLSearchParams(location.search).get('q') === text;
  // Already somewhere else (an artist or a song of the results opened quickly): searching again would
  // take the person back from there.
  const from = location.href;
  const over = () => id !== searchId || location.href !== from || onResults();
  const byField = () => {
    if (over()) return;
    const input = q('ytmusic-search-box input#input') || q('ytmusic-search-box input');
    if (!input) {
      location.assign(`/search?q=${encodeURIComponent(text)}`);
      return;
    }
    input.value = text;
    input.dispatchEvent(new Event('input', {bubbles: true, composed: true}));
    input.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, composed: true})
    );
    setTimeout(() => {
      if (!over()) location.assign(`/search?q=${encodeURIComponent(text)}`);
    }, 1500);
  };
  if (!bridge) {
    byField();
    return;
  }
  let answered = false;
  const stop = bridge.listen(message => {
    if (message?.type !== 'search-result' || message.payload?.id !== id) return;
    answered = true;
    stop();
    if (!message.payload.ok) {
      byField();
      return;
    }
    setTimeout(byField, 1500);
  });
  bridge.send({type: 'search', payload: {id, query: text}});
  setTimeout(() => {
    if (!answered) {
      stop();
      byField();
    }
  }, 400);
}

function guideButton() {
  return q('ytmusic-nav-bar #guide-button') || q('ytmusic-nav-bar yt-icon-button.guide-button') || q('#guide-button');
}
function closeDrawer() {
  root.classList.remove('ytmls-am-drawer-open');
  ui.searchBox?.classList.remove('is-open');
}
