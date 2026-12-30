// The settings kept in chrome.storage.sync, in one place: what each starts as, what it may be, and
// whether a backup holds it. Read by the page (src/content/settings.js, state.js, space-playback.js),
// the settings screen (popup.js), the backup page (backup.js) and the check before a restore
// (backup-validation.js). A new setting is one line here, its switch in popup.html (id: the name +
// "Toggle", or the name for a choice), and what it does on the page.
globalThis.YTMLSSettings = (() => {
  'use strict';
  const flag = fallback => ({
    kind: 'flag',
    fallback,
    valid: value => typeof value === 'boolean',
    read: value => (fallback ? value !== false : value === true)
  });
  const choice = (options, fallback) => ({
    kind: 'choice',
    options,
    fallback,
    valid: value => options.includes(value),
    read: value => (options.includes(value) ? value : fallback)
  });
  // Values of earlier versions: a backup may hold them, they are read as the usual one.
  const earlier = (values, spec) => ({...spec, valid: value => spec.valid(value) || values.includes(value)});
  const isNumber = value => typeof value === 'number' && Number.isFinite(value);
  const range = (min, max, fallback) => ({
    kind: 'range',
    min,
    max,
    fallback,
    valid: value => isNumber(value) && value >= min && value <= max,
    read: value => (isNumber(value) ? Math.max(min, Math.min(max, value)) : fallback)
  });
  // Accepted in an old backup, never written into a new one.
  const old = valid => ({kind: 'old', valid});
  const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  // Where lyrics come from, in the order they are tried at first.
  const PROVIDERS = [
    {key: 'youtubeMusic', label: 'YouTube Music（行同期）'},
    {key: 'betterLyrics', label: 'Better Lyrics'},
    {key: 'lrclib', label: 'LRCLIB'},
    {key: 'unison', label: 'Unison'},
    {key: 'binilyrics', label: 'BiniLyrics'},
    {key: 'karalyr', label: 'Karalyr'}
  ];
  const providerKeys = PROVIDERS.map(provider => provider.key);
  // Names this version does not know are dropped, missing ones are added at the end.
  const providerOrder = value =>
    [...new Set([...(Array.isArray(value) ? value.map(String) : []), ...providerKeys])].filter(key =>
      providerKeys.includes(key)
    );
  // At least one stays on.
  const providerEnabled = value => {
    const raw = value && typeof value === 'object' ? value : {};
    const enabled = Object.fromEntries(providerKeys.map(key => [key, raw[key] !== false]));
    if (!Object.values(enabled).some(Boolean)) enabled.lrclib = true;
    return enabled;
  };

  const settings = {
    enabled: flag(true), // 拡張機能のオン・オフ
    fontSize: range(10, 100, 32), // 文字サイズ
    readingJapanese: flag(true), // ふりがな
    readingEnglish: flag(true), // 英語のカタカナ読み
    showTranslation: flag(false), // 和訳をすべての曲で
    fontSizePerSong: flag(false), // 文字サイズを曲ごとに覚える
    focusFade: flag(true), // 歌っている行だけくっきり
    trackingPosition: range(25, 65, 50), // 歌っている行を置く高さ（上から %）
    manualScrollReturnMs: range(1000, 10000, 3500), // 手で動かしたあと、戻るまで
    autoLyricsOnIdle: flag(true), // 「次のコンテンツ」のあと、無操作なら歌詞タブへ
    wordGlow: flag(true), // 歌っている単語を光らせる
    lineFill: flag(true), // 行ごとの歌詞を左から塗る
    prefetchNextLyrics: flag(true), // 次の曲の歌詞を先に読み込む
    outroNextSong: flag(true), // 曲の終わりに次の曲を表示
    quietPage: flag(true), // 再生画面：触っていない間はボタンを隠す
    shuffleOpens: choice(['always', 'first', 'never'], 'always'), // 赤い「シャッフル」で再生画面を開くか（Mac 版の画面）
    pauseFadeMs: choice([0, 300, 700], 300), // 一時停止のフェード
    levelSongs: flag(true), // 曲ごとの音量をそろえる
    playerLook: earlier(['blend'], choice(['now', 'under', 'cards'], 'under')), // 再生画面の形（Mac 版の画面）
    fullscreenVideoLook: choice(['bar', 'card', 'title'], 'bar'), // 全画面：操作の形（ジャケットも動画も）
    fullscreenArtwork: earlier(['auto'], choice(['melt', 'blur', 'square'], 'melt')), // 全画面：ジャケットの形
    fullscreenFontScale: range(70, 150, 90), // 全画面：A−／A+ で選んだ文字の大きさ（%。設定画面には出さない）
    fullscreenVideoPlace: choice(['full', 'left'], 'full'), // 全画面：動画の形
    videoBestQuality: flag(true), // 動画を最高画質で再生
    showAvToggle: flag(true), // 再生画面の「曲／動画」ボタン
    lyricsWeight: choice(['light', 'normal', 'heavy'], 'normal'), // 文字の太さ
    lyricsSpacing: choice(['narrow', 'normal', 'wide'], 'normal'), // 行の間隔
    backdropLight: choice(['bright', 'normal', 'dim'], 'normal'), // ジャケットの背景の明るさ
    providerOrder: {
      kind: 'providers',
      fallback: [...providerKeys],
      valid: value => Array.isArray(value) && value.every(key => providerKeys.includes(key)),
      read: providerOrder
    },
    providerEnabled: {
      kind: 'providers',
      fallback: providerEnabled({}),
      valid: value =>
        isMap(value) &&
        Object.entries(value).every(([key, on]) => providerKeys.includes(key) && typeof on === 'boolean'),
      read: providerEnabled
    },
    uiVersion: {...range(0, 100000, 0), kind: 'internal'},
    fullscreenAlign: {...choice(['left', 'center'], 'left'), kind: 'internal'}, // no longer used; kept for older backups
    videoStyle: old(value => ['fit', 'both', 'full'].includes(value)),
    ...Object.fromEntries(
      ['trackingEnabled', 'paneResizeMotion', 'fullscreenProgressLine', 'fullscreenIdleCenter', 'outroCoverFlight'].map(
        name => [name, old(value => typeof value === 'boolean')]
      )
    ),
    backupReminderThreshold: old(value => Number.isInteger(value) && value >= 1 && value <= 1000),
    wordTrackingStyle: old(value => ['smooth', 'silky'].includes(value))
  };
  // The settings of the screen, kept in chrome.storage.local by their own switches (apple-shell-popup.js,
  // music-glass-quick.js, motion-popup.js, update-check.js): what each starts as, for a backup.
  const DEVICE = {
    musicGlassEnabled: true, // 画面の色をジャケットに合わせる
    appleShellEnabled: true, // Mac 版ミュージック風の画面
    appleAmbientEnabled: true, // ぼかしたジャケットを背景に敷く：動く
    musicGlassArtwork: true, // 同じ欄：使う・使わない
    appleSideAutohide: true, // 左のサイドバーを自動で隠す
    hideYtmComments: true, // 再生画面のコメント欄（true で隠す）
    musicGlassHideScrollbar: false, // 再生画面のスクロールバーを隠す
    ytmlsDepthAnimationEnabled: true, // 画面のアニメーション（2 つで 1 つのスイッチ）
    ytmlsExtraMotionEnabled: true,
    ytmlsUpdateCheckEnabled: true // 新しいバージョンを自動で確認
  };
  // Switches of earlier versions: a backup may hold them, they are not taken over.
  const OLD_DEVICE = ['appleAlbumButtons', 'ytmlsSwitchLens'];
  const known = key => (Object.hasOwn(settings, key) ? settings[key] : null);
  const copy = value => (Array.isArray(value) ? [...value] : isMap(value) ? {...value} : value);
  // The named settings' starting values, as chrome.storage.sync.get takes them (new objects each time).
  const defaults = (...keys) => Object.fromEntries(keys.map(key => [key, copy(settings[key].fallback)]));
  const names = kind => Object.keys(settings).filter(key => settings[key].kind === kind);
  return {
    // Not a song: the readings used in every song, among the songs' own (src/content/readings.js).
    SHARED_READINGS_ID: 'ytmls-all-songs',
    PROVIDERS,
    DEVICE,
    OLD_DEVICE,
    providerOrder,
    providerEnabled,
    defaults,
    names,
    spec: known,
    // A saved value as this version uses it: the starting value when missing or unusable.
    read: (key, value) => settings[key].read(value),
    // null: not a setting this knows.
    valid: (key, value) => (known(key) ? settings[key].valid(value) : null),
    backupKeys: Object.keys(settings).filter(key => settings[key].kind !== 'old')
  };
})();
