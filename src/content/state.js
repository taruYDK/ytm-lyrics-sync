// YouTube Music's own one-of-a-kind parts (the Now Playing page, the player bar), found once and kept
// while they are on the page. They come after the page's content, so every document-wide look for
// them first walked past each row of a long playlist (thousands of parts for 1,000 songs).
const ytmKeptParts = new Map();
function ytmPart(selector) {
  const kept = ytmKeptParts.get(selector);
  if (kept && kept.isConnected) return kept;
  const el = document.querySelector(selector);
  if (el) ytmKeptParts.set(selector, el);
  else ytmKeptParts.delete(selector);
  return el;
}
// YouTube Music's player bar: some visitors get a newly built one (<ytmusic-miniplayer>, late 2026), whose
// parts have other names. Every look into the bar names both.
const ytmBar = () => ytmPart('ytmusic-player-bar') || ytmPart('ytmusic-miniplayer');
const YTM_BAR_COVER =
  'ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image,ytmusic-miniplayer .ytmusicTrackInfoThumbnail';
const YTM_BAR_TITLE = 'ytmusic-player-bar .title, ytmusic-miniplayer .ytmusicTrackInfoTitle';
// The saved settings the page uses (what each means and starts as: extension/shared/settings-schema.js).
const PAGE_SETTINGS = [
  'enabled',
  'readingJapanese',
  'readingEnglish',
  'trackingPosition',
  'manualScrollReturnMs',
  'autoLyricsOnIdle',
  'focusFade',
  'wordGlow',
  'lineFill',
  'prefetchNextLyrics',
  'outroNextSong',
  'quietPage',
  'shuffleOpens',
  'showAvToggle',
  'playerLook',
  'fullscreenVideoLook',
  'fullscreenArtwork',
  'fullscreenVideoPlace',
  'fullscreenFontScale',
  'lyricsWeight',
  'lyricsSpacing',
  'backdropLight',
  'providerOrder',
  'providerEnabled'
];
const STATE = {
  ...YTMLSSettings.defaults('fontSize', ...PAGE_SETTINGS),
  prefetchKeys: new Set(), // 先読み中の曲（プロバイダはこの曲の検索も続ける）
  lines: [],
  syncLevel: 'none', // none | line | word | syllable
  hasSync: false,
  pendingInitialHighlight: false,
  currentIndex: -1,
  lyricsOutro: false,
  currentWordIndex: -1,
  lastTrackKey: null,
  hasLyricsResult: false,
  statusText: '曲を検出中...',
  source: '',
  isSearching: false,
  searchGeneration: 0,
  observedVideoId: '',
  observedPlaybackVideoId: '', // 安定確認済みの実再生曲ID
  playbackIdCandidate: '',
  playbackIdCandidateSince: 0,
  playbackIdCandidateCount: 0,
  stablePlayerTitle: '',
  stablePlayerArtist: '',
  videoIdChangedAt: 0,
  previousNativeSignature: '',
  lastDisplayedTrackKey: '',
  lastDisplayedTitle: '',
  lastDisplayedArtist: '',
  displayedVideoId: '',
  playbackTransitionPending: false,
  transitionStartedAt: 0,
  transitionOldTime: 0,
  transitionOldDuration: 0,
  transitionOldSrc: '',
  transitionTargetVideoId: '',
  // ended経由の自動次曲は、URL/タイトル/mediaの更新順が通常スキップと異なる。
  // 終了曲を一瞬再認識したり、旧曲の終端currentTimeを次曲へ適用しないための専用ガード。
  endedTransitionPending: false,
  endedVideoId: '',
  endedTitle: '',
  endedNextVideoId: '',
  endedNextReadySince: 0,
  // 自動次曲ではID/src/durationが先に更新されても、currentTimeが旧曲終端のまま残る。
  // 実際に0秒付近へ戻ったことを確認するまでは追跡を絶対に再開しない。
  endedTimeResetSeen: false,
  endedTimeResetSeenAt: 0,
  endedAt: 0,
  // 次曲開始直後は、YouTube Music 側から旧曲の currentTime が
  // 1サンプルだけ遅れて飛び込むことがある。0秒復帰後もしばらく
  // 実時間に対して不自然なジャンプを拒否するための開始時刻ガード。
  trackStartGuardActive: false,
  trackStartGuardWallAt: 0,
  trackStartGuardMediaAt: 0,
  trackStartGuardLastSafeTime: 0,
  trackStartGuardLastSafeAt: 0,
  trackCandidateKey: '',
  trackCandidateSince: 0,
  lastDisplayedVideoId: '',
  // 歌詞の有無に関係なく、450ms安定確認を通過した最後の曲を保持。
  // ended時にURLだけ次曲へ先行した場合でも「本当に終了した曲」を特定するために使う。
  stableTrackVideoId: '',
  stableTrackTitle: '',
  lastKnownVideoId: '',
  lyricsCache: new Map(), // 曲(タイトル+アーティスト)ごとの取得済み歌詞キャッシュ
  playerSnapshot: null, // MAIN world の YouTube Player API から取得した実再生状態
  videoQuality: null, // 動画の画質（player-bridge.js、診断用）：playing・best・on
  levelInfo: null, // 曲ごとの音量をそろえる（player-bridge.js）の今の状態：on・loudness(db)・gain・音の部品の状態（診断用）
  lyricsAutoOpenExpectedVideoId: '',
  lyricsAutoOpenArmedAt: 0,
  lyricsAutoOpenLastClickAt: 0,
  lastUserInteractionAt: 0,
  trackTimingOffsets: {}, // videoIdごとの曲別歌詞補正
  trackTimingOffsetsLoaded: false,
  // 取得/追跡状態と自己復旧。便利機能ではなく、曲切替時の
  // デッドロックや追跡停止からページ再読み込み無しで戻すための安全装置。
  recoveryActiveUntil: 0,
  recoveryReason: '',
  lastAutoRecoveryAt: 0,
  autoRecoveryVideoId: '',
  autoRecoveryCount: 0,
  lastTrackingPulseAt: 0,
  lyricsAppliedAt: 0,
  healthVideoId: '',
  healthPlaybackTime: null,
  healthPlaybackSampleAt: 0,
  healthLastAdvanceAt: 0,
  lyricCandidates: [],
  candidateSearchKey: '', // track whose providers have all been searched for candidates
  isCollectingCandidates: false,
  candidateCollectToken: 0, // identifies the running background collection
  lastTrackInfo: null, // search info that belongs to lastTrackKey
  activeCandidateId: '',
  manualSelectedCandidateId: '',
  activeBaseInfo: null,
  activeSearchInfo: null,
  manualSearchOverrides: {},
  manualSearchOverridesLoaded: false,
  lyricsEdits: {},
  pinnedLyrics: {},
  pinnedLyricsLoaded: false,
  localLyrics: {},
  localLyricsLoaded: false,
  localLyricsDrafts: {}
};

let panelEl = null;
let listEl = null;
let statusEl = null;
let lyricsRendererEl = null;
let videoEl = null;
let videoTimeUpdateHandler = null;
let videoForceUpdateHandler = null;
let videoEndedHandler = null;
let videoMetadataHandler = null;
let trackingRaf = null;
let trackTimingButtonEl = null;
let trackTimingButtonLabelEl = null;
let trackTimingPopoverEl = null;
let trackTimingPointsEl = null;
let trackTimingAddPointEl = null;
let trackTimingPointsSignature = '';
// The correction being edited in the timing pane (by its position); null: the one in effect now.
let trackTimingSelectedPosition = null;
let trackTimingTitleEl = null;
let lyricsHealthEl = null;
let resyncButtonEl = null;
let lyricsToolsEl = null;
let candidateButtonEl = null;
let manualSearchButtonEl = null;
let editLyricsButtonEl = null;
let localLyricsButtonEl = null;
let candidateSaveBusy = false;
let candidatePointerDown = false; // a press inside the candidate list is in progress
let candidateRefreshPending = false;
let lyricsToolsPaneEl = null;
let lyricsToolsPaneMode = '';
// Asked before Escape closes the pane: true while something typed in it would be lost.
let lyricsToolsPaneUnsaved = null;
let diagnosticsEl = null;
let diagnosticsSummaryEl = null;
let diagnosticsCopyButtonEl = null;
let diagnosticsDetailButtonEl = null;

// 手動スクロール後は追跡スクロールを一時停止。
// 操作が止まってから少し待って現在行へ戻す。
let manualScrollUntil = 0;
let pendingReturnToCurrent = false;
let autoScrollUntil = 0;
let lyricsWasVisible = false;
let trackingDisplayResumedAt = 0;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function providerPriority(providerKey) {
  if (String(providerKey || '') === 'local') return -1;
  const index = STATE.providerOrder.indexOf(String(providerKey || ''));
  return index >= 0 ? index : STATE.providerOrder.length + 1;
}

function providerConfigSignature() {
  return STATE.providerOrder.filter(key => STATE.providerEnabled[key] !== false).join('>');
}

// Write to the page only when the value differs. Code run by the 300ms tick used to write the
// same text, titles and attributes each time; every write (even an equal one) makes the browser
// recheck styles, and text writes also replace the text node and lay the part out again.
function setTextIfChanged(el, value) {
  if (el && el.textContent !== value) el.textContent = value;
}
function setAttrIfChanged(el, name, value) {
  if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
}
function setPropIfChanged(el, name, value) {
  if (el && el[name] !== value) el[name] = value;
}

// A provider search goes on while its song is the one shown, or the one being looked up ahead
// (lyrics-prefetch.js); either way it stops once neither wants it.
function trackKeyWanted(trackKey) {
  return Boolean(trackKey) && (trackKey === STATE.lastTrackKey || STATE.prefetchKeys.has(trackKey));
}
// Provider progress shows in the lyrics panel only for the song on screen, never for a look-ahead.
function providerStatus(trackKey, text) {
  if (trackKey === STATE.lastTrackKey) setStatus(text);
}
