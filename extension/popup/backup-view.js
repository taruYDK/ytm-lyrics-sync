// The backup page inside the settings: the rows under データ slide it in over the right side, with a
// way back, instead of opening another tab (a click with ctrl/⌘/shift still does). It is the same page
// (backup/backup.html), in a frame.
(() => {
  'use strict';
  const layout = document.querySelector('.popup-settings-layout');
  const content = document.querySelector('.settings-content');
  const links = document.querySelectorAll('a[data-backup-view]');
  if (!layout || !content || !links.length) return;
  const element = (tag, props) => Object.assign(document.createElement(tag), props);
  const view = element('section', {id: 'backupView', className: 'backup-view', hidden: true});
  view.setAttribute('aria-label', 'バックアップ');
  const bar = element('div', {className: 'backup-view-bar'});
  const back = element('button', {type: 'button', className: 'backup-view-back', textContent: 'データ・更新'});
  back.setAttribute('aria-label', 'データ・更新に戻る');
  bar.append(back, element('h1', {textContent: 'バックアップ'}));
  view.append(bar);
  layout.append(view);
  let frame = null;
  let opener = null;
  let motion = true;
  chrome.storage.local.get({ytmlsExtraMotionEnabled: true}, data => {
    motion = data?.ytmlsExtraMotionEnabled !== false;
  });
  const page = () => frame?.contentWindow?.ytmlsBackupPage;
  // Only the toolbar popup closes by itself when another window takes the focus.
  const inToolbarPopup = () => {
    try {
      return chrome.extension.getViews({type: 'popup'}).includes(window);
    } catch (_) {
      return false;
    }
  };
  function slide(from, to) {
    if (!motion || matchMedia('(prefers-reduced-motion: reduce)').matches || !view.animate) return Promise.resolve();
    const at = x => ({transform: `translateX(${x}px)`, opacity: x ? 0 : 1});
    return view
      .animate([at(from), at(to)], {duration: to ? 180 : 260, easing: 'cubic-bezier(.25, .8, .3, 1)'})
      .finished.catch(() => {});
  }
  function open(link) {
    opener = link;
    // Made anew each time, so its list is up to date (kept while it is still saving something).
    if (!page()?.busy()) {
      frame?.remove();
      frame = element('iframe', {ariaLabel: 'バックアップ'});
      const url = new URL(link.href);
      url.searchParams.set('embedded', '1');
      if (inToolbarPopup()) url.searchParams.set('popup', '1');
      frame.src = url.href;
      view.append(frame);
      // Also when it ends after this page was left.
      frame.addEventListener('load', event => {
        event.target.contentWindow.addEventListener('ytmls-backup-idle', refresh);
      });
    }
    view.hidden = false;
    content.inert = true;
    back.focus({preventScroll: true});
    void slide(36, 0);
  }
  // After a restore (or its undo) the settings behind show the new values. Those of the screen follow the
  // storage by themselves; the others are read here again, not by reloading the page (that came at the
  // first letter of a search, and lost it).
  function refresh() {
    globalThis.ytmlsRefreshSavedData?.();
    if (!page()?.restored()) return;
    globalThis.ytmlsShowSavedSettings?.();
    globalThis.ytmlsShowSavedProviders?.();
    globalThis.ytmlsShowUpdateState?.();
  }
  // Saving goes on in the hidden frame, so leaving in the middle of a restore does not cut it short.
  async function close(focus = true) {
    if (view.hidden || !content.inert) return;
    content.inert = false;
    if (focus) opener?.focus({preventScroll: true});
    await slide(0, 36);
    if (!content.inert) view.hidden = true;
  }
  for (const link of links) {
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(link);
    });
  }
  back.addEventListener('click', () => close());
  // Another category, or a search, in the sidebar.
  document.addEventListener('ytmls-settings-shown', () => close(false));
  document.getElementById('settingsSearch')?.addEventListener('input', () => close(false));
  // Escape goes back one step; only the next one closes the settings (popup-embed.js).
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !content.inert) return;
    event.preventDefault();
    close();
  });
  globalThis.ytmlsBackupView = {close};
})();
