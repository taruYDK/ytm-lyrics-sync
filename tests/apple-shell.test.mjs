import test from 'node:test';
import assert, {withoutLayout} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource} from './sources.mjs';

const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');

test('Mac Music-style screen loads on YouTube Music, before the glass styles', () => {
  const manifest = JSON.parse(read('manifest.json'));
  const entry = manifest.content_scripts.find(item => item.css?.includes('styles/apple-shell.css'));
  assert.ok(entry, 'apple-shell.css is loaded');
  assert.equal(entry.css.at(-1), 'styles/liquid-glass.css');
  assert.ok(entry.js.includes('page/apple-shell.js'));
});

test('YouTube Music chrome keeps its space and is hidden only while the screen is on', () => {
  const css = read('styles/apple-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const hide = css.match(/([^{}]+)\{\s*visibility:\s*hidden !important;\s*\}/);
  assert.ok(hide, 'hidden with visibility (layout unchanged), not display:none');
  for (const part of ['ytmusic-nav-bar', 'tp-yt-app-drawer#guide', ':is(ytmusic-player-bar, ytmusic-miniplayer)']) {
    assert.ok(hide[1].includes(`html.ytmls-am ${part}`), part);
  }
  assert.doesNotMatch(
    css.replace(/[^{}]*ytmls-(?:tab|comments)-hidden[^{}]*\{[^}]*\}/g, ''),
    /ytmusic-[a-z-]+[^{}]*\{[^}]*display:\s*none/
  );
  assert.match(css, /#ytmls-am \{ display: none; \}/);
});

function runShell({nav = null, bar = null, stored = {}, layout = null} = {}) {
  const classes = new Set();
  const props = {};
  const root = {
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: c => classes.has(c)
    },
    style: {
      setProperty: (k, v) => {
        props[k] = v;
      }
    }
  };
  const document = {
    readyState: 'complete',
    documentElement: root,
    hidden: false,
    fullscreenElement: null,
    querySelector: selector =>
      ({'ytmusic-nav-bar': nav, 'ytmusic-player-bar': bar, 'ytmusic-app-layout': layout})[selector] || null,
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: () => {
      throw new Error('built');
    }
  };
  const chrome = {
    storage: {
      sync: {get: (d, cb) => cb({enabled: true})},
      local: {get: (d, cb) => cb({...d, ...stored})},
      onChanged: {addListener() {}}
    }
  };
  let built = false;
  try {
    vm.runInNewContext(read('page/apple-shell.js'), {
      document,
      chrome,
      performance: {now: () => 0},
      navigator: {platform: 'Win32'},
      location: {pathname: '/'},
      setInterval() {},
      setTimeout() {},
      clearTimeout() {},
      requestAnimationFrame: fn => fn(),
      addEventListener() {},
      window: {addEventListener() {}}
    });
  } catch (error) {
    if (error.message === 'built') built = true;
    else throw error;
  }
  return {classes, props, built};
}

test("without YouTube Music's top bar or player bar the page is left alone", () => {
  const result = runShell();
  assert.equal(result.classes.has('ytmls-am'), false);
  assert.equal(result.built, false);
  const rect = {width: 1000, height: 64, right: 1000, left: 0, bottom: 64};
  const onlyNav = runShell({nav: {getBoundingClientRect: () => rect}});
  assert.equal(onlyNav.classes.has('ytmls-am'), false);
});

test('switched off in settings: nothing is built', () => {
  const rect = {width: 1000, height: 64, right: 1000, left: 0, bottom: 64};
  const result = runShell({nav: {getBoundingClientRect: () => rect}, bar: {}, stored: {appleShellEnabled: false}});
  assert.equal(result.built, false);
  assert.equal(result.classes.has('ytmls-am'), false);
});

test('settings page has the switch, saved as appleShellEnabled', () => {
  const html = read('popup/popup.html');
  assert.match(html, /id="appleShellToggle"/);
  assert.match(html, /<script src="apple-shell-popup\.js"><\/script>/);
  const writes = [];
  const toggle = {
    checked: false,
    disabled: false,
    addEventListener(name, fn) {
      this[name] = fn;
    }
  };
  const chrome = {
    runtime: {},
    storage: {
      local: {
        get: (d, cb) => cb(d),
        set: (v, cb) => {
          writes.push(v);
          cb();
        }
      },
      onChanged: {addListener() {}}
    }
  };
  vm.runInNewContext(read('popup/apple-shell-popup.js'), {
    chrome,
    document: {getElementById: id => (id === 'appleShellToggle' ? toggle : null)}
  });
  assert.equal(toggle.checked, true, 'on by default');
  toggle.checked = false;
  toggle.change();
  assert.equal(JSON.stringify(writes), JSON.stringify([{appleShellEnabled: false}]));
});

test("with YouTube Music's top bar and player bar present, the screen is built", () => {
  const rect = {width: 1000, height: 64, right: 1000, left: 0, bottom: 64};
  const nav = {getBoundingClientRect: () => rect};
  assert.equal(runShell({nav, bar: {}, layout: {querySelector: () => null, hasAttribute: () => false}}).built, true);
  assert.equal(
    runShell({nav, bar: null, layout: {querySelector: () => null, hasAttribute: () => false}}).built,
    true,
    'also with no <ytmusic-player-bar>'
  );
});

test("YouTube Music's newly built player bar (<ytmusic-miniplayer>): found, read and pressed like the old one", () => {
  const state = fs.readFileSync(new URL('../src/apple-shell/state.js', import.meta.url), 'utf8');
  const part = (from, to) => state.slice(state.indexOf(from), state.indexOf(to));
  const load = tag => {
    const buttons = {};
    const bar = {
      getAttribute: () => null,
      // Each part answers to one name only: the new bar's, or the old one's.
      querySelector: list => list.split(', ').reduce((el, name) => el || buttons[name] || null, null)
    };
    const c = vm.createContext({q: s => (s === tag ? bar : null)});
    vm.runInContext(part('const playerBar =', 'const layoutEl'), c);
    vm.runInContext(part('function barButton', '// Press one of'), c);
    vm.runInContext(part('function nativeLabel', '// How the shuffle button looks'), c);
    return {c, buttons};
  };
  // The new bar: a <div> of its own name around the button, which holds the label and the state.
  const wrapped = (label, pressed) => {
    const button = {getAttribute: n => ({title: label, 'aria-label': label, 'aria-pressed': pressed})[n] ?? null};
    return {getAttribute: () => null, querySelector: s => (s === 'button' ? button : null)};
  };
  const {c, buttons} = load('ytmusic-miniplayer');
  buttons['.ytmusicPlayerControlsRepeatButton'] = wrapped('Repeat off', 'false');
  assert.equal(c.repeatMode(), 'off');
  buttons['.ytmusicPlayerControlsRepeatButton'] = wrapped('Repeat one', 'true');
  assert.equal(c.repeatMode(), 'one');
  buttons['.ytmusicPlayerControlsRepeatButton'] = wrapped('Repeat all', 'true');
  assert.equal(c.repeatMode(), 'all');
  buttons['.ytmusicPlayerControlsShuffleButton'] = wrapped('Shuffle', 'true');
  assert.equal(c.shuffleState().on, true);
  for (const [name, el] of [
    ['play', 'PlayPause'],
    ['prev', 'Previous'],
    ['next', 'Next']
  ]) {
    buttons[`.ytmusicPlayerControls${el}Button`] = wrapped(el);
    assert.equal(c.barButton(name), buttons[`.ytmusicPlayerControls${el}Button`]);
  }
  const old = load('ytmusic-player-bar');
  old.buttons['.next-button'] = {};
  assert.equal(old.c.barButton('next'), old.buttons['.next-button']);
  // The lyrics side reads the same bar: the song's name, and its timing buttons in the menu.
  assert.match(featureSource('timing'), /const useMenu =\s*!playerBar \|\|/);
  assert.match(
    fs.readFileSync(new URL('../src/content/track-info.js', import.meta.url), 'utf8'),
    /'\.title, \.ytmusicTrackInfoTitle'/
  );
});

test("the lyrics timing buttons move into the menu while YouTube Music's player bar is hidden", () => {
  const src = featureSource('timing');
  assert.match(src, /classList\.contains\('ytmls-am'\)/);
});

function classList() {
  const set = new Set();
  return {
    set,
    add: c => set.add(c),
    remove: c => set.delete(c),
    contains: c => set.has(c),
    toggle: (c, on) => (on ? set.add(c) : set.delete(c))
  };
}
function runComments({tabs = [], panels = [], stored = {}} = {}) {
  let listener;
  const page = {
    contains: () => true,
    querySelectorAll: selector => (selector.includes('tp-yt-paper-tab') ? tabs : []),
    isConnected: true
  };
  const document = {
    hidden: false,
    querySelectorAll: selector =>
      selector.includes('tp-yt-paper-tab') ? tabs : panels.filter(el => el.classList.contains('ytmls-comments-hidden')),
    querySelector: selector => (selector === 'ytmusic-player-page' ? page : null),
    createTreeWalker: (root, what, filter) => {
      const list = panels.filter(el => filter.acceptNode(el) === 1);
      let i = 0;
      return {nextNode: () => list[i++] || null};
    },
    addEventListener() {}
  };
  const chrome = {
    storage: {
      local: {get: (d, cb) => cb({...d, ...stored})},
      onChanged: {
        addListener: fn => {
          listener = fn;
        }
      }
    }
  };
  vm.runInNewContext(read('page/comments-toggle.js'), {
    document,
    chrome,
    setInterval() {},
    NodeFilter: {SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3}
  });
  return change => listener(change, 'local');
}
const tab = (text, selected = false) => ({
  textContent: text,
  classList: classList(),
  clicked: 0,
  getAttribute: name => (name === 'aria-selected' ? String(selected) : null),
  hasAttribute: () => false,
  click() {
    this.clicked++;
  }
});

test('comments: the comments tab is hidden by default and the lyrics tab is opened instead', () => {
  const tabs = [tab('次のコンテンツ'), tab('歌詞'), tab(' コメント 1.2万 ', true), tab('関連')];
  const change = runComments({tabs});
  assert.equal(tabs[2].classList.contains('ytmls-tab-hidden'), true);
  assert.equal(tabs.filter(t => t.classList.contains('ytmls-tab-hidden')).length, 1);
  assert.equal(tabs[1].clicked, 1);
  change({hideYtmComments: {newValue: false}});
  assert.equal(tabs[2].classList.contains('ytmls-tab-hidden'), false);
});

test('comments: a comments panel (tag or id says comment) is hidden, outermost only; switch shows it again', () => {
  const make = (localName, id = '', parent = null) => ({
    localName,
    id,
    classList: classList(),
    parentElement: parent ? {closest: () => (parent.classList.contains('ytmls-comments-hidden') ? parent : null)} : null
  });
  const outer = make('ytmusic-comments-section-renderer');
  const inner = make('div', 'comment-list', outer);
  const other = make('div', 'related');
  const change = runComments({panels: [outer, inner, other]});
  assert.equal(outer.classList.contains('ytmls-comments-hidden'), true);
  assert.equal(inner.classList.contains('ytmls-comments-hidden'), false);
  assert.equal(other.classList.contains('ytmls-comments-hidden'), false);
  change({hideYtmComments: {newValue: false}});
  assert.equal(outer.classList.contains('ytmls-comments-hidden'), false);
});

test('comments: the setting is on the settings page and loads on YouTube Music', () => {
  assert.match(read('popup/popup.html'), /id="ytmCommentsToggle"/);
  assert.match(read('popup/apple-shell-popup.js'), /bind\('ytmCommentsToggle', 'hideYtmComments', true\)/);
  assert.ok(
    JSON.parse(read('manifest.json')).content_scripts.some(item => item.js?.includes('page/comments-toggle.js'))
  );
  assert.match(
    fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8'),
    /!el\.classList\.contains\('ytmls-tab-hidden'\)/
  );
});

test('volume goes through the player itself (bridge set-volume / toggle-mute), snapshots carry it', () => {
  const bridge = read('page/player-bridge.js');
  assert.match(bridge, /'set-volume': payload => changeVolume\([\s\S]*?'toggle-mute': \(\) => changeVolume\(/);
  assert.match(bridge, /player\.setVolume\(value\)/);
  assert.match(bridge, /volume: readNumber\(\(\) => player\.getVolume\(\)\),\s*muted: readMuted\(player\),/);
  const shell = read('page/apple-shell.js');
  assert.match(shell, /bridge\.send\(\{type: 'set-volume', payload: \{volume\}\}\)/);
  assert.match(shell, /globalThis\.ytmlsAppleControls = Object\.freeze/);
});

test("the favourite star follows YouTube Music's like state", () => {
  const shell = read('page/apple-shell.js');
  assert.match(shell, /getAttribute\('like-status'\) === 'LIKE'/);
  assert.match(shell, /button\('star', 'お気に入り（高評価）'/);
});

test('fullscreen lyrics use the Mac Now Playing layout (artwork, position, buttons and volume on the left)', () => {
  const order = JSON.parse(fs.readFileSync(new URL('../src/content-order.json', import.meta.url), 'utf8'));
  assert.ok(order.indexOf('fullscreen-now.js') > order.indexOf('practice.js'));
  const practice = featureSource('practice');
  assert.match(practice, /if\(typeof buildFullscreenNowPlaying==='function'\)buildFullscreenNowPlaying\(box\);/);
  assert.match(practice, /cancelAnimationFrame\(box\.nowFrame\|\|0\)/);
  const now = fs.readFileSync(new URL('../src/content/fullscreen-now.js', import.meta.url), 'utf8');
  for (const part of [
    'ytmls-full-now',
    'ytmls-full-progress',
    'ytmls-full-transport',
    "createVolumeControl?.('ytmls-full-volume')",
    'requestPlayerSeek(id'
  ]) {
    assert.ok(now.includes(part), part);
  }
  const css = read('styles/apple-shell.css');
  assert.match(css, /#ytmls-fullscreen\.ytmls-full-mac \{[^}]*display: grid;/);
});

test('no lyrics / Up Next buttons, panels on the right or mini player (the Now Playing page has them)', () => {
  const order = JSON.parse(fs.readFileSync(new URL('../src/content-order.json', import.meta.url), 'utf8'));
  assert.ok(order.includes('side-lyrics.js') && order.indexOf('side-lyrics.js') < order.indexOf('main.js'));
  const src = fs.readFileSync(new URL('../src/content/side-lyrics.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /ytmlsSideLyrics|ytmlsMiniPlayer|documentPictureInPicture/);
  assert.match(src, /globalThis\.ytmlsLyricAt = /);
  const shell = read('page/apple-shell.js');
  assert.doesNotMatch(
    shell,
    /toggleLyricsView|toggleQueueView|button\('lyrics'|button\('queue'|e\.code === 'KeyL'|e\.code === 'KeyU'/,
    'no buttons or shortcuts for them'
  );
  assert.doesNotMatch(shell, /toggleMiniPlayer|showToast|queuePanel|renderQueuePanel|ytmls-side-queue/);
  assert.match(shell, /function openPlayerPage\(\) \{/);
  assert.doesNotMatch(read('styles/apple-shell.css'), /#ytmls-side-queue|\.ytmls-queue-/);
  assert.match(
    read('page/player-bridge.js'),
    /'queue-info': sendQueueInfo/,
    "the queue ids stay for looking up the next song's lyrics"
  );
});
test('Mac-style shortcuts: Ctrl (⌘ on Mac) with arrows and F; arrows stay with text fields', () => {
  const shell = read('page/apple-shell.js');
  for (const key of [
    "e.key === 'ArrowRight'",
    "e.key === 'ArrowLeft'",
    "e.key === 'ArrowUp'",
    "e.key === 'ArrowDown'",
    "e.code === 'KeyF'"
  ]) {
    assert.ok(shell.includes(key), key);
  }
  assert.match(shell, /if \(!shortcut\.text && editableTarget\(event\)\) return;/);
  assert.match(shell, /isMac \? event\.metaKey && !event\.ctrlKey : event\.ctrlKey && !event\.metaKey/);
});

test("toolbar playback buttons: nothing of YouTube Music's hidden chrome can take their clicks; play goes through the player", () => {
  const css = read('styles/apple-shell.css');
  assert.match(css, /html\.ytmls-am ytmusic-nav-bar \*,[\s\S]*?\{\s*visibility: hidden !important;/);
  assert.match(
    css,
    /html\.ytmls-am :is\(ytmusic-player-bar, ytmusic-miniplayer\) \* \{\s*pointer-events: none !important;/
  );
  const shell = read('page/apple-shell.js');
  assert.match(shell, /bridge\.send\(\{type: 'toggle-playback', payload: \{videoId: lastSnapshot\.videoId\}\}\)/);
  assert.match(shell, /new CustomEvent\('tap'/, "falls back to the button's tap event when the click did nothing");
  assert.match(featureSource('lyrics-panel'), /`Mac toolbar: \$\{macToolbarDiagnostics\(\)\}`/);
});

test('shuffle and repeat show what they did: repeat mode on the button and the button colour, moving only as in the fullscreen lyrics', () => {
  const shell = read('page/apple-shell.js');
  assert.match(shell, /function repeatMode\(\)/);
  assert.match(shell, /\{off: 'リピート：オフ', all: 'リピート：すべて', one: 'リピート：1曲'\}/);
  assert.doesNotMatch(shell, /シャッフル：オン/, "no banner for shuffle (the button's colour shows it)");
  assert.match(shell, /function shuffleOn\(\)/);
  const css = read('styles/apple-shell.css');
  assert.match(shell, /mode === 'one' \? ICONS\.repeatOne : ICONS\.repeat/);
  assert.doesNotMatch(css, /\.ytmls-am-repeat\[data-mode="one"\]::after/);
  // The press spring of button-springs.js is their only motion, in the bar and in the fullscreen lyrics.
  assert.doesNotMatch(shell, /flashButton|hopIcon|is-one-new/);
  assert.doesNotMatch(css, /is-flash|is-one-new|ytmls-am-(flash|one-pop)/);
  const springs = read('page/button-springs.js');
  assert.match(springs, /'html\.ytmls-am \.ytmls-am-btn'/);
  assert.match(springs, /\.ytmls-full-transport button/);
});

test("sidebar switch (wide / icons) presses YouTube Music's hidden ≡ button", () => {
  const shell = read('page/apple-shell.js');
  assert.match(shell, /q\('ytmusic-nav-bar #guide-button'\)/);
  assert.match(shell, /sideToggle\.addEventListener\('click', \(\) => \{\s*press\(guideButton\(\)\);/);
  assert.match(read('styles/liquid-glass.css'), /\.ytmls-av-on \{ color: #fff !important; \}/);
});

test("home shelves and song menus get Apple-style looks only in the Mac-style screen, without resizing YouTube Music's parts", () => {
  const css = read('styles/apple-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const part of [
    'ytmusic-carousel-shelf-basic-header-renderer',
    'ytmusic-two-row-item-renderer',
    'ytmusic-chip-cloud-chip-renderer',
    'ytmusic-menu-popup-renderer'
  ]) {
    const rules = css.match(new RegExp(`[^{}]*${part}[^{}]*\\{[^}]*\\}`, 'g')) || [];
    assert.ok(rules.length, part);
    for (const rule of rules) {
      assert.match(
        rule.split('{')[0],
        /html(\.ytmls-lyrics-motion-lightweight)?\.ytmls-am /,
        `${part} only in the Mac-style screen`
      );
      // The ⋮ menu's rows are made compact like the sort menu (asked for); still never shown, hidden or moved.
      if (part === 'ytmusic-menu-popup-renderer') {
        assert.doesNotMatch(rule, /(^|[;{\s])(display|position)\s*:/, `${part} keeps YouTube Music's layout`);
        // The small round picture beside a heading is made smaller with it (asked for); nothing else.
      } else if (!/basic-header-renderer > ytmusic-thumbnail-renderer/.test(rule)) {
        assert.doesNotMatch(
          rule,
          /(^|[;{\s])(width|height|display|position|margin)\s*:/,
          `${part} keeps YouTube Music's sizes`
        );
      }
    }
  }
  assert.match(featureSource('lyrics-panel'), /`Mac pages: \$\{macPagesDiagnostics\(\)\}`/);
});

test('song artwork: the play button shows only under the pointer (or while that song plays)', () => {
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /ytmusic-play-button-renderer:not\(\[play-button-state="playing"\]\)[^{]*\{\s*opacity: 0 !important;/
  );
  assert.match(
    css,
    /:is\(:hover, :focus-within\) ytmusic-item-thumbnail-overlay-renderer ytmusic-play-button-renderer[^{]*\{\s*opacity: 1 !important;/
  );
});

test('leaving the Now Playing page: sidebar items, the now-playing display (again) and Esc close it', () => {
  const shell = read('page/apple-shell.js');
  assert.match(shell, /closePlayerPage\(\);\s*press\(item\.entry/);
  assert.match(shell, /info\.addEventListener\('click', togglePlayerPage\)/);
  assert.match(shell, /if \(event\.key !== 'Escape'\) return;[\s\S]*?closePlayerPage\(\);/);
});

test('曲/動画 switch looks unavailable (darker, no bead) when YouTube Music disables it', () => {
  const src = fs.readFileSync(new URL('../src/content/glass-segment.js', import.meta.url), 'utf8');
  assert.match(src, /function ytmAvDisabled\(toggle, button\)/);
  assert.match(src, /toggle\.classList\.toggle\('ytmls-av-unavailable'/);
  assert.match(
    read('styles/liquid-glass.css'),
    /\.ytmls-av-unavailable \.ytmls-av-segment \{[^}]*cursor: not-allowed;/
  );
});

test('album, playlist, artist and search pages get Apple-style looks only in the Mac-style screen, without resizing', () => {
  const css = read('styles/apple-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const part of [
    'ytmusic-responsive-header-renderer',
    'ytmusic-immersive-header-renderer',
    'ytmusic-card-shelf-renderer',
    'ytSpecButtonShapeNextFilled',
    'ytmusic-playlist-shelf-renderer'
  ]) {
    const rules = css.match(new RegExp(`[^{}]*${part}[^{}]*\\{[^}]*\\}`, 'g')) || [];
    assert.ok(rules.length, part);
    for (const rule of rules) {
      for (const selector of rule.split('{')[0].split(/,(?![^()]*\))/)) {
        assert.match(selector.trim(), /^html\.ytmls-am /, `${part} only in the Mac-style screen`);
      }
      // The cover's place while its picture is still on its way: YouTube Music's own height for it.
      if (/yt-img-shadow:not\(\[loaded\]\)/.test(rule)) {
        assert.match(rule, /width: var\(--yt-img-max-height\);\s*height: var\(--yt-img-max-height\);/);
        continue;
      }
      assert.doesNotMatch(
        rule,
        /(^|[;{\s])(width|height|display|position|margin|padding)\s*:/,
        `${part} keeps YouTube Music's sizes`
      );
    }
  }
  // Album and playlist rows: soft stripes, no dividers.
  assert.match(css, /ytmusic-responsive-list-item-renderer:nth-of-type\(even\)/);
  // Now Playing page: lyrics come up sooner in the Mac-style screen.
  const autoOpen = fs.readFileSync(new URL('../src/content/auto-open.js', import.meta.url), 'utf8');
  assert.match(autoOpen, /classList\.contains\('ytmls-am'\) \? AUTO_LYRICS_MAC_DELAY_MS : AUTO_LYRICS_IDLE_DELAY_MS/);
  // Opening Now Playing: scale and fade only, the background's drift rests meanwhile.
  const shellCss = fs.readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8');
  assert.doesNotMatch(shellCss, /filter: blur\(8px\)/);
  assert.match(
    fs.readFileSync(new URL('../extension/page/apple-shell.js', import.meta.url), 'utf8'),
    /const rest = document\.hidden \|\| \(root\.classList\.contains\('ytmls-am-video-full'\) && !root\.classList\.contains\('ytmls-am-video-side'\) && root\.classList\.contains\('ytmls-am-page-open'\)\) \|\| root\.classList\.contains\('ytmls-am-page-moving'\) \|\| performance\.now\(\) < ambientScrollUntil;/
  );
  const shellJs = fs.readFileSync(new URL('../extension/page/apple-shell.js', import.meta.url), 'utf8');
  assert.match(shellJs, /if \(open !== root\.classList\.contains\('ytmls-am-page-open'\)\) markPageMoving\(\);/);
  assert.match(shellJs, /image\.decode\(\)/);
  // Not while the glass bead on the tabs is held.
  assert.match(
    autoOpen,
    /querySelector\(`\.ytmls-tabs-segment\[data-dragging\], \$\{HELD_SONG\}`\)\) \{\s*STATE\.lastUserInteractionAt = now;\s*return;/
  );
  assert.match(featureSource('lyrics-panel'), /`headers=\$\{/);
});

test("Now Playing page opens out of and closes back into the toolbar, without YouTube Music's drop-down", () => {
  const css = read('styles/apple-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const closed = withoutLayout(css).match(
    /html\.ytmls-am\.ytmls-am\.ytmls-am ytmusic-app-layout:not\(\[is-mweb-modernization-enabled\]\):not\(\[player-fullscreened\]\)>ytmusic-player-page\[slot='player-page'\]\{([^}]*)\}/
  );
  assert.ok(closed, 'closed state');
  assert.match(closed[1], /transform-origin: 50% 0 !important;/, 'shrinks toward the now-playing display at the top');
  assert.match(
    closed[1],
    /opacity: 0 !important;[\s\S]*visibility: hidden !important;[\s\S]*pointer-events: none !important;/
  );
  assert.match(
    css,
    /\[player-page-open\] > ytmusic-player-page\[slot="player-page"\] \{\s*transform: none !important;/
  );
  assert.match(
    css,
    /ytmls-depth-animation-disabled ytmusic-app-layout > ytmusic-player-page\[slot="player-page"\],/,
    'the animation setting still turns it off'
  );
  assert.match(css, /ytmusic-app-layout\[no-animation\] > ytmusic-player-page/);
});

test('moving artwork background, album capsules and playing-row bars are in place', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(js, /function updateAmbient\(\)/);
  assert.match(js, /function paintAmbientShape\(canvas, image/, 'each shape is blurred once per song into a canvas');
  assert.match(
    js,
    /const AMBIENT_FPS = 2, AMBIENT_SCALE = \.25;/,
    'one small canvas, twice a second (each new picture redraws the whole window)'
  );
  assert.match(
    js,
    /if \(!open\) shownBehind = behindKey\(behindPage\(\)\);/,
    'the page shown before Now Playing opened is remembered'
  );
  assert.match(
    js,
    /if \(key === shownBehind\) \{ prewarmedBehind = key; return; \}/,
    'a page already shown is not warmed up again (a long playlist stopped the screen)'
  );
  assert.doesNotMatch(
    css,
    /transition: transform \.6s ease, opacity \.6s ease, filter \.6s ease;/,
    'the cover shadow does not animate its blur'
  );
  assert.match(
    js,
    /addEventListener\('wheel', holdAmbientForScroll, \{capture: true, passive: true\}\);/,
    'the background holds still while something scrolls'
  );
  const shellCss = fs.readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8');
  assert.match(
    shellCss,
    /html\.ytmls-am :is\(\.ytmls-am-capsule, \.ytmls-am-menu, \.ytmls-am-account, \.ytmls-am-lcd, \.ytmls-am-volume, \.ytmls-am-btn\),\nhtml\.ytmls-am \.ytmls-am-toolbar::before,[^}]*backdrop-filter: none !important;/,
    'the toolbar is tinted, not blurred, on every page (no blur inside a blur over a scrolling list)'
  );
  assert.match(
    js,
    /ctx\.drawImage\(sprite, -size \/ 2, -size \/ 2, size, size\);/,
    'the shapes are drawn together into it'
  );
  assert.match(
    css,
    /\.ytmls-am-ambient-canvas \{ position: absolute; inset: 0; width: 100%; height: 100%; display: block; \}/
  );
  assert.doesNotMatch(
    css,
    /ytmls-am-ambient-blobs|\.ytmls-am-ambient::after/,
    'no window-sized layer per shape, no separate veil layer'
  );
  assert.doesNotMatch(
    css.replace(/\/\*[\s\S]*?\*\//g, ''),
    /\.ytmls-am-ambient[^{]*\{[^}]*filter:/,
    'no live blur on the moving background'
  );
  assert.match(
    js,
    /function ambientStill\(\) \{\s*return \(?root\.classList\.contains\('ytmls-extra-motion-disabled'\)/
  );
  assert.match(js, /function ensureAlbumActions\(\)/);
  assert.match(css, /html\.ytmls-am \.ytmls-am-native-hidden \{ display: none !important; \}/);
  assert.match(css, /@keyframes ytmls-am-list-bars/);
});

test('Now Playing page spans the window; the sidebar steps away and its button shows it over the page', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(js, /function fitPlayerPage\(\)/);
  assert.match(
    js,
    /attributeFilter: \['player-page-open', 'player-fullscreened'\]/,
    'fitted before the page is drawn open'
  );
  assert.match(
    css,
    /ytmusic-player-page\[style\*="--ytmls-am-page-shift"\] \{\s*margin-left: calc\(-1 \* var\(--ytmls-am-page-shift, 0px\)\) !important;/
  );
  assert.match(
    css,
    /\.ytmls-am-autohide:not\(\.ytmls-am-side-peek\) \.ytmls-am-sidebar \{\s*transform: translateX/,
    'steps away unless shown over the page'
  );
  assert.doesNotMatch(js, /button\('collapse'/, 'no sidebar button: the left edge shows it');
  assert.match(
    js,
    /document\.addEventListener\('pointermove', sidePeekPointer, \{passive: true\}\)/,
    "the window's left edge shows it, by position"
  );
  assert.doesNotMatch(js, /sidebar\.addEventListener\('pointerleave'/, 'no enter / leave flicker');
  assert.doesNotMatch(
    js,
    /if \(!open && root\.classList\.contains\('ytmls-am-side-peek'\)\) toggleSidePeek\(false\)/,
    'pages without the Now Playing page open do not hide it on every refresh'
  );
  assert.match(
    css,
    /html\.ytmls-am\.ytmls-am-side-peek \.ytmls-am-sidebar \{[^}]*display: flex; width: 226px; \}/,
    'always the wide sidebar when shown over the page'
  );
  assert.match(
    css,
    /html\.ytmls-am-compact:not\(\.ytmls-am-drawer-open\):not\(\.ytmls-am-side-peek\) \.ytmls-am-item-label/
  );
});

test('popovers share the readable glass; library and lyrics get their Apple touches', () => {
  const lg = read('styles/liquid-glass.css');
  const css = read('styles/apple-shell.css');
  assert.match(
    lg,
    /:root:not\(\[data-ytmls-theme="light"\]\) :is\(#ytmls-panel #ytmls-tools-pane, #ytmls-more > \.ytmls-more-menu, #ytmls-track-offset-popover, #ytmls-reload-notice\) \{/
  );
  assert.match(
    css,
    /ytmusic-browse-response\[data-ytmls-library\] ytmusic-chip-cloud-renderer #chips \{/,
    'library chips as one segmented bar'
  );
  assert.doesNotMatch(
    css,
    /ytmusic-browse-response:has\(/,
    'no :has() on the browse page (a long playlist was restyled whole on every change)'
  );
  const shellJs = read('page/apple-shell.js');
  assert.match(
    shellJs,
    /const library = has\('ytmusic-chip-cloud-renderer'\) && !has\('ytmusic-carousel-shelf-renderer'\);/,
    'the page kind is marked by the script'
  );
  assert.doesNotMatch(css, /\*:has\(ytmusic-menu-popup-renderer\)/, 'no "any element holding the menu" selector');
  assert.match(css, /\.ytmls-line\.ytmls-aside-line \{ font-size: \.74em;/);
  const offset = featureSource('timing');
  assert.match(offset, /div\.classList\.add\("ytmls-aside-line"\)/);
});

test('every page: the sidebar stays out of the way and comes over the page from the button or the left edge', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(css, /html\.ytmls-am\.ytmls-am-autohide:not\(\.ytmls-am-side-peek\) \.ytmls-am-sidebar \{/);
  assert.match(css, /html\.ytmls-am\.ytmls-am-autohide \.ytmls-am-toolbar \{ left: 0; \}/);
  assert.match(
    js,
    /if \(!options\.autohide \|\| layout\.side < 160 \|\| now - lastGuideNarrowAt <= 4000\) return;[\s\S]{0,220}if \(layoutEl\(\)\?\.hasAttribute\('player-page-open'\) \|\| root\.classList\.contains\('ytmls-am-page-moving'\)\) return;/,
    "YouTube Music's side menu kept narrow, at most every 4 s"
  );
});

test('no banner when the song changes', () => {
  const js = read('page/apple-shell.js');
  assert.doesNotMatch(js, /lastToastTitle|showToast|'ytmls-am-toast'/);
  assert.doesNotMatch(read('styles/apple-shell.css'), /\.ytmls-am-toast \{/);
});
test('settings: jacket background choice, and sidebar auto-hide can each be switched off', () => {
  const html = read('popup/popup.html');
  const popup = read('popup/apple-shell-popup.js');
  const js = read('page/apple-shell.js');
  assert.match(
    html,
    /<select id="jacketBackground"[^>]*><option value="move">[^<]*<\/option><option value="still">[^<]*<\/option><option value="off">/
  );
  assert.match(popup, /still: \{appleAmbientEnabled: false, musicGlassArtwork: true\}/);
  assert.match(js, /appleAmbientEnabled/);
  assert.match(html, /id="appleSideAutohideToggle"/);
  assert.match(popup, /bind\('appleSideAutohideToggle', 'appleSideAutohide'\)/);
  assert.match(js, /appleSideAutohide: true/);
  assert.match(
    js,
    /if \(!options\.ambient\) \{ document\.querySelectorAll\('\.ytmls-am-ambient'\)\.forEach\(layer => layer\.remove\(\)\); document\.getElementById\?\.\('ytmls-fullscreen'\)\?\.removeAttribute\('data-ambient-ready'\); markBrightBackdrop\(\); return; \}/
  );
  assert.match(js, /root\.classList\.toggle\('ytmls-am-autohide', options\.autohide\)/);
});

test("the moving background replaces Music Glass's drifting haze, so scrolling stays smooth", () => {
  const css = read('styles/apple-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /html\.ytmls-am\.ytmls-am-ambient-on \.music-glass-aurora \{ display: none !important; \}/);
  const js = read('page/apple-shell.js');
  assert.match(js, /root\.classList\.toggle\('ytmls-am-ambient-on', options\.ambient\)/);
  assert.match(js, /root\.classList\.remove\('ytmls-am', 'ytmls-am-ambient-on'/);
});

test('the 300ms tick writes the timing button and health dot only when their values change', () => {
  const src = fs.readFileSync(new URL('../src/content/state.js', import.meta.url), 'utf8');
  const helpers = src.slice(src.indexOf('function setTextIfChanged'));
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(helpers, ctx);
  let writes = 0;
  const el = {
    attrs: {},
    getAttribute(k) {
      return this.attrs[k] ?? null;
    },
    setAttribute(k, v) {
      writes += 1;
      this.attrs[k] = v;
    }
  };
  let text = '';
  Object.defineProperty(el, 'textContent', {
    get: () => text,
    set: v => {
      writes += 1;
      text = v;
    }
  });
  for (let i = 0; i < 3; i++) {
    ctx.setTextIfChanged(el, '歌詞 0.0秒');
    ctx.setAttrIfChanged(el, 'aria-label', 'x');
  }
  assert.equal(writes, 2);
  for (const name of ['health.js', 'timing-offset.js']) {
    const code = fs.readFileSync(new URL(`../src/content/${name}`, import.meta.url), 'utf8');
    const body =
      name === 'health.js'
        ? code.slice(code.indexOf('function updatePlayerBarHealth'), code.indexOf('function scheduleRecoveryTicks'))
        : code.slice(
            code.indexOf('function updateTrackTimingControl'),
            code.indexOf('function', code.indexOf('function updateTrackTimingControl') + 10)
          );
    assert.doesNotMatch(
      body,
      /\.textContent = |\.title = |\.disabled = |\.hidden = |\.setAttribute\(/,
      `${name}: no unconditional writes`
    );
  }
});

test('cover play buttons blur their backdrop only while they show', () => {
  const css = read('styles/apple-shell.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const base = css.match(
    /html\.ytmls-am ytmusic-item-thumbnail-overlay-renderer ytmusic-play-button-renderer \{([^}]*)\}/
  );
  assert.ok(base, 'base rule present');
  assert.doesNotMatch(base[1], /backdrop-filter/, 'no blur on the hidden buttons');
  assert.match(
    css,
    /:is\(:hover, :focus-within\) ytmusic-item-thumbnail-overlay-renderer ytmusic-play-button-renderer,\s*html\.ytmls-am ytmusic-item-thumbnail-overlay-renderer ytmusic-play-button-renderer:is\(\[play-button-state="playing"\][^{]*\{\s*backdrop-filter: blur\(16px\)/
  );
});

test('Now Playing cover: never larger than the room from its top to the bottom of the page', () => {
  const js = read('page/apple-shell.js');
  const body = js.slice(
    js.indexOf('function fitArtwork'),
    js.indexOf('}', js.indexOf("setProperty('--ytmls-am-art-max'")) + 1
  );
  const ctx = {adPlaying: player => player.hasAttribute('is-advertisement-playing')};
  vm.createContext(ctx);
  vm.runInContext(`${body}; globalThis.fit = fitArtwork;`, ctx);
  const props = {};
  const page = {
    offsetHeight: 910,
    style: {
      getPropertyValue: k => props[k] || '',
      setProperty: (k, v) => {
        props[k] = v;
      },
      removeProperty: k => {
        delete props[k];
      }
    }
  };
  const main = {offsetTop: 64, offsetParent: page};
  const player = {offsetTop: 98, offsetParent: main, hasAttribute: () => false};
  page.querySelector = () => player;
  ctx.fit(page);
  assert.equal(props['--ytmls-am-art-max'], '748px');
  player.hasAttribute = name => name === 'video-mode';
  ctx.fit(page);
  assert.equal(props['--ytmls-am-art-max'], undefined, "videos keep YouTube Music's own size");
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /#main-panel > ytmusic-player:not\(\[video-mode\], \[is-advertisement-playing\]\)[^{]*\{\s*max-width: min\(100%, var\(--ytmls-am-art-max, 100vh\)\) !important;\s*max-height: var\(--ytmls-am-art-max, none\) !important;/
  );
  assert.match(js, /fitKey = \[[^;]*innerWidth\}x\$\{innerHeight\}/, 'recalculated when the window size changes');
});

test('progress bar tip: the lyric at the pointer, ♪ in gaps, nothing before or after the lyrics', () => {
  const src = fs.readFileSync(new URL('../src/content/side-lyrics.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('globalThis.ytmlsLyricAt'));
  const lines = [
    {time: 5, end: 9, text: 'いち'},
    {time: 10, end: 12, text: 'に'},
    {time: 20, text: '  さん  '}
  ];
  const c = vm.createContext({
    globalThis: {},
    STATE: {enabled: true, hasSync: true, lines, displayedVideoId: 'a'},
    getAuthoritativeVideoId: () => 'a',
    getAuthoritativeDuration: () => 100,
    getVideoElement: () => ({}),
    timingOffsetSeconds: () => 0,
    editableLineText: line => line.text,
    findCurrentLineIndex: t => {
      let a = -1;
      lines.forEach((l, i) => {
        if (l.time <= t) a = i;
      });
      return a;
    }
  });
  c.globalThis = c;
  vm.runInContext(body, c);
  assert.equal(c.ytmlsLyricAt(2, 100), '');
  assert.equal(c.ytmlsLyricAt(6, 100), 'いち');
  assert.equal(c.ytmlsLyricAt(9.8, 100), '♪');
  assert.equal(c.ytmlsLyricAt(21, 100), 'さん');
  assert.equal(c.ytmlsLyricAt(60, 100), '');
  c.timingOffsetSeconds = () => 1;
  assert.equal(c.ytmlsLyricAt(4.5, 100), 'いち', 'with the timing correction');
  c.getAuthoritativeVideoId = () => 'b';
  assert.equal(c.ytmlsLyricAt(6, 100), '', 'not the playing song');
});

test('settings: ジャケット背景 shows and saves the two settings behind it', () => {
  const store = {appleAmbientEnabled: false, musicGlassArtwork: true};
  const listeners = [];
  const runtime = {};
  const chrome = {
    runtime,
    storage: {
      local: {
        get: (d, cb) =>
          cb({
            ...d,
            ...Object.fromEntries(
              Object.keys(d)
                .filter(k => k in store)
                .map(k => [k, store[k]])
            )
          }),
        set: (d, cb) => {
          Object.assign(store, d);
          cb();
        }
      },
      onChanged: {addListener: f => listeners.push(f)}
    }
  };
  const nodes = {
    jacketBackground: {
      value: '',
      disabled: true,
      addEventListener(name, fn) {
        this[name] = fn;
      }
    },
    musicGlassQuickStatus: {textContent: ''}
  };
  vm.runInNewContext(read('popup/apple-shell-popup.js'), {chrome, document: {getElementById: id => nodes[id] || null}});
  const jacket = nodes.jacketBackground;
  assert.equal(jacket.value, 'still');
  assert.equal(jacket.disabled, false);
  jacket.value = 'move';
  jacket.change();
  assert.equal(store.appleAmbientEnabled, true);
  assert.equal(store.musicGlassArtwork, true);
  jacket.value = 'off';
  jacket.change();
  assert.equal(store.appleAmbientEnabled, false);
  assert.equal(store.musicGlassArtwork, false);
  listeners.forEach(f => f({musicGlassArtwork: {newValue: true}}, 'local'));
  assert.equal(jacket.value, 'still');
});

test('song change: the old background stays until the new one has faded in, and the cover crossfades', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  const practice = featureSource('practice');
  // The old layers are no longer faded the moment the song changes, only after the new one is in.
  assert.doesNotMatch(js, /image\.src = art;\s*for \(const old of layers\)/);
  assert.match(
    js,
    /requestAnimationFrame\(\(\) => layer\.classList\.add\('is-ready'\)\);\s*if \(host\.id === 'ytmls-fullscreen'\) setTimeout\(\(\) => \{ if \(layer\.isConnected\) host\.dataset\.ambientReady = 'true'; \}, 1250\);[\s\S]{0,400}setTimeout\(\(\) => \{\s*for \(const old of host\.querySelectorAll/
  );
  assert.match(
    js,
    /if \(image\.crossOrigin\) \{ image\.removeAttribute\('crossorigin'\); image\.src = art; return; \}\n      layer\.remove\(\); ambientLayers\.delete\(layer\);/
  );
  assert.match(js, /globalThis\.ytmlsCrossfadeImage = crossfadeImage;/);
  assert.match(js, /attributeFilter: \['src'\]/);
  assert.match(
    css,
    /html\.music-glass ytmusic-player #song-image img\.ytmls-cover-ghost\.is-leaving \{ opacity: 0 !important; \}/
  );
  assert.match(practice, /globalThis\.ytmlsCrossfadeImage\?\.\(cover,old\)/);
});

test('fullscreen progress bar: the time and the lyric at the pointer, beside it', () => {
  const js = fs.readFileSync(new URL('../src/content/fullscreen-now.js', import.meta.url), 'utf8');
  assert.match(js, /const tip = fullscreenNowPart\(\s*'div',\s*'ytmls-am-tip is-beside ytmls-full-tip',/);
  assert.match(js, /globalThis\.ytmlsLyricAt\?\.\(time, duration\)/);
  assert.match(
    js,
    /const hide = \(\) => tip\.classList\.remove\('is-on'\);[\s\S]*progress\.addEventListener\('pointerleave', \(\) => \{\s*if \(!box\.nowSeeking\(\)\) hide\(\);\s*\}\);/
  );
});

test('playing again rises with an ease out, so the sound starts at once', () => {
  const bridge = fs.readFileSync(new URL('../extension/page/player-bridge.js', import.meta.url), 'utf8');
  assert.match(bridge, /const eased = rising \? 1 - \(1 - p\) \* \(1 - p\) : \.5 - Math\.cos\(Math\.PI \* p\) \/ 2;/);
  assert.match(
    bridge,
    /rampVolume\(media, 0, normal, Math\.round\(fadeMs \* \.7\), \(\) => \{\}, \(\) => \{\}, true\);/
  );
});

test('long lists stay light: no constant redraws or document-wide walks', () => {
  const css = read('styles/apple-shell.css');
  assert.doesNotMatch(
    css,
    /animation: ytmls-queue-bar/,
    'the queue panel bars hold still (the panel blur was redone every frame)'
  );
  assert.match(
    css,
    /animation: ytmls-am-list-bars \.9s steps\(6, jump-none\) infinite alternate;/,
    'playlist bars step, not every frame'
  );
  assert.match(read('page/apple-shell.js'), /const found = new Map\(\);/, 'YouTube Music parts are kept once found');
  assert.match(
    fs.readFileSync(new URL('../src/content/state.js', import.meta.url), 'utf8'),
    /function ytmPart\(selector\)/
  );
  assert.match(
    fs.readFileSync(new URL('../src/content/auto-open.js', import.meta.url), 'utf8'),
    /const strips = page \? \[\.\.\.page\.querySelectorAll\('#tabs, tp-yt-paper-tabs'\)\] : \[\];/,
    'tabs looked for in the tab strip that shows'
  );
  assert.match(read('page/empty-width.js'), /document\.getElementById\('ytmls-more'\)/, 'menu marks by id');
});

test('the timing pane from the menu sits above the lyrics, not over them', () => {
  const src = featureSource('timing');
  assert.match(src, /panelEl\.insertBefore\(trackTimingPopoverEl, lyricsList\)/);
  assert.match(
    read('styles/liquid-glass.css'),
    /#ytmls-panel > #ytmls-track-offset-popover \{\n  position: relative !important;/
  );
});

test('opening and closing Now Playing does not restyle the page behind', () => {
  const guard = read('styles/playing-screen.css').split('後ろの一覧を描かない')[1];
  const css = read('styles/apple-shell.css');
  assert.doesNotMatch(
    guard,
    /\) \*[\s,{]/,
    'no "every element of the page" selector (visibility on each made the browser restyle them all)'
  );
  assert.match(guard, /content-visibility:hidden!important;/);
  assert.doesNotMatch(
    guard.split('ytmls-am-prewarm ytmusic-app-layout')[0],
    /pointer-events/,
    'no inherited property on the hidden page'
  );
  assert.match(
    guard,
    /contain-intrinsic-size:auto 100vw auto 100vh;/,
    'the page keeps its height and scroll position while hidden'
  );
  assert.doesNotMatch(css, /visibility: hidden !important;\n  transition: visibility 0s linear 360ms;/);
  assert.doesNotMatch(
    css,
    /ytmls-am-page-moving ytmusic-player-page\[slot="player-page"\] \* \{/,
    'no universal selector toggled with the slide'
  );
  assert.match(read('page/apple-shell.js'), /root\.classList\.add\('ytmls-am-behind-off'\)/);
});

test('no rule for "everything" depends on the Now Playing page being open: it restyled the whole window each time', () => {
  // The last part of a selector must name something (a tag, a class, an id) outside of :not().
  const plain = text => {
    let out = text;
    for (let before = ''; before !== out;) {
      before = out;
      out = out.replace(/:(not|has|where|nth-[\w-]+)\([^()]*\)/g, '');
    }
    return out;
  };
  for (const name of fs.readdirSync(new URL('../extension/styles/', import.meta.url))) {
    const css = read(`styles/${name}`).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, head] of css.matchAll(/([^{};]+)\{/g)) {
      if (!/ytmls-am-page-open|\[player-page-open\]/.test(head)) continue;
      const text = plain(head).replace(/\s+/g, ' ');
      assert.doesNotMatch(text, /[ >(,]\*/, `${name}: ${head.trim()}`);
      assert.doesNotMatch(text, /> ?([,){]|$)/, `${name}: ${head.trim()}`);
    }
  }
});

test('opening and closing the Now Playing page: no spare layers, no blur on the lines, measured in one go', () => {
  const css = read('styles/apple-shell.css');
  assert.match(
    css,
    /:is\(\.ytSpecTouchFeedbackShapeStroke, \.ytSpecTouchFeedbackShapeFill\)[^{]*\{\s*will-change: auto !important;/,
    'the light of each button is no layer of its own while it rests'
  );
  assert.match(
    css,
    /:is\(\.ytmls-am-page-moving, :not\(\.ytmls-am-page-open\)\)[^{]*\.ytmls-line \{\s*filter: none !important;\s*transition-property: color, opacity, transform !important;/,
    'the lines start no change of their blur out of sight'
  );
  const page = read('../src/apple-shell/page.js');
  const fit = page.slice(page.indexOf('function fitPlayerPage'), page.indexOf('function fitArtwork'));
  const measured = fit.indexOf('left = layoutLeft(page)');
  assert.ok(
    measured > fit.indexOf("classList.toggle('ytmls-am-page-open', open)"),
    'after the class, before the writing'
  );
  assert.ok(measured < fit.indexOf('fitPlayerLook();'));
  assert.equal(fit.split('layoutLeft(').length, 2, 'measured once');
});

test('scrolling does not walk the page or fade row after row', () => {
  const glass = read('page/music-glass.js');
  assert.match(glass, /const host = keptQuery\(selector\);/, 'surfaces looked up once, not on every scroll frame');
  assert.match(glass, /keptQuery\('ytmusic-app-layout'\)\?\.hasAttribute\('player-page-open'\)/);
  assert.doesNotMatch(
    read('styles/music-glass.css'),
    /ytmusic-player-queue-item \{\n  border-radius: 10px;\n  transition/,
    'no hover fade on list rows'
  );
  assert.match(
    read('page/player-depth-scroll-guard.js'),
    /const page=playerPage;/,
    'the wheel guard keeps the Now Playing page'
  );
  assert.match(read('page/extra-motion.js'), /if\(watchedLabel\?\.isConnected\)return;/);
  assert.match(
    fs.readFileSync(new URL('../src/content/track-info.js', import.meta.url), 'utf8'),
    /bar\.querySelector\("\.title, \.ytmusicTrackInfoTitle"\)/
  );
});

test('fullscreen lyrics and the haze do not redraw the window every frame', () => {
  const glass = read('styles/music-glass.css');
  const style = read('styles/style.css');
  const shell = read('styles/apple-shell.css');
  assert.doesNotMatch(style, /\.ytmls-full-backdrop \{[^}]*filter:blur/, 'no CSS blur on the screen-sized backdrop');
  assert.match(
    glass,
    /\n\.music-glass-aurora::before,\n\.music-glass-aurora::after \{ content: ""; position: absolute; inset: -25%; \}/
  );
  assert.doesNotMatch(glass, /mg-aurora-[ab]\b/, 'the haze holds still: no animation at all');
  assert.doesNotMatch(glass, /ytmls-backdrop-drift/, 'the fullscreen backdrop does not drift');
  assert.match(
    shell,
    /ytmls-am-prewarm ytmusic-app-layout\[player-page-open\][^{]*\{\n  opacity: 0 !important;/,
    'the warm-up is not seen through the Now Playing page'
  );
  assert.match(
    shell,
    /#ytmls-fullscreen\[data-ambient-ready="true"\] > :is\(\.ytmls-full-backdrop, \.ytmls-full-aurora\) \{ display: none !important; \}/
  );
  assert.match(featureSource('practice'), /classList\.add\('ytmls-fullscreen-open'\)/);
});

test('the remaining hitch: warm-up only at quiet moments', () => {
  const js = read('page/apple-shell.js');
  const css = read('styles/apple-shell.css');
  assert.match(
    js,
    /const prewarmQuiet = \(\) => document\.hidden \|\| root\.classList\.contains\('ytmls-am-paused'\);/
  );
  assert.match(js, /if \(!prewarmQuiet\(\)\) return;/);
  assert.doesNotMatch(css, /#ytmls-side-lyrics/, 'no right lyrics panel');
});

test('a strongly red, white or bright cover tones the moving background down by itself; others keep it', () => {
  const js = read('page/apple-shell.js');
  const body = js.slice(js.indexOf('const AMBIENT_TONE ='), js.indexOf('// While the page or a list scrolls'));
  const pixels = rgb => ({
    getContext: () => ({
      drawImage() {},
      getImageData: () => ({data: new Uint8ClampedArray(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 : rgb[i % 4]))})
    }),
    width: 0,
    height: 0
  });
  const run = rgb => {
    const c = vm.createContext({document: {createElement: () => pixels(rgb)}});
    vm.runInContext(body + ';globalThis.tone = ambientToneFor;', c);
    return c.tone({naturalWidth: 100, naturalHeight: 100});
  };
  const red = run([232, 16, 28]);
  const dark = run([60, 50, 70]);
  const white = run([250, 250, 250]);
  const yellow = run([240, 220, 40]);
  const orange = run([255, 140, 0]);
  assert.equal(dark.veil, 0.28, 'a dark cover keeps the usual tone');
  assert.ok(red.veil > 0.45 && red.brightness < 0.8 && red.saturate < 1.8, 'a vivid red is toned down');
  // Bright colours only a little darker, for the small white text; the colours themselves stay.
  assert.ok(yellow.veil > 0.28 && yellow.veil < white.veil, 'yellow a little darker');
  assert.equal(yellow.saturate, 1.8, 'yellow keeps its colour');
  // White text on it: at least 4.5 to 1 (it was 2.6 to 1 with the usual veil).
  const grey = white.light <= 0.04045 ? white.light / 12.92 : ((white.light + 0.055) / 1.055) ** 2.4;
  assert.ok(1.05 / (grey + 0.05) >= 4.5, `a white cover is darkened enough for white text (${white.light})`);
  assert.equal(white.saturate, 1.8, 'only darker: its colours stay');
  assert.ok(orange.veil > 0.28 && orange.veil < red.veil, 'orange a little');
  const c = vm.createContext({
    document: {
      createElement: () => {
        throw new Error('no canvas');
      }
    }
  });
  vm.runInContext(body + ';globalThis.tone = ambientToneFor;', c);
  assert.equal(c.tone({naturalWidth: 1, naturalHeight: 1}).veil, 0.28, 'without pixels (no CORS), the usual tone');
  assert.match(js, /image\.crossOrigin = 'anonymous';/);
  assert.match(js, /paintAmbientShape\(sprite, image, crop, tone\)/);
});

test('a song change does not walk the page: empty-state overlay and Music Glass parts are looked up in place', () => {
  const ew = read('page/empty-width.js');
  const glass = read('page/music-glass.js');
  assert.match(
    ew,
    /document\.getElementById\('ytmls-panel'\)\?\.querySelector\('#ytmls-empty, #ytmls-searching'\)/,
    'inside the panel, not the crossfade copy'
  );
  assert.match(
    ew,
    /for \(const selector of \['tp-yt-paper-tabs',[\s\S]{0,60}\]\) \{\s*const found = playerPage\.querySelector\(selector\);/
  );
  assert.match(glass, /const host = keptQuery\('ytmusic-player-bar'\) \|\| keptQuery\('ytmusic-miniplayer'\);/);
  assert.match(glass, /const page = keptQuery\('ytmusic-player-page'\);/);
});

test('skipping through songs quickly: background, cover fade and glass wait for a cover that stays', () => {
  const js = read('page/apple-shell.js');
  const glass = read('page/music-glass.js');
  assert.match(
    js,
    /if \(now - ambientPendingSince < 400\) \{ clearTimeout\(ambientPendingTimer\); ambientPendingTimer = setTimeout\(updateAmbient, 420\); return; \}/
  );
  assert.match(
    js,
    /const now = performance\.now\(\), quick = now - \(lastCoverChangeAt\.get\(img\) \?\? -1e9\) < 500;/,
    'per picture'
  );
  assert.match(
    js,
    /if \(event\?\.type === 'scroll' && \(target\?\.closest\?\.\('#ytmls-list, \.ytmls-full-list, #ytmls-fullscreen, \.ytmls-crossfade-old'\) \|\| target\?\.querySelector\?\.\('#ytmls-panel'\)\)\) return;/,
    'the lyrics scrolling themselves do not hold the background'
  );
  assert.match(js, /page\.getElementsByTagName\(tag\)\.item\(0\) !== null/);
  assert.doesNotMatch(read('styles/music-glass.css'), /animation: none !important; \}\n\}/, 'no stray brace');
  const offset = featureSource('timing');
  assert.match(
    offset,
    /if \(trackTimingPopoverEl\) \{(?:[^{}]*\{[^{}]*\})?[^{}]*trackTimingPopoverEl\.hidden = true;[^{}]*return;\s*\}\s*const pop = document\.createElement/,
    'the timing pane is reused, not built twice'
  );
  assert.match(glass, /artworkTimer = setTimeout\(update, 300\);/);
});

test('review fixes: page kind re-checked while a page loads, update checks survive a clock jump, safe release link', () => {
  const js = fs.readFileSync(new URL('../extension/page/apple-shell.js', import.meta.url), 'utf8');
  assert.match(js, /if \(now - navigatedAt > 4000 && now - \(browseKindAt\.get\(page\) \|\| -1e9\) < 2000\) continue;/);
  const svc = fs.readFileSync(new URL('../extension/background/update-service.js', import.meta.url), 'utf8');
  assert.match(svc, /if \(age >= 0 && age </, 'a checkedAt in the future does not count as fresh');
  // The link is a fixed address on GitHub, never one out of the answer or the storage.
  for (const name of ['page/update-notice.js', 'popup/update-check.js']) {
    const code = read(name);
    assert.match(code, /NEWEST = [`']https:\/\/github\.com\/[^`']+\/releases\/latest[`']/, name);
    for (const [, to] of code.matchAll(/\.href = ([^;]+);/g)) assert.equal(to, 'NEWEST', name);
  }
  for (const name of ['page/update-notice.js', 'background/update-service.js', 'popup/update-check.js']) {
    assert.doesNotMatch(read(name), /html_url|latest\.url/, name + ' keeps no page of one version');
  }
  const timing = featureSource('timing');
  assert.match(
    timing,
    /if \(trackTimingPopoverEl\) \{\s*if \(trackTimingPreview\?\.videoId === getTrackOffsetVideoId\(false\)\) saveCurrentTrackTimingPoints/,
    'a slider value is kept when the panel is rebuilt'
  );
});

test('settings: no scroll bar (it took width and pushed the switches), still scrolls', () => {
  const css = read('popup/popup.css');
  assert.match(css, /\.settings-content[^{]*\{ scrollbar-width: none; \}/);
  assert.match(css, /\.settings-content[^{]*::-webkit-scrollbar \{ display: none;/);
});

test('settings: the "saved automatically" note stays on one line', () => {
  assert.match(read('popup/popup.css'), /\.sidebar-note \{[^}]*white-space: nowrap;/);
});

test('settings overlay: drawn × centred on the title bar, gap after the switch, app name breaks at the space', () => {
  const overlay = fs.readFileSync(new URL('../src/content/settings-overlay.js', import.meta.url), 'utf8');
  assert.match(overlay, /close\.innerHTML = '<svg viewBox="0 0 12 12"/);
  assert.doesNotMatch(overlay, /close\.textContent = '×'/);
  assert.match(
    read('styles/style.css'),
    /\.ytmls-settings-close \{\n\s*position: absolute; top: 12px; right: 12px;[^\n]*padding: 0;/
  );
  const mac = read('popup/popup.css');
  assert.match(mac, /html\.ytmls-embedded \.content-toolbar \{ padding-right: 64px; \}/);
  assert.match(mac, /\.app-card-text strong \{[^}]*word-break: keep-all;/);
});

test("fullscreen opens on the window's own background (no loading, no drawing anew) and closes back onto it", () => {
  const js = read('page/apple-shell.js');
  const open = js.slice(js.indexOf('globalThis.ytmlsAmbientOpen'), js.indexOf('globalThis.ytmlsAmbientClose'));
  assert.match(
    open,
    /addAmbientLayer\(box, from\.dataset\.art, null, true\);\s*useAmbientPicture\(layer, from\);\s*drawAmbient\(/
  );
  assert.doesNotMatch(open, /new Image|paintAmbientShape/);
  const practice = featureSource('practice');
  assert.match(practice, /document\.body\.append\(box\);\s*\/\/[^\n]*\s*globalThis\.ytmlsAmbientOpen\?\.\(box\);/);
  assert.match(practice, /box\.inert = true;\s*globalThis\.ytmlsAmbientClose\?\.\(\);/);
});

test('the video: beside the lyrics at one size worked out from the columns, or over the whole window', () => {
  const src = fs.readFileSync(new URL('../src/apple-shell/video.js', import.meta.url), 'utf8');
  const code = src.slice(src.indexOf('const VIDEO_GAP'), src.indexOf('// ---------- 曲 ⇄ 動画'));
  const run = ({
    view = false,
    sideLeft = 1100,
    video = true,
    ad = false,
    lyrics = false,
    open = true,
    fullscreen = false,
    innerWidth = 1440,
    scale = 1,
    look = null
  } = {}) => {
    const vars = {};
    const classes = new Set(lyrics ? ['ytmls-fullscreen-open'] : []);
    const box = (left, top, width, height) => ({
      getBoundingClientRect: () => ({
        left: left * scale,
        top: top * scale,
        width: width * scale,
        height: height * scale,
        bottom: (top + height) * scale
      })
    });
    // The video in two holders; the outer one has a name nobody knows.
    const holder = parentElement => {
      const marks = new Set();
      return {parentElement, marks, hasAttribute: name => marks.has(name), setAttribute: name => marks.add(name)};
    };
    const player = {
      ...box(96, 200, 1000, 562),
      hasAttribute: name => (name === 'is-advertisement-playing' ? ad : video)
    };
    const holders = [holder(player)];
    holders.push(holder(holders[0]));
    player.querySelector = () => ({parentElement: holders[1]});
    const main = {...box(96, 100, 1000, 700), querySelector: () => player};
    const side = {...box(sideLeft, 72, 400, 800), querySelector: () => null};
    const tabs = box(sideLeft, 80, 400, 40);
    const av = box(531, 128, 134, 34);
    const left = box(16, 10, 180, 40);
    const page = {
      ...box(0, 0, 1440, 900),
      offsetWidth: 1440,
      querySelector: q =>
        ({
          '#main-panel': main,
          '#side-panel': side,
          '#side-panel tp-yt-paper-tabs': tabs,
          'ytmusic-av-toggle .av-toggle': av
        })[q],
      style: {
        getPropertyValue: name => vars[name] || '',
        setProperty: (name, value) => (vars[name] = value),
        removeProperty: name => delete vars[name]
      }
    };
    const c = vm.createContext({
      innerWidth,
      innerHeight: 810,
      active: () => true,
      playerLook: () => (look ? 'under' : ''),
      lookPlaces: look,
      clearTimeout() {},
      document: {
        querySelector: q => (q.includes('ytmls-am-left') ? left : null),
        getElementById: () => (view ? {} : null),
        addEventListener() {}
      },
      layoutEl: () => ({hasAttribute: name => (name === 'player-page-open' ? open : fullscreen)}),
      root: {
        dataset: {},
        classList: {
          toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
          contains: name => classes.has(name)
        }
      }
    });
    vm.runInContext(code + ';globalThis.fit = fitVideo;', c);
    c.fit(page);
    const first = {...vars};
    if (!view) {
      c.fit(page);
      assert.deepEqual(vars, first, 'the same again: it does not shrink step by step');
    }
    const full = classes.has('ytmls-am-video-full');
    open = false;
    c.fit(page);
    assert.deepEqual(vars, {...first, ...vars}, 'closing the page: the video keeps its size');
    assert.equal(classes.has('ytmls-am-video-full'), full, 'and its way of showing');
    return {vars: first, full, marked: holders.filter(el => el.marks.has('data-ytmls-video-holder')).length};
  };
  // Every holder, whatever its name, is put in the player's place (the video hung half its height too low).
  assert.equal(run().marked, 2);
  assert.equal(run({view: true}).marked, 2);
  const css = fs.readFileSync(new URL('../extension/styles/apple-shell.css', import.meta.url), 'utf8');
  for (const part of [String.raw`\[data-ytmls-video-holder\]`, 'video']) {
    const [, body] = css.match(new RegExp(String.raw`\n  ${part}(?::not\(#_\)){3} \{([^}]*inset: 0[^}]*)\}`));
    for (const rule of [
      'position: absolute',
      'transform: none',
      'translate: none',
      'margin: 0',
      'padding: 0',
      'min-height: 0'
    ]) {
      assert.ok(body.includes(`${rule} !important`), `${part}: ${rule}`);
    }
    assert.doesNotMatch(body, /\bscale:/, 'the growing motion uses it');
  }
  assert.equal(run().vars['--ytmls-am-video-max'], '972px', '32px before the lyrics');
  assert.equal(run({sideLeft: 1022}).vars['--ytmls-am-video-max'], '894px', 'a wider lyrics column');
  assert.equal(run({scale: 0.93}).vars['--ytmls-am-video-max'], '972px', 'the same while the page opens');
  assert.equal(run({look: {w: 640}}).vars['--ytmls-am-video-max'], '640px', 'the place a form of the page gives it');
  assert.equal(run({look: {w: 1300, artW: 700}}).vars['--ytmls-am-video-max'], '700px');
  assert.deepEqual(run({video: false}).vars, {});
  assert.deepEqual(run({open: false}).vars, {});
  assert.deepEqual(run({sideLeft: 96}).vars, {}, 'the lyrics below: left alone');
  // 広告: in the frame beside the lyrics, or 広告をスキップ lay under them and could not be pressed.
  for (const video of [true, false]) {
    const ad = run({ad: true, video});
    assert.equal(ad.full, false);
    assert.equal(ad.vars['--ytmls-am-video-max'], '972px');
  }
  const full = run({view: true});
  assert.equal(full.full, true);
  assert.deepEqual(
    full.vars,
    {
      '--ytmls-am-video-x': '-96px',
      '--ytmls-am-video-y': '-200px'
    },
    'to the corner'
  );
  assert.equal(run({view: true, innerWidth: 900}).full, false, 'not in a narrow window');
  assert.equal(run({view: true, fullscreen: true}).full, false, "not in YouTube Music's own fullscreen");
});

test('the press of 曲 counts only for the change right after it; the video grows exactly out of its frame', () => {
  const src = fs.readFileSync(new URL('../src/apple-shell/video.js', import.meta.url), 'utf8');
  const c = vm.createContext({
    innerWidth: 1440,
    innerHeight: 900,
    now: 0,
    performance: {now: () => c.now},
    document: {addEventListener() {}}
  });
  vm.runInContext(
    src.slice(src.indexOf('const VIDEO_EASE')) +
      ';globalThis.press = at => { videoPress = {at}; }; globalThis.take = takeVideoPress; globalThis.place = videoAtCover;',
    c
  );
  assert.equal(c.take(), null, 'the next song: no press');
  c.press(0);
  c.now = 3000;
  assert.ok(c.take(), 'a slow change after the press');
  assert.equal(c.take(), null, 'once');
  c.press(0);
  c.now = 9000;
  assert.equal(c.take(), null, 'long ago');
  const box = {left: 200, top: 150, width: 480, height: 480};
  const at = c.place(box);
  assert.equal(at.clip, 'inset(150px 760px 270px 200px round 12px)');
  // The small picture still covers all of the frame's place.
  const [x, y] = at.origin.split(' ').map(parseFloat);
  assert.ok(x * (1 - at.scale) <= 200.5 && x + (1440 - x) * at.scale >= 679.5);
  assert.ok(y * (1 - at.scale) <= 150.5 && y + (900 - y) * at.scale >= 629.5);
  assert.match(src, /if \(!button\) return;\s*videoPress = null;\s*if \([^\n]*motionStill\(\)\) return;/);
});
