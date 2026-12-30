import test from 'node:test';
import assert from './assert.mjs';
import fs from 'node:fs';
import {featureSource} from './sources.mjs';
const src = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('candidates button: the count stays a grey badge, also once the search ended with nothing', () => {
  const js = featureSource('lyrics-panel');
  const css = src('extension/styles/liquid-glass.css');
  assert.match(
    js,
    /const none = count === 0 && !STATE\.isSearching && !STATE\.hasLyricsResult && !!STATE\.lastTrackKey;/
  );
  assert.match(js, /'data-state', none \? "none" : \(?count === 0 \? "searching" : "found"\)?/);
  assert.match(js, /歌詞が見つかりませんでした/);
  // The search's end (setStatus) refreshes the badge.
  assert.match(
    js,
    /if \(statusEl\) statusEl\.textContent = text;\s*\/\/[^\n]*\n\s*if \(typeof candidateButtonEl !== "undefined" && candidateButtonEl\) updateLyricsToolsUi\(\);/
  );
  // A red 0 read as an error: no colour of its own for "none" any more.
  assert.doesNotMatch(css, /\[data-state="none"\] \.ytmls-count \{/);
});

test('candidates pane: a quiet list, one line each (name, おすすめ and detail at the right, round pin button)', () => {
  const js = featureSource('lyrics-panel');
  const css = src('extension/styles/liquid-glass.css');
  assert.match(
    js,
    /className: 'ytmls-recommendation-badge',\s*textContent: 'おすすめ'\s*\}/,
    'only the word, on the best candidate (no score)'
  );
  assert.match(js, /\{className: 'ytmls-candidate-sub'\}/);
  assert.match(js, /paneButton\('', 'ytmls-candidate-pin'[\s\S]*'aria-label', pinned \? `\$\{source\}の固定を解除`/);
  assert.match(css, /\.ytmls-candidate-pin \{\s*flex: 0 0 30px/);
  assert.match(css, /\.ytmls-candidate-text \{\s*flex: 1 1 auto;\s*flex-direction: row;/);
  assert.match(
    js,
    /if \(best\) \{[\s\S]{0,140}sub\.prepend\(panelPart\('span', \{className: 'ytmls-recommendation-badge'/
  );
  // Decided in one place: older looks were left under the present one, each beaten by the next.
  const all = fs
    .readdirSync(new URL('../extension/styles/', import.meta.url))
    .map(name => src('extension/styles/' + name))
    .join('\n');
  assert.equal(all.match(/(?<!\+ )\.ytmls-candidate-row \{/g).length, 1);
  assert.equal(
    all.match(/\.ytmls-recommendation-badge \{/g).length,
    2,
    "its own colour, and the row's on the chosen one"
  );
});

test("歌詞の中を探す: the typed letters take the panes' colour (black on dark glass before), and every match is marked", () => {
  const css = src('extension/styles/style.css');
  const js = featureSource('lyrics-panel');
  assert.match(
    css,
    /#ytmls-tools-pane :is\(input\[type="text"\], input\[type="search"\], [^{]*\{[^}]*color: var\(--ytmls-text\);/
  );
  assert.match(js, /for \(let at = lineKey\.indexOf\(key\); at >= 0; at = lineKey\.indexOf\(key, from\)\)/);
});

test('line under the pointer: clear to read at any distance, its time inside the plate, none once the pointer is hidden', () => {
  const css = src('extension/styles/style.css');
  assert.match(
    css,
    /#ytmls-fullscreen:not\(\.ytmls-full-idle:not\(\.ytmls-full-pointer\)\) \.ytmls-full-line:not\(\.active\):hover \{\s*filter: none !important;\s*opacity: 0?\.85 !important;/
  );
  assert.match(css, /#ytmls-panel \.ytmls-line\[data-time\]:hover::before \{\s*top: calc\(var\(--ytmls-time-top,/);
  assert.match(
    css,
    /#ytmls-fullscreen\.ytmls-full-idle:not\(\.ytmls-full-pointer\) \.ytmls-full-line\[data-time\]:hover::after \{\s*content: none;/
  );
});

test("red buttons under the pointer: darker (the pane's light is over them too), and deleting stays red", () => {
  const css = src('extension/styles/liquid-glass.css');
  for (const name of ['tools-primary', 'track-offset-tap'])
    assert.match(css, new RegExp(`\\.ytmls-${name}:not\\(#_\\):hover[^{]*\\{\\s*filter: brightness\\(0\\.86\\);`));
  assert.match(css, /\.ytmls-tools-destructive:not\(#_\):hover:not\(:disabled\) \{\s*color: #ffb8b2 !important;/);
});

test('lyrics text fields open at the first line', () => {
  const js = featureSource('lyrics-panel');
  assert.match(js, /function focusFromTop\(textarea\) \{\s*textarea\.setSelectionRange\(0, 0\);/);
  assert.equal(js.match(/focusFromTop\(textarea\);/g).length, 2);
});

test('lyrics edit pane: after a save that failed, 元の歌詞に戻す is pressable only with a saved edit to undo', () => {
  const js = featureSource('lyrics-panel');
  assert.match(js, /finally \{\s*save\.disabled = false;\s*reset\.disabled = !savedEdit;/);
  assert.match(js, /reset\.disabled = !savedEdit;\s*\/\/ 保存 at the right end/);
});

test('word lift: the sung word glides up a little (transform, not top), not with animations off or without motion', () => {
  const css = src('extension/styles/style.css');
  assert.match(
    css,
    /html:not\(\.ytmls-extra-motion-disabled\) :is\(#ytmls-panel\[data-tracking-mode="auto"\] \.ytmls-line\.ytmls-active, #ytmls-fullscreen\[data-tracking-mode="auto"\] \.ytmls-full-line\.active\) \.ytmls-word:is\(\.ytmls-word-current, \.ytmls-word-sung\) \{ transform: translateY\(-\.06em\); \}/
  );
  assert.match(css, /\.ytmls-word \{ display: inline-block; white-space: pre-wrap; transform: none;/);
  assert.doesNotMatch(css, /\.ytmls-word[^{]*\{[^}]*\btop: -\.06em/);
  assert.match(
    css,
    /prefers-reduced-motion: reduce\)[^}]*\{\s*html :is\(#ytmls-panel \.ytmls-line, #ytmls-fullscreen \.ytmls-full-line\) \.ytmls-word \{ transform: none !important; \}/
  );
});

test('Better Lyrics old door: after a 401/403 it is not asked again for 6 hours', () => {
  const js = src('src/content/providers.js');
  assert.match(
    js,
    /if \(!trackKeyWanted\(trackKey\) \|\| Date\.now\(\) < betterLyricsLegacyBlockedUntil\) return null;/
  );
  assert.match(
    js,
    /if \(res\.status === 401 \|\| res\.status === 403\) \{ betterLyricsLegacyBlockedUntil = Date\.now\(\) \+ 6 \* 3600 \* 1000; return null; \}/
  );
});

test('今の歌詞に戻る: the glass pill style never keeps it shown once hidden', () => {
  const css = fs.readFileSync(new URL('../extension/styles/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(css, /#ytmls-helpful > button\.ytmls-tool-button\[hidden\] \{ display: none !important; \}/);
});

test('fullscreen: 閉じる and A−/A+ show only with the pointer near them (or keyboard focus)', () => {
  const js = featureSource('practice');
  const css = src('extension/styles/style.css');
  assert.match(js, /const PRACTICE_NEAR_PX=120;/);
  assert.match(
    js,
    /setNear\('nearSize',near\(toolbar,e\.clientX,e\.clientY\)\);setNear\('nearClose',near\(close,e\.clientX,e\.clientY\)\|\|Boolean\(box\.moreMenu&&near\(box\.moreMenu,e\.clientX,e\.clientY\)\)\|\|Boolean\(box\.queueButton&&near\(box\.queueButton,e\.clientX,e\.clientY\)\)\|\|Boolean\(box\.queue\)\)/
  );
  assert.match(
    js,
    /addEventListener\('pointerleave',\(\)=>\{setNear\('nearSize',false\);setNear\('nearClose',false\);\}\)/
  );
  assert.match(css, /#ytmls-fullscreen \.ytmls-full-size \{ --show:0; --show-time:\.8s; pointer-events:none;/);
  assert.match(css, /#ytmls-fullscreen \.ytmls-full-corner \{ --show:0;/);
  assert.match(
    css,
    /#ytmls-fullscreen\[data-near-close="true"\] \.ytmls-full-corner, #ytmls-fullscreen \.ytmls-full-corner:has\(:focus-visible\) \{ --show:1; --show-time:\.2s; \}/
  );
  // Not :focus-within: a button pressed with the mouse keeps focus, and the corner stayed shown.
  assert.doesNotMatch(css, /\.ytmls-full-(?:corner|size):focus-within/);
});

test("searching shows Apple's activity indicator (eight spokes stepping round), also small beside the status", () => {
  const js = featureSource('timing');
  const ui = src('src/content/helpful-ui.js');
  const css = src('extension/styles/style.css');
  assert.match(js, /for \(let i = 0; i < 8; i\+\+\) spinner\.appendChild\(document\.createElement\("i"\)\);/);
  assert.match(js, /searching\.append\(createActivitySpinner\(\), text\);/);
  assert.match(ui, /const busy = createActivitySpinner\(true\);/);
  assert.match(css, /animation: ytmls-spin \.8s steps\(8, end\) infinite;/);
  assert.doesNotMatch(css, /border-top-color: rgba\(var\(--ytmls-ink\), 0\.98\);/);
});

test('word-synced lines keep Japanese line-breaking: a word starting with ー、。っ」 stays with the one before', () => {
  const js = featureSource('timing');
  const css = src('extension/styles/style.css');
  assert.match(js, /const LYRIC_NO_LINE_START = \/\^\[ー/);
  assert.match(js, /group\.className = "ytmls-word-keep";/);
  assert.match(css, /\.ytmls-word-keep \{ white-space: nowrap; \}/);
});
