// The settings are one long page. The sidebar's categories go to their place in it, and follow the
// scrolling: the one being read is marked, and named in the toolbar above.
(() => {
  'use strict';
  const nav = document.querySelector('.settings-nav');
  const content = document.querySelector('.settings-content');
  const toolbar = document.querySelector('.content-toolbar');
  const toolbarTitle = document.getElementById('contentTitle');
  const links = [...nav.querySelectorAll('a[href^="#settings-"]')];
  const panels = links.map(link => document.getElementById(link.hash.slice(1)));
  if (!links.length || panels.some(panel => !panel)) return;
  let motion = true;
  chrome.storage.local.get({ytmlsExtraMotionEnabled: true}, data => {
    motion = data?.ytmlsExtraMotionEnabled !== false;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.ytmlsExtraMotionEnabled) {
      motion = changes.ytmlsExtraMotionEnabled.newValue !== false;
    }
  });
  const searching = () => document.documentElement.classList.contains('is-searching');
  let current = -1;
  // On the way to a category that was pressed: those passed are not marked.
  let going = false;

  function mark(index) {
    if (toolbarTitle) toolbarTitle.textContent = links[index].textContent.trim();
    if (index === current) return;
    // The highlight slides from the category that was marked to the new one (selection-glide.js).
    const wasRect = current < 0 ? null : links[current].getBoundingClientRect();
    current = index;
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
    if (wasRect) globalThis.ytmlsGlide?.(nav, wasRect, links[index]);
  }
  const end = () => content.scrollHeight - content.clientHeight;
  // How far down the page an element is, just under the toolbar.
  const placeOf = el =>
    el.getBoundingClientRect().top -
    content.getBoundingClientRect().top -
    (toolbar?.offsetHeight || 0) +
    content.scrollTop;
  function markPlace() {
    if (going || searching()) return;
    // A category is being read from when its heading is in the upper third; at the very end, the last.
    const line = content.scrollTop + content.clientHeight / 3;
    let index = 0;
    panels.forEach((panel, i) => {
      if (placeOf(panel) <= line) index = i;
    });
    if (end() > 0 && content.scrollTop >= end() - 2) index = panels.length - 1;
    mark(index);
  }
  function go(index, target = panels[index], smooth = true) {
    mark(index);
    // The backup page, open over the settings, closes (backup-view.js).
    document.dispatchEvent(new CustomEvent('ytmls-settings-shown'));
    // Its line above (clientTop) goes under the toolbar, which has one of its own.
    const top = Math.max(0, Math.min(end(), Math.round(placeOf(target) + target.clientTop)));
    going = Math.abs(content.scrollTop - top) >= 1;
    if (!going) return;
    const still = !smooth || !motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    content.scrollTo({top, behavior: still ? 'instant' : 'smooth'});
  }
  content.addEventListener('scroll', markPlace, {passive: true});
  // Arrived: the pressed one stays marked (a short last category does not reach the top) until the next
  // scrolling. Scrolled by hand on the way: that counts at once.
  content.addEventListener('scrollend', () => (going = false));
  for (const type of ['wheel', 'pointerdown', 'keydown']) {
    content.addEventListener(type, () => (going = false), {passive: true});
  }
  links.forEach((link, i) => {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      go(i);
    });
    link.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowDown') next = (i + 1) % links.length;
      else if (event.key === 'ArrowUp') next = (i + links.length - 1) % links.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = links.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        go(next);
        links[next].focus();
      }
    });
  });
  function fromHash() {
    const target = document.getElementById(location.hash.slice(1));
    const index = panels.findIndex(panel => target && panel.contains(target));
    if (index < 0) markPlace();
    else go(index, target, false);
  }
  // After a search (settings-search.js).
  globalThis.ytmlsSettingsPlace = markPlace;
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
