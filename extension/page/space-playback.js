(() => {
  'use strict';
  let enabled = true;
  let bridgeEnabled = true;
  let currentId = '';
  let snapshotAt = 0;
  let held = false;
  let keyboardFocus = true;
  window.addEventListener(
    'pointerdown',
    () => {
      keyboardFocus = false;
      document.documentElement.classList.add('ytmls-pointer-focus');
    },
    true
  );
  window.addEventListener(
    'keydown',
    e => {
      // Alt+Tab and Ctrl+Tab go to another window or tab: they do not choose a button here. Taken for that,
      // the tab pressed last had a white ring around it on the way back.
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        keyboardFocus = true;
        document.documentElement.classList.remove('ytmls-pointer-focus');
      }
    },
    true
  );
  // One setting (settings-schema.js): read now, and again on each change (changed: false the first time).
  const watchSetting = (key, use) => {
    chrome.storage.sync.get(YTMLSSettings.defaults(key), saved => use(YTMLSSettings.read(key, saved[key]), false));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes[key]) use(YTMLSSettings.read(key, changes[key].newValue), true);
    });
  };
  watchSetting('enabled', on => {
    enabled = on;
  });
  // Player snapshots and settings arrive over the private channel (bridge-channel.js).
  const bridge = globalThis.ytmlsBridge;
  if (!bridge) return;
  bridge.onSend(message => {
    if (message?.type === 'tracking-config') {
      bridgeEnabled = message.enabled === true;
      if (!bridgeEnabled) {
        currentId = '';
        snapshotAt = 0;
      }
    }
  });
  // The pause / resume fade (player-bridge.js): sent once the player answers, and again on change.
  let fadeMs = 300;
  let fadeSent = false;
  // The same length on the page (--ytmls-pause-fade): the lyrics settle back as the sound fades out
  // (apple-shell.css, paused).
  const showFade = () => document.documentElement?.style.setProperty('--ytmls-pause-fade', `${fadeMs}ms`);
  const sendFade = () => {
    fadeSent = true;
    showFade();
    bridge.send({type: 'fade-config', payload: {ms: fadeMs}});
  };
  watchSetting('pauseFadeMs', (ms, changed) => {
    fadeMs = ms;
    showFade();
    if (changed || fadeSent) sendFade();
  });
  // 曲ごとの音量をそろえる (player-bridge.js): sent with the fade, and again on change.
  let levelOn = true;
  const sendLevel = () => bridge.send({type: 'level-config', payload: {on: levelOn}});
  watchSetting('levelSongs', (on, changed) => {
    levelOn = on;
    if (changed || fadeSent) sendLevel();
  });
  // 動画を最高画質で再生 (player-bridge.js): the same way.
  let bestVideo = true;
  const sendQuality = () => bridge.send({type: 'quality-config', payload: {on: bestVideo}});
  watchSetting('videoBestQuality', (on, changed) => {
    bestVideo = on;
    if (changed || fadeSent) sendQuality();
  });
  bridge.listen(message => {
    if (message?.type !== 'snapshot') return;
    if (!fadeSent) {
      sendFade();
      sendLevel();
      sendQuality();
    }
    currentId = String(message.payload?.videoId || '');
    snapshotAt = performance.now();
  });
  function editable(event) {
    return event
      .composedPath()
      .some(
        el =>
          el instanceof Element &&
          (el.isContentEditable ||
            el.matches('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])'))
      );
  }
  window.addEventListener(
    'keydown',
    e => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || editable(e)) {
        return;
      }
      if (!enabled || !bridgeEnabled || !currentId || performance.now() - snapshotAt > 1500) return;
      const path = e.composedPath();
      // The settings over the page: Space on their × presses it. (Tab was pressed inside their frame,
      // which does not reach here, so the focus did not look like the keyboard's.)
      if (path.some(el => el instanceof Element && el.id === 'ytmls-settings-overlay')) return;
      const lyricRow = path.some(
        el => el instanceof Element && el.matches('#ytmls-list .ytmls-line, #ytmls-fullscreen .ytmls-full-line')
      );
      if (
        !lyricRow &&
        keyboardFocus &&
        path.some(
          el =>
            el instanceof Element &&
            el.matches(':focus-visible') &&
            el.matches(
              'button, a[href], summary, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="slider"], [role="switch"], [role="checkbox"], [role="tab"]'
            )
        )
      ) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      held = true;
      if (!e.repeat) bridge.send({type: 'toggle-playback', payload: {videoId: currentId}});
    },
    true
  );
  window.addEventListener(
    'keyup',
    e => {
      if (e.code !== 'Space' || !held) return;
      held = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );
  window.addEventListener('blur', () => {
    held = false;
  });
})();
