import test from 'node:test';
import assert, {hasCode} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {featureSource, SETTINGS} from './sources.mjs';

const root = new URL('../', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');

// `font: 600 13px/1.4 inherit` is not valid CSS (a font shorthand cannot take `inherit` as its family):
// the browser drops the whole declaration, so the size, weight and line height did not apply.
test('CSS: no font shorthand with inherit as the family (the whole declaration would be dropped)', () => {
  const sheets = fs
    .readdirSync(new URL('extension/', root), {recursive: true})
    .map(name => name.replaceAll('\\', '/'))
    .filter(name => /\.(css|html)$/.test(name));
  assert.ok(sheets.length > 10, 'the folders were read');
  for (const name of sheets) {
    const text = read('extension/' + name).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of text.matchAll(/(?:^|[;{\s])font\s*:\s*([^;}]*)/g)) {
      const value = match[1].replace(/!important/, '').trim();
      assert.ok(!/\s(inherit|initial|unset)$/.test(value), `${name}: font: ${value}`);
    }
  }
});

test('package: the files copied next to the extension exist, and the versions agree', () => {
  const pack = read('scripts/package.cjs');
  // dist is where the package is written (made by npm run package, not in the repository).
  for (const match of pack.matchAll(/path\.join\(root, '([^']+)'\)/g)) {
    if (match[1] !== 'dist') assert.ok(fs.existsSync(new URL(match[1], root)), match[1]);
  }
  const version = JSON.parse(read('extension/manifest.json')).version;
  assert.equal(JSON.parse(read('package.json')).version, version);
  assert.match(read('README.md'), new RegExp(`badge/version-${version.replaceAll('.', '\\.')}-`), 'the README badge');
});

test('settings page: the text about the lyrics sources names no number that could go out of date', () => {
  const html = read('extension/popup/popup.html');
  assert.match(html, /チェックを外すと使いません。/);
  assert.doesNotMatch(html, /[0-9０-９]+つの入手先/);
});

test('preview tool: the script parses, and every scene only uses helpers it can reach', () => {
  const file = fileURLToPath(new URL('scripts/preview/preview.mjs', root));
  const result = spawnSync(process.execPath, ['--check', file], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  const src = read('scripts/preview/preview.mjs');
  // `frames` is defined inside the morph scene; no other scene may call it.
  const morph = src.indexOf("if (want('morph'))");
  const after = src.indexOf("if (want('candidates'))");
  assert.ok(morph > 0 && after > morph);
  assert.doesNotMatch(src.slice(after), /\bframes\(/, 'a scene after morph calls frames() (ReferenceError)');
});

test('backup file: a short name with the local date; the format name inside stays', () => {
  const src = read('extension/backup/backup.js');
  assert.match(
    src,
    /const name = `歌詞シンクロ-\$\{now\.getFullYear\(\)\}-\$\{two\(now\.getMonth\(\) \+ 1\)\}-\$\{two\(now\.getDate\(\)\)\}\.json`;/
  );
  assert.doesNotMatch(src, /toISOString\(\)\.slice\(0, 10\)/, 'not the UTC date');
  assert.match(src, /const BACKUP_FORMAT = "ytm-lyrics-sync-backup";/);
});

test('Apple-style controls: switch without a rim, chevron disclosure, timing stepper, flat main button', () => {
  const pages = read('extension/popup/popup.css');
  assert.doesNotMatch(pages, /0 0 0 3px rgb\(255 255 255 \/ \.13\)/, 'the switch track has no glass rim');
  const mac = read('extension/popup/popup.css');
  assert.match(mac, /\.link-row::after \{/);
  const timing = featureSource('timing');
  assert.match(timing, /<span class="ytmls-stepper" role="group"/);
  for (const delta of ['-500', '-100', '100', '500']) assert.ok(timing.includes(`data-delta="${delta}"`), delta);
  assert.match(timing, /class="ytmls-track-offset-reset-point"/);
  const glass = read('extension/styles/liquid-glass.css');
  assert.match(glass, /\.ytmls-tools-primary:not\(#_\) \{\n\s*border: 0 !important; color: #fff !important;/);
  assert.match(glass, /html #ytmls-tools-pane select:not\(#_\) \{\n\s*-webkit-appearance: none; appearance: none;/);
});

test('Settings page in System Settings style: blue accent, drag handles, data rows, grey value; fullscreen × and size capsule', () => {
  const mac = read('extension/popup/popup.css');
  assert.match(mac, /--accent: #0a84ff;/);
  assert.match(mac, /--accent: #007aff;/);
  const popup = read('extension/popup/provider-list.js');
  assert.match(popup, /handle\.className = "provider-handle";/);
  assert.doesNotMatch(popup, /provider-move/);
  assert.match(popup, /function startProviderDrag\(event, row, from\)/);
  assert.match(popup, /event\.key === "ArrowUp" \? index - 1 : event\.key === "ArrowDown" \? index \+ 1/);
  const html = read('extension/popup/popup.html');
  assert.match(html, /<div class="settings-group data-group">/);
  assert.match(html, /<span id="savedDataSummary" class="row-value">/);
  assert.equal(
    (
      html.match(
        /class="setting-row link-row"\s+href="..\/backup\/backup\.html(?:#dataManager)?"\s+data-backup-view/g
      ) || []
    ).length,
    2
  );
  assert.match(mac, /#trackingPositionValue \{[^}]*grid-area: 1 \/ 2;[^}]*color: var\(--mac-sub\)/);
  assert.match(featureSource('practice'), /close\.setAttribute\('aria-label','閉じる'\);close\.innerHTML='<svg/);
  assert.match(read('extension/styles/liquid-glass.css'), /html #ytmls-fullscreen \.ytmls-full-group:not\(#_\) \{/);
});

test('Lyrics panes: Mac dialog button order, red delete actions, a plain file button', () => {
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /\{className: 'ytmls-manual-form'\}, fields, submit, auto\)/);
  assert.match(panel, /\{className: 'ytmls-edit-actions'\}, deleteSelectedLines, reset, close, save\)/);
  assert.match(
    panel,
    /\{className: 'ytmls-edit-actions'\}, remove, \.\.\.chooseFile, paneCloseButton\('ytmls-tools-secondary'\), save\)/
  );
  assert.equal((panel.match(/ytmls-tools-secondary ytmls-tools-destructive/g) || []).length, 2);
  assert.match(
    panel,
    /paneButton\('ファイルを選択…', 'ytmls-tools-secondary ytmls-actions-end', \(\) => input\.click\(\)\)/
  );
  assert.match(panel, /className: 'ytmls-local-lrc-file',\s*hidden: true,/);
  assert.match(
    read('src/content/readings.js'),
    /\{className: 'ytmls-reading-actions'\}, pillField\('ruby', reading\), reset, save\)/
  );
  assert.match(read('extension/styles/liquid-glass.css'), /> \.ytmls-actions-end \{ margin-left: auto; \}/);
});

test('Last Apple touches: quiet settings ×, plain backup reminder, small reset and test buttons', () => {
  assert.match(
    read('extension/styles/style.css'),
    /border: 0; border-radius: 999px; background: rgb\(118 118 128 \/ \.24\); color: rgb\(235 235 245 \/ \.6\);/
  );
  const html = read('extension/popup/popup.html');
  assert.match(
    html,
    /<div class="reset-row"><button id="musicGlassReset" type="button" class="update-check-button" disabled>/
  );
  assert.match(html, /id="providerTestButton" class="update-check-button"/);
  const mac = read('extension/popup/popup.css');
  assert.match(mac, /#backupReminder \{/);
  assert.match(mac, /#backupReminder::before \{/);
  assert.match(
    read('extension/popup/settings-search.js'),
    /'\.setting-row, \.provider-test, #providerList, \.reset-row'/
  );
});

test('No-lyrics view: buttons stay visible, quiet wording; update notice and settings notes', () => {
  const ew = read('extension/page/empty-width.js');
  assert.match(
    ew,
    /const textParts = el => \[\.\.\.el\.children\]\.filter\(child => child\.id !== 'ytmls-empty-actions'\);/
  );
  assert.doesNotMatch(ew, /source\.style\.opacity = '0'/);
  assert.match(ew, /copy\.style\.removeProperty\('opacity'\)/);
  const t = featureSource('timing');
  assert.match(t, /listNote\("searching", "歌詞を探しています…", ""\)/);
  assert.match(t, /listNote\("empty", "この曲の歌詞はありません", STATE\.statusText/);
  assert.doesNotMatch(read('extension/page/content.js'), /refreshSearchingSubtext/);
  assert.doesNotMatch(read('extension/styles/lyrics-position.css'), /\.ytmls-empty-main \{font-size:inherit;\}/);
  assert.match(
    read('extension/styles/style.css'),
    /background: rgb\(255 255 255 \/ \.1\); box-shadow: inset 0 0 0 \.5px rgb\(255 255 255 \/ \.18\);/
  );
  const html = read('extension/popup/popup.html');
  assert.doesNotMatch(html, /style="margin-bottom:9px;"/);
  // Every group alike: a heading, the rows, then a note where there is something to say. A row has a name
  // and one line under it, and its control is called by that name.
  assert.doesNotMatch(html, /section-description|<details|style="/);
  const rows = html.split(/<div class="(?:setting-row|provider-test)\b/).slice(1);
  assert.ok(rows.length > 30, `${rows.length} rows`);
  for (const row of rows) {
    const [, id, name] = row.match(/<label class="label" for="(\w+)">([^<]+)<\/label>/) || [];
    if (!id) continue;
    assert.equal((row.match(/<div class="hint">[^<]+<\/div>/g) || []).length, 1, name);
    const spoken = row.match(/<input type="checkbox"[^>]*aria-label="([^"]+)"/);
    if (spoken) assert.equal(spoken[1], name);
  }
  assert.match(html, /<div class="settings-group prefetch-group">/);
});

test('The "…" menu like Apple\'s menus: ✓ items, an A A A size palette, "…" on items that open a pane', () => {
  const practice = featureSource('practice');
  assert.match(practice, /check\.className='ytmls-menu-check';/);
  assert.doesNotMatch(practice, /ytmls-menu-switch'/, 'no switch knob in the menu');
  const lens = read('extension/shared/switch-lens.js');
  assert.doesNotMatch(lens, /ytmls-menu-switch-row/, 'nothing to hold or slide in the menu');
  const css = read('extension/styles/liquid-glass.css');
  assert.match(
    css,
    /html #ytmls-more \.ytmls-size-presets > button\[data-size="40"\]:not\(#_\)::after \{ font-size: 19px; \}/
  );
  assert.match(css, /#ytmls-more \.ytmls-track-health \{ display: none !important; \}/);
  const panel = featureSource('lyrics-panel');
  for (const label of ['歌詞を検索…', '歌詞を編集…', '歌詞を追加…', '設定…']) {
    assert.ok(hasCode(panel, `"${label}"`), label);
  }
  assert.match(read('src/content/readings.js'), /button\.textContent = 'ふりがなを編集…';/);
});

test('Panes from the "…" menu: titled as the menu items, round fields for 歌詞を検索, short button names', () => {
  const panel = featureSource('lyrics-panel');
  // With a short note beside the title where there is something to say.
  for (const call of [
    "openToolsPane('manual', '歌詞を検索')",
    "openToolsPane('edit', '歌詞を編集', '行を消すときも、改行は残してください。')",
    "openToolsPane('local', '歌詞を追加', 'LRC形式の歌詞を貼り付けます。')"
  ]) {
    assert.ok(hasCode(panel, call), call);
  }
  assert.match(panel, /\{className: 'ytmls-tools-heading', textContent: title\}/);
  assert.match(panel, /const fields = panelPart\('div', \{className: 'ytmls-pill-fields'\}\);/);
  assert.match(
    panel,
    /const titleInput = addField\('song', '曲名',[^;]*;\s*const artistInput = addField\('artist', 'アーティスト',/
  );
  assert.match(panel, /className: 'ytmls-tools-primary', textContent: '検索'/);
  assert.match(panel, /const remove = paneButton\('歌詞を削除…',/);
  const readings = read('src/content/readings.js');
  assert.match(readings, /openToolsPane\('readings', 'ふりがなを編集'\)/);
  assert.match(readings, /reset\.setAttribute\('aria-label', '自動の読みに戻す'\);\s*reset\.hidden = true;/);
  assert.match(featureSource('timing'), /<div class="ytmls-track-offset-heading">タイミング調整<\/div>/);
  const css = read('extension/styles/liquid-glass.css');
  assert.match(css, /html\.ytmls-lyrics-menu-open #ytmls-reading-status \{ display: none !important; \}/);
  assert.match(css, /#ytmls-tools-pane \.ytmls-pill-field \{ position: relative; display: block;/);
});

test('Small panes: 歌詞を検索 on one line, 言葉を探す just its field, 自動検出に戻す only after a search by hand; furigana preview not spread', () => {
  const panel = featureSource('lyrics-panel');
  const css = read('extension/styles/liquid-glass.css');
  assert.match(panel, /auto\.hidden = !searchedInfo\._manualSearch;/);
  assert.match(css, /\.ytmls-manual-form > button\[hidden\]:not\(#_\) \{ display: none; \}/);
  assert.match(css, /#ytmls-tools-pane > \.ytmls-manual-form \{ grid-template-columns: minmax\(0, 1fr\) auto;/);
  assert.match(css, /#ytmls-tools-pane\[data-mode="find"\] > \.ytmls-tools-heading \{ position: absolute; width: 1px;/);
  assert.match(panel, /lyricsToolsPaneEl\.dataset\.mode = mode;/);
  const style = read('extension/styles/style.css');
  assert.match(style, /\.ytmls-reading-preview ruby \{ ruby-align: center; \}/);
  assert.match(style, /\.ytmls-reading-preview rt \{ font-size: \.48em; \}/);
});

test('ふりがなを編集: the line large between ‹ and ›, pressing it lists the lines; typed readings stay while looking at other lines; Enter saves', () => {
  const src = read('src/content/readings.js');
  const css = read('extension/styles/liquid-glass.css');
  assert.match(src, /\{className: 'ytmls-reading-stage'\}, preview, place, lineSelect\)/);
  assert.match(
    css,
    /html #ytmls-tools-pane #ytmls-reading-line:not\(#_\) \{ position: absolute; inset: 0;[^}]*opacity: 0;/
  );
  assert.match(src, /step\('前の行', -1\)[\s\S]*step\('次の行', 1\)/);
  assert.match(src, /drafts\.set\(lineIndex\(\), reading\.value\);/);
  assert.match(src, /if \(drafts\.has\(lineIndex\(\)\)\) reading\.value = drafts\.get\(lineIndex\(\)\);/);
  assert.match(src, /loadedEntries = entries = next;\s*drafts\.delete\(lineIndex\(\)\);/);
  assert.match(src, /if \(event\.key !== 'Enter' \|\| event\.isComposing \|\| event\.keyCode === 229\) return;/);
});

test('The "…" menu is short: the readings as four tiles, the other items two to a row, groups without headings', () => {
  const css = read('extension/styles/liquid-glass.css');
  const panel = featureSource('lyrics-panel');
  assert.match(
    css,
    /#ytmls-more \.ytmls-menu-group \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/
  );
  assert.match(css, /#ytmls-more #ytmls-practice-controls \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(panel, /group\.setAttribute\('aria-label', title\);/, 'named for screen readers');
  assert.equal((panel.match(/className: 'ytmls-menu-label'/g) || []).length, 1);
});

test('歌詞候補 pane: titled as its button, only the best candidate says おすすめ; short timing note', () => {
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /openToolsPane\(\s*'candidates',\s*'歌詞候補',/);
  assert.match(panel, /candidateButton\(candidate, candidate\.id === bestId\)/);
  assert.doesNotMatch(panel, /おすすめ \$\{score\}/);
  const timing = featureSource('timing');
  assert.match(timing, /const TAP_NOTE_DEFAULT = 'どの行の歌い出しでも、何回でも押せます。';/);
  assert.match(timing, /aria-description="曲の途中からずれるとき、ここから先を別に合わせます">\+ 今の位置で区切る</);
});

// Outside review (2026-12-15): the word glow left on a line after moving on, and sung words left on
// lines that come round again after a jump back.
test('leaving a line clears its current word; jumping back un-sings the lines in between', async () => {
  const vm = await import('node:vm');
  const word = (...classes) => {
    const set = new Set(classes);
    const style = new Map();
    return {
      classList: {remove: (...n) => n.forEach(x => set.delete(x)), contains: n => set.has(n)},
      has: n => set.has(n),
      style: {removeProperty: n => style.delete(n), setProperty: (n, v) => style.set(n, v), get: n => style.get(n)}
    };
  };
  const line = words => ({
    querySelectorAll: sel => words.filter(w => sel.split(',').some(s => w.has(s.trim().slice(1))))
  });
  const l0 = [word('ytmls-word-sung'), word('ytmls-word-sung')];
  const l1 = [word('ytmls-word-sung'), word('ytmls-word-current', 'ytmls-word-long')];
  const l2 = [word('ytmls-word-sung'), word('ytmls-word-current')];
  const c = vm.createContext({STATE: {}});
  vm.runInContext(read('src/content/tracking.js'), c);
  // Moving on from line 1 to line 2: line 1 keeps its sung words, loses the current word's glow.
  c.clearWordStates([line(l0), line(l1), line(l2)], 1, 2);
  assert.equal(l1[1].has('ytmls-word-current'), false);
  assert.equal(l1[1].has('ytmls-word-long'), false);
  assert.equal(l1[0].has('ytmls-word-sung'), true);
  // Jumping back from line 2 to line 0: lines 1 and 2 are not sung any more.
  l1[0] = word('ytmls-word-sung');
  c.clearWordStates([line(l0), line(l1), line(l2)], 2, 0);
  assert.equal(l2[0].has('ytmls-word-sung'), false);
  assert.equal(l2[1].has('ytmls-word-current'), false);
  assert.equal(l1[0].has('ytmls-word-sung'), false);
  assert.equal(l2[0].style.get('--ytmls-word-progress'), '0%');
  assert.equal(l0[0].has('ytmls-word-sung'), true, 'the line jumped to is left to the normal update');
});

test('outside review fixes: a failed update check says so; one Better Lyrics sign-in at a time; fade-out pauses first; no look-ahead on repeat-one', () => {
  const check = read('extension/popup/update-check.js');
  assert.doesNotMatch(check, /if \(latest\.version\) delete latest\.error;/);
  assert.match(
    check,
    /\} else if \(latest\.error\) say\('確認できませんでした。時間をおいてもう一度お試しください。'\);/
  );
  assert.match(
    read('extension/background/update-service.js'),
    /next = \{\.\.\.\(latest \|\| \{\}\), checkedAt: Date\.now\(\), error: true\};/
  );
  const providers = read('src/content/providers.js');
  assert.match(providers, /let betterLyricsJwtPending = null;/);
  assert.match(providers, /if \(\(res\.status === 401 \|\| res\.status === 403\) && authAttempt === 0\) continue;/);
  const bridge = read('extension/page/player-bridge.js');
  assert.match(
    bridge,
    /stopFade\(false\);\s*try \{ document\.getElementById\('movie_player'\)\?\.pauseVideo\?\.\(\); \} catch \(_\) \{\}\s*if \(media\) volumeBackOncePaused\(media, normal\);/
  );
  assert.match(
    read('src/content/lyrics-prefetch.js'),
    /if \(typeof outroRepeatsOne === 'function' && outroRepeatsOne\(\)\) \{ prefetchState\.waiting = 'repeat-one'; return; \}/
  );
  assert.match(
    read('src/content/lyrics-storage.js'),
    /globalThis\.addEventListener\?\.\("pagehide", flushPendingLyricsCache\);/
  );
  // Fullscreen mirrors only the current row's words from the panel, so it clears its own rows too.
  assert.match(
    featureSource('practice'),
    /typeof clearWordStates==='function'\)clearWordStates\(list\.children,before,index\);/
  );
});

test('Better Lyrics: three searches at once share one sign-in', async () => {
  const vm = await import('node:vm');
  let challenges = 0;
  let verifies = 0;
  const c = vm.createContext({
    STATE: {},
    console,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    chrome: {storage: {local: {get: (k, cb) => cb({}), set: (o, cb) => cb && cb()}}}
  });
  vm.runInContext(read('src/content/providers.js'), c);
  Object.assign(c, {
    trackKeyWanted: () => true,
    providerStatus() {},
    refreshSearchingSubtext() {},
    getTurnstileToken: async () => {
      challenges++;
      await new Promise(r => setTimeout(r, 20));
      return 'challenge';
    },
    fetchJson: async () => {
      verifies++;
      return {ok: true, data: {jwt: 'a.eyJleHAiOjk5OTk5OTk5OTl9.b'}};
    }
  });
  const jwts = await Promise.all([
    c.getBetterLyricsJwt('song'),
    c.getBetterLyricsJwt('song'),
    c.getBetterLyricsJwt('next')
  ]);
  assert.deepEqual(jwts, Array(3).fill('a.eyJleHAiOjk5OTk5OTk5OTl9.b'));
  assert.equal(challenges, 1);
  assert.equal(verifies, 1);
});

test('Better Lyrics: a failed sign-in is not tried again for a minute, and a begun one serves the next song', async () => {
  const vm = await import('node:vm');
  let now = 1000000;
  let answer = null;
  let challenges = 0;
  let wanted = 'first';
  const saved = {};
  const c = vm.createContext({
    STATE: {},
    console,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Date: {now: () => now},
    atob,
    chrome: {
      storage: {local: {get: ([key], cb) => cb({[key]: saved[key]}), set: (o, cb) => cb(Object.assign(saved, o))}}
    }
  });
  vm.runInContext(read('src/content/providers.js'), c);
  Object.assign(c, {
    trackKeyWanted: key => key === wanted,
    providerStatus() {},
    getTurnstileToken: async () => {
      challenges++;
      await new Promise(r => setTimeout(r, 10));
      return answer;
    },
    fetchJson: async () => ({ok: true, data: {jwt: 'a.eyJleHAiOjk5OTk5OTk5OTl9.b'}})
  });
  // No answer: the one that waited for it does not wait once more, and nor does the next song.
  assert.deepEqual(await Promise.all([c.getBetterLyricsJwt('first'), c.getBetterLyricsJwt('first')]), [null, null]);
  now += 59000;
  assert.equal(await c.getBetterLyricsJwt('first'), null);
  assert.equal(challenges, 1);
  // A song that is gone asks for nothing, and does not count as a failure.
  now += 2000;
  assert.equal(await c.getBetterLyricsJwt('gone'), null);
  assert.equal(challenges, 1);
  // The song changes during the sign-in: the next one gets it.
  answer = 'challenge';
  const first = c.getBetterLyricsJwt('first');
  await new Promise(r => setTimeout(r, 2));
  wanted = 'second';
  assert.equal(await c.getBetterLyricsJwt('second'), 'a.eyJleHAiOjk5OTk5OTk5OTl9.b');
  await first;
  assert.equal(challenges, 2);
});

test('backup page: さらに表示 is the last row of the song list and looks pressable', () => {
  const html = read('extension/backup/backup.html');
  assert.match(
    html,
    /<div id="savedTracks"><\/div>\s*<button type="button" id="loadMoreTracks" class="row more" hidden>/,
    'inside the list group'
  );
  assert.match(
    read('extension/backup/data-manager.js'),
    /left > MORE_TRACKS \? `さらに\$\{MORE_TRACKS\}曲を表示（残り\$\{left\}曲）` : `残りの\$\{left\}曲を表示`;/
  );
  const css = read('extension/backup/backup-page.css');
  assert.match(css, /\.more \{[^}]*cursor: pointer;/);
  assert.match(css, /\.more:hover \{/);
  assert.match(css, /\.link-button \{[^}]*cursor: pointer;/);
});

test('pane buttons: labels centred both ways; the main button as wide as キャンセル, with a Mac default button finish', () => {
  const css = read('extension/styles/liquid-glass.css');
  assert.match(
    css,
    /> button:not\(#_\) \{\n\s*display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;\n\s*height: 36px;/
  );
  assert.match(css, /\.ytmls-tools-primary:not\(#_\) \{\n\s*min-width: 84px;/);
});

test('pane pop-up menus open as a Mac-style list (customizable select), solid so the lyric glow does not show through', () => {
  const css = read('extension/styles/liquid-glass.css');
  assert.match(
    css,
    /@supports \(appearance: base-select\) \{\n\s*html #ytmls-tools-pane select:not\(#_\), html #ytmls-tools-pane select:not\(#_\)::picker\(select\) \{ appearance: base-select; \}/
  );
  assert.match(css, /background: rgb\(38 36 44\) !important; color: #f2f2f4;/);
  assert.match(
    css,
    /html #ytmls-tools-pane select option:not\(#_\):is\(:hover, :focus-visible\) \{ background: var\(--lg-accent\); color: #fff;/
  );
});

test('labels centred by their ink (ink-center.js): loaded everywhere, measures the real baseline, quiet while nothing changes', () => {
  const js = read('extension/shared/ink-center.js');
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.ok(
    manifest.content_scripts.some(c => c.js?.includes('shared/ink-center.js')),
    'on YouTube Music'
  );
  assert.match(read('extension/popup/popup.html'), /<script src="..\/shared\/ink-center\.js"><\/script>/);
  assert.match(read('extension/backup/backup.html'), /<script src="..\/shared\/ink-center\.js"><\/script>/);
  assert.match(
    js,
    /const font = `\$\{style\.fontStyle\} \$\{style\.fontWeight\} 100px \$\{style\.fontFamily\}`;/,
    'measured at 100px'
  );
  assert.match(
    js,
    /probe\.style\.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';/,
    'the baseline read from the page'
  );
  // The baseline ends on a whole pixel of the screen (125%, 150%…), a menu still growing is measured at its
  // full size, and neighbours (閉じる and 保存) share one line: one sample letter for each kind of text.
  assert.match(js, /const text = JAPANESE\.test\(label\) \? '国' : 'H';/);
  assert.match(js, /const wanted = height \/ 2 \+ \(job\.ink\.up - job\.ink\.down\) \/ 2;/);
  assert.match(
    js,
    /Math\.round\(\(Math\.round\(wanted \* devicePixelRatio\) \/ devicePixelRatio - baseline\) \* 100\) \/ 100;/
  );
  assert.match(js, /const scale = \(box\.offsetHeight && boxRect\.height \/ box\.offsetHeight\) \|\| 1;/);
  assert.match(js, /if \(ratio === devicePixelRatio\) return;/, 'another zoom measures again');
  for (const name of [
    '.ytmls-full-av > button',
    '.ytmls-full-lyrics-switch',
    '#ytmls-reload-notice .ytmls-reload-go',
    '.ytmls-menu-value',
    '.ytmls-am-pill > span',
    '.ytmls-am-album-actions'
  ]) {
    assert.ok(js.includes(name), name);
  }
  assert.match(js, /observer\.takeRecords\(\);/, 'its own probes do not call it again');
  assert.match(js, /if \(!onYouTubeMusic\) \{ watch\(document\.body\); return; \}/, 'not the whole YouTube Music page');
  // Whole-code check: the panel goes inside YouTube Music's lyrics tab (not the body), a button shown
  // by its own hidden attribute counts, and a label over two lines loses an earlier move.
  assert.match(
    js,
    /if \(node\.nodeType === 1 && node\.matches\(ROOTS\) && !watched\.has\(node\)\) \{ schedule\(\); return; \}/
  );
  assert.match(js, /\}\)\.observe\(document\.body, \{childList: true, subtree: true\}\);/);
  assert.match(js, /record\.target\.matches\?\.\(ANY\) \|\| record\.target\.querySelector\?\.\(ANY\)/);
  assert.match(js, /if \(rects\.length > 1\) return \{top: 0\};/);
  // All probes in at once, read, out (one layout), and a label measured before is not measured again.
  assert.match(
    js,
    /const probes = jobs\.map\(\(job, i\) => \(?job && job\.ink \? pairs\[i\]\[0\]\.appendChild\(makeProbe\(\)\) : null\)?\);\s*const baselines = probes\.map/
  );
  assert.match(js, /if \(known && known\.key === key\) return \{top: known\.top\};/);
  assert.match(
    js,
    /addEventListener\?\.\('loadingdone', \(\) => \{ inks\.clear\(\); measured = new WeakMap\(\); schedule\(\); \}\);/,
    'a font arriving measures again'
  );
});

test('a fade-out finished in a hidden tab puts the volume back once only (no listener left for a later pause)', () => {
  const bridge = read('extension/page/player-bridge.js');
  assert.match(bridge, /if \(done\) return;\s*done = true;\s*media\.removeEventListener\('pause', putBack\);/);
  // Both ends of a fade-out (seen or in a hidden tab) use the same one.
  assert.equal(bridge.match(/volumeBackOncePaused\(media, normal\);/g).length, 2);
});

test('word fill keeps going across words timed by the character; the outline is drawn per word, not over the whole line', () => {
  const tracking = read('src/content/tracking.js');
  const c = vm.createContext({STATE: {}, performance});
  vm.runInContext(tracking, c);
  const words = [{time: 1}, {time: 1.04}, {time: NaN}, {time: 2}];
  assert.deepEqual(
    [0.9, 0.94, 0.98, 1.5, 1.93, 1.94].map(t => c.sungWordIndex({words}, t)),
    [-1, 0, 1, 1, 1, 3],
    'the next word taken as the fill reaches it (the first one too: with it left out, a second word starting within the look-ahead was taken over a first one not started yet)'
  );
  assert.match(
    read('extension/styles/style.css'),
    /#ytmls-panel \.ytmls-line\.ytmls-active:not\(:has\(\.ytmls-word\)\),\s*#ytmls-fullscreen \.ytmls-full-line\.active:not\(:has\(\.ytmls-word\)\) \{ filter: var\(--ytmls-line-outline\); \}/,
    'lyrics timed by the line keep the outline'
  );
  assert.match(tracking, /const joinedIn = Number\.isFinite\(previousEnd\) && start - previousEnd < 0\.05;/);
  const css = read('extension/styles/style.css');
  assert.doesNotMatch(
    css,
    /#ytmls-fullscreen \.ytmls-full-line\.active \{ filter: brightness\(\.94\) drop-shadow/,
    'no filter over the whole current line'
  );
  assert.match(
    css,
    /\.ytmls-word \{ text-shadow: none !important; filter: drop-shadow\(0 0 0 transparent\) drop-shadow\(0 0 0 transparent\) var\(--ytmls-line-outline\) !important; \}/
  );
  assert.match(
    read('extension/styles/lyrics-motion.css'),
    /drop-shadow\(0 0 20px rgba\(255, 255, 255, \.38\)\) var\(--ytmls-line-outline\) !important;/
  );
});

test("closing fullscreen: the page cover's shadow waits until the flying cover has landed", () => {
  const practice = featureSource('practice');
  assert.match(
    practice,
    /const landingBox=landing\?\.closest\('#song-image'\);landingBox\?\.setAttribute\('data-ytmls-landing',''\);/
  );
  assert.match(practice, /landingBox\?\.removeAttribute\('data-ytmls-landing'\);\};/);
  assert.match(
    read('extension/styles/apple-shell.css'),
    /#song-image\[data-ytmls-landing\]::before \{ opacity: 0 !important; transition: none !important; \}/
  );
});

test('outside review v3.8.4-dev: failed setting saves go back, backup asks in the page, inactive Mac screen rests, small fixes', () => {
  const popup = read('extension/popup/popup.js');
  assert.match(popup, /function saveSetting\(control, key, values, show\) \{/);
  assert.doesNotMatch(
    popup,
    /addEventListener\("change", \(\) => chrome\.storage\.sync\.set\(/,
    'every switch goes through saveSetting'
  );
  const backup = read('extension/backup/backup.js');
  assert.doesNotMatch(
    backup,
    /バックアップファイルが保存されたことを確認できましたか/,
    'no dialog right after the download'
  );
  // Written out: the reminder starts from 0 again by itself, with no button to press (only once the file
  // is there: tests/backup-download.test.mjs).
  assert.match(backup, /if \(await YTMLSBackupDownload\.save\(blob, name, exportStartedAt\)\) \{/);
  assert.doesNotMatch(backup, /保存できました/);
  assert.match(read('extension/page/apple-shell.js'), /if \(inactiveCleaned && !fullscreenAmbient\) return;/);
  assert.match(read('extension/page/player-bridge.js'), /watchedMedia\?\.removeEventListener\(type, publishNow\);/);
  const bg = read('extension/background/background.js');
  assert.match(
    bg,
    /const FETCH_METHODS = \['GET', 'HEAD', 'POST'\];[\s\S]*if \(!FETCH_METHODS\.includes\(method\)\) return fetchFailure\('blocked method'\);/
  );
  assert.match(read('extension/page/empty-width.js'), /^\s{2}let appLayout = null;$/m);
});

test('outside review v2: the progress loop keeps its timer and frame ids apart; music glass rests while the theme is off', () => {
  const shell = read('extension/page/apple-shell.js');
  assert.match(
    shell,
    /progressTimer = setTimeout\(\(\) => \{ progressTimer = 0; progressFrame = requestAnimationFrame\(progressLoop\); \}, 200\);/
  );
  assert.match(shell, /if \(!progressFrame && !progressTimer\) progressFrame = requestAnimationFrame\(progressLoop\);/);
  assert.match(
    read('extension/page/music-glass.js'),
    /settings\.musicGlassArtwork && themeEnabled\(\)\) update\(\); \}, 8000\);/
  );
});

test('the lyrics tool pane grows and shrinks on a spring, with a setting to turn it off', () => {
  const js = read('src/content/pane-resize.js');
  assert.ok(JSON.parse(read('src/content-order.json')).includes('pane-resize.js'));
  assert.match(
    featureSource('lyrics-panel'),
    /if \(typeof watchPaneResize === "function"\) watchPaneResize\(lyricsToolsPaneEl\);/
  );
  assert.match(js, /if \(STATE\.paneResizeMotion === false \|\| !STATE\.enabled\) return false;/);
  assert.match(js, /ytmls-extra-motion-disabled/, 'animations off');
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(
    js,
    /if \(!from \|\| Math\.abs\(to - from\) < 2 \|\| !paneResizeAllowed\(\)\) return;/,
    'not on opening (from 0), not for tiny changes'
  );
  // The glass surfaces' own spring, animate() guarded, and nothing while it opens or closes.
  assert.match(js, /easing: glassMorphEasing\(\)/);
  assert.doesNotMatch(js, /easing: ['"`]linear\(/);
  assert.match(js, /try \{ animation = pane\.animate\(/);
  assert.match(js, /if \(pane\.dataset\.morphing\) \{ running\?\.cancel\(\);/);
  assert.match(read('extension/popup/popup.html'), /id="paneResizeMotionToggle"[^>]*checked/);
  assert.ok(SETTINGS.spec('paneResizeMotion'));
});

test('opening and closing the lyrics tool pane: the lyrics slide with the glass, the follow-up scroll done inside the slide', () => {
  const js = read('src/content/pane-resize.js');
  assert.match(
    featureSource('lyrics-panel'),
    /if \(typeof watchPaneMorph === "function"\) watchPaneMorph\(lyricsToolsPaneEl\);/
  );
  assert.match(js, /observe\(pane, \{attributes: true, attributeFilter: \['data-morphing'\]\}\)/);
  assert.match(
    js,
    /pane\.style\.setProperty\('display', 'none'\);\s*before = mark\.getBoundingClientRect\(\)\.top;/,
    'opening: measured as if the pane were not there'
  );
  assert.match(
    js,
    /scrollCurrentLineIntoView\(line, 'auto'\);\s*const now = mark\.getBoundingClientRect\(\)\.top;/,
    'the realignment counted before the slide starts'
  );
  assert.match(js, /\{duration: GLASS_MORPH_OPEN_MS, easing: glassMorphEasing\(\)\}/);
  assert.match(
    js,
    /if \(!state \|\| !paneResizeAllowed\(\) \|\| !pane\.parentElement\) return;/,
    'off with the same setting'
  );
});

test('lyrics timed by the character: only the word being sung fades its filter (not every word of the line at each new line)', () => {
  const css = read('extension/styles/style.css');
  assert.match(
    css,
    /\.ytmls-word:not\(\.ytmls-word-current\):not\(\.ytmls-word-sung\),\s*html:not\(\.ytmls-extra-motion-disabled\) :is\(#ytmls-panel\[data-tracking-mode\] \.ytmls-line:not\(\.ytmls-active\), #ytmls-fullscreen\[data-tracking-mode\] \.ytmls-full-line:not\(\.active\)\) \.ytmls-word \{ transition-property: color, transform; \}/
  );
});

test('fullscreen lyrics: once open, YouTube Music underneath is not drawn; drawn again before the artwork flies back', () => {
  const practice = featureSource('practice');
  assert.match(
    practice,
    /box\.stillTimer=setTimeout\(\(\)=>\{if\(practiceFullscreen===box&&!box\.inert\)document\.documentElement\.classList\.add\('ytmls-fullscreen-still'\);autoScrollUntil=performance\.now\(\)\+400;\},700\);/,
    'after the opening flight'
  );
  assert.match(
    practice,
    /clearTimeout\(box\.stillTimer\); document\.documentElement\.classList\.remove\('ytmls-fullscreen-still'\);/,
    'at the start of closing'
  );
  const close = practice.slice(
    practice.indexOf('function closePracticeFullscreen'),
    practice.indexOf('flyPracticeCover(box, false)')
  );
  assert.match(close, /ytmls-fullscreen-still/, 'before the artwork measures where to land');
  assert.match(
    read('extension/styles/style.css'),
    /html\.ytmls-fullscreen-still body > ytmusic-app \{ content-visibility: hidden; \}/
  );
});

test('behind the fullscreen lyrics the panel rests: no measuring of its lines, no transitions; put back in place on closing; diagnostics name the build', () => {
  assert.match(
    read('src/content/tracking.js'),
    /if \(document\.documentElement\.classList\.contains\("ytmls-fullscreen-still"\)\) \{ pendingReturnToCurrent = true; return false; \}/
  );
  assert.match(
    featureSource('practice'),
    /if \(typeof scheduleTrackingRealignment === 'function'\) scheduleTrackingRealignment\(\);/
  );
  assert.match(
    read('extension/styles/style.css'),
    /html\.ytmls-fullscreen-still #ytmls-panel :is\(\.ytmls-line, \.ytmls-word\) \{ transition: none !important; animation: none !important; \}/
  );
  assert.match(
    featureSource('lyrics-panel'),
    /getManifest\(\)\.version_name \|\| chrome\.runtime\.getManifest\(\)\.version/
  );
});

test("fullscreen mirror: the list and each row's words looked up once, not at every frame; only lines around the current one fade their blur", () => {
  const practice = featureSource('practice');
  assert.match(practice, /if\(!box\.fullList\?\.isConnected\)box\.fullList=box\.querySelector\('\.ytmls-full-list'\);/);
  assert.match(practice, /const source=practiceRowWords\(original\),target=practiceRowWords\(row\);/);
  assert.match(
    read('extension/styles/style.css'),
    /#ytmls-fullscreen \.ytmls-full-line:not\(\.active\):not\(\.ytmls-near\):not\(\.ytmls-middle\) \{ transition-property: transform, opacity; \}/
  );
});

// The browser draws a title under the mouse, where the pointer hides it, and its place cannot be chosen:
// a name for screen readers goes in aria-label, and anything to be read goes on the page.
test('no hover texts (title) on anything the extension draws', () => {
  const names = ['src/', 'extension/'].flatMap(dir =>
    fs
      .readdirSync(new URL(dir, root), {recursive: true})
      .map(name => dir + name.replaceAll('\\', '/'))
      .filter(name => /\.(js|html)$/.test(name) && !/vendor\/|page\/(content|apple-shell)\.js$/.test(name))
  );
  assert.ok(names.length > 40, 'the folders were read');
  for (const name of names) {
    const text = read(name);
    assert.doesNotMatch(text, /<[a-z][^<>]*\stitle="/, name + ': title in HTML');
    assert.doesNotMatch(
      text,
      /setAttribute\('title'|AttrIfChanged\([^;]*'title'/,
      name + ': title set as an attribute'
    );
    assert.doesNotMatch(
      text,
      /\b(?:button|link|pill|row|handle|control|status|close|frame|lyric|badge)\.title = /,
      name + ': title set on an element'
    );
    assert.doesNotMatch(
      text,
      /className: '[^']*',(?:\s*textContent: '[^']*',)?\s*title: /,
      name + ': title among the properties'
    );
  }
});

test('the volume number stays left of the pointer, and the next-song card clear of it', () => {
  const controls = read('src/apple-shell/controls.js');
  assert.match(controls, /beside === 'left'\) leftPx = Math\.max\(8, x - 14 - tipEl\.offsetWidth\)/);
  assert.match(controls, /beside: pointed && 'left'/);
  assert.match(read('src/apple-shell/now-playing.js'), /rect\.bottom \+ 16/);
});

test('screens: nothing lies over the last line, and the no-lyrics text and its buttons share one middle', () => {
  const shell = read('extension/styles/apple-shell.css');
  // The next-song card is 84px high and stands 136px (or 9vh) above the window's end in fullscreen.
  assert.match(shell, /padding-bottom: max\(22vh, 9vh \+ 110px\);/);
  assert.match(shell, /padding-bottom: max\(22vh, 246px\);/);
  const ew = read('extension/page/empty-width.js');
  assert.match(ew, /actions\.style\.translate = `\$\{Math\.round\(across\)\}px`;/);
  assert.match(ew, /querySelector\('#ytmls-empty-actions'\)\?\.style\.removeProperty\('translate'\)/);
});
