  // ---------- Mac-style shortcuts (Ctrl on Windows, ⌘ on Mac) ----------
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const MOD = isMac ? '⌘' : 'Ctrl+';
  const SHIFT = isMac ? '⇧' : 'Shift+';
  const SHORTCUTS = [
    {name: 'next', label: '次へ', keys: `${MOD}→`, match: e => !e.shiftKey && e.key === 'ArrowRight', run: () => transport.next(), text: false},
    {name: 'prev', label: '前へ', keys: `${MOD}←`, match: e => !e.shiftKey && e.key === 'ArrowLeft', run: () => transport.prev(), text: false},
    {name: 'volumeUp', label: '音量を上げる', keys: `${MOD}↑`, match: e => !e.shiftKey && e.key === 'ArrowUp', run: () => setVolume(getVolume().volume + 10), text: false},
    {name: 'volumeDown', label: '音量を下げる', keys: `${MOD}↓`, match: e => !e.shiftKey && e.key === 'ArrowDown', run: () => setVolume(getVolume().volume - 10), text: false},
    {name: 'search', label: '検索', keys: `${MOD}F`, match: e => !e.shiftKey && e.code === 'KeyF', run: focusSearch, text: true},
    {name: 'lyrics', label: '歌詞', keys: `${SHIFT}${MOD}L`, match: e => e.shiftKey && e.code === 'KeyL', run: () => toggleLyricsView(), text: true},
    {name: 'queue', label: '次に再生', keys: `${SHIFT}${MOD}U`, match: e => e.shiftKey && e.code === 'KeyU', run: () => toggleQueueView(), text: true},
    {name: 'miniplayer', label: 'ミニプレーヤー', keys: `${SHIFT}${MOD}P`, match: e => e.shiftKey && e.code === 'KeyP', run: () => toggleMiniPlayer(), text: true},
  ];
  function editableTarget(event) {
    return event.composedPath().some(el => el instanceof Element && (el.isContentEditable || el.matches('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])')));
  }
  function focusSearch() {
    const input = ui.searchBox?.querySelector('input');
    if (!input) return;
    if (root.classList.contains('ytmls-am-no-side')) root.classList.add('ytmls-am-drawer-open');
    else if (root.classList.contains('ytmls-am-compact')) ui.searchBox.classList.add('is-open');
    input.focus();
    input.select();
  }
  document.addEventListener('keydown', event => {
    if (!root.classList.contains('ytmls-am') || event.altKey || event.isComposing) return;
    if (!(isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return;
    const shortcut = SHORTCUTS.find(item => item.match(event));
    if (!shortcut) return;
    // Arrow keys with Ctrl move by word in a text field: leave those to the field.
    if (!shortcut.text && editableTarget(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat || shortcut.name.startsWith('volume')) shortcut.run();
  }, true);
  function addShortcutHints() {
    for (const shortcut of SHORTCUTS) {
      const el = ui[shortcut.name];
      if (!el) continue;
      const label = `${shortcut.label}（${shortcut.keys}）`;
      el.setAttribute('aria-label', label);
      el.setAttribute('aria-keyshortcuts', shortcut.keys.replace('⌘', 'Meta+').replace('⇧', 'Shift+'));
    }
    const input = ui.searchBox?.querySelector('input');
    if (input) input.placeholder = `検索（${MOD}F）`;
  }

