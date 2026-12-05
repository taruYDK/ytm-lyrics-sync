// ---------- よく使う操作：「その他」の上段 ----------
// The その他 menu had grown long, so the four things used most sit in a row of icons at its top
// (小窓・全画面・検索・ループ); their rows further down are hidden (the rows stay, so their own
// code keeps them up to date and the icons simply press them).
// (The buttons on the lyrics line under the pointer were removed at the user's request.)

function quickMenuButton(row, name, label, icon, onClick) {
 const button = document.createElement('button');
 button.type = 'button';
 button.className = 'ytmls-quick-button';
 button.dataset.quick = name;
 button.dataset.icon = icon;
 button.setAttribute('aria-label', label);
 const text = document.createElement('span');
 text.textContent = label;
 button.append(text);
 button.addEventListener('click', onClick);
 row.append(button);
 return button;
}
function closeMenuThen(fn) {
 const more = lyricsToolsEl?.querySelector('#ytmls-more');
 if (more) closeMoreMenu(more);
 fn();
}
function ensureMenuQuickRow() {
 const body = lyricsToolsEl?.querySelector('#ytmls-more .ytmls-more-body');
 if (!body) return;
 const menu = body;
 let row = menu.querySelector('.ytmls-quick-row');
 if (!row) {
  row = document.createElement('div');
  row.className = 'ytmls-quick-row';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'よく使う操作');
  // 小窓 presses the tools row (it also says 小窓を閉じる while open).
  quickMenuButton(row, 'mini', '小窓', 'pip', () => menu.querySelector('#ytmls-mini-player')?.click());
  quickMenuButton(row, 'fullscreen', '全画面', 'expand', () => closeMenuThen(openPracticeFullscreen));
  quickMenuButton(row, 'search', '検索', 'search', () => closeMenuThen(() => togglePhraseSearch()));
  quickMenuButton(row, 'loop', '1行リピート', 'repeat', () => menu.querySelector('#ytmls-line-loop')?.click());
  menu.prepend(row);
 }
 // The rows these stand for: hidden further down (a class, so their own code can still use hidden).
 const fullscreenRow = menu.querySelector('#ytmls-practice-controls > button[data-icon="expand"]');
 for (const el of [menu.querySelector('#ytmls-mini-player'), menu.querySelector('#ytmls-line-loop'), fullscreenRow]) el?.classList.add('ytmls-quick-dup');
 const mini = menu.querySelector('#ytmls-mini-player'), loop = menu.querySelector('#ytmls-line-loop');
 const set = (name, {hidden = false, disabled = false, pressed = null, label = null} = {}) => {
  const button = row.querySelector(`[data-quick="${name}"]`);
  if (!button) return;
  if (button.hidden !== hidden) button.hidden = hidden;
  if (button.disabled !== disabled) button.disabled = disabled;
  if (pressed == null) button.removeAttribute('aria-pressed'); else setAttrIfChanged(button, 'aria-pressed', String(pressed));
  if (label) setAttrIfChanged(button, 'aria-description', label);
 };
 const lyricsShown = Boolean(STATE.enabled && STATE.lines.length);
 set('mini', {hidden: !mini || mini.hidden, pressed: typeof miniPlayerWindow !== 'undefined' && Boolean(miniPlayerWindow), label: mini?.textContent || ''});
 set('fullscreen', {disabled: !fullscreenRow || fullscreenRow.disabled, label: '全画面歌詞ビュー'});
 set('search', {disabled: !lyricsShown, pressed: typeof phraseSearchOpened !== 'undefined' && (phraseSearchOpened || (!STATE.trackingEnabled && lyricsShown)), label: 'この曲の歌詞から探す'});
 set('loop', {hidden: !loop, disabled: !loop || loop.disabled, pressed: loop?.getAttribute('aria-pressed') === 'true', label: loop?.textContent || '今の行をくり返す'});
}
