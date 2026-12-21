// YouTube Music's own one-of-a-kind parts (the Now Playing page, the player bar), found once and kept
// while they are on the page. They come after the page's content, so every document-wide look for
// them first walked past each row of a long playlist (thousands of parts for 1,000 songs).
const ytmKeptParts = new Map();
function ytmPart(selector) {
  const kept = ytmKeptParts.get(selector);
  if (kept && kept.isConnected) return kept;
  const el = document.querySelector(selector);
  if (el) ytmKeptParts.set(selector, el); else ytmKeptParts.delete(selector);
  return el;
}
  const STATE = {
    enabled: true,
    fontSize: 32,
    readingJapanese: true,
    readingEnglish: true,
    trackingPosition: 30,
    manualScrollReturnMs: 3500,
    wordGlow: true, // 歌っている単語を光らせる
    lineFill: true, // 行ごとの歌詞を左から塗る（行ごとにしか時間がない歌詞で、歌っている行を左から塗る）
    outroNextSong: true, // 曲の終わりに次の曲を表示
    paneResizeMotion: true, // 画面の伸び縮み（歌詞の「…」メニューから開く画面）
    fullscreenProgressLine: true, // 全画面の進み具合の線（操作が消えている間、画面の下に細い線）
    outroCoverFlight: true, // 曲が変わるとき、次の曲カードのジャケットを大きいジャケットへ飛ばす（オフでいつもの切り替え）
    fullscreenIdleCenter: true, // 止まったらジャケットを真ん中へ（全画面で操作が消えたとき、ジャケットと曲名を上下の真ん中へ）
    lyricsWeight: "normal", // 文字の太さ（細め light・ふつう normal・太め heavy）
    lyricsSpacing: "normal", // 行の間隔（狭め narrow・ふつう normal・広め wide）
    prefetchNextLyrics: true, // 次の曲の歌詞を先に読み込む
    prefetchKeys: new Set(), // 先読み中の曲（プロバイダはこの曲の検索も続ける）
    focusFade: true,
    autoLyricsOnIdle: true, // 「次のコンテンツ」表示後、無操作なら歌詞タブへ移動
    lines: [],
    syncLevel: "none", // none | line | word | syllable
    hasSync: false,
    pendingInitialHighlight: false,
    currentIndex: -1,
    lyricsOutro: false,
    currentWordIndex: -1,
    lastTrackKey: null,
    hasLyricsResult: false,
    statusText: "曲を検出中...",
    source: "",
    isSearching: false,
    searchGeneration: 0,
    observedVideoId: "",
    observedPlaybackVideoId: "", // 安定確認済みの実再生曲ID
    playbackIdCandidate: "",
    playbackIdCandidateSince: 0,
    playbackIdCandidateCount: 0,
    stablePlayerTitle: "",
    stablePlayerArtist: "",
    stablePlayerSnapshotAt: 0,
    videoIdChangedAt: 0,
    previousNativeSignature: "",
    lastDisplayedTrackKey: "",
    lastDisplayedTitle: "",
    lastDisplayedArtist: "",
    displayedVideoId: "",
    playbackTransitionPending: false,
    transitionStartedAt: 0,
    transitionOldTime: 0,
    transitionOldDuration: 0,
    transitionOldSrc: "",
    transitionTargetVideoId: "",
    // ended経由の自動次曲は、URL/タイトル/mediaの更新順が通常スキップと異なる。
    // 終了曲を一瞬再認識したり、旧曲の終端currentTimeを次曲へ適用しないための専用ガード。
    endedTransitionPending: false,
    endedVideoId: "",
    endedTitle: "",
    endedNextVideoId: "",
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
    trackStartGuardVideoId: "",
    trackStartGuardWallAt: 0,
    trackStartGuardMediaAt: 0,
    trackStartGuardLastSafeTime: 0,
    trackStartGuardLastSafeAt: 0,
    trackCandidateKey: "",
    trackCandidateSince: 0,
    lastDisplayedVideoId: "",
    // 歌詞の有無に関係なく、450ms安定確認を通過した最後の曲を保持。
    // ended時にURLだけ次曲へ先行した場合でも「本当に終了した曲」を特定するために使う。
    stableTrackVideoId: "",
    stableTrackTitle: "",
    lastKnownVideoId: "",
    lyricsCache: new Map(), // 曲(タイトル+アーティスト)ごとの取得済み歌詞キャッシュ
    playerSnapshot: null, // MAIN world の YouTube Player API から取得した実再生状態
    levelInfo: null, // 曲ごとの音量をそろえる（player-bridge.js）の今の状態：on・loudness(db)・gain・音の部品の状態（診断用）
    lyricsAutoOpenToken: 0, // 曲切替時に「歌詞」タブを優先して開く再試行世代
    lyricsAutoOpenExpectedVideoId: "",
    lyricsAutoOpenUntil: 0,
    lyricsAutoOpenSelectedSince: 0,
    lyricsAutoOpenArmedAt: 0,
    lyricsAutoOpenLastClickAt: 0,
    lastUserInteractionAt: 0,
    trackTimingOffsets: {}, // videoIdごとの曲別歌詞補正
    trackTimingOffsetsLoaded: false,
    // v1.8.2: 取得/追跡状態と自己復旧。便利機能ではなく、曲切替時の
    // デッドロックや追跡停止からページ再読み込み無しで戻すための安全装置。
    recoveryActiveUntil: 0,
    recoveryReason: "",
    lastAutoRecoveryAt: 0,
    autoRecoveryVideoId: "",
    autoRecoveryCount: 0,
    lastTrackingPulseAt: 0,
    lyricsAppliedAt: 0,
    healthVideoId: "",
    healthPlaybackTime: null,
    healthPlaybackSampleAt: 0,
    healthLastAdvanceAt: 0,
    providerOrder: ["youtubeMusic", "betterLyrics", "lrclib", "unison", "binilyrics", "karalyr"],
    providerEnabled: {
      youtubeMusic: true,
      betterLyrics: true,
      lrclib: true,
      unison: true,
      binilyrics: true,
      karalyr: true,
    },
    lyricCandidates: [],
    candidateSearchKey: "", // track whose providers have all been searched for candidates
    isCollectingCandidates: false,
    candidateCollectToken: 0, // identifies the running background collection
    lastTrackInfo: null, // search info that belongs to lastTrackKey
    activeCandidateId: "",
    manualSelectedCandidateId: "",
    activeBaseInfo: null,
    activeSearchInfo: null,
    manualSearchOverrides: {},
    manualSearchOverridesLoaded: false,
    lyricsEdits: {},
    lyricsEditsLoaded: false,
    pinnedLyrics: {},
    pinnedLyricsLoaded: false,
    localLyrics: {},
    localLyricsLoaded: false,
    localLyricsDrafts: {},
    activeProviderKey: "",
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
  let lyricsToolsPaneMode = "";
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

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const PROVIDERS = [
    { key: "youtubeMusic", label: "YouTube Music（行同期）" },
    { key: "betterLyrics", label: "Better Lyrics" },
    { key: "lrclib", label: "LRCLIB" },
    { key: "unison", label: "Unison" },
    { key: "binilyrics", label: "BiniLyrics" },
    { key: "karalyr", label: "Karalyr" },
  ];
  const DEFAULT_PROVIDER_ORDER = PROVIDERS.map((provider) => provider.key);

  function normalizedProviderOrder(value) {
    const incoming = Array.isArray(value) ? value.map(String) : [];
    return [...new Set([...incoming, ...DEFAULT_PROVIDER_ORDER])]
      .filter((key) => DEFAULT_PROVIDER_ORDER.includes(key));
  }

  function normalizedProviderEnabled(value) {
    const raw = value && typeof value === "object" ? value : {};
    const enabled = {};
    for (const key of DEFAULT_PROVIDER_ORDER) enabled[key] = raw[key] !== false;
    if (!Object.values(enabled).some(Boolean)) enabled.lrclib = true;
    return enabled;
  }

  function providerPriority(providerKey) {
    if (String(providerKey || "") === "local") return -1;
    const index = STATE.providerOrder.indexOf(String(providerKey || ""));
    return index >= 0 ? index : STATE.providerOrder.length + 1;
  }

  function providerConfigSignature() {
    return STATE.providerOrder
      .filter((key) => STATE.providerEnabled[key] !== false)
      .join(">");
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
