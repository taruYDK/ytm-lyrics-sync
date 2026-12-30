'use strict';
// A page inside the settings (バックアップ, 覚えたふりがな): it slides in over the right side, with a way back.
// ytmlsSettingsView({id, title, back}) → {view, open(from), close(focus), shown()}
globalThis.ytmlsSettingsView = ({id, title, back: backTo}) => {
  const layout = document.querySelector('.popup-settings-layout');
  const content = document.querySelector('.settings-content');
  if (!layout || !content) return null;
  const element = (tag, props) => Object.assign(document.createElement(tag), props);
  const view = element('section', {id, className: 'settings-view', hidden: true});
  view.setAttribute('aria-label', title);
  const bar = element('div', {className: 'settings-view-bar'});
  const back = element('button', {type: 'button', className: 'settings-view-back', textContent: backTo});
  back.setAttribute('aria-label', `${backTo}に戻る`);
  bar.append(back, element('h1', {textContent: title}));
  view.append(bar);
  layout.append(view);
  let opener = null;
  let shown = false;
  let motion = true;
  chrome.storage.local.get({ytmlsExtraMotionEnabled: true}, data => {
    motion = data?.ytmlsExtraMotionEnabled !== false;
  });
  function slide(from, to) {
    if (!motion || matchMedia('(prefers-reduced-motion: reduce)').matches || !view.animate) return Promise.resolve();
    const at = x => ({transform: `translateX(${x}px)`, opacity: x ? 0 : 1});
    return view
      .animate([at(from), at(to)], {duration: to ? 180 : 260, easing: 'cubic-bezier(.25, .8, .3, 1)'})
      .finished.catch(() => {});
  }
  function open(from) {
    opener = from;
    shown = true;
    view.hidden = false;
    content.inert = true;
    back.focus({preventScroll: true});
    void slide(36, 0);
  }
  async function close(focus = true) {
    if (!shown) return;
    shown = false;
    content.inert = false;
    if (focus) opener?.focus({preventScroll: true});
    await slide(0, 36);
    if (!shown) view.hidden = true;
  }
  back.addEventListener('click', () => close());
  // Another category, or a search, in the sidebar.
  document.addEventListener('ytmls-settings-shown', () => close(false));
  document.getElementById('settingsSearch')?.addEventListener('input', () => close(false));
  // Escape goes back one step; only the next one closes the settings (popup-embed.js).
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !shown) return;
    event.preventDefault();
    close();
  });
  return {view, open, close, shown: () => shown};
};
