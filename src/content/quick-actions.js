// ---------- よく使う操作：「その他」の上段と、歌詞の行のボタン ----------
// The その他 menu had grown long, so the four things used most sit in a row of icons at its top
// (小窓・全画面・検索・ループ); their rows further down are hidden (the rows stay, so their own
// code keeps them up to date and the icons simply press them). And a lyrics line under the pointer
// shows small buttons at its right end: play from here, repeat this line, share it.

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
  quickMenuButton(row, 'loop', 'ループ', 'repeat', () => menu.querySelector('#ytmls-line-loop')?.click());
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

// ---------- 歌詞の行のボタン ----------
let lineActionsEl = null;
let lineActionsRow = null;
function lineActionsIndex(row) {
 return row && listEl && row.parentElement === listEl ? Array.prototype.indexOf.call(listEl.children, row) : -1;
}
function hideLineActions() {
 lineActionsRow = null;
 if (lineActionsEl && !lineActionsEl.hidden) lineActionsEl.hidden = true;
}
function placeLineActions(row) {
 const index = lineActionsIndex(row);
 const line = STATE.lines[index];
 if (index < 0 || !line || !STATE.enabled || !lineActionsEl) { hideLineActions(); return; }
 lineActionsRow = row;
 const synced = Boolean(STATE.hasSync && Number.isFinite(line.time));
 const loopHidden = !synced || typeof startLineLoop !== 'function';
 const shareHidden = typeof openShareCard !== 'function' || !String(line.text || '').trim();
 // Nothing to offer on this line (an empty line of lyrics without times): no empty pill.
 if (!synced && shareHidden) { hideLineActions(); return; }
 lineActionsEl.querySelector('[data-action="play"]').hidden = !synced;
 lineActionsEl.querySelector('[data-action="loop"]').hidden = loopHidden;
 lineActionsEl.querySelector('[data-action="share"]').hidden = shareHidden;
 const list = listEl.getBoundingClientRect(), rect = row.getBoundingClientRect();
 // Only while the row is in view; at its right end, in the middle of its first line of text.
 if (rect.bottom < list.top + 8 || rect.top > list.bottom - 8) { hideLineActions(); return; }
 lineActionsEl.hidden = false;
 const top = Math.max(list.top, Math.min(list.bottom - lineActionsEl.offsetHeight, rect.top + Math.min(rect.height, 64) / 2 - lineActionsEl.offsetHeight / 2));
 lineActionsEl.style.top = `${Math.round(top)}px`;
 lineActionsEl.style.left = `${Math.round(list.right - lineActionsEl.offsetWidth - 14)}px`;
}
function ensureLineActions() {
 if (!listEl || listEl.dataset.lineActions === 'on') return;
 listEl.dataset.lineActions = 'on';
 if (!lineActionsEl) {
  lineActionsEl = document.createElement('div');
  lineActionsEl.id = 'ytmls-line-actions';
  lineActionsEl.hidden = true;
  const add = (action, label, text) => {
   const button = document.createElement('button');
   button.type = 'button'; button.dataset.action = action; button.textContent = text;
   button.setAttribute('aria-label', label); button.title = label;
   lineActionsEl.append(button);
  };
  add('play', 'ここから再生', '▶');
  add('loop', 'この行をくり返す', '↻');
  add('share', 'この行を共有', '↗');
  lineActionsEl.addEventListener('click', event => {
   const button = event.target.closest?.('button');
   const row = lineActionsRow, index = lineActionsIndex(row);
   if (!button || index < 0) return;
   event.stopPropagation();
   const action = button.dataset.action;
   if (action === 'play') row.click();
   else if (action === 'loop') {
    if (typeof lineLoopValid === 'function' && lineLoopValid()) stopLineLoop();
    row.click();
    startLineLoop(index);
   } else if (action === 'share') openShareCard(index);
   hideLineActions();
  });
  lineActionsEl.addEventListener('pointerleave', event => { if (!listEl?.contains(event.relatedTarget)) hideLineActions(); });
 }
 if (!lineActionsEl.isConnected) document.body.append(lineActionsEl);
 listEl.addEventListener('pointerover', event => {
  if (event.pointerType === 'touch') return;
  const row = event.target.closest?.('.ytmls-line');
  if (row && row !== lineActionsRow) placeLineActions(row);
 });
 listEl.addEventListener('pointerleave', event => { if (!lineActionsEl?.contains(event.relatedTarget)) hideLineActions(); });
 listEl.addEventListener('scroll', () => { if (lineActionsRow) placeLineActions(lineActionsRow); }, {passive: true});
}
function refreshLineActions() {
 // A row that went away (new lyrics) or a panel that closed: no buttons left floating.
 if (lineActionsRow && (!lineActionsRow.isConnected || !panelEl?.isConnected || panelEl.style.display === 'none')) hideLineActions();
}
