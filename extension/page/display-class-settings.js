(() => {
  'use strict';
  const settings = {
    ytmlsExtraMotionEnabled: {
      defaultValue: true,
      className: 'ytmls-extra-motion-disabled',
      enabled: value => value === false
    },
    ytmlsDepthAnimationEnabled: {
      defaultValue: true,
      className: 'ytmls-depth-animation-disabled',
      enabled: value => value === false
    },
    // The rounded player bar (when the Mac-style screen is off) is always on: its switch was removed.
    ytmlsPlayerBarCustomEnabled: {defaultValue: true, className: 'ytmls-custom-playerbar', enabled: () => true}
  };
  const revisions = Object.fromEntries(Object.keys(settings).map(key => [key, 0]));
  const apply = (key, value) =>
    document.documentElement.classList.toggle(settings[key].className, settings[key].enabled(value));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of Object.keys(settings)) {
      if (changes[key]) {
        revisions[key]++;
        apply(key, changes[key].newValue);
      }
    }
  });
  const initialRevisions = {...revisions};
  const defaults = Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, value.defaultValue]));
  chrome.storage.local.get(defaults, data => {
    if (chrome.runtime.lastError) return;
    for (const key of Object.keys(settings)) if (revisions[key] === initialRevisions[key]) apply(key, data[key]);
  });
  // 軽量モード was removed (it had no switch left, so anyone who had it on could not turn it off).
  // A saved "on" is cleared once.
  chrome.storage.local.get({musicGlassLightweight: false}, data => {
    if (!chrome.runtime.lastError && data.musicGlassLightweight === true) {
      chrome.storage.local.remove('musicGlassLightweight', () => void chrome.runtime.lastError);
    }
  });
})();
