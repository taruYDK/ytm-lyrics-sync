// Settings: switches saved in chrome.storage.local for the screen on YouTube Music
// (the Mac Music-style screen, and showing YouTube Music's comments).
(() => {
  const status = document.getElementById('musicGlassQuickStatus');
  const say = text => {
    if (status) status.textContent = text;
  };
  // invert: the switch shows the opposite of the saved value (コメント欄を表示 ⇔ hideYtmComments).
  function bind(id, key, invert = false) {
    const toggle = document.getElementById(id);
    if (!toggle) return;
    const shown = value => (invert ? !value : value);
    let saved = true;
    toggle.disabled = true;
    chrome.storage.local.get({[key]: true}, data => {
      if (chrome.runtime.lastError) {
        say('設定を読み込めませんでした。開き直してください。');
        return;
      }
      saved = data[key] !== false;
      toggle.checked = shown(saved);
      toggle.disabled = false;
    });
    toggle.addEventListener('change', () => {
      const value = shown(toggle.checked);
      toggle.disabled = true;
      say('');
      chrome.storage.local.set({[key]: value}, () => {
        toggle.disabled = false;
        if (chrome.runtime.lastError) {
          toggle.checked = shown(saved);
          say('保存できませんでした。もう一度お試しください。');
          return;
        }
        saved = value;
      });
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) {
        saved = changes[key].newValue !== false;
        toggle.checked = shown(saved);
      }
    });
  }
  bind('appleShellToggle', 'appleShellEnabled');
  // 背景・テーマ is always on under the Mac-style screen (music-glass.js), so its switch shows only without it.
  const themeRow = document.getElementById('musicGlassQuickRow');
  if (themeRow) {
    const pressed = document.getElementById('appleShellToggle')?.closest('.setting-row');
    const content = document.querySelector('.settings-content');
    // The row is above the switch that shows it: the list is scrolled by as much as the switch moved, so it
    // stays under the pointer (it slid 56px down, and a second press landed on another row).
    const showThemeRow = macOn => {
      const top = () => pressed?.getBoundingClientRect().top || 0;
      const before = top();
      themeRow.hidden = macOn;
      if (content) content.scrollTop += top() - before;
    };
    chrome.storage.local.get({appleShellEnabled: true}, data => {
      if (!chrome.runtime.lastError) showThemeRow(data.appleShellEnabled !== false);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.appleShellEnabled) showThemeRow(changes.appleShellEnabled.newValue !== false);
    });
  }
  bind('appleSideAutohideToggle', 'appleSideAutohide');
  // コメント欄を表示 (on) = hideYtmComments false. The saved key stays the hiding one (its default,
  // true, hides the comments) so the choice people already made is kept.
  bind('ytmCommentsToggle', 'hideYtmComments', true);

  // ジャケット背景: one choice over two saved settings. 動く = moving background (Mac-style screen),
  // 止まった = the still artwork behind the page, 使わない = no artwork.
  const jacket = document.getElementById('jacketBackground');
  if (jacket) {
    const current = {appleAmbientEnabled: true, musicGlassArtwork: true};
    const choice = () =>
      current.musicGlassArtwork === false ? 'off' : current.appleAmbientEnabled === false ? 'still' : 'move';
    const values = {
      move: {appleAmbientEnabled: true, musicGlassArtwork: true},
      still: {appleAmbientEnabled: false, musicGlassArtwork: true},
      off: {appleAmbientEnabled: false, musicGlassArtwork: false}
    };
    chrome.storage.local.get({...current}, data => {
      if (chrome.runtime.lastError) {
        say('設定を読み込めませんでした。開き直してください。');
        return;
      }
      Object.assign(current, data);
      jacket.value = choice();
      jacket.disabled = false;
    });
    jacket.addEventListener('change', () => {
      const next = values[jacket.value] || values.move;
      const before = choice();
      jacket.disabled = true;
      say('');
      chrome.storage.local.set(next, () => {
        jacket.disabled = false;
        if (chrome.runtime.lastError) {
          jacket.value = before;
          say('保存できませんでした。もう一度お試しください。');
          return;
        }
        Object.assign(current, next);
      });
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      for (const key of Object.keys(current)) if (changes[key]) current[key] = changes[key].newValue !== false;
      jacket.value = choice();
    });
  }
})();
