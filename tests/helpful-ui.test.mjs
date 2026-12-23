import test from 'node:test';
import assert, {withoutSpaces} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
test('More menu uses available panel height instead of clipping at 480px', () => {
  const c = vm.createContext({
    window: {innerHeight: 900},
    panelEl: {getBoundingClientRect: () => ({bottom: 780})}
  });
  vm.runInContext(fs.readFileSync(new URL('../src/content/helpful-ui.js', import.meta.url), 'utf8'), c);
  const more = {open: true, getBoundingClientRect: () => ({top: 120})};
  const menu = {offsetTop: 40, style: {}};
  c.fitMoreMenu(more, menu);
  assert.equal(menu.style.maxHeight, '612px');
  c.window.innerHeight = 550;
  c.fitMoreMenu(more, menu);
  assert.equal(menu.style.maxHeight, '382px');
});

test('helpful UI status distinguishes searching, source, unavailable and disabled', () => {
  const STATE = {enabled: true, lastTrackKey: 'song', isSearching: true};
  const c = vm.createContext({STATE, syncLevelShortLabel: level => ({line: '行', word: '単語'})[level]});
  vm.runInContext(fs.readFileSync(new URL('../src/content/helpful-ui.js', import.meta.url), 'utf8'), c);
  assert.equal(c.helpfulStatus(), '歌詞を検索中…');
  STATE.isSearching = false;
  assert.equal(c.helpfulStatus(), '同期歌詞が見つかりません');
  STATE.hasLyricsResult = true;
  STATE.hasSync = true;
  STATE.syncLevel = 'line';
  STATE.trackingEnabled = true;
  STATE.source = 'YouTube Music';
  assert.equal(c.helpfulStatus(), ' · YouTube Music');

  STATE.enabled = false;
  assert.equal(c.helpfulStatus(), '拡張機能はOFFです');
});

test('size presets do not receive inline menu hints that distort the row', () => {
  let removed = 0;
  let inserted = 0;
  const c = vm.createContext({
    document: {
      createElement: () => {
        inserted++;
        return {};
      }
    }
  });
  vm.runInContext(fs.readFileSync(new URL('../src/content/helpful-ui.js', import.meta.url), 'utf8'), c);
  const existing = {classList: {contains: name => name === 'ytmls-menu-hint'}, remove: () => removed++};
  c.updateHelpfulMenuHint({
    disabled: true,
    closest: selector => selector === '.ytmls-size-presets',
    nextElementSibling: existing,
    after: () => inserted++
  });
  assert.equal(removed, 1);
  assert.equal(inserted, 0);
  const regular = {
    nextElementSibling: null,
    disabled: true,
    after: hint => {
      regular.hint = hint;
    }
  };
  c.updateHelpfulMenuHint(regular);
  assert.equal(regular.hint.textContent, '曲と歌詞の読み込み後に使用できます');
  assert.equal(regular.hint.hidden, false);
});

test('grouped lyrics menu initializes the reading editor and candidate toolbar together', () => {
  const group = {
    buttons: [],
    append(button) {
      this.buttons.push(button);
    }
  };
  const addLyrics = {nextSibling: {}};
  const menu = {
    querySelector: () => addLyrics,
    insertBefore() {
      throw new Error('Reference belongs to the nested lyrics group');
    }
  };
  const lyricsToolsEl = {
    querySelector(selector) {
      if (selector === '#ytmls-lyrics-menu') return group;
      if (selector === '.ytmls-more-menu') return menu;
      if (selector === '#ytmls-reading-edit') return group.buttons[0];
      return null;
    }
  };
  let helpfulUpdates = 0;
  const candidateButtonEl = {};
  const c = vm.createContext({
    STATE: {enabled: true, lyricCandidates: [{}]},
    lyricsToolsEl,
    candidateButtonEl,
    exportLyricsButtonEl: null,
    editLyricsButtonEl: null,
    localLyricsButtonEl: null,
    document: {createElement: () => ({addEventListener() {}, setAttribute() {}, dataset: {}})},
    diagnosticsSummaryEl: null,
    updateDiagnosticsSummary() {},
    updateHelpfulUi() {
      helpfulUpdates++;
    },
    setPropIfChanged(el, name, value) {
      if (el && el[name] !== value) el[name] = value;
    },
    setAttrIfChanged(el, name, value) {
      if (el && el.getAttribute?.(name) !== value) el.setAttribute?.(name, value);
    }
  });
  for (const file of ['readings.js', 'lyrics-candidates.js', 'lyrics-panel.js']) {
    vm.runInContext(fs.readFileSync(new URL('../src/content/' + file, import.meta.url), 'utf8'), c);
  }
  c.canEditLyricsReadings = () => true;
  c.updateLyricsToolsUi();
  c.updateLyricsToolsUi();
  assert.equal(group.buttons.length, 1);
  assert.equal(group.buttons[0].id, 'ytmls-reading-edit');
  assert.equal(candidateButtonEl.textContent, '歌詞候補 1');
  assert.equal(helpfulUpdates, 2);
});

test('reload notice is a compact card with a title, one line, a capsule button and a close button', () => {
  const src = fs.readFileSync('src/content/remote-fetch.js', 'utf8');
  assert.match(src, /歌詞シンクロが新しくなりました/);
  assert.match(src, /ページを再読み込みすると、続けて使えます。/);
  assert.match(
    src,
    /className = "ytmls-reload-go"[\s\S]*addEventListener\("click", reloadMusicPage\)[\s\S]*type: "reload-page"[\s\S]*location\.reload\(\)/
  );
  assert.match(src, /className = "ytmls-reload-close"[\s\S]*banner\.remove\(\)/);
  assert.match(src, /close\.innerHTML =\s*['"]<svg /, 'a drawn ×: the letter stood off the middle');
  const css = fs.readFileSync('extension/styles/style.css', 'utf8');
  assert.match(css, /#ytmls-reload-notice \{[^}]*display:flex[^}]*border-radius:999px/);
  assert.doesNotMatch(css, /#5a3820/);
  assert.match(
    fs.readFileSync('extension/styles/liquid-glass.css', 'utf8'),
    /#ytmls-reload-notice \{ border-radius: 999px; \}/
  );
});

test('reload button skips YouTube Music\'s own "reload this site?" question only after it is pressed', () => {
  const bridge = fs.readFileSync('extension/page/player-bridge.js', 'utf8');
  const code = withoutSpaces(bridge);
  const guard = code.indexOf("listen.call(window,'beforeunload'");
  assert.ok(guard > 0 && guard < code.indexOf('listen.call(document,`ytmls-bridge-in-${key}`'));
  assert.match(bridge, /if \(!skipLeaveQuestion\) return;\s*event\.stopImmediatePropagation\(\);/);
  assert.match(bridge, /function reloadPage\(\) \{\s*skipLeaveQuestion = true;[\s\S]*?location\.reload\(\);/);
});

test('a hidden menu button keeps its hint hidden, and the copy rows line up with the rows above', () => {
  const src = fs.readFileSync('src/content/helpful-ui.js', 'utf8');
  assert.match(src, /const show = button\.disabled && !button\.hidden && button\.dataset\?\.noHint !== 'true';/);
  assert.match(src, /hint\.hidden = !show;/);
  const lg = fs.readFileSync('extension/styles/liquid-glass.css', 'utf8');
  assert.match(
    lg,
    /\.ytmls-diagnostics-button:not\(#_\) \{[\s\S]*?gap: 10px; width: 100%; min-height: 32px;[\s\S]*?font-size: 13\.5px;/
  );
});

test('the "…" menu fits without scrolling: no line under each waiting row, then lower rows; its scroll works beside the page', () => {
  const src = fs.readFileSync('src/content/helpful-ui.js', 'utf8');
  assert.match(src, /function packMoreMenu\(menu\)/);
  assert.match(src, /const merge = waiting >= 2;/);
  assert.doesNotMatch(src, /薄い字の項目は/);
  assert.match(src, /menu\.classList\.remove\('ytmls-menu-compact'\);/);
  // Decided as if 診断情報 were fully open, so opening or closing it never switches every row's height.
  assert.match(src, /const extra = details \? diagnosticsExtraHeight - shownNow : 0;/);
  assert.match(src, /const compact = body\.scrollHeight \+ Math\.max\(0, extra\) > room \+ 1;/);
  const lg = fs.readFileSync('extension/styles/liquid-glass.css', 'utf8');
  assert.match(lg, /\.ytmls-hints-merged \.ytmls-menu-hint\[data-common\] \{ display: none; \}/);
  assert.match(
    lg,
    /\.ytmls-menu-compact #ytmls-playback-menu > :is\(#ytmls-resync-button, #ytmls-track-offset-button\) \{ min-height: 28px !important; \}/
  );
  // The page scroll guard let the menu's own scrolling through (it stopped every wheel there).
  assert.match(
    fs.readFileSync('extension/page/player-depth-scroll-guard.js', 'utf8'),
    /#ytmls-more \.ytmls-more-body'\)/
  );
});

test('the empty-state text stays under the open "…" menu (the panel text, moved onto the copy); a pane still hides it', () => {
  const js = fs.readFileSync('extension/page/empty-width.js', 'utf8');
  assert.match(js, /part\.style\.translate = /);
  assert.match(js, /overlay\.style\.visibility = .hidden.;/);
  assert.match(js, /mark\('ytmls-lyrics-pane-open', paneOpen\)/);
  assert.match(js, /document\.addEventListener\?\.\('toggle',/);
  const css = fs.readFileSync('extension/styles/lyrics-position.css', 'utf8');
  assert.match(css, /html\.ytmls-lyrics-pane-open #ytmls-empty-width-overlay \{/);
  assert.doesNotMatch(css, /html\.ytmls-lyrics-menu-open #ytmls-empty-width-overlay/);
});
