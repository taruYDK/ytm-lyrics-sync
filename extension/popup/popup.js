// The settings screen: each switch and choice shows its saved setting and saves its change. What the
// settings are, start as and may be is in settings-schema.js; the list of lyrics sources is in
// provider-list.js.
const trackingPosition = document.getElementById('trackingPosition');
const manualScrollReturnMs = document.getElementById('manualScrollReturnMs');
const fontSizeSelect = document.getElementById('fontSizeSelect');
const SAVE_FAILED = '保存できませんでした。もう一度お試しください。';
const noticeTimers = new Map();
function showPopupNotice(element, message, transient = true) {
  clearTimeout(noticeTimers.get(element));
  element.textContent = message;
  // Saved: a small green check springs in before the words (popup.css .is-saved).
  element.classList?.remove('is-saved');
  if (transient && /保存しました/.test(message) && element.classList) {
    void element.offsetWidth;
    element.classList.add('is-saved');
  }
  if (transient) {
    noticeTimers.set(
      element,
      setTimeout(() => {
        element.classList?.remove('is-saved');
        element.textContent = '';
        noticeTimers.delete(element);
      }, 2200)
    );
  }
}
// A choice restored from a backup that is not in the list is added to it.
function selectRestoredValue(select, value, fallback, min, max, label) {
  const actual = Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  if (!Array.from(select.options || []).some(option => Number(option.value) === actual)) {
    const option = document.createElement('option');
    option.value = String(actual);
    option.textContent = label(actual) + '（復元値）';
    select.appendChild(option);
  }
  select.value = String(actual);
}
function showTrackingPosition() {
  document.getElementById('trackingPositionValue').textContent = '上から' + trackingPosition.value + '%';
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
    showPopupNotice(document.getElementById('trackingSettingsStatus'), error ? SAVE_FAILED : '保存しました', !error);
    // Not saved: back to what is.
    if (error) {
      chrome.storage.sync.get(YTMLSSettings.defaults('trackingPosition', 'manualScrollReturnMs'), data => {
        if (!chrome.runtime.lastError && revision === trackingSaveRevision) showTrackingSettings(data);
      });
    }
  });
}
function showTrackingSettings(data) {
  trackingPosition.value = YTMLSSettings.read('trackingPosition', data.trackingPosition);
  showTrackingPosition();
  selectRestoredValue(manualScrollReturnMs, data.manualScrollReturnMs, 3500, 1000, 10000, value => `${value / 1000}秒`);
}
function saveTrackingSetting(key, value) {
  pendingTrackingSettings[key] = value;
  trackingSaveRevision++;
  if (trackingSaveTimer !== null) clearTimeout(trackingSaveTimer);
  showPopupNotice(document.getElementById('trackingSettingsStatus'), '保存待ち…', false);
  trackingSaveTimer = setTimeout(flushTrackingSettings, 500);
}
// Commit a pending edit when the popup loses visibility or closes.
window.addEventListener('pagehide', flushTrackingSettings);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushTrackingSettings();
});
trackingPosition.addEventListener('input', showTrackingPosition);
trackingPosition.addEventListener('change', () =>
  saveTrackingSetting('trackingPosition', Number(trackingPosition.value))
);
manualScrollReturnMs.addEventListener('change', () =>
  saveTrackingSetting('manualScrollReturnMs', Number(manualScrollReturnMs.value))
);

// The switches (id: the setting's name + "Toggle") and the choices (id: the name), from the schema.
const settingControls = [
  ...YTMLSSettings.names('flag').map(key => ({key, control: document.getElementById(`${key}Toggle`)})),
  ...YTMLSSettings.names('choice').map(key => ({key, control: document.getElementById(key)}))
].filter(({control}) => control);
// These say "保存しました" in a line under their group.
const STATUS_LINES = {
  readingJapanese: 'readingSettingsStatus',
  readingEnglish: 'readingSettingsStatus',
  showTranslation: 'translationSettingsStatus'
};
function showSetting(control, key, value) {
  const shown = YTMLSSettings.read(key, value);
  if (YTMLSSettings.spec(key).kind === 'flag') control.checked = shown;
  else control.value = String(shown);
}
// What the control is set to, as the setting is saved (a choice of numbers is saved as a number).
function chosenValue(control, key) {
  const {kind, options} = YTMLSSettings.spec(key);
  return kind === 'flag' ? control.checked : options.find(option => String(option) === control.value);
}
// At the bottom of the window for a few seconds, whichever setting it was.
let saveErrorTimer = 0;
function showSaveError(failed) {
  const line = document.getElementById('saveError');
  clearTimeout(saveErrorTimer);
  line.textContent = failed ? SAVE_FAILED : '';
  if (failed) saveErrorTimer = setTimeout(() => (line.textContent = ''), 5000);
}
// A save that fails puts the control back to what is saved (it stayed as changed, and the setting
// came back the old way the next time, with nothing said).
function saveSetting(control, key, values, show) {
  chrome.storage.sync.set(values, () => {
    const error = chrome.runtime.lastError;
    const line = STATUS_LINES[key] && document.getElementById(STATUS_LINES[key]);
    if (line) showPopupNotice(line, error ? '' : '保存しました');
    showSaveError(error);
    if (!error) return;
    chrome.storage.sync.get(YTMLSSettings.defaults(key), data => {
      if (!chrome.runtime.lastError) show(data[key]);
    });
  });
}
for (const {key, control} of settingControls) {
  control.addEventListener('change', () =>
    saveSetting(control, key, {[key]: chosenValue(control, key)}, value => showSetting(control, key, value))
  );
}
const showFontSize = value => selectRestoredValue(fontSizeSelect, value, 32, 10, 100, size => `${size}px`);
fontSizeSelect.addEventListener('change', () =>
  saveSetting(fontSizeSelect, 'fontSize', {fontSize: Number(fontSizeSelect.value), uiVersion: 9}, showFontSize)
);

function showSavedSettings() {
  chrome.storage.sync.get(
    YTMLSSettings.defaults(
      'fontSize',
      'trackingPosition',
      'manualScrollReturnMs',
      ...settingControls.map(({key}) => key)
    ),
    data => {
      for (const {key, control} of settingControls) showSetting(control, key, data[key]);
      showTrackingSettings(data);
      showFontSize(data.fontSize);
    }
  );
}
showSavedSettings();
globalThis.ytmlsShowSavedSettings = showSavedSettings; // backup-view.js: after a restore there

const userDataKeys = [
  'ytmlsTrackTimingOffsetsV174',
  'ytmlsManualSearchOverridesV190',
  'ytmlsLyricsEditsV199',
  'ytmlsPinnedLyricsV200',
  'ytmlsLocalLyricsV200',
  'ytmlsManualReadingsV256',
  'ytmlsTrackDisplayV280',
  'ytmlsBookmarksV310'
];
function refreshSavedData() {
  chrome.storage.local.get(userDataKeys, data => {
    const summary = document.getElementById('savedDataSummary');
    if (chrome.runtime.lastError) {
      summary.textContent = '取得できませんでした';
      return;
    }
    const ids = new Set(userDataKeys.flatMap(key => Object.keys(data[key] || {})));
    ids.delete(YTMLSSettings.SHARED_READINGS_ID);
    chrome.storage.local.getBytesInUse(userDataKeys, bytes => {
      summary.textContent = chrome.runtime.lastError
        ? `${ids.size}曲`
        : `${ids.size}曲・${(bytes / 1024 / 1024).toFixed(2)} MB`;
    });
  });
}
refreshSavedData();
globalThis.ytmlsRefreshSavedData = refreshSavedData; // backup-view.js: after songs were deleted there
document.getElementById('extensionVersion').textContent =
  `v${chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version}`;
