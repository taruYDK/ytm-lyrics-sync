const enabledToggle = document.getElementById("enabledToggle");
const fontSizeSelect = document.getElementById("fontSizeSelect");
const focusFadeToggle = document.getElementById("focusFadeToggle");
const autoLyricsOnIdleToggle = document.getElementById("autoLyricsOnIdleToggle");
const wordGlowToggle = document.getElementById("wordGlowToggle");
const lineFillToggle = document.getElementById("lineFillToggle");
const prefetchNextLyricsToggle = document.getElementById("prefetchNextLyricsToggle");
const outroNextSongToggle = document.getElementById("outroNextSongToggle");
const paneResizeMotionToggle = document.getElementById("paneResizeMotionToggle");
const fullscreenProgressLineToggle = document.getElementById("fullscreenProgressLineToggle");
const fullscreenIdleCenterToggle = document.getElementById("fullscreenIdleCenterToggle");
const outroCoverFlightToggle = document.getElementById("outroCoverFlightToggle");
const trackingPosition = document.getElementById("trackingPosition");
const manualScrollReturnMs = document.getElementById("manualScrollReturnMs");
const pauseFadeMs = document.getElementById("pauseFadeMs");
const levelSongsToggle = document.getElementById("levelSongsToggle");
const lyricsWeight = document.getElementById("lyricsWeight");
const lyricsSpacing = document.getElementById("lyricsSpacing");
const noticeTimers = new Map();
function showPopupNotice(element, message, transient = true) {
  clearTimeout(noticeTimers.get(element));
  element.textContent = message;
  // Saved: a small green check springs in before the words (popup-apple.css .is-saved).
  element.classList?.remove("is-saved");
  if (transient && /保存しました/.test(message) && element.classList) { void element.offsetWidth; element.classList.add("is-saved"); }
  if (transient) noticeTimers.set(element, setTimeout(() => {
    element.classList?.remove("is-saved");
    element.textContent = "";
    noticeTimers.delete(element);
  }, 2200));
}
function selectRestoredValue(select, value, fallback, min, max, label) {
  const actual = Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  if (!Array.from(select.options || []).some(option => Number(option.value) === actual)) {
    const option = document.createElement('option');
    option.value = String(actual); option.textContent = label(actual) + '（復元値）';
    select.appendChild(option);
  }
  select.value = String(actual);
}
function showTrackingPosition() {
  document.getElementById("trackingPositionValue").textContent = "上から" + trackingPosition.value + "%";
}
let trackingSaveTimer = null;
let pendingTrackingSettings = {};
let trackingSaveRevision = 0;
function flushTrackingSettings() {
  if (trackingSaveTimer !== null) clearTimeout(trackingSaveTimer);
  trackingSaveTimer = null;
  if (!Object.keys(pendingTrackingSettings).length) return;
  const values = pendingTrackingSettings;
  pendingTrackingSettings = {};
  const revision = trackingSaveRevision;
  chrome.storage.sync.set(values, () => {
    const error = chrome.runtime.lastError;
    if (revision !== trackingSaveRevision) return;
    showPopupNotice(document.getElementById("trackingSettingsStatus"), error
      ? "保存できませんでした。もう一度お試しください。" : "保存しました", !error);
  });
}
function saveTrackingSetting(key, value) {
  pendingTrackingSettings[key] = value;
  trackingSaveRevision++;
  if (trackingSaveTimer !== null) clearTimeout(trackingSaveTimer);
  showPopupNotice(document.getElementById("trackingSettingsStatus"), "保存待ち…", false);
  trackingSaveTimer = setTimeout(flushTrackingSettings, 500);
}
// Commit a pending edit when the popup loses visibility or closes.
window.addEventListener("pagehide", flushTrackingSettings);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushTrackingSettings();
});
trackingPosition.addEventListener("input", showTrackingPosition);
trackingPosition.addEventListener("change", () => saveTrackingSetting("trackingPosition", Number(trackingPosition.value)));
manualScrollReturnMs.addEventListener("change", () => saveTrackingSetting("manualScrollReturnMs", Number(manualScrollReturnMs.value)));
const readingJapaneseToggle = document.getElementById('readingJapaneseToggle');
const readingEnglishToggle = document.getElementById('readingEnglishToggle');
const showTranslationToggle = document.getElementById('showTranslationToggle');
const fontSizePerSongToggle = document.getElementById('fontSizePerSongToggle');
fontSizePerSongToggle.addEventListener('change', () => saveSyncSetting(fontSizePerSongToggle, {fontSizePerSong: fontSizePerSongToggle.checked}, {fontSizePerSong: false}));
for (const [control, key, statusId] of [[readingJapaneseToggle, 'readingJapanese', 'readingSettingsStatus'], [readingEnglishToggle, 'readingEnglish', 'readingSettingsStatus'], [showTranslationToggle, 'showTranslation', 'translationSettingsStatus']]) {
  control.addEventListener('change', () => chrome.storage.sync.set({[key]:control.checked}, () => {
    const error = chrome.runtime.lastError;
    showPopupNotice(document.getElementById(statusId), error ? '保存できませんでした。もう一度お試しください。' : '保存しました', !error);
  }));
}
const providerList = document.getElementById("providerList");
const providerNote = document.getElementById("providerNote");

const PROVIDERS = [
    { key: "youtubeMusic", label: "YouTube Music（行同期）" },
  { key: "betterLyrics", label: "Better Lyrics" },
  { key: "lrclib", label: "LRCLIB" },
  { key: "unison", label: "Unison" },
  { key: "binilyrics", label: "BiniLyrics" },
  { key: "karalyr", label: "Karalyr" },
];
const DEFAULT_PROVIDER_ORDER = PROVIDERS.map((provider) => provider.key);
let currentProviderOrder = [...DEFAULT_PROVIDER_ORDER];
let currentProviderEnabled = Object.fromEntries(DEFAULT_PROVIDER_ORDER.map((key) => [key, true]));

function normalizeOrder(value) {
  const incoming = Array.isArray(value) ? value.map(String) : [];
  return [...new Set([...incoming, ...DEFAULT_PROVIDER_ORDER])]
    .filter((key) => DEFAULT_PROVIDER_ORDER.includes(key));
}

function normalizeEnabled(value) {
  const raw = value && typeof value === "object" ? value : {};
  const enabled = {};
  for (const key of DEFAULT_PROVIDER_ORDER) enabled[key] = raw[key] !== false;
  if (!Object.values(enabled).some(Boolean)) enabled.lrclib = true;
  return enabled;
}

function saveProviderConfig(message = "設定を保存しました") {
  chrome.storage.sync.set({
    providerOrder: currentProviderOrder,
    providerEnabled: currentProviderEnabled,
    uiVersion: 9,
  }, () => {
    const error = chrome.runtime.lastError;
    showPopupNotice(providerNote, error ? "保存できませんでした。もう一度お試しください。" : message, !error);
  });
}

function moveProvider(from, to) {
  if (from === to) return;
  const [key] = currentProviderOrder.splice(from, 1);
  currentProviderOrder.splice(to, 0, key);
  renderProviderList();
  saveProviderConfig();
}

// Dragging a provider row by its handle: the row follows the pointer, the rows it passes slide out
// of its way, and on release the order is saved (a release where it started changes nothing).
function startProviderDrag(event, row, from) {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget;
  const rows = [...providerList.querySelectorAll(".provider-row:not([data-fixed])")];
  const step = row.getBoundingClientRect().height;
  const startY = event.clientY;
  let to = from;
  handle.setPointerCapture?.(event.pointerId);
  row.classList.add("is-dragging");
  providerList.classList.add("is-sorting");
  const move = (e) => {
    const dy = Math.max(-from * step, Math.min((rows.length - 1 - from) * step, e.clientY - startY));
    row.style.transform = `translateY(${dy}px)`;
    to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / step)));
    rows.forEach((other, i) => {
      if (other === row) return;
      const shift = i > from && i <= to ? -step : i < from && i >= to ? step : 0;
      other.style.transform = shift ? `translateY(${shift}px)` : "";
    });
  };
  const end = () => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    providerList.classList.remove("is-sorting");
    if (to === from) {
      row.classList.remove("is-dragging");
      rows.forEach((other) => { other.style.transform = ""; });
      return;
    }
    moveProvider(from, to);
    providerList.querySelector(`.provider-handle[data-index="${to}"]`)?.focus({ preventScroll: true });
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}

function renderProviderList() {
  providerList.replaceChildren();

  const localRow = document.createElement("div");
  localRow.className = "provider-row";
  localRow.dataset.fixed = "true";
  localRow.title = "自分で追加した歌詞（ローカル歌詞）は、ほかの入手先より先に使います（歌詞候補でほかの歌詞を固定したときは、あとから選んだほう）";

  const localCheckbox = document.createElement("input");
  localCheckbox.type = "checkbox";
  localCheckbox.className = "provider-enabled";
  localCheckbox.checked = true;
  localCheckbox.disabled = true;
  localCheckbox.setAttribute("aria-label", "ローカル歌詞は常に有効です");

  const localRank = document.createElement("span");
  localRank.className = "provider-rank";
  localRank.textContent = "1";

  const localName = document.createElement("span");
  localName.className = "provider-name";
  localName.textContent = "ローカル歌詞";

  const fixedBadge = document.createElement("span");
  fixedBadge.className = "provider-fixed-badge";
  fixedBadge.textContent = "最優先";

  localRow.append(localCheckbox, localRank, localName, fixedBadge);
  providerList.appendChild(localRow);

  currentProviderOrder.forEach((key, index) => {
    const provider = PROVIDERS.find((item) => item.key === key);
    if (!provider) return;

    const row = document.createElement("div");
    row.className = "provider-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "provider-enabled";
    checkbox.checked = currentProviderEnabled[key] !== false;
    checkbox.setAttribute("aria-label", `${provider.label}を有効化`);
    checkbox.addEventListener("change", () => {
      const next = { ...currentProviderEnabled, [key]: checkbox.checked };
      if (!Object.values(next).some(Boolean)) {
        checkbox.checked = true;
        showPopupNotice(providerNote, "入手先は少なくとも1つオンにしてください");
        return;
      }
      currentProviderEnabled = next;
      saveProviderConfig();
    });

    const rank = document.createElement("span");
    rank.className = "provider-rank";
    rank.textContent = String(index + 2);

    const name = document.createElement("span");
    name.className = "provider-name";
    name.textContent = provider.label;

    // Like the lists in System Settings: the order changes by dragging the ≡ handle at the right end
    // of the row (or, with the handle focused, by the up and down arrow keys).
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "provider-handle";
    handle.dataset.index = String(index);
    handle.title = "ドラッグして順番を変える";
    handle.setAttribute("aria-label", `${provider.label}の順番（${index + 2}番目）。上下の矢印キーで動かせます`);
    handle.innerHTML = '<svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true"><path d="M1 1.5h14M1 6h14M1 10.5h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    handle.addEventListener("keydown", (event) => {
      const to = event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 : -1;
      if (to < 0 || to >= currentProviderOrder.length) return;
      event.preventDefault();
      moveProvider(index, to);
      providerList.querySelector(`.provider-handle[data-index="${to}"]`)?.focus();
    });
    handle.addEventListener("pointerdown", (event) => startProviderDrag(event, row, index));

    row.append(checkbox, rank, name, handle);
    providerList.appendChild(row);
  });
}

chrome.storage.sync.get(
  {
    enabled: true,
    fontSize: 32,
    readingJapanese: true,
    readingEnglish: true,
    showTranslation: false,
    fontSizePerSong: false,
    focusFade: true,
    trackingPosition: 30,
    manualScrollReturnMs: 3500,
    pauseFadeMs: 300,
    levelSongs: true,
    lyricsWeight: "normal",
    lyricsSpacing: "normal",
    autoLyricsOnIdle: true,
    wordGlow: true,
    lineFill: true,
    prefetchNextLyrics: true,
    outroNextSong: true,
    paneResizeMotion: true,
    fullscreenProgressLine: true,
    fullscreenIdleCenter: true,
    outroCoverFlight: true,
    providerOrder: DEFAULT_PROVIDER_ORDER,
    providerEnabled: currentProviderEnabled,
    uiVersion: 9,
  },
  (data) => {
    trackingPosition.value = Number.isFinite(data.trackingPosition) ? Math.max(25, Math.min(65, data.trackingPosition)) : 30;
    selectRestoredValue(manualScrollReturnMs, data.manualScrollReturnMs, 3500, 1000, 10000, value => `${value / 1000}秒`);
    if (pauseFadeMs) pauseFadeMs.value = [0, 300, 700].includes(data.pauseFadeMs) ? String(data.pauseFadeMs) : "300";
    if (lyricsWeight) lyricsWeight.value = ["light", "normal", "heavy"].includes(data.lyricsWeight) ? data.lyricsWeight : "normal";
    if (lyricsSpacing) lyricsSpacing.value = ["narrow", "normal", "wide"].includes(data.lyricsSpacing) ? data.lyricsSpacing : "normal";
    showTrackingPosition();
    readingJapaneseToggle.checked = data.readingJapanese !== false;
    readingEnglishToggle.checked = data.readingEnglish !== false;
    showTranslationToggle.checked = data.showTranslation === true;
    fontSizePerSongToggle.checked = data.fontSizePerSong === true;
    enabledToggle.checked = data.enabled !== false;
    focusFadeToggle.checked = data.focusFade !== false;
    autoLyricsOnIdleToggle.checked = data.autoLyricsOnIdle !== false;
    wordGlowToggle.checked = data.wordGlow !== false;
    if (lineFillToggle) lineFillToggle.checked = data.lineFill !== false;
    prefetchNextLyricsToggle.checked = data.prefetchNextLyrics !== false;
    if (outroNextSongToggle) outroNextSongToggle.checked = data.outroNextSong !== false;
    if (paneResizeMotionToggle) paneResizeMotionToggle.checked = data.paneResizeMotion !== false;
    if (fullscreenProgressLineToggle) fullscreenProgressLineToggle.checked = data.fullscreenProgressLine !== false;
    if (fullscreenIdleCenterToggle) fullscreenIdleCenterToggle.checked = data.fullscreenIdleCenter !== false;
    if (outroCoverFlightToggle) outroCoverFlightToggle.checked = data.outroCoverFlight !== false;
    if (levelSongsToggle) levelSongsToggle.checked = data.levelSongs !== false;

    selectRestoredValue(fontSizeSelect, data.fontSize, 32, 10, 100, value => `${value}px`);

    currentProviderOrder = normalizeOrder(data.providerOrder);
    currentProviderEnabled = normalizeEnabled(data.providerEnabled);
    renderProviderList();
    
  }
);

// A switch or choice whose save fails goes back to what is saved (it stayed as changed, and the
// setting came back the old way the next time, with nothing said).
function saveSyncSetting(control, values, defaults) {
  chrome.storage.sync.set(values, () => {
    if (!chrome.runtime.lastError) return;
    const key = Object.keys(defaults)[0];
    chrome.storage.sync.get(defaults, data => {
      if (chrome.runtime.lastError) return;
      if (control.type === "checkbox") control.checked = Boolean(data[key]);
      else control.value = String(data[key]);
    });
    control.title = "保存できませんでした。もう一度お試しください。";
    setTimeout(() => control.removeAttribute("title"), 5000);
  });
}
enabledToggle.addEventListener("change", () => saveSyncSetting(enabledToggle, { enabled: enabledToggle.checked }, { enabled: true }));
fontSizeSelect.addEventListener("change", () => saveSyncSetting(fontSizeSelect, { fontSize: Number(fontSizeSelect.value), uiVersion: 9 }, { fontSize: 32 }));
focusFadeToggle.addEventListener("change", () => saveSyncSetting(focusFadeToggle, { focusFade: focusFadeToggle.checked }, { focusFade: true }));
autoLyricsOnIdleToggle.addEventListener("change", () => saveSyncSetting(autoLyricsOnIdleToggle, { autoLyricsOnIdle: autoLyricsOnIdleToggle.checked }, { autoLyricsOnIdle: true }));
wordGlowToggle.addEventListener("change", () => saveSyncSetting(wordGlowToggle, { wordGlow: wordGlowToggle.checked }, { wordGlow: true }));
lineFillToggle?.addEventListener("change", () => saveSyncSetting(lineFillToggle, { lineFill: lineFillToggle.checked }, { lineFill: true }));
prefetchNextLyricsToggle.addEventListener("change", () => saveSyncSetting(prefetchNextLyricsToggle, { prefetchNextLyrics: prefetchNextLyricsToggle.checked }, { prefetchNextLyrics: true }));
outroNextSongToggle?.addEventListener("change", () => saveSyncSetting(outroNextSongToggle, { outroNextSong: outroNextSongToggle.checked }, { outroNextSong: true }));
paneResizeMotionToggle?.addEventListener("change", () => saveSyncSetting(paneResizeMotionToggle, { paneResizeMotion: paneResizeMotionToggle.checked }, { paneResizeMotion: true }));
fullscreenProgressLineToggle?.addEventListener("change", () => saveSyncSetting(fullscreenProgressLineToggle, { fullscreenProgressLine: fullscreenProgressLineToggle.checked }, { fullscreenProgressLine: true }));
outroCoverFlightToggle?.addEventListener("change", () => saveSyncSetting(outroCoverFlightToggle, { outroCoverFlight: outroCoverFlightToggle.checked }, { outroCoverFlight: true }));
fullscreenIdleCenterToggle?.addEventListener("change", () => saveSyncSetting(fullscreenIdleCenterToggle, { fullscreenIdleCenter: fullscreenIdleCenterToggle.checked }, { fullscreenIdleCenter: true }));
levelSongsToggle?.addEventListener("change", () => saveSyncSetting(levelSongsToggle, { levelSongs: levelSongsToggle.checked }, { levelSongs: true }));
pauseFadeMs?.addEventListener("change", () => saveSyncSetting(pauseFadeMs, { pauseFadeMs: Number(pauseFadeMs.value) }, { pauseFadeMs: 300 }));
lyricsWeight?.addEventListener("change", () => saveSyncSetting(lyricsWeight, { lyricsWeight: lyricsWeight.value }, { lyricsWeight: "normal" }));
lyricsSpacing?.addEventListener("change", () => saveSyncSetting(lyricsSpacing, { lyricsSpacing: lyricsSpacing.value }, { lyricsSpacing: "normal" }));

const userDataKeys = ["ytmlsTrackTimingOffsetsV174", "ytmlsManualSearchOverridesV190", "ytmlsLyricsEditsV199", "ytmlsPinnedLyricsV200", "ytmlsLocalLyricsV200", "ytmlsManualReadingsV256", "ytmlsTrackDisplayV280", "ytmlsBookmarksV310"];
chrome.storage.local.get(userDataKeys, data => {
  const summary = document.getElementById("savedDataSummary");
  if (chrome.runtime.lastError) { summary.textContent = "取得できませんでした"; return; }
  const ids = new Set(userDataKeys.flatMap(key => Object.keys(data[key] || {})));
  chrome.storage.local.getBytesInUse(userDataKeys, bytes => {
    summary.textContent = chrome.runtime.lastError ? `${ids.size}曲`
      : `${ids.size}曲・${(bytes / 1024 / 1024).toFixed(2)} MB`;
  });
});
document.getElementById("extensionVersion").textContent = `v${chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version}`;

