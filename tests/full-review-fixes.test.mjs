import test from 'node:test';
import assert, {countCode, withoutSpaces} from './assert.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import {featureSource, SETTINGS} from './sources.mjs';
const PROVIDER_HELPERS =
  "function trackKeyWanted(k){return Boolean(k)&&(k===STATE.lastTrackKey||Boolean(STATE.prefetchKeys&&STATE.prefetchKeys.has(k)));}function providerStatus(k,t){if(k===STATE.lastTrackKey&&typeof setStatus==='function')setStatus(t);}\n";
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('TTML: the space between word spans stays with the words', () => {
  const Node = {ELEMENT_NODE: 1, TEXT_NODE: 3};
  const span = (text, begin) => ({
    nodeType: 1,
    localName: 'span',
    textContent: text,
    children: [],
    childNodes: [],
    getAttribute: name => (name === 'begin' ? begin : name === 'end' ? String(Number(begin) + 0.5) : null)
  });
  const textNode = value => ({nodeType: 3, nodeValue: value});
  const c = vm.createContext({Node});
  vm.runInContext(read('src/content/lyrics-parser.js'), c);
  const p = {childNodes: [span('Hello', '1'), textNode(' '), span('world', '1.5'), textNode('  \n ')]};
  const words = [];
  c.collectTimedSpans(p, false, words);
  assert.deepEqual(
    words.map(w => w.text),
    ['Hello ', 'world ']
  );
  assert.equal(
    words
      .map(w => w.text)
      .join('')
      .trim(),
    'Hello world'
  );
  // Syllables written next to each other stay joined.
  const syllables = [];
  c.collectTimedSpans({childNodes: [span('beau', '1'), span('ti', '1.2'), span('ful', '1.4')]}, false, syllables);
  assert.equal(syllables.map(w => w.text).join(''), 'beautiful');
});

test('lyrics cache keeps the candidate id that saved edits are stored under', () => {
  const c = vm.createContext({
    STATE: {lyricsCache: new Map()},
    setTimeout: () => 1,
    clearTimeout() {},
    chrome: {storage: {local: {set() {}}}},
    providerConfigSignature: () => 'sig',
    lyricCandidateIdentity: () => 'rebuilt'
  });
  vm.runInContext(read('src/content/lyrics-storage.js'), c);
  c.rememberLyricsInCache('song', {lines: [{time: 1, text: 'a'}], syncLevel: 'line', _candidateId: 'raw-id'});
  assert.equal(c.STATE.lyricsCache.get('song')._candidateId, 'raw-id');
  c.rememberLyricsInCache('other', {lines: [{time: 1, text: 'b'}], syncLevel: 'line'});
  assert.equal(c.STATE.lyricsCache.get('other')._candidateId, 'rebuilt');
});

test("lyrics cache takes in other tabs' additions and removals", () => {
  const c = vm.createContext({
    STATE: {
      lyricsCache: new Map([
        ['mine', {lines: [{}], ts: 5}],
        ['gone', {lines: [{}], ts: 1}]
      ])
    },
    setTimeout: () => 1,
    clearTimeout() {},
    chrome: {storage: {local: {set() {}}}}
  });
  vm.runInContext(read('src/content/lyrics-storage.js'), c);
  c.mergeLyricsCacheChange({
    oldValue: {gone: {lines: [{}]}, mine: {lines: [{}], ts: 5}},
    newValue: {mine: {lines: [{}], ts: 2}, theirs: {lines: [{}], ts: 9}}
  });
  assert.deepEqual([...c.STATE.lyricsCache.keys()].sort(), ['mine', 'theirs']);
  assert.equal(c.STATE.lyricsCache.get('mine').ts, 5, 'a newer entry of this tab is kept');
});

test('Better Lyrics SSE: multi-line data is joined per the spec, keeping spaces inside values', () => {
  const synced = [];
  const c = vm.createContext({
    STATE: {},
    URLSearchParams,
    parseLRC: text => {
      synced.push(text);
      return [{time: 1, text}];
    },
    parseTTML: () => ({lines: [], syncLevel: 'none'}),
    parseInlineTimedLrc: () => ({lines: [], syncLevel: 'none'}),
    lyricsLanguageFit: () => 0,
    inferTrackLanguage: () => 'en',
    setStatus() {},
    refreshSearchingSubtext() {}
  });
  vm.runInContext(PROVIDER_HELPERS + read('src/content/providers.js'), c);
  // One event split over three data lines, the last one without the optional space.
  const raw =
    'event: provider\ndata: {"provider":"lrclib",\ndata:   "results": {"synced": "[00:01.00]  a  b  "}\ndata:}\n\n';
  const result = c.parseBetterLyricsSse(raw, {title: 't', artist: 'a'});
  assert.ok(result, 'the event is read');
  assert.deepEqual(synced, ['[00:01.00]  a  b  ']);
});

test('lyric edits from another tab apply to the song shown here', () => {
  const source = read('src/content/settings.js');
  assert.match(source, /editsForShownChanged && lyricsToolsPaneMode !== "edit"/);
  assert.match(source, /applyLyricsResult\(candidate\.result, info, STATE\.lastTrackKey, STATE\.searchGeneration\)/);
  assert.match(source, /mergeLyricsCacheChange\(changes\[LYRICS_CACHE_STORAGE_KEY\]\)/);
});

test('full screen: closing stops the idle timer and the scroll frame', () => {
  const now = read('src/content/fullscreen-now.js');
  assert.match(now, /clearTimeout\(box\.idleTimer\);\n[\s\S]{0,240}if \(box\.inert\) return;/);
  assert.match(now, /box\.idleTimer = setTimeout\(\(\) => \{\n   if \(box\.inert \|\| !box\.isConnected\) return;/);
  assert.doesNotMatch(now, /practiceFullscreen !== box \|\| seeking/);
  const practice = featureSource('practice');
  assert.match(
    practice,
    /clearTimeout\(box\.idleTimer\|\|0\); box\.idleTimer=0; box\.nowCenterObserver\?\.disconnect\(\); box\.nowCenterObserver=null; clearTimeout\(box\.hintTimer\|\|0\); clearTimeout\(box\.stillTimerCorners\|\|0\); delete box\.dataset\.hint; cancelAnimationFrame\(box\.scrollFrame\|\|0\); box\.scrollFrame=0;/
  );
  // The romaji cache already has a limit like the other caches.
  assert.match(practice, /practiceRomajiCache\.size>300\)practiceRomajiCache\.delete/);
});

test('outro card: a countdown bar fills up to the end of the song with one transform animation', () => {
  const outro = read('src/content/outro-next.js');
  assert.match(outro, /bar\.className = 'ytmls-outro-next-bar'/);
  assert.match(
    outro,
    /\[\{transform: 'scaleX\(0\)'\}, \{transform: 'scaleX\(1\)'\}\], \{duration: total \* 1000, easing: 'linear', fill: 'both'\}/
  );
  assert.match(outro, /\['play', 'pause', 'seeked', 'ratechange'\]/);
  assert.match(outro, /if \(!on\) \{ clearOutroNext\(\);/);
  assert.match(outro, /function clearOutroNext\(\) \{ outroNextSong = null;[^}]*watchOutroCountdown\(null\);/);
  const css = read('extension/styles/lyrics-motion.css');
  assert.match(css, /\.ytmls-outro-next-bar \{[^}]*transform-origin: left center; transform: scaleX\(0\);/);
});

test("fullscreen: a new song's lyrics replace the old ones, which drift up and fade", () => {
  const practice = featureSource('practice');
  assert.match(practice, /\{transform:'translateY\(-12px\)',opacity:0\}\],\{duration:PRACTICE_LEAVE_MS/);
  assert.match(
    practice,
    /const songChanged=box\.renderedLines\?\.length>0&&STATE\.lines!==box\.renderedLines&&\(!STATE\.lines\.length\|\|STATE\.displayedVideoId!==box\.renderedVideoId\);/
  );
  assert.match(practice, /if\(left\)box\.staggeredFor=null;/);
  assert.match(
    read('extension/styles/lyrics-motion.css'),
    /\.ytmls-full-list-leaving \{[^}]*position: absolute;[^}]*pointer-events: none;/
  );
});

test('fullscreen: a song without lyrics after an outro does not keep the outro dimming', () => {
  const practice = featureSource('practice');
  assert.match(
    practice,
    /if\(!STATE\.lines\.length\)\{markFullscreen\(box,'outro','false'\);if\(typeof nextSongDue==='function'&&nextSongDue\(\)\)placeOutroNextCards\(\);return false;\}/
  );
  // The leaving copy starts as faint as the list was.
  assert.match(practice, /ghost\.animate\(\[\{transform:'translateY\(0\)',opacity\},/);
});

test('outro card: hiding the overflow for the bar does not let the panel squash the card', () => {
  assert.match(read('extension/styles/lyrics-motion.css'), /\.ytmls-outro-next \{ overflow: hidden; flex: none; \}/);
});

test('close crosses leave whole pixels on each side (an odd gap drew them half a pixel off centre)', () => {
  const glass = read('extension/styles/liquid-glass.css');
  const style = read('extension/styles/style.css');
  assert.match(
    glass,
    /\.ytmls-full-close:not\(#_\) \{\n  display: grid; place-items: center; box-sizing: border-box; width: 36px; height: 36px;/
  );
  assert.match(glass, /\.ytmls-full-close:not\(#_\) svg \{ display: block; width: 12px; height: 12px; \}/);
  assert.match(glass, /\.ytmls-track-offset-close\):not\(#_\) svg \{ width: 12px; height: 12px; \}/);
  assert.match(style, /\.ytmls-settings-close svg \{ display: block; width: 10px; height: 10px; \}/);
});

test('words at rest have no transform (a zero one gave each of a thousand words a layer of its own)', () => {
  const style = read('extension/styles/style.css');
  assert.match(style, /\.ytmls-word \{ display: inline-block; white-space: pre-wrap; transform: none; transition:/);
  assert.doesNotMatch(style, /\.ytmls-word \{[^}]*transform: translateY\(0\)/);
});

test('fullscreen: no :has() on the view (any change inside made the browser restyle every lyric)', () => {
  const css = [
    'extension/styles/style.css',
    'extension/styles/apple-shell.css',
    'extension/styles/liquid-glass.css',
    'extension/styles/lyrics-motion.css',
    'extension/styles/music-glass.css'
  ]
    .map(read)
    .join('\n');
  // (A :has() on one line, such as .ytmls-full-line:not(:has(.ytmls-word)), only checks that line.)
  assert.doesNotMatch(css, /#ytmls-fullscreen(?:[.#[][^\s{,>]*)?:has\(/);
  assert.doesNotMatch(css, /#ytmls-fullscreen:is\([^)]*:has\(/);
  assert.doesNotMatch(read('src/content/fullscreen-now.js'), /box\.matches\(':has\(/);
  assert.match(
    read('src/content/fullscreen-now.js'),
    /if \(el\.dataset\[name\] !== value\) el\.dataset\[name\] = value;[\s\S]*setDataIfNew\(box, 'playing', String\(playing\)\);/
  );
  // The marks on the view are written only when they change; the return button is placed once.
  const practice = featureSource('practice');
  assert.match(
    practice,
    /function markFullscreen\(box,name,value\)\{if\(box\.dataset\[name\]!==value\)box\.dataset\[name\]=value;\}/
  );
  assert.match(practice, /if\(box\.dataset\.browsing!=='true'\)\{box\.dataset\.browsing='true';placeReturn\(\);\}/);
  // The panel's list scrolling by itself behind the view is not taken for someone scrolling.
  assert.match(
    read('src/content/tracking.js'),
    /if \(document\.documentElement\.classList\.contains\("ytmls-fullscreen-still"\)\) return;\n      if \(performance\.now\(\) <= autoScrollUntil \|\| Math\.abs\(list\.scrollTop - list\.ytmlsPlaced\) < 1\) return;/
  );
});

test('buttons: a press near the edge still clicks though the button shrinks (pointer capture), dragging well off cancels', () => {
  const springs = read('extension/page/button-springs.js');
  assert.match(springs, /try \{ el\.setPointerCapture\(event\.pointerId\); entry\.held = true; \} catch \(_\) \{\}/);
  assert.match(springs, /try \{ el\.releasePointerCapture\(event\.pointerId\); \} catch \(_\) \{\}/);
  // Measured at rest size, before the press shrinks it.
  assert.match(springs, /const w = r\.width \/ \(sx \|\| 1\), h = r\.height \/ \(sy \|\| 1\)/);
  // YouTube Music's play button: the icon shrinks, not the button.
  assert.match(
    read('extension/styles/extra-motion.css'),
    /#play-pause-button:active yt-icon \{ transform:scale\(\.91\); \}/
  );
});

test('共通設定に戻す: on the line of the heading (the menu keeps its size), not pressable once every switch is back to the common settings', () => {
  const c = vm.createContext({});
  const src = featureSource('practice');
  const start = src.indexOf('function practiceSettingDiffers');
  const end = src.indexOf('function savePracticeMenuSetting');
  vm.runInContext(
    'var practiceGlobal = {fontSize: 32, readingJapanese: true, readingEnglish: true, showTranslation: false, fontSizePerSong: false};' +
      src.slice(start, end),
    c
  );
  assert.equal(c.practiceSettingDiffers('showRomaji', false), false);
  assert.equal(c.practiceSettingDiffers('showRomaji', true), true);
  assert.equal(c.practiceSettingDiffers('readingJapanese', true), false);
  assert.equal(c.practiceSettingDiffers('readingJapanese', false), true);
  assert.equal(c.practiceSettingDiffers('showTranslation', false), false);
  assert.equal(c.practiceSettingDiffers('fontSize', 40), false, 'sizes count only while they are per song');
  c.practiceGlobal.fontSizePerSong = true;
  assert.equal(c.practiceSettingDiffers('fontSize', 40), true);
  c.practiceGlobal.readingJapanese = false;
  assert.equal(c.practiceSettingDiffers('readingJapanese', false), false, 'off for every song in the settings');
  assert.match(src, /if\(!practiceSettingDiffers\(key,value\)\)delete settings\[key\];/);
  assert.match(
    src,
    /const nothing=!Object\.entries\(mine\)\.some\(\(\[key,value\]\)=>practiceSettingDiffers\(key,value\)\);const off=!ready\|\|nothing;/
  );
  assert.match(
    read('extension/styles/liquid-glass.css'),
    /#ytmls-practice-controls > \.ytmls-menu-reset:disabled \{ visibility: hidden; \}/,
    'its place is kept'
  );
});

test('fullscreen: 閉じる and A−/A+ show faintly just after opening, then fade', () => {
  const practice = featureSource('practice');
  const css = read('extension/styles/style.css');
  assert.match(
    practice,
    /box\.hintTimer=setTimeout\(\(\)=>\{if\(practiceFullscreen!==box\|\|box\.inert\)return;box\.dataset\.hint='true';\n  box\.hintTimer=setTimeout\(\(\)=>\{delete box\.dataset\.hint;\},2400\);\},600\);/
  );
  assert.match(
    css,
    /#ytmls-fullscreen\[data-hint="true"\] :is\(\.ytmls-full-corner, \.ytmls-full-size\) \{ --show:\.5;/
  );
});

test('fullscreen corners: the glass buttons fade themselves (black at first, then suddenly grey glass)', () => {
  const tidy = file => read(`extension/styles/${file}.css`).replace(/\s+/g, ' ');
  const glass = tidy('liquid-glass');
  assert.match(glass, /\{ opacity: var\(--show\) !important; backdrop-filter: var\(--lg-backdrop-pill\) !important;/);
  // 今の歌詞に戻る beside them too, and no blur for those who turned Windows' 透明効果 off.
  assert.match(
    glass,
    /\.ytmls-full-return, \.ytmls-full-corner > #ytmls-more > \.ytmls-more-dots-button \):not\(#_\):not\(#_\) \{ opacity: var/
  );
  assert.match(glass, /\):not\(#_\):not\(#_\):not\(#_\) \{ backdrop-filter: none !important; \}/);
  // Not faded on what holds them, nor blurred on a layer inside: nothing would be behind that layer.
  assert.doesNotMatch(glass, /\.ytmls-full-group:not\(#_\)::after/);
  for (const css of [tidy('style'), tidy('apple-shell')])
    for (const [, body] of css.matchAll(/\.ytmls-full-(?:size|corner)\)?(?::has\([^{]*\))? \{([^}]*)\}/g))
      assert.doesNotMatch(body, /opacity/);
});

test('fullscreen idle: the controls fade, a hairline shows the progress, and idle starts without moving the mouse', () => {
  const now = read('src/content/fullscreen-now.js');
  const shell = read('extension/styles/apple-shell.css');
  assert.match(now, /box\.nowTimeline = fullscreenNowPart\('div', 'ytmls-full-timeline',/);
  assert.match(
    shell,
    /#ytmls-fullscreen\.ytmls-full-mac\.ytmls-full-idle :is\(\.ytmls-full-progress, \.ytmls-full-transport, \.ytmls-full-foot, \.ytmls-full-next, \.ytmls-full-star\) \{ opacity: 0; pointer-events: none;/
  );
  assert.match(shell, /#ytmls-fullscreen\.ytmls-full-idle > \.ytmls-full-timeline \{ opacity: 1;/);
  // The first wake() runs while the view is built, before it is the open view: it must still start the timer.
  assert.doesNotMatch(now, /if \(practiceFullscreen !== box\) return;/);
});

test('lyric lines: resting the mouse on one shows the time it jumps to', () => {
  const practice = featureSource('practice');
  const css = read('extension/styles/style.css');
  assert.match(practice, /time=playbackTimeForLyricsTime\(time,duration\)/);
  assert.match(practice, /function lyricLineTimeLabel\(seconds\)/);
  assert.match(css, /\[data-time\]:hover::after \{\n    content: attr\(data-time\);/);
});

test('lyrics timed by the line: the line being sung fills from left to right, with its furigana', () => {
  const timing = featureSource('timing');
  const tracking = read('src/content/tracking.js');
  const readings = read('src/content/readings.js');
  const css = read('extension/styles/style.css');
  assert.match(timing, /box\.className = "ytmls-line-text";/);
  assert.match(timing, /div\.appendChild\(lyricLineTextBox\(line\.text\)\);/);
  assert.match(tracking, /function updateLineFill\(lineIndex, currentTime, fill = true\)/);
  assert.match(tracking, /if \(idx >= 0\) updateLineFill\(idx, adjustedTime, lineFillOn\);/);
  assert.match(readings, /node\.classList\?\.contains\('ytmls-line-text'\)/);
  assert.match(
    readings,
    /putReadingParts\(row\.querySelector\?\.\(':scope > \.ytmls-line-text'\) \|\| row, text, 0, ranges\)/
  );
  assert.match(css, /box-decoration-break: slice;/);
  assert.match(
    featureSource('practice'),
    /function copyLineFill\(fill,copy\)[\s\S]*?copy\.style\.cssText=fill\.style\.cssText/
  );
});

test('timing: 歌い出しで押して合わせる moves the correction in effect by the gap to the nearest line start', () => {
  const timing = featureSource('timing');
  assert.match(timing, /class="ytmls-track-offset-add ytmls-track-offset-tap">歌い出しで押して合わせる</);
  assert.match(
    timing,
    /trackTimingAddPointEl = pop\.querySelector\('\.ytmls-track-offset-add:not\(\.ytmls-track-offset-tap\)'\);/
  );
  assert.match(timing, /const heard = Math\.max\(0, now - TAP_REACTION_SECONDS\);/);
  assert.match(timing, /const deltaMs = Math\.round\(\(best\.time - shown\) \* 1000\);/);
});

test('timing: 歌い出しで押して合わせる offers 元に戻す (back to the correction before the press, same song only)', () => {
  const timing = featureSource('timing');
  assert.match(timing, /undo\.textContent = '元に戻す';/);
  assert.match(timing, /if \(getTrackOffsetVideoId\(false\) !== videoId\) return false;/);
  assert.match(timing, /setCurrentTrackTimingPointOffset\(position, before\);\n      return true;/);
  // Pressed after the song changed: says it could not, instead of 元に戻しました.
  assert.match(timing, /tapNote\.textContent = result\.undo\(\)\n\s+\? `元に戻しました/);
  assert.match(timing, /'曲が変わったので、元に戻せませんでした。'/);
  // Another song plays: the note (and its 元に戻す) goes back to the explanation.
  assert.match(
    timing,
    /trackTimingTapVideoId !== getTrackOffsetVideoId\(false\)\) \{\n\s+trackTimingTapVideoId = "";\n\s+setTextIfChanged\(trackTimingTapNoteEl, TAP_NOTE_DEFAULT\);/
  );
});

test('歌詞の中を探す: lines with the word, width/case/kana-insensitive, pressing one plays from it', () => {
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /lyricsFindButtonEl = toolButton\("歌詞の中を探す", "find", renderLyricsFindPane\);/);
  assert.match(
    panel,
    /view: \[lyricsFindButtonEl\], fix: \[editLyricsButtonEl\], source: \[manualSearchButtonEl, localLyricsButtonEl\]/
  );
  const start = panel.indexOf('function lyricsFindKey');
  const end = panel.indexOf('function renderLyricsFindResults');
  const c = vm.createContext({});
  vm.runInContext(panel.slice(start, end), c);
  assert.equal(c.lyricsFindKey('ヒトツ'), c.lyricsFindKey('ひとつ'));
  assert.equal(c.lyricsFindKey('ＡＢＣ'), 'abc');
  assert.match(
    panel,
    /row\.addEventListener\("click", \(\) => \{ lyricsFindPressed = key; listEl\?\.children\[index\]\?\.click\(\); lyricsFindPressed = ""; \}\);/
  );
});

test('歌詞の中を探す: when other lyrics come while it is open, the results are found again in them', () => {
  const panes = read('src/content/lyrics-panes.js');
  const code = panes.slice(panes.indexOf('let lyricsFindLines'), panes.indexOf('function renderLyricsFindPane'));
  const element = () => ({
    children: [],
    append(...added) {
      this.children.push(...added);
    },
    replaceChildren() {
      this.children = [];
    },
    addEventListener(type, fn) {
      this.press = fn;
    }
  });
  const list = element();
  const pressed = [];
  const c = vm.createContext({
    STATE: {lines: [{text: '空', time: 1}]},
    LYRICS_FIND_MAX: 50,
    lyricsFindKey: text => text,
    editableLineText: line => line.text,
    getVideoElement() {},
    getAuthoritativeDuration() {},
    document: {createElement: element},
    listEl: {children: [0, 1].map(i => ({click: () => pressed.push(i)}))},
    lyricsToolsPaneMode: 'find',
    lyricsToolsPaneEl: {querySelector: name => (name === '.ytmls-find-input' ? {value: '空'} : list)}
  });
  vm.runInContext(code, c);
  c.renderLyricsFindResults(list, '空');
  const first = list.children[0];
  c.refreshLyricsFind();
  assert.equal(list.children[0], first, 'the same lyrics: left as they are');
  c.STATE.lines = [
    {text: '海', time: 1},
    {text: '空', time: 5}
  ];
  c.refreshLyricsFind();
  assert.equal(list.children.length, 1);
  list.children[0].press();
  assert.deepEqual(pressed, [1]);
  assert.match(
    read('src/content/lyrics-lines.js'),
    /function renderLines[\s\S]*?if \(typeof refreshLyricsFind === 'function'\) refreshLyricsFind\(\);/
  );
});

test('fullscreen without lyrics: the artwork and controls in the middle, a quiet note under them', () => {
  const practice = featureSource('practice');
  assert.match(
    practice,
    /updateFullscreenNoLyrics\(box,!STATE\.lines\.length&&\(!STATE\.isSearching\|\|Boolean\(box\.noLyrics\)\)\);/
  );
  // Moving between the two layouts glides (measured before and after, then let go).
  assert.match(practice, /el\.animate\(\[\{translate:`\$\{dx\}px \$\{dy\}px`\},\{translate:'0px 0px'\}\]/);
  assert.match(
    read('extension/styles/apple-shell.css'),
    /#ytmls-fullscreen\.ytmls-full-mac\[data-no-lyrics="true"\] \{\n  grid-template-columns:/
  );
});

test('文字の太さ・行の間隔: a setting each, on the page, ふつう unchanged', () => {
  const settings = read('src/content/settings.js');
  const css = read('extension/styles/style.css');
  assert.match(settings, /function applyLyricsTypeSettings\(\)/);
  assert.match(css, /html\[data-ytmls-lyrics-weight="light"\][^{]*\{ font-weight: 600 !important; \}/);
  assert.match(css, /html\[data-ytmls-lyrics-spacing="wide"\][^{]*\{ --ytmls-line-pad: 18px;/);
  assert.ok(SETTINGS.spec('lyricsWeight') && SETTINGS.spec('lyricsSpacing'));
});

test('button springs: with motion off, a press measures nothing (still() is checked first)', () => {
  const springs = read('extension/page/button-springs.js');
  const handler = springs.slice(springs.search(/document\.addEventListener\(\s*'pointerdown'/));
  const code = withoutSpaces(handler);
  const stops = code.indexOf('if(still())return');
  assert.ok(stops >= 0 && stops < code.indexOf('box=restingBox(el)'));
});

test('pane followers: opened and closed quickly, the slide before is stopped (it showed again after the new one)', () => {
  const pane = read('src/content/pane-resize.js');
  assert.match(pane, /const paneFollowerSlides = new WeakMap\(\);/);
  // Stopped after "before" was measured (where it shows now), before "now" (where it goes).
  const body = pane.slice(pane.indexOf('function slidePaneFollowers'), pane.indexOf('function watchPaneMorph'));
  const before = body.indexOf('before = mark.getBoundingClientRect().top;');
  const cancel = body.indexOf('paneFollowerSlides.get(el)?.cancel();');
  const now = body.indexOf('const now = mark.getBoundingClientRect().top;');
  assert.ok(before > 0 && before < cancel && cancel < now);
  assert.match(body, /pane\.style\.setProperty\('display', was, priority\)/);
});

test('full screen: with the controls faded, the artwork and title glide down to the middle', () => {
  const now = read('src/content/fullscreen-now.js');
  // What stays goes to the middle of the screen, measured only when something there changes size.
  assert.match(now, /box\.nowCenterObserver = new ResizeObserver\(\(\) => \{/);
  // As laid out, not as shown (a change while already down measured too short).
  assert.match(now, /down = \(box\.clientHeight - from - to\) \/ 2;/);
  assert.doesNotMatch(now, /head\.getBoundingClientRect\(\)\.bottom/);
  const css = read('extension/styles/apple-shell.css');
  assert.match(
    css,
    /\.ytmls-full-idle \.ytmls-full-now > \.ytmls-full-head \{\n  transform: translateY\(var\(--ytmls-idle-shift, 0px\)\)/
  );
  // Not in the compact layout, where the cover would come down over the lyrics: as strong as the rules
  // it takes back (with a weaker selector it lost, and the title lay on the lyrics).
  assert.match(
    css,
    /@media \(max-width: 860px\), \(max-height: 520px\) \{\n  #ytmls-fullscreen\.ytmls-full-mac\.ytmls-full-idle \.ytmls-full-now > \.ytmls-full-head,\n  #ytmls-fullscreen\.ytmls-full-mac\.ytmls-full-idle\[data-no-lyrics="true"\]\s*> \.ytmls-full-list \{\n    transform: none;/
  );
});

test('settings page: names say what they change, and the search also finds the old names (data-search)', () => {
  const html = read('extension/popup/popup.html');
  for (const name of [
    '歌詞の見た目',
    '歌詞のスクロール',
    '画面・背景・動き',
    '音・動画',
    '歌詞の入手先',
    'データ・更新',
    '歌っている行だけくっきり',
    '歌っている行を置く高さ'
  ]) {
    assert.ok(html.includes(name), name);
  }
  // The old names still find their setting.
  for (const old of [
    '現在行フォーカス',
    '追跡位置',
    '追跡に戻るまで',
    'ジャケット背景',
    '一時停止のフェード',
    '伸び縮み'
  ]) {
    assert.match(html, new RegExp(`data-search="[^"]*${old}`), old);
  }
  assert.match(read('extension/popup/settings-search.js'), /norm\(el\.dataset\.search\)\.includes\(q\)/);
});

test('setting 行ごとの歌詞を左から塗る: off, the line being sung lights up whole (the fill written before is taken off once)', () => {
  const tracking = read('src/content/tracking.js');
  assert.match(tracking, /const lineFillOn = STATE\.lineFill !== false;/);
  assert.match(
    tracking,
    /if \(!lineFillOn && lineFillLeft\) \{ clearLineFill\(children, -1\); lineFillLeft = false; \}/
  );
  assert.match(tracking, /if \(idx >= 0\) updateLineFill\(idx, adjustedTime, lineFillOn\);/);
  // Off, it only tells which row of a tall line is being sung; nothing is painted.
  assert.match(tracking, /followTallLine\(lineIndex, row, progress\);\s*if \(!fill\) return;/);
  assert.ok(SETTINGS.spec('lineFill'));
});

test("Mac-style screen: switched off and on again in the same place, the cover is fitted again (not left at YouTube Music's smaller size)", () => {
  const shell = read('extension/page/apple-shell.js');
  const body = shell.slice(shell.indexOf('function refreshMeasured'), shell.indexOf('function queueRefresh'));
  // The off branch forgets the last fit, so the next on-tick fits the page again.
  const off = shell.slice(shell.indexOf('function putPageBack'), shell.indexOf('function bridgeSideGap'));
  assert.match(off, /lastFitKey = '';\s*\}/);
  assert.match(body, /if \(!active\(\)\) \{\s*putPageBack\(\);\s*return;/);
  assert.match(body, /if \(fitKey !== lastFitKey\) \{ lastFitKey = fitKey; fitPlayerPage\(\); \}/);
  // The cover image itself is not swapped (its quality stays YouTube Music's own).
  assert.doesNotMatch(shell, /#song-image img[^\n]*\.src =/);
});

test("pinned lyrics: with the song's own lyrics too, the later choice is used; own lyrics have no pin and an old pinned copy of them is not used", () => {
  const search = read('src/content/track-search.js');
  assert.match(
    search,
    /Number\(pinnedEntry\.updatedAt \|\| 0\) > Number\(getLocalLyricsEntry\(info\.videoId\)\?\.updatedAt \|\| 0\)/
  );
  assert.match(
    search,
    /const savedResults = \(pinnedFirst \? \[pinnedResult, savedLocalResult\] : \[savedLocalResult, pinnedResult\]\)\.filter\(Boolean\);/
  );
  const storage = read('src/content/lyrics-storage.js');
  assert.match(storage, /if \(entry\?\.result\?\._providerKey === "local"\) return null;/);
  assert.match(storage, /candidate\.result\._providerKey === "local"\) \{\n      return \{ ok: false/);
  assert.match(
    featureSource('lyrics-panel'),
    /if \(candidate\.result\._providerKey !== 'local'\) \{\s*row\.append\(candidatePinButton\(/
  );
  // getPinnedLyricsEntry run on its own: a pinned copy of own lyrics reads as none.
  const start = storage.indexOf('function getPinnedLyricsEntry');
  const end = storage.indexOf('async function savePinnedLyricsCandidate');
  const c = vm.createContext({
    STATE: {
      pinnedLyrics: {
        a: {result: {lines: [{text: 'x'}], _providerKey: 'local'}},
        b: {result: {lines: [{text: 'y'}], _providerKey: 'lrclib'}}
      }
    }
  });
  vm.runInContext(storage.slice(start, end), c);
  assert.equal(c.getPinnedLyricsEntry('a'), null);
  assert.ok(c.getPinnedLyricsEntry('b'));
});

test('candidate pins: the list stays open and shows the change in place; unpinning goes to the best candidate found, without searching again', () => {
  const panel = featureSource('lyrics-panel');
  assert.match(panel, /function selectLyricsCandidate\(candidateId, keepOpen = false\)/);
  assert.match(panel, /if \(!keepOpen\) closeLyricsToolsPane\(\);/);
  assert.match(panel, /if \(sameSong\) selectLyricsCandidate\(candidate\.id, true\);[\s\S]{0,120}return sameSong;/);
  assert.match(
    panel,
    /selectLyricsCandidate\(best\.id, true\);\n\s+\/\/ Chosen for you again[^\n]*\n\s+STATE\.manualSelectedCandidateId = "";/
  );
  // Searching again only when nothing was found yet; drawn again once the controls are given back.
  assert.match(panel, /if \(!best\) \{\n\s+closeLyricsToolsPane\(\);\n\s+restartLyricsSearch/);
  assert.match(
    panel,
    /finally \{\s*candidateSaveBusy = false;[\s\S]{0,120}\}\s*if \(redraw\) refreshCandidatePane\(\);/
  );
});

test('candidate list: pressing another candidate keeps the list open (the ✓ moves there)', () => {
  const panel = featureSource('lyrics-panel');
  assert.match(
    panel,
    /paneButton\('', 'ytmls-candidate-item ytmls-candidate-select', \(\) => \{\n\s+if \(candidateSaveBusy\) return;\n\s+selectLyricsCandidate\(candidate\.id, true\);\n\s+refreshCandidatePane\(\);/
  );
  assert.doesNotMatch(panel, /selectLyricsCandidate\(candidate\.id\)\)/);
});

test("sharper cover: the same picture at 1200px for YouTube Music's sized addresses, offered through srcset once loaded (src left alone)", () => {
  const file = read('src/content/cover-sharpen.js');
  const start = file.indexOf('const SHARP_COVER_PX');
  const end = file.indexOf('let sharpCoverImg');
  const c = vm.createContext({});
  vm.runInContext(file.slice(start, end).replace('const SHARP_COVER_PX', 'var SHARP_COVER_PX'), c);
  assert.equal(
    c.largeCoverUrl('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj'),
    'https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj'
  );
  assert.equal(
    c.largeCoverUrl('https://lh3.googleusercontent.com/abc=w60-h60-l90-rj'),
    'https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj'
  );
  assert.equal(
    c.largeCoverUrl('https://yt3.googleusercontent.com/abc=s544'),
    'https://yt3.googleusercontent.com/abc=s1200'
  );
  assert.equal(c.largeCoverUrl('https://lh3.googleusercontent.com/abc=w2000-h2000'), '', 'already large');
  assert.equal(c.largeCoverUrl('https://i.ytimg.com/vi/x/hqdefault.jpg'), '', 'video thumbnails are left alone');
  assert.equal(c.largeCoverUrl('https://evil.example/abc=w544-h544'), '');
  assert.equal(c.coverPixelWidth('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj'), 544);
  // Offered only once loaded, with a density that keeps the shown size; taken off at once for a new song.
  assert.match(file, /probe\.onload = \(\) => \{\n\s+if \(img\.getAttribute\("src"\) !== src/);
  assert.match(file, /img\.setAttribute\("srcset", `\$\{large\} \$\{\(SHARP_COVER_PX \/ base\)\.toFixed\(6\)\}x`\);/);
  assert.match(file, /\/\/ Another song: the last large cover goes first[^\n]*\n\s+unsharpenCover\(img\);/);
  assert.doesNotMatch(file, /img\.src = /);
  assert.match(read('src/content/main.js'), /tickPart\("ensureSharpCover", ensureSharpCover\)/);
  // The fullscreen cover: the large one, back to the picture as it is if it does not load.
  assert.match(
    featureSource('practice'),
    /cover\.onerror=large\?\(\)=>\{cover\.onerror=null;if\(cover\.dataset\.base===base\)cover\.src=base;\}:null;cover\.src=large\|\|base;/
  );
});

test('cover crossfade (without the Mac-style screen): the same cover at another size is not crossfaded again', () => {
  const motion = read('extension/page/extra-motion.js');
  assert.match(
    motion,
    /const previous=lastCover;lastCover=next;\s*if\(coverKey\(previous\)===coverKey\(next\)\)return;/
  );
  const start = motion.indexOf('const coverKey');
  const end = motion.indexOf('\n', start);
  const c = vm.createContext({});
  vm.runInContext(motion.slice(start, end).replace('const coverKey', 'var coverKey'), c);
  assert.equal(
    c.coverKey('https://lh3.googleusercontent.com/a=w544-h544-l90-rj'),
    c.coverKey('https://lh3.googleusercontent.com/a=w1200-h1200-l90-rj')
  );
  assert.notEqual(
    c.coverKey('https://lh3.googleusercontent.com/a=w544-h544-l90-rj'),
    c.coverKey('https://lh3.googleusercontent.com/b=w544-h544-l90-rj')
  );
});

test("the large cover opens the fullscreen lyrics (song mode, extension on), ahead of Music Glass's click guard", () => {
  const practice = featureSource('practice');
  assert.match(
    practice,
    /window\.addEventListener\('click', event => \{\n if \(event\.button !== 0 \|\| !STATE\.enabled \|\| practiceFullscreen/
  );
  assert.match(
    practice,
    /document\.querySelector\('ytmusic-player-page ytmusic-player:not\(\[video-mode\]\) #song-image'\)/
  );
  assert.match(practice, /event\.preventDefault\(\);\n event\.stopPropagation\(\);\n openPracticeFullscreen\(\);/);
  assert.match(
    read('extension/styles/apple-shell.css'),
    /html\[data-ytmls-cover-lyrics="true"\] ytmusic-player-page ytmusic-player:not\(\[video-mode\]\) #song-image \* \{ cursor: zoom-in !important; \}/
  );
});

test('next-song card: 歌詞あり / 歌詞なし as far as the look-ahead knows, filled in when it ends after the card is up', () => {
  const outro = read('src/content/outro-next.js');
  assert.match(
    outro,
    /const lyrics = line \? 'yes' : \(?typeof prefetchFoundNoLyrics === 'function' && prefetchFoundNoLyrics\(videoId\) \? 'no' : ''\)?;/
  );
  assert.match(
    outro,
    /lyrics\.textContent = song\.lyrics === 'yes' \? '歌詞あり' : song\.lyrics === 'no' \? '歌詞なし' : '';/
  );
  const prefetch = read('src/content/lyrics-prefetch.js');
  assert.match(prefetch, /if \(!best\) \{ notePrefetchedNoLyrics\(info\.videoId, true\); return 'none'; \}/);
  assert.match(
    prefetch,
    /if \(typeof refreshOutroNextLyrics === 'function'\) refreshOutroNextLyrics\(song\.videoId\);/
  );
  // Run alone: found ahead clears an earlier "none".
  const start = prefetch.indexOf('const prefetchedNoLyrics');
  const end = prefetch.indexOf('function readPrefetchedLyrics');
  const c = vm.createContext({});
  vm.runInContext(prefetch.slice(start, end).replace('const prefetchedNoLyrics', 'var prefetchedNoLyrics'), c);
  c.notePrefetchedNoLyrics('abc', true);
  assert.equal(c.prefetchFoundNoLyrics('abc'), true);
  c.notePrefetchedNoLyrics('abc', false);
  assert.equal(c.prefetchFoundNoLyrics('abc'), false);
});

test('設定 opens over the fullscreen lyrics, which stay open; their keys rest meanwhile and come back after', () => {
  const practice = featureSource('practice');
  const overlay = read('src/content/settings-overlay.js');
  const panel = featureSource('lyrics-panel');
  // 設定 is not one of the items that close the view first.
  assert.doesNotMatch(practice, /ytmls-open-settings/);
  // Space on the settings' × closes them, without playing or pausing the song behind.
  assert.match(practice, /\.ytmls-full-size button,#ytmls-settings-overlay'/);
  assert.match(
    read('extension/page/space-playback.js'),
    /if \(path\.some\(el => el instanceof Element && el\.id === 'ytmls-settings-overlay'\)\) return;\s*const lyricRow/
  );
  // Closed: the view has the keys again (Escape closes it, Space plays and pauses).
  assert.match(
    overlay,
    /if \(practiceFullscreen && !practiceFullscreen\.inert\) practiceFullscreen\.focus\(\{preventScroll: true\}\);/
  );
  // Drawn above the view.
  const css = read('extension/styles/style.css');
  const layer = id => Number(css.match(new RegExp('#' + id + ' \\{[^}]*?z-index: (\\d+)'))[1]);
  assert.ok(layer('ytmls-settings-overlay') > layer('ytmls-fullscreen'));
  // The lyrics tab opening by itself underneath (from 次のコンテンツ) does not close the view's menu.
  assert.match(
    panel,
    /const view = more\.closest\('#ytmls-fullscreen'\);\s*if \(view && !view\.contains\(event\.target\)\) return;/
  );
});

test('fullscreen "…" menu: the panel\'s own menu moves into the view and back; panes by the lyrics close the view first', () => {
  const practice = featureSource('practice');
  assert.match(practice, /adoptPracticeMoreMenu\(box,corner,close\);/);
  assert.match(
    practice,
    /box\.inert = true;\n globalThis\.ytmlsAmbientClose\?\.\(\);\n returnPracticeMoreMenu\(box\);/
  );
  assert.match(
    practice,
    /if \(button\.id === 'ytmls-resync-button'\) return;\s*if \(!button\.closest\('#ytmls-lyrics-menu, #ytmls-source-menu'\) && button !== lyricsFindButtonEl\) return;/
  );
  assert.match(practice, /closePracticeFullscreen\(false\);/);
  // From 次のコンテンツ (the panel off the page): the lyrics tab first, then the button once the panel is in place.
  assert.match(
    practice,
    /if \(!panelShown\(\) && typeof clickLyricsTab === 'function' && typeof findLyricsTabButton === 'function'\) clickLyricsTab\(findLyricsTabButton\(\)\);/
  );
  assert.match(practice, /if \(button\.isConnected && panelShown\(\)\) button\.click\(\);/);
  // Esc closes the open menu, not the view.
  assert.match(
    practice,
    /if\(box\.moreMenu\?\.open&&box\.moreMenu\.dataset\.closing!=='true'\)\{if\(typeof closeMoreMenu==='function'\)closeMoreMenu\(box\.moreMenu\);/
  );
  const css = read('extension/styles/style.css');
  assert.match(
    css,
    /#ytmls-fullscreen #ytmls-more :is\(\.ytmls-size-presets, \[data-icon="expand"\]\) \{ display: none !important; \}/
  );
});

test('fullscreen song change: title and artist come in from 96%, the cover grows from 96% with its crossfade, the old background fades away', () => {
  const practice = featureSource('practice');
  assert.match(practice, /if\(titleChanged&&playerFeedbackEnabled\(\)\)for\(const el of \[heading,artist\]\)/);
  assert.match(practice, /cover\.animate\(\[\{scale:'\.96'\},\{scale:'1'\}\]/);
  assert.match(practice, /function fadePracticeBackdrop\(box,canvas\)\{/);
  assert.match(practice, /document\.addEventListener\('ytmls-glass-artwork-painted',box\.glassPainted\);/);
  assert.match(
    practice,
    /if\(box\.glassPainted\)document\.removeEventListener\('ytmls-glass-artwork-painted',box\.glassPainted\);/
  );
});

test("line press: light from where it was pressed, and the line sinks a little; pause: the lyrics settle over the sound's fade", () => {
  assert.match(
    read('src/content/player-motion.js'),
    /row\.animate\(\[\{scale: '1'\}, \{scale: '\.97', offset: \.3\}, \{scale: '1'\}\]/
  );
  assert.match(read('extension/styles/extra-motion.css'), /\.ytmls-seek-sheen > i \{[^}]*radial-gradient\(/);
  assert.match(read('extension/page/space-playback.js'), /setProperty\('--ytmls-pause-fade', `\$\{fadeMs\}ms`\)/);
  const css = read('extension/styles/apple-shell.css');
  assert.match(
    css,
    /#ytmls-fullscreen\.ytmls-full-mac\[data-playing="false"\] \.ytmls-full-list \{\n  opacity: \.62; transition: opacity calc\(var\(--ytmls-pause-fade, 300ms\) \+ 450ms\) ease;/
  );
  assert.doesNotMatch(
    css,
    /html\.ytmls-am #ytmls-fullscreen\.ytmls-full-mac\[data-playing="false"\] \.ytmls-full-list/
  );
});

test('diagnostics: a heavy hint names the likely cause and the setting that lightens it', () => {
  const probe = read('src/content/perf-probe.js');
  assert.match(probe, /function perfProbeHint\(\) \{/);
  assert.match(probe, /if \(frames\.length < 5\) return '重さは問題ありません';/);
  assert.match(probe, /'動く背景が重い → 設定の「ぼかしたジャケットを背景に敷く」を「止まった」か「使わない」に'/);
  assert.equal(
    countCode(
      featureSource('lyrics-panel'),
      "`Heavy hint: ${typeof perfProbeHint === 'function' ? perfProbeHint() : '-'}`"
    ),
    2
  );
});

test('fullscreen opened before the lyrics tab was ever shown (from 次のコンテンツ): the panel is made off the page, so the lines light up and move', () => {
  const practice = featureSource('practice');
  const open = practice.slice(
    practice.indexOf('function openPracticeFullscreen'),
    practice.indexOf("box.id = 'ytmls-fullscreen'")
  );
  assert.match(
    open,
    /if \(typeof listEl !== 'undefined' && !listEl && typeof createPanel === 'function'\) \{\n  createPanel\(\);\n  if \(listEl && typeof renderLines === 'function'\) renderLines\(\);/
  );
});

test('fullscreen "…" menu goes back to the panel also when the panel is off the page (it was lost)', () => {
  const practice = featureSource('practice');
  const body = practice.slice(
    practice.indexOf('function returnPracticeMoreMenu'),
    practice.indexOf('function fitPracticeMoreMenu')
  );
  assert.doesNotMatch(body, /isConnected/);
  assert.match(
    body,
    /if \(parent\) parent\.insertBefore\(more, home\.next\?\.parentNode === parent \? home\.next : null\);/
  );
});

test("line press sheen: its own small element, not the line's ::after (the time shown over the line under the pointer)", () => {
  const motion = read('src/content/player-motion.js');
  assert.match(motion, /sheen\.className = 'ytmls-seek-sheen';/);
  assert.match(motion, /const animation = light\.animate\(\[/);
  assert.doesNotMatch(motion, /pseudoElement: '::after'/);
  const css = read('extension/styles/extra-motion.css');
  assert.match(css, /\.ytmls-seek-flash > \.ytmls-seek-sheen \{/);
  assert.doesNotMatch(css, /\.ytmls-seek-flash::after/);
});

test('song change: going to the top is done once per piece of work, and again after the lyrics have moved', async () => {
  let scrolls = 0;
  const listEl = {
    style: {removeProperty() {}},
    scrollTo: () => scrolls++,
    set scrollTop(value) {
      this.top = value;
    }
  };
  const c = vm.createContext({
    listEl,
    lyricsRendererEl: null,
    autoScrollUntil: 0,
    performance: {now: () => 0},
    requestAnimationFrame() {},
    cancelLyricsFollowScroll() {}
  });
  vm.runInContext(read('src/content/lyrics-lines.js'), c);
  c.resetLyricsScrollPosition();
  c.resetLyricsScrollPosition();
  c.resetLyricsScrollPosition();
  assert.equal(scrolls, 1, 'each one lays out the whole page');
  vm.runInContext('lyricsAtTop = null', c); // scrollCurrentLineIntoView does this when it moves the list
  c.resetLyricsScrollPosition();
  assert.equal(scrolls, 2);
  await Promise.resolve();
  c.resetLyricsScrollPosition();
  assert.equal(scrolls, 3, 'later on it is done again');
  const tracking = read('src/content/tracking.js');
  const into = tracking.slice(tracking.indexOf('function scrollCurrentLineIntoView'));
  assert.ok(
    into.indexOf('lyricsAtTop = null') > 0 && into.indexOf('lyricsAtTop = null') < into.indexOf('placeLyrics(')
  );
});

test('song change: the old native lyrics are remembered without laying out the page (no innerText)', () => {
  const text = value => ({
    textContent: value,
    get innerText() {
      throw new Error('laid out the page');
    }
  });
  let parts = [text('歌詞'), text('一行目\n二行目  三行目')];
  const c = vm.createContext({panelEl: null, findLyricsRenderer: () => ({querySelectorAll: () => parts})});
  vm.runInContext(read('src/content/language-filter.js'), c);
  c.findLyricsRenderer = () => ({querySelectorAll: () => parts});
  assert.equal(c.nativeLyricsSignature(), '一行目二行目三行目');
  parts = [];
  assert.equal(c.nativeLyricsSignature(), '');
  assert.match(
    read('src/content/playback-guard.js'),
    /tickPart\('song change: old lyrics text', nativeLyricsSignature\)/
  );
});

test("diagnostics: this extension's own song-change work is not blamed on YouTube Music", () => {
  const c = vm.createContext({performance: {now: () => 30000}, setInterval() {}, document: {}});
  vm.runInContext(read('src/content/perf-probe.js'), c);
  const page = {
    startTime: 29000,
    duration: 250,
    scripts: [{sourceURL: 'https://music.youtube.com/a.js', duration: 40}]
  };
  vm.runInContext('globalThis.ytmlsPerfOn = true;', c);
  c.add = page;
  vm.runInContext('for (let i = 0; i < 11; i++) perfProbeFrames.push(add);', c); // 440ms of the page's scripts
  assert.match(c.perfProbeHint(), /YouTube Music 自身の処理が重い/);
  c.ytmlsPerfAdd('content tick (300ms)', 708);
  c.ytmlsPerfAdd('tick:detectImmediateTrackTransition', 700);
  assert.match(c.perfProbeHint(), /曲が替わるときの拡張機能の処理が重い/);
  page.duration = 100; // a song change as measured on the real page: 14 late frames, 143ms at most
  assert.match(c.perfProbeHint(), /問題ない範囲です/);
});

test('closing fullscreen after a play or pause in it: the page cover takes its size before the flight measures it', () => {
  const src = read('src/content/practice-fullscreen.js');
  const finished = [];
  const animation = (name, transitionProperty) => ({transitionProperty, finish: () => finished.push(name)});
  const c = vm.createContext({
    document: {
      querySelectorAll: () => [{getAnimations: () => [animation('size', 'transform'), animation('loop', undefined)]}]
    }
  });
  const start = src.indexOf('function settlePageCover');
  vm.runInContext(src.slice(start, src.indexOf('\n}\n', start) + 3), c);
  c.settlePageCover();
  assert.deepEqual(finished, ['size'], 'only the change of size is ended');
  const fly = src.slice(src.indexOf('function flyPracticeCover'));
  const settle = fly.indexOf('if (!opening) settlePageCover();');
  assert.ok(settle > 0 && settle < fly.indexOf('practiceCoverSource()'), 'before it is measured');
});

test('the time over a lyric line sits above its furigana, also where the font makes its box tall', () => {
  const src = read('src/content/practice-menu.js');
  const start = src.indexOf('const LINE_TIME_HEIGHT');
  const c = vm.createContext({getComputedStyle: el => el.css});
  vm.runInContext(src.slice(start, src.indexOf('\n}\n', start) + 3), c);
  const row = (rts, scale = 1) => {
    const set = {};
    return {
      set,
      offsetHeight: 90,
      css: {paddingTop: '12px'},
      getBoundingClientRect: () => ({top: 100, height: 90 * scale}),
      querySelectorAll: () =>
        rts.map(([top, bottom, size]) => ({
          css: {fontSize: size + 'px'},
          getBoundingClientRect: () => ({
            top: 100 + top * scale,
            bottom: 100 + bottom * scale,
            height: (bottom - top) * scale
          })
        })),
      style: {setProperty: (name, value) => (set[name] = value), removeProperty: name => delete set[name]}
    };
  };
  const top = r => (c.placeLineTime(r), r.set['--ytmls-time-top']);
  // Fullscreen: a box from 4 to 24 with letters of 16px in its middle, so they start at 6.
  assert.equal(top(row([[4, 24, 16]])), '-8px'); // 12px high: ends at 4, above the letters
  assert.equal(top(row([[4, 24, 16]], 0.5)), '-8px', 'the same while the line is drawn smaller');
  assert.equal(
    top(
      row([
        [90, 110, 16],
        [4, 24, 16]
      ])
    ),
    '-8px',
    'the first of the rows counts'
  );
  assert.equal(top(row([])), undefined, 'no furigana: where it was');
  assert.equal(top(row([[40, 60, 16]])), undefined, 'furigana far below: where it was');
  assert.match(read('extension/styles/style.css'), /top: var\(--ytmls-time-top,/);
});

test('backup page: an export holds every setting, also those never changed, so a restore puts them back', () => {
  const c = vm.createContext({});
  vm.runInContext(read('extension/shared/settings-schema.js'), c);
  const src = read('extension/backup/backup.js');
  const part = name =>
    src.slice(src.indexOf('function ' + name), src.indexOf('\n}\n', src.indexOf('function ' + name)) + 3);
  vm.runInContext('const SYNC_KEYS = YTMLSSettings.backupKeys;' + part('selectKeys') + part('settingsForBackup'), c);
  const saved = c.settingsForBackup({fontSize: 50, unknown: 1});
  assert.equal(saved.fontSize, 50);
  assert.equal(saved.wordGlow, true, 'never changed: its starting value');
  assert.equal('unknown' in saved, false);
  for (const [key, value] of Object.entries(saved)) assert.ok(c.YTMLSSettings.valid(key, value), key);
  assert.match(src, /sync: settingsForBackup\(syncData\)/);
});

test('backup page: messages keep their look, hidden parts stay hidden, the list has its own message line', () => {
  const src = read('extension/backup/backup.js');
  const start = src.indexOf('function showStatus');
  const c = vm.createContext({statusEl: {}});
  vm.runInContext(src.slice(start, src.indexOf('\n}\n', start) + 3), c);
  c.showStatus('a', 'error');
  assert.deepEqual({...c.statusEl}, {textContent: 'a', className: 'status error'});
  const list = {};
  c.showStatus('b', '', list);
  assert.equal(list.className, 'status');
  // .row and .more set a display, which showed さらに表示 with nothing more to show.
  assert.match(read('extension/backup/backup-page.css'), /\[hidden\] \{\s*display: none !important;/);
  assert.match(
    read('extension/backup/backup.html'),
    /class="delete-bar" id="deleteBar" hidden>\s*<div id="listStatus"/
  );
});

test('backup page: the list starts with 10 songs, すべて選択 takes the ones not shown too, the bar only comes when needed', () => {
  const src = read('extension/backup/data-manager.js');
  assert.match(src, /const FIRST_TRACKS = 10;/);
  // Chosen from the whole result, not from the rows on screen: "all" of 120 songs is 120.
  assert.match(
    src,
    /const shown = visible\.slice\(0, displayedLimit\);\s*matchingTrackIds = visible\.map\(track => track\.id\);/
  );
  assert.match(src, /for \(const id of matchingTrackIds\) \{/);
  const start = src.indexOf('function updateSelectionCount');
  const els = {};
  const listStatusEl = {textContent: ''};
  const c = vm.createContext({
    listStatusEl,
    managerBusy: false,
    selectedTracks: new Set(),
    matchingTrackIds: ['a', 'b', 'c'],
    document: {getElementById: id => (els[id] ||= {})}
  });
  vm.runInContext(src.slice(start, src.indexOf('\n}\n', start) + 3), c);
  c.updateSelectionCount();
  assert.equal(els.deleteBar.hidden, true, 'nothing chosen: no bar');
  c.selectedTracks.add('a');
  c.updateSelectionCount();
  assert.deepEqual(
    [els.deleteBar.hidden, els.deleteTracks.hidden, els.selectAllTracks.indeterminate],
    [false, false, true]
  );
  c.selectedTracks.clear();
  listStatusEl.textContent = '削除しました';
  c.updateSelectionCount();
  assert.deepEqual(
    [els.deleteBar.hidden, els.deleteTracks.hidden],
    [false, true],
    'a message: the bar without its button'
  );
});

test('lyrics sources: a drag the browser cuts short does not change the order; letting go does', () => {
  const run = type => {
    const moves = [];
    const c = vm.createContext({
      document: {getElementById: () => ({})},
      YTMLSSettings: {PROVIDERS: [], defaults: () => ({providerOrder: [], providerEnabled: {}})},
      chrome: {storage: {sync: {get() {}}}},
      moves
    });
    vm.runInContext(read('extension/popup/provider-list.js'), c);
    const classList = {add() {}, remove() {}};
    const row = () => ({style: {}, classList, getBoundingClientRect: () => ({height: 40})});
    const rows = [row(), row(), row()];
    c.rows = rows;
    vm.runInContext(
      'moveProvider = (a, b) => moves.push([a, b]); providerList.querySelectorAll = () => rows; providerList.querySelector = () => null; providerList.classList = rows[0].classList;',
      c
    );
    const on = {};
    const handle = {
      addEventListener: (name, fn) => (on[name] = fn),
      removeEventListener: name => delete on[name]
    };
    c.startProviderDrag({button: 0, clientY: 0, pointerId: 1, currentTarget: handle, preventDefault() {}}, rows[0], 0);
    on.pointermove({clientY: 80});
    on[type]({type});
    return {moves: JSON.stringify(moves), left: rows.filter(other => other.style.transform).length};
  };
  assert.deepEqual(run('pointercancel'), {moves: '[]', left: 0});
  assert.equal(run('pointerup').moves, '[[0,2]]');
});

test('timing pane: ＋ 今の位置で区切る where a correction already is opens that one', () => {
  const c = vm.createContext({STATE: {lines: []}});
  vm.runInContext(read('src/content/timing-offset.js'), c);
  vm.runInContext(
    `var trackTimingSelectedPosition = null; var drawn = 0; var saved = 0;
     getTrackOffsetVideoId = () => 'song'; getVideoElement = () => null;
     getAuthoritativePlaybackTime = () => 50; getAuthoritativeDuration = () => 100;
     getTrackTimingPoints = () => [{position: 0, offsetMs: 0}, {position: 0.502, offsetMs: 300}];
     updateTrackTimingControl = () => { drawn++; }; saveCurrentTrackTimingPoints = () => { saved++; };
     addCurrentTrackTimingPoint();`,
    c
  );
  assert.equal(c.trackTimingSelectedPosition, 0.502);
  assert.deepEqual([c.drawn, c.saved], [1, 0]);
});

test('update check switch: a save that fails puts the switch back and says so', async () => {
  const parts = {};
  const part = id => (parts[id] ||= {textContent: '', append() {}, addEventListener: (n, fn) => (parts[id][n] = fn)});
  const c = vm.createContext({
    document: {getElementById: part},
    chrome: {
      runtime: {getManifest: () => ({version: '3.8.7'})},
      storage: {
        local: {
          get: async () => ({ytmlsUpdateCheckEnabled: false, ytmlsUpdateLatest: null}),
          set: async () => {
            throw new Error('full');
          }
        }
      }
    }
  });
  vm.runInContext(read('extension/popup/update-check.js'), c);
  parts.updateCheckToggle.checked = true;
  await parts.updateCheckToggle.change();
  assert.equal(parts.updateCheckToggle.checked, false);
  assert.match(parts.updateStatus.textContent, /保存できませんでした/);
});

test('Mac-style screen switched off: a new cover still waiting does not put a background back', () => {
  assert.match(
    read('extension/page/apple-shell.js'),
    /if \(inactiveCleaned && !fullscreenAmbient\) return;[\s\S]{0,140}if \(!fullscreenAmbient\) clearTimeout\(ambientPendingTimer\);/
  );
});

test('診断情報: a short list (状態・歌詞・候補), the song id only in the copied text', () => {
  const js = read('src/content/diagnostics.js');
  const code = js.slice(js.indexOf('function diagnosticsSummaryRows'), js.indexOf('function updateDiagnosticsSummary'));
  const rows = vm.runInNewContext(`${code}; diagnosticsSummaryRows`, {
    syncLevelShortLabel: level => ({word: '単語', line: '行'})[level] || '同期なし'
  });
  const said = snapshot =>
    rows(snapshot)
      .map(row => row.join('='))
      .join(' ');
  assert.equal(
    said({health: {key: 'synced', label: '同期済み'}, sync: 'word', provider: 'LRCLIB', candidates: 2, videoId: 'x'}),
    '状態=同期済み・単語ごと 歌詞=LRCLIB 候補=2件'
  );
  assert.equal(
    said({health: {key: 'searching', label: '取得中'}, sync: 'none', provider: 'none', candidates: 0}),
    '状態=取得中 歌詞=なし 候補=0件'
  );
  assert.match(js, /`Video ID: \$\{snapshot\.videoId\}`/);
});
