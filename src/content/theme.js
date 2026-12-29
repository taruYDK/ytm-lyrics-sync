let lastThemeCheck = 0;
const observedThemeRoots = new WeakSet();
let themeRefreshPending = false;
function scheduleLyricsThemeRefresh() {
  if (themeRefreshPending) return;
  themeRefreshPending = true;
  requestAnimationFrame(() => {
    themeRefreshPending = false;
    updateLyricsTheme(true);
  });
}
// The extension changes classes and CSS variables on these elements itself (often, while things
// move); those changes are not a theme change, and reading the colours again for each of them
// made the browser work out the page's styles on every frame.
const ownThemeTokens = value =>
  String(value || '')
    .split(/\s+/)
    .filter(name => name && !/^ytmls|^music-glass/.test(name))
    .sort()
    .join(' ');
const ownStyle = value =>
  String(value || '')
    .replace(/--(?:ytmls|mg|look)-[\w-]*\s*:[^;]*;?/g, '')
    .trim();
const lyricsThemeObserver = new MutationObserver(records => {
  const real =
    !Array.isArray(records) ||
    records.some(record => {
      const now = record.target.getAttribute(record.attributeName);
      if (record.attributeName === 'class') return ownThemeTokens(record.oldValue) !== ownThemeTokens(now);
      if (record.attributeName === 'style') return ownStyle(record.oldValue) !== ownStyle(now);
      return true;
    });
  if (real) scheduleLyricsThemeRefresh();
});
const lyricsThemeMedia = matchMedia('(prefers-color-scheme: light)');
lyricsThemeMedia.addEventListener('change', scheduleLyricsThemeRefresh);
function updateLyricsTheme(force = false) {
  const roots = [
    ytmPart('ytmusic-player-page'),
    document.querySelector('ytmusic-app'),
    document.body,
    document.documentElement
  ];
  for (const root of roots) {
    if (!root || observedThemeRoots.has(root)) continue;
    observedThemeRoots.add(root);
    lyricsThemeObserver.observe(root, {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['class', 'style', 'dark', 'theme', 'data-theme', 'is-dark-theme', 'color-scheme']
    });
    force = true;
  }
  const now = performance.now();
  if (!force && now - lastThemeCheck < 5000) return;
  lastThemeCheck = now;
  // Read the site's rendered surface, not the extension's own colors.
  // No dependency on undocumented theme class names.
  let light;
  for (const el of roots) {
    if (!el) continue;
    const color = getComputedStyle(el).backgroundColor;
    const parts = color.match(/[\d.]+/g)?.map(Number);
    if (!parts || parts.length < 3 || (parts.length > 3 && parts[3] < 0.95)) continue;
    const channels = parts.slice(0, 3).map(v => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    light = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2] > 0.45;
    break;
  }
  if (light === undefined) {
    const root = document.documentElement;
    light = root.hasAttribute('dark')
      ? false
      : root.getAttribute('data-theme') === 'light'
        ? true
        : matchMedia('(prefers-color-scheme: light)').matches;
  }
  const value = light ? 'light' : 'dark';
  if (document.documentElement.dataset.ytmlsTheme !== value) document.documentElement.dataset.ytmlsTheme = value;
}
