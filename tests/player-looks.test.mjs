import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const looks = ['under', 'cards'];
const source = read('src/apple-shell/player-looks.js');
const places = vm.runInNewContext(
  `${source.slice(source.indexOf('const LOOK_NAMES'), source.indexOf('const LOOK_LENGTHS'))}; playerLookPlaces`
);

test('the playing page: three forms to choose from, the usual one first, taken over at once', () => {
  const schema = read('extension/shared/settings-schema.js');
  assert.deepEqual(schema.match(/choice\(\[([^\]]*)\], 'under'\)/)[1].match(/\w+/g), ['now', ...looks]);
  const select = read('extension/popup/popup.html').split('<select id="playerLook" data-segmented>')[1];
  assert.deepEqual(
    [...select.split('</select>')[0].matchAll(/value="(\w+)"/g)].map(([, value]) => value),
    ['now', ...looks]
  );
  assert.match(read('src/content/state.js'), /'playerLook'/);
  assert.match(read('src/content/lyrics-panel.js'), /ytmlsPlayerLook/);
  assert.match(read('src/apple-shell/video.js'), /'data-ytmls-player-look'/);
});

test('the forms: everything inside the window, the lyrics clear of the artwork, at every size', () => {
  for (const look of looks) {
    for (const [width, height] of [
      [980, 560],
      [1120, 560],
      [1000, 900],
      [1366, 650],
      [1440, 810],
      [1920, 1000],
      [2560, 1300]
    ]) {
      for (const video of [false, true]) {
        for (const next of [false, true]) {
          for (const side of [0, 72]) {
            const p = places(look, {width: width + side, height, side, video, next});
            const at = `${look} ${width}x${height} ${video} ${next} ${side}`;
            for (const [key, value] of Object.entries(p)) {
              if (typeof value === 'number') assert.ok(Number.isFinite(value) && value >= 0, `${at}: ${key} ${value}`);
            }
            assert.ok(p.x >= side && p.x + p.w <= width + side, `${at}: across`);
            assert.ok(p.y + p.h <= height, `${at}: down`);
            assert.ok(p.lyricsX + p.lyricsW <= width + side, `${at}: the lyrics across`);
            assert.ok(p.lyricsY + p.lyricsH <= height, `${at}: the lyrics down`);
            // The lyrics' column is the one of the usual form: nothing moves there when the form changes.
            const usual = places('now', {width: width + side, height, side, video, next});
            for (const key of ['lyricsX', 'lyricsY', 'lyricsW', 'lyricsH', 'text'])
              assert.equal(p[key], usual[key], `${at}: ${key}`);
            assert.ok(usual.mainX + usual.mainW + usual.gap === usual.lyricsX, `${at}: the usual form's artwork`);
            // As many letters to a line in every window (about 14, at the size 32px of the settings).
            assert.ok((p.lyricsW - 12) / (32 * p.text) >= 13.5, `${at}: letters to a line`);
            assert.ok(p.lyricsW >= 380, `${at}: the lyrics are wide enough (${p.lyricsW})`);
            assert.ok(p.tabs >= 325, `${at}: the tabs keep their words (${p.tabs})`);
            assert.ok(p.x + p.w < p.lyricsX, `${at}: the controls beside the lyrics`);
            // The artwork is always whole and square, at the left.
            const [artX, artW] = [p.artX ?? p.x, p.artW ?? p.w];
            assert.ok(artX + artW < p.lyricsX, `${at}: the picture beside the lyrics`);
            assert.equal(p.h, video ? Math.round((artW * 9) / 16) : artW, `${at}: its proportions`);
            if (look === 'cards') {
              assert.ok(p.cardY >= 0 && p.cardY + p.cardH <= height, `${at}: the card`);
              assert.ok(p.cardX + p.cardW < p.lyricsX, `${at}: the two cards`);
              assert.ok(p.cardX + p.cardW + 20 <= p.lyricsX - 32, `${at}: the lyrics’ own card`);
            }
          }
        }
      }
    }
  }
});

test('the forms: a window too small keeps the narrow page, the usual form too', () => {
  const room = {width: 1440, height: 810};
  assert.equal(places('nothing', room), null);
  for (const look of ['now', ...looks]) {
    assert.ok(places(look, room));
    assert.equal(places(look, {width: 979, height: 810}), null);
    assert.equal(places(look, {width: 1440, height: 559}), null);
    assert.equal(places(look, {width: 1040, height: 810, side: 72}), null, 'the sidebar takes its share');
  }
});

test('the forms: the top bar’s own parts are moved, not built a second time, and only while the page is open', () => {
  for (const part of ['button(', 'progress', 'slider']) {
    assert.ok(!source.slice(source.indexOf('function buildUpNext')).includes(part), part);
  }
  const css = read('extension/styles/player-looks.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, list] of css.matchAll(/([^{}]+)\{/g)) {
    if (/^\s*(@|from|to|\d)/.test(list)) continue;
    // The usual form shares only the lyrics' column. (The melted artwork's marks are the form's own:
    // fullscreen-melt.js.)
    const own =
      /data-ytmls-(look|column)|\.ytmls-am-(close|upnext|look-back)|\.ytmls-full-melt|data-melt|is-melted|'beside'/;
    assert.ok(own.test(list), list.trim());
    if (/\.ytmls-am-(lcd|left|right|controls|volume)\b/.test(list)) assert.match(list, /ytmls-am-page-(open|moving)/);
  }
  const manifest = JSON.parse(read('extension/manifest.json'));
  const styles = manifest.content_scripts.find(item => item.css?.includes('styles/player-looks.css')).css;
  assert.ok(styles.indexOf('styles/player-looks.css') > styles.indexOf('styles/apple-shell.css'));
});

test('the forms: the row of controls fits the narrowest column, its first icon over the volume’s', () => {
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  // 36 + 46 + 54 + 46 + 36: with the usual form's 18px on both sides it ran out to the right.
  assert.ok(36 + 46 + 54 + 46 + 36 <= 230);
  assert.match(
    css,
    /#ytmls-am \.ytmls-am-controls \{ position: absolute; [^}]*padding: 0; justify-content: space-between; \}/
  );
  assert.match(css, /#ytmls-am \.ytmls-am-volume \{ position: absolute; [^}]*padding: 0 8px 0 1px; gap: 6px; \}/);
  assert.match(css, /\[data-ytmls-look-av='volume'\]\S* #ytmls-am \.ytmls-am-volume \{ padding: 0 152px 0 1px; \}/);
  assert.match(
    read('extension/shared/ink-center.js'),
    /'ytmusic-player-page #side-panel tp-yt-paper-tab \.tab-content'/
  );
});

test('the hidden sidebar shows when the Tab key reaches it, and hides when the keys leave', () => {
  const page = read('src/apple-shell/page.js');
  assert.match(
    page,
    /'focusin'[\s\S]{0,420}matches\(':focus-visible'\)\) return;\s*toggleSidePeek\(true\);\s*peekByKeys = true;/
  );
  assert.match(page, /'focusout'[\s\S]{0,200}peekByKeys && event\.relatedTarget/);
});

test('a bar that goes elsewhere while held lets go: the volume does not jump, the song does not move', () => {
  const controls = read('src/apple-shell/controls.js');
  const code = controls.slice(controls.indexOf('function barPlace('));
  const moved = vm.runInNewContext(
    `${code.slice(0, code.indexOf('\n}\n', code.indexOf('function barMoved(')) + 2)}; barMoved`
  );
  const bar = (left, top, width) => ({getBoundingClientRect: () => ({left, top, width})});
  const held = {left: 100, top: 700, width: 200};
  assert.equal(moved(bar(100, 700, 200), held), false);
  assert.equal(moved(bar(101, 701, 199), held), false, 'a pixel of rounding is no move');
  assert.equal(moved(bar(900, 700, 200), held), true);
  assert.equal(moved(bar(100, 20, 200), held), true, 'back in the top bar');
  assert.equal(moved(bar(100, 700, 120), held), true);
  assert.match(
    controls,
    /if \(dragging && barMoved\(slider, held\)\) end\(\);\s*else if \(dragging\) fromPointer\(event\);/
  );
  assert.match(
    read('src/apple-shell/now-playing.js'),
    /event\.type === 'pointercancel' \|\| barMoved\(ui\.progress, held\)\) \{\s*updateProgress\(\);\s*hideTip\(\);\s*return;/
  );
});

test('the tabs begin where the lyrics begin, in all three forms', () => {
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  const rules = [...css.matchAll(/([^{}]*tp-yt-paper-tabs:not\(#_\)) \{([^}]*)\}/g)];
  assert.equal(rules.filter(rule => /left:/.test(rule[2])).length, 1, 'one place for all');
  assert.match(rules[0][1], /html\.ytmls-am\[data-ytmls-column\] ytmusic-player-page #side-panel/);
  // 12px: the lyrics' own padding (#ytmls-list).
  assert.match(rules[0][2], /left: calc\(var\(--look-lyrics-x\) \+ 12px\) !important;/);
  assert.match(css, /#ytmls-panel > #ytmls-list \{ padding-left: 12px; \}/);
});

test('the usual form: the tabs as wide as the lyrics, and 歌詞候補 on its own line under them', () => {
  const now = places('now', {width: 1440, height: 810});
  const under = places('under', {width: 1440, height: 810});
  assert.equal(now.tabs, now.lyricsW - 12);
  assert.ok(under.tabs < under.lyricsW - 140, 'beside the buttons in the others');
  for (const key of ['lyricsX', 'lyricsY', 'lyricsW', 'lyricsH', 'text']) assert.equal(now[key], under[key], key);
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /\[data-ytmls-column='now'\] #ytmls-panel > #ytmls-tools:not\(#_\) \{ top: calc\(var\(--look-top, 0px\) \+ 108px\);/
  );
  // Panes open under that line, and 今の歌詞に戻る stays beside 歌詞候補 (in the row, not laid over it).
  assert.match(
    css,
    /\[data-ytmls-column='now'\] #ytmls-panel > :is\(#ytmls-tools-pane, #ytmls-track-offset-popover\):not\(#_\) \{ margin-top: 24px !important; \}/
  );
  assert.match(css, /\[data-ytmls-look\] #ytmls-panel #ytmls-helpful:not\(#_\) \{ position: absolute;/);
  // The other forms too, where the tabs leave room for it.
  assert.match(
    css,
    /@container \(min-width: 690px\) \{ html\.ytmls-am\[data-ytmls-look\] #ytmls-panel #ytmls-helpful:not\(#_\):not\(#_\) \{ position: static;/
  );
});

test('a song without lyrics: its note is at the same place in all three forms', () => {
  // Drawn by empty-width.js over the lyrics' column.
  assert.match(
    read('extension/page/empty-width.js'),
    /documentElement\.dataset\.ytmlsColumn \? source\.closest\('#ytmls-panel'\) : tabs/
  );
  assert.match(
    read('extension/styles/player-looks.css').replace(/\s+/g, ' '),
    /\[data-ytmls-column\] #ytmls-panel :is\(#ytmls-empty, #ytmls-searching\) \{ min-height: 62%; \}/
  );
});

test('fullscreen: the lyrics begin where they do on the page, and their letters are larger', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  const at = Number(source.match(/const LYRICS_AT = ([\d.]+);/)[1]);
  assert.ok(
    css.includes(
      `--ytmls-full-col: calc(${(at * 100).toFixed(1)}vw + 12px - clamp(28px, 6vw, 120px) - clamp(32px, 6vw, 110px));`
    )
  );
  assert.match(
    css,
    /\[data-look\] \{[^}]*grid-template-columns: minmax\(260px, var\(--ytmls-full-col\)\) minmax\(0, 1fr\);/
  );
  assert.match(
    css,
    /font-size: calc\(clamp\(28px, min\(4\.1vw, 8\.8vh\), 106px\) \* var\(--ytmls-full-font-scale, 1\)\)/
  );
  // The page's letters grow slower than the window: a usual line stays whole (the user: 少しでかすぎ).
  let before = 0;
  for (const [width, height, page] of [
    [980, 700, 32],
    [1280, 720, 37],
    [1440, 810, 40],
    [1920, 1080, 48],
    [2560, 1440, 59]
  ]) {
    const size = 32 * places('now', {width, height}).text;
    const full = Math.max(28, Math.min(width * 0.041, height * 0.088, 106)) * 0.9;
    assert.ok(Math.abs(size - page) < 1, `${width}x${height}: ${size}`);
    assert.ok(size > before && size < full, `${width}x${height}: ${size} (fullscreen ${full})`);
    before = size;
  }
});

test('曲／動画 is beside the title or the volume, and there is room for it only then', () => {
  assert.match(
    source,
    /setLookData\('ytmlsLookAv', noToggle \? '' : wantedLook === 'under' && [^:]*\? 'title' : 'volume'\)/
  );
});

test('a lyrics list moved by its own change of size is not someone scrolling; a scroll at one size is', () => {
  const source = read('src/content/tracking.js');
  const code = source.slice(
    source.indexOf('function bindScrollInteraction()'),
    source.indexOf('// ---------- 同期ハイライト')
  );
  const heard = {};
  const list = {
    clientWidth: 500,
    clientHeight: 700,
    scrollHeight: 3000,
    addEventListener: (name, listener) => (heard[name] = listener)
  };
  let paused = 0;
  const context = vm.createContext({
    listEl: list,
    trackingBoundList: null,
    trackingResizeObserver: null,
    scheduleTrackingRealignment() {},
    pauseAutoScrollFromUser: () => paused++,
    autoScrollUntil: 0,
    performance: {now: () => 1000},
    window: {addEventListener() {}},
    document: {documentElement: {classList: {contains: () => false}}}
  });
  vm.runInContext(`${code}; bindScrollInteraction();`, context);
  list.clientHeight = 500;
  heard.scroll();
  assert.equal(paused, 0, 'the window got lower');
  heard.scroll();
  assert.equal(paused, 1, 'the scroll bar dragged');
  context.autoScrollUntil = 2000;
  heard.scroll();
  assert.equal(paused, 1, 'its own scrolling');
});

test('fullscreen, 左下にまとめる: no box on the melted artwork or the video, only a soft shade from the corner', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  for (const where of [
    "html.ytmls-am-video-full.ytmls-am-page-open #ytmls-fullscreen.ytmls-full-mac[data-look='card']",
    "html #ytmls-fullscreen.ytmls-full-mac[data-melt='true'][data-look='card']"
  ]) {
    const at = css.indexOf(where + ' .ytmls-full-now::before');
    assert.ok(at > 0, where);
    assert.match(css.slice(at, css.indexOf('}', at)), /display: none;/);
  }
  // As wide as the space before the lyrics; the buttons and the volume in one row where that is wide enough.
  assert.match(css, /width: max\(340px, var\(--ytmls-full-col\)\);/);
  assert.match(css, /\[data-look='card'\] \.ytmls-full-now \{ grid-column: 1; display: flex; flex-flow: row wrap;/);
  // Larger buttons in a large window, and the artwork and the lyrics leave them the height.
  assert.match(
    css,
    /@media \(min-width: 1200px\) and \(min-height: 760px\) \{ html #ytmls-fullscreen\.ytmls-full-mac\[data-look\] \{ --ytmls-full-big: 20px; \}/
  );
  // The shade is there with the controls too, not only with the title alone.
  assert.doesNotMatch(css, /\[data-look='card'\]:not\(\.ytmls-full-idle\) > \.ytmls-full-shade-controls/);
});

test('fullscreen, 左下にまとめる: the first icon of the controls stands over the volume’s', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /\[data-look='card'\] \.ytmls-full-transport \{ flex: 1 1 100%; justify-content: space-between; margin-inline: -4px;[^}]*\}/
  );
});

test('the columns stay side by side in YouTube Music’s own box (all three tabs were empty)', () => {
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  const rule = start => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)));
  const box = rule('html.ytmls-am[data-ytmls-column] ytmusic-player-page [data-ytmls-look-wrap] {');
  assert.match(box, /display: flex !important; flex-flow: row nowrap !important;/);
  assert.match(box, /position: static !important;/);
  assert.match(box, /height: 100% !important;/);
  assert.doesNotMatch(css, /look-wrap\][^{]*\{[^}]*display: contents/);
  // The artwork's column without YouTube Music's space at the sides, which came on top of its width.
  const main = rule("html.ytmls-am[data-ytmls-column='now'] ytmusic-player-page #main-panel:not(#_):not(#_) {");
  assert.match(main, /box-sizing: border-box !important;/);
  assert.match(main, /[^-]padding: 0 !important;/);
  // 歌詞候補 and "…" are placed from the page.
  assert.match(css, /#side-panel \.ytmls-replaced:not\(#_\) \{ position: static !important; \}/);
  // The try-out page has the same boxes as the real page, or this does not show there.
  const tryPage = read('scripts/preview/try-page.mjs');
  assert.match(tryPage, /ytmusic-player-page\{display:block;/);
  assert.match(tryPage, /ytmusic-player-page>\.content\{position:relative;display:flex;/);
  assert.match(read('scripts/preview/try-page-player.js'), /className: 'content'/);
});

test('曲／動画 stands in its place whatever box YouTube Music has it in (it was cut off at the left)', () => {
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  assert.doesNotMatch(css, /> ytmusic-av-toggle/, 'not only right inside the column');
  const holder = css.match(/#main-panel \[data-ytmls-look-holder\]:not\(#_\) \{([^}]*)\}/)[1];
  for (const part of ['position: static', 'transform: none', 'contain: none']) {
    assert.match(holder, new RegExp(`${part} !important;`), 'the switch is placed from the page');
  }
  assert.match(source, /el\.setAttribute\('data-ytmls-look-holder', ''\)/);
  assert.match(source, /el\.removeAttribute\('data-ytmls-look-holder'\)/);
  assert.match(read('scripts/preview/try-page-player.js'), /wrap\(toggle, 'div', \{className: 'av-holder'\}\)/);
});

test('the usual form: the artwork has one size, whatever room is left below it', () => {
  assert.equal(places('now', {width: 1912, height: 994}).cover, 634, 'as YouTube Music makes it');
  for (const [width, height] of [
    [980, 560],
    [1000, 1400],
    [2560, 1300]
  ]) {
    const p = places('now', {width, height});
    assert.ok(p.cover >= 200 && p.cover <= Math.min(p.mainW, 800), `${width}x${height}: ${p.cover}`);
    // With 曲／動画 above it (98px) it fits between the tabs' line and YouTube Music's own bar (72px each).
    assert.ok(p.cover + 98 <= height - 144, `${width}x${height}: ${p.cover} down`);
  }
  // Not by the room below it (fitArtwork): that depends on where it is, and it stayed too small after
  // the window had grown.
  assert.match(
    read('extension/styles/player-looks.css'),
    /max-width: min\(100%, var\(--look-cover\)\) !important;\s*max-height: none !important;/
  );
});

test('a page that does not take the form gets YouTube Music’s own places back, not an empty column', () => {
  const code = source.slice(source.indexOf('function checkPlayerLook'), source.indexOf('// Back to the usual form'));
  const page = {offsetTop: 64, querySelector: () => side};
  let tools = {offsetParent: page};
  const side = {offsetParent: page, offsetLeft: 901, offsetTop: 62, offsetHeight: 840, querySelector: () => tools};
  let fullscreen = false;
  let open = true;
  const context = vm.createContext({
    lookMissedAt: '',
    lookMissedSince: 0,
    performance: {now: () => 0},
    cleared: 0,
    root: {
      classList: {
        contains: name => (name === 'ytmls-fullscreen-open' ? fullscreen : name === 'ytmls-am-page-open' && open)
      }
    }
  });
  vm.runInContext(`${code}; function clearPlayerLook() { cleared++; }`, context);
  const check = at => {
    context.performance.now = () => at;
    context.checkPlayerLook(page, {lyricsX: 901, lyricsY: 126}, 'now 1912x994');
    return context.cleared;
  };
  assert.equal(check(1000), 0, 'in its place');
  side.offsetTop = 928; // under the artwork's column, below the window
  assert.equal(check(2000), 0, 'just now: it may still be changing');
  assert.equal(check(2700), 1);
  assert.equal(context.lookMissedAt, 'now 1912x994', 'not tried again in this window');
  side.offsetTop = 62;
  assert.equal(check(4000), 1);
  open = false; // closed: not measured at all
  const measured = page.querySelector;
  page.querySelector = () => assert.fail('the closed page is measured');
  check(4200);
  page.querySelector = measured;
  open = true;
  tools = {offsetParent: {}}; // 歌詞候補 placed from another box: beyond the window's right side
  check(5000);
  assert.equal(check(5700), 2);
  // Under the fullscreen lyrics the page is not laid out: the form stays (over the video it was lost there).
  fullscreen = true;
  check(6000);
  assert.equal(check(6700), 2);
  fullscreen = false;
  assert.equal(check(6800), 2, 'closed: counted anew');
  side.offsetParent = null; // not shown now: nothing to say
  check(7000);
  assert.equal(check(8000), 2);
  // The page's own place is put right too when YouTube Music made it anew.
  assert.match(
    read('src/apple-shell/page.js'),
    /const fitKey = \[[^\]]*Boolean\(page\?\.style\?\.getPropertyValue\('--ytmls-am-page-width'\)\)\s*\]/
  );
  assert.match(source, /if \(!places \|\| lookMissedAt === at\) \{\s*clearPlayerLook\(page\);/);
});

test('the unseen backgrounds of YouTube Music’s bars take no presses meant for 曲／動画', () => {
  const css = read('extension/styles/apple-shell.css');
  assert.match(
    css,
    /html\.ytmls-am ytmusic-app-layout > :is\(#nav-bar-background, #mini-guide-background, #player-bar-background\) \{ pointer-events: none !important; \}/
  );
  // The try page has them too, where the real page has them, so that a covered button shows there.
  const page = read('scripts/preview/try-page.mjs');
  assert.match(page, /#player-bar-background\{position:fixed;inset:auto 0 0;height:72px;z-index:4/);
  assert.match(
    read('scripts/preview/try-page-player.js'),
    /\['nav-bar-background', 'mini-guide-background', 'player-bar-background'\]/
  );
});

test('the video and 広告: in the frame on the page, in every form and on a song too; behind the fullscreen lyrics whole', () => {
  const js = read('src/apple-shell/video.js');
  const form = vm.runInNewContext(
    `(view, ...names) => {
      const document = {getElementById: () => (view ? {} : null)};
      ${js.slice(js.indexOf('const adPlaying'), js.indexOf('function fitVideo'))}
      return videoForm({hasAttribute: name => names.includes(name)});
    }`
  );
  const ad = 'is-advertisement-playing';
  assert.equal(form(false), '');
  assert.equal(form(false, 'video-mode'), 'fit');
  assert.equal(form(true, 'video-mode'), 'full');
  assert.equal(form(false, 'video-mode', ad), 'fit');
  assert.equal(form(false, ad), 'fit', 'an ad on a song');
  assert.equal(form(true, 'video-mode', ad), 'full', 'the fullscreen lyrics do not change for it');
  assert.match(js, /attributeFilter: \['video-mode', 'is-advertisement-playing'\]/, 'at once, as it begins and ends');
  assert.match(read('src/apple-shell/player-looks.js'), /video: Boolean\(videoForm\(player\)\)/);
  // Its own buttons keep their grounds.
  assert.match(
    read('extension/styles/liquid-glass.css'),
    /ytmusic-player:not\(\[video-mode\], \[is-advertisement-playing\]\) :is\(#player, \.html5-video-player/
  );
});

test('settings: アニメーション is right even when one of its two values changes while they are read', () => {
  let changed;
  let give;
  const part = () => ({textContent: '', checked: true, disabled: true, addEventListener() {}});
  const toggle = part();
  const storage = {
    onChanged: {addListener: f => (changed = f)},
    local: {get: (_, f) => (give = f)}
  };
  vm.runInNewContext(read('extension/popup/motion-popup.js'), {
    document: {getElementById: id => (id === 'motionToggle' ? toggle : part())},
    chrome: {runtime: {}, storage}
  });
  changed({ytmlsDepthAnimationEnabled: {newValue: true}}, 'local');
  give({ytmlsDepthAnimationEnabled: true, ytmlsExtraMotionEnabled: false});
  assert.equal(toggle.checked, false, 'on only while both are');
});

test('‖ and ▶: ▶ only when it was stopped, not between two songs', () => {
  const js = read('src/apple-shell/now-playing.js');
  const code = js.slice(js.indexOf('let betweenAt'), js.indexOf('function updatePlayState'));
  const start = () => {
    const c = vm.createContext({video: {paused: false, ended: false}, now: 10000, performance: {now: () => c.now}});
    vm.runInContext(`${code};globalThis.skip = () => (skipAt = performance.now());`, c);
    assert.equal(c.songPlaying(), true);
    return c;
  };
  const stopped = (c, type, props = {}) => {
    Object.assign(c.video, {paused: true, ...props});
    if (type) c.noteStill(type);
    return c.songPlaying();
  };
  assert.equal(stopped(start(), 'pause'), false, 'by hand: at once');
  for (const [type, props] of [
    ['pause', {ended: true}],
    ['emptied', {}]
  ]) {
    const c = start();
    assert.equal(stopped(c, type, props), true, 'between two songs');
    c.now += 1900;
    assert.equal(c.songPlaying(), true);
    c.now += 200;
    assert.equal(c.songPlaying(), false, 'nothing more came: it has stopped');
    c.now += 5000;
    assert.equal(stopped(c, 'emptied'), false, 'a song put in while stopped');
  }
  const skipped = start();
  skipped.skip();
  assert.equal(stopped(skipped, 'pause'), true, 'after 次へ');
  // Read before the event has come: the event decides.
  const early = start();
  assert.equal(stopped(early), true);
  early.now += 20;
  assert.equal(stopped(early, 'pause'), false);
  const silent = start();
  stopped(silent);
  silent.now += 300;
  assert.equal(silent.songPlaying(), false, 'no event at all');
});

test('‖ and ▶ change one after the other, in the fullscreen lyrics too and at once', () => {
  const js = read('src/apple-shell/now-playing.js');
  const leave = Number(js.match(/\{duration: (\d+), easing: 'ease-in', fill: 'forwards'\}/)[1]);
  const wait = Number(js.match(/delay: shift \? \d+ : (\d+)/)[1]);
  assert.ok(wait >= leave - 10, 'never both seen');
  assert.match(js, /globalThis\.ytmlsFullscreenPlayState\?\.\(\);/);
  const full = read('src/content/fullscreen-now.js');
  assert.match(full, /if \(!first && controls\?\.swapIcon\) controls\.swapIcon\(button, icon\);/);
  assert.match(full, /!media\.paused \|\| controls\?\.songPlaying\?\.\(\)/);
});

test('shuffle and repeat that are on: only the lines take the colour, no round ground behind', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /\.ytmls-am-shuffle\.is-active, \.ytmls-am-repeat\.is-active \{ color: var\(--am-on\) !important; \}/
  );
  assert.match(css, /\.ytmls-full-transport-repeat\)\.is-active \{ color: var\(--am-on, #ff7389\); \}/);
});

test('shuffle and repeat: large and bright enough to be seen in the two forms below the artwork', () => {
  const css = read('extension/styles/player-looks.css').replace(/\s+/g, ' ');
  const pair = String.raw`:is\(\.ytmls-am-shuffle, \.ytmls-am-repeat\)`;
  assert.match(css, new RegExp(`${pair} \\{ width: 48px; height: 48px; color: rgb\\(255 255 255 / 0\\.88\\)`));
  assert.match(css, /\.ytmls-am-shuffle \{ margin-left: -4px; \}/);
  assert.match(css, /\.ytmls-am-repeat \{ margin-right: -4px; \}/);
  assert.match(css, /\.ytmls-am-controls > \.ytmls-am-btn \{ flex: 0 1 auto;[^}]*min-width: 0; width: 46px;/);
  assert.match(css, new RegExp(`${pair} svg:not\\(#_\\) \\{ width: 30px; height: 30px; \\}`));
});

test('the bar on top: large buttons, as tall as the display, which gives way to them in a narrow window', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(
    css,
    /grid-template-columns: minmax\(max-content, 1fr\) minmax\(140px, 600px\) minmax\(max-content, 1fr\);/
  );
  assert.match(css, /\.ytmls-am-volume-slider \{[^}]*width: clamp\(86px, 7vw, 140px\);/);
  const buttons = String.raw`:is\(\.ytmls-am-controls, \.ytmls-am-volume\) > \.ytmls-am-btn`;
  assert.match(css, new RegExp(`\\.ytmls-am-toolbar ${buttons} \\{ width: 42px; height: 42px; \\}`));
  assert.match(css, new RegExp(`#ytmls-am ${buttons} svg \\{ width: 26px; height: 26px; \\}`));
});

test('volume held at either end: the glass stays inside the capsule, and its number under the capsule', () => {
  const css = read('extension/styles/apple-shell.css').replace(/\s+/g, ' ');
  assert.match(css, /\.ytmls-am-volume-knob \{[^}]*left: calc\(7px \+ var\(--level\) \* \(100% - 14px\)\);/);
  assert.match(
    read('src/apple-shell/controls.js'),
    /tipAbove\(slider\) \?\? \(slider\.closest\('\.ytmls-am-capsule'\) \|\| slider\)\.getBoundingClientRect\(\)\.bottom \+ 6/
  );
});

test('sizes that belong together: 歌詞候補 and "…" as high as the tabs, "…" as large as × in fullscreen', () => {
  const flat = name => read(`extension/styles/${name}`).replace(/\s+/g, ' ');
  const page = flat('player-looks.css');
  assert.match(page, /#ytmls-tools > \.ytmls-tool-button \{ min-height: 38px;/);
  assert.match(page, /#ytmls-more > \.ytmls-more-dots-button:not\(#_\) \{ width: 38px !important;/);
  assert.match(
    flat('style.css'),
    /\.ytmls-full-corner > #ytmls-more > summary\.ytmls-tool-button\.ytmls-more-dots-button \{ width: 36px !important;/
  );
  assert.match(flat('liquid-glass.css'), /\.ytmls-full-close:not\(#_\) \{[^}]*width: 36px; height: 36px;/);
});
