// 歌詞の入手先 in the settings screen: which lyrics sources are used, and the order they are tried in.
const providerList = document.getElementById('providerList');
const providerNote = document.getElementById('providerNote');
const {PROVIDERS} = YTMLSSettings;
let {providerOrder: currentProviderOrder, providerEnabled: currentProviderEnabled} = YTMLSSettings.defaults(
  'providerOrder',
  'providerEnabled'
);

function saveProviderConfig(message = '設定を保存しました') {
  chrome.storage.sync.set(
    {
      providerOrder: currentProviderOrder,
      providerEnabled: currentProviderEnabled,
      uiVersion: 9
    },
    () => {
      const error = chrome.runtime.lastError;
      showPopupNotice(providerNote, error ? SAVE_FAILED : message, !error);
      if (error) showSavedProviders(); // not saved: the list goes back to what is
    }
  );
}

function moveProvider(from, to) {
  if (from === to) return;
  const [key] = currentProviderOrder.splice(from, 1);
  currentProviderOrder.splice(to, 0, key);
  renderProviderList();
  saveProviderConfig();
}

// Dragging a provider row by its handle: the row follows the pointer, the rows it passes slide out
// of its way, and on release the order is saved (a release where it started, or a drag the browser
// cut short, changes nothing).
function startProviderDrag(event, row, from) {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget;
  const rows = [...providerList.querySelectorAll('.provider-row:not([data-fixed])')];
  const step = row.getBoundingClientRect().height;
  const startY = event.clientY;
  let to = from;
  handle.setPointerCapture?.(event.pointerId);
  row.classList.add('is-dragging');
  providerList.classList.add('is-sorting');
  const move = e => {
    const dy = Math.max(-from * step, Math.min((rows.length - 1 - from) * step, e.clientY - startY));
    row.style.transform = `translateY(${dy}px)`;
    to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / step)));
    rows.forEach((other, i) => {
      if (other === row) return;
      const shift = i > from && i <= to ? -step : i < from && i >= to ? step : 0;
      other.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  };
  const end = e => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    providerList.classList.remove('is-sorting');
    if (to === from || e.type === 'pointercancel') {
      row.classList.remove('is-dragging');
      rows.forEach(other => {
        other.style.transform = '';
      });
      return;
    }
    moveProvider(from, to);
    providerList.querySelector(`.provider-handle[data-index="${to}"]`)?.focus({preventScroll: true});
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

function providerPart(tag, className, text) {
  const part = document.createElement(tag);
  part.className = className;
  if (text !== undefined) part.textContent = text;
  return part;
}
function providerCheckbox(checked, label) {
  const checkbox = providerPart('input', 'provider-enabled');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.setAttribute('aria-label', label);
  return checkbox;
}

// The lyrics the user added come first, always.
function localProviderRow() {
  const row = providerPart('div', 'provider-row');
  row.dataset.fixed = 'true';
  const checkbox = providerCheckbox(true, 'ローカル歌詞は常に有効です');
  checkbox.disabled = true;
  row.append(
    checkbox,
    providerPart('span', 'provider-rank', '1'),
    providerPart('span', 'provider-name', 'ローカル歌詞'),
    providerPart('span', 'provider-fixed-badge', '最優先')
  );
  return row;
}

function providerRow({key, label}, index) {
  const row = providerPart('div', 'provider-row');
  const checkbox = providerCheckbox(currentProviderEnabled[key] !== false, `${label}を有効化`);
  checkbox.addEventListener('change', () => {
    const next = {...currentProviderEnabled, [key]: checkbox.checked};
    if (!Object.values(next).some(Boolean)) {
      checkbox.checked = true;
      showPopupNotice(providerNote, '入手先は少なくとも1つオンにしてください');
      return;
    }
    currentProviderEnabled = next;
    saveProviderConfig();
  });
  row.append(
    checkbox,
    providerPart('span', 'provider-rank', String(index + 2)),
    providerPart('span', 'provider-name', label),
    providerHandle(row, label, index)
  );
  return row;
}

// Like the lists in System Settings: the order changes by dragging the ≡ handle at the right end
// of the row (or, with the handle focused, by the up and down arrow keys).
function providerHandle(row, label, index) {
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'provider-handle';
  handle.dataset.index = String(index);
  handle.setAttribute('aria-label', `${label}の順番（${index + 2}番目）。上下の矢印キーで動かせます`);
  handle.innerHTML =
    '<svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true"><path d="M1 1.5h14M1 6h14M1 10.5h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  handle.addEventListener('keydown', event => {
    const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : -1;
    if (to < 0 || to >= currentProviderOrder.length) return;
    event.preventDefault();
    moveProvider(index, to);
    providerList.querySelector(`.provider-handle[data-index="${to}"]`)?.focus();
  });
  handle.addEventListener('pointerdown', event => startProviderDrag(event, row, index));
  return handle;
}

function renderProviderList() {
  providerList.replaceChildren(
    localProviderRow(),
    ...currentProviderOrder.map((key, index) =>
      providerRow(
        PROVIDERS.find(provider => provider.key === key),
        index
      )
    )
  );
}

function showSavedProviders() {
  chrome.storage.sync.get(YTMLSSettings.defaults('providerOrder', 'providerEnabled'), data => {
    if (chrome.runtime.lastError) return;
    currentProviderOrder = YTMLSSettings.providerOrder(data.providerOrder);
    currentProviderEnabled = YTMLSSettings.providerEnabled(data.providerEnabled);
    renderProviderList();
  });
}
showSavedProviders();
globalThis.ytmlsShowSavedProviders = showSavedProviders; // backup-view.js: after a restore there
