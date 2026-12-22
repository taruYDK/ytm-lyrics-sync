// The backup page: the version under the title.
(() => {
  'use strict';
  const version = document.getElementById('backupVersion');
  try {
    if (version) {
      version.textContent = `v${chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version}`;
    }
  } catch (_) {}
})();
