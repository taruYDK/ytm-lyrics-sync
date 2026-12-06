import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('candidates button: a soft red badge once the search ended with nothing; grey while searching', () => {
  const js = src('src/content/lyrics-panel.js'), css = src('extension/liquid-glass.css');
  assert.match(js, /const none = count === 0 && !STATE\.isSearching && !STATE\.hasLyricsResult && !!STATE\.lastTrackKey;/);
  assert.match(js, /'data-state', none \? "none" : \(count === 0 \? "searching" : "found"\)/);
  assert.match(js, /歌詞が見つかりませんでした/);
  // The search's end (setStatus) refreshes the badge.
  assert.match(js, /if \(statusEl\) statusEl\.textContent = text;\s*\/\/[^\n]*\n\s*if \(typeof candidateButtonEl !== "undefined" && candidateButtonEl\) updateLyricsToolsUi\(\);/);
  assert.match(css, /\[data-state="none"\] \.ytmls-count \{\s*background: rgb\(255 100 90 \/ \.42\)/);
});

test('candidates pane: a quieter list (score under the name, round pin button with a tooltip)', () => {
  const js = src('src/content/lyrics-panel.js'), css = src('extension/liquid-glass.css');
  assert.match(js, /badge\.textContent = `おすすめ \$\{score\}`;/);
  assert.match(js, /sub\.className = "ytmls-candidate-sub";/);
  assert.match(js, /pinButton\.textContent = "";\s*pinButton\.title = isPinned \? "固定を解除"/);
  assert.match(css, /\.ytmls-candidate-pin \{\s*flex: 0 0 34px/);
});

test('word lift: the sung word rises a little, not in lightweight mode, without motion, or in reading mode', () => {
  const css = src('extension/style.css');
  assert.match(css, /html:not\(\.ytmls-lyrics-motion-lightweight\):not\(\.ytmls-extra-motion-disabled\) :is\(#ytmls-panel\[data-tracking-mode="auto"\] \.ytmls-line\.ytmls-active, #ytmls-fullscreen\[data-tracking-mode="auto"\] \.ytmls-full-line\.active\) \.ytmls-word:is\(\.ytmls-word-current, \.ytmls-word-sung\) \{ top: -\.06em; \}/);
  assert.match(css, /prefers-reduced-motion: reduce\)[^}]*\{\s*html :is\(#ytmls-panel \.ytmls-line, #ytmls-fullscreen \.ytmls-full-line\) \.ytmls-word \{ top: 0 !important; \}/);
});

test('Better Lyrics old door: after a 401/403 it is not asked again for 6 hours', () => {
  const js = src('src/content/providers.js');
  assert.match(js, /if \(!trackKeyWanted\(trackKey\) \|\| Date\.now\(\) < betterLyricsLegacyBlockedUntil\) return null;/);
  assert.match(js, /if \(res\.status === 401 \|\| res\.status === 403\) \{ betterLyricsLegacyBlockedUntil = Date\.now\(\) \+ 6 \* 3600 \* 1000; return null; \}/);
});

test('今の歌詞に戻る: the glass pill style never keeps it shown once hidden', () => {
  const css = fs.readFileSync(new URL('../extension/liquid-glass.css', import.meta.url), 'utf8');
  assert.match(css, /#ytmls-helpful > button\.ytmls-tool-button\[hidden\] \{ display: none !important; \}/);
});
