// The settings' search field (top of the sidebar, like System Settings): typing shows the matching
// settings from every category at once, each under its category's heading; clearing it (or choosing a
// category) goes back to one category at a time.
(() => {
  'use strict';
  const input = document.getElementById('settingsSearch');
  const content = document.querySelector('.settings-content');
  const empty = document.getElementById('searchEmpty');
  const title = document.getElementById('contentTitle');
  const nav = document.querySelector('.settings-nav');
  if (!input || !content || !nav) return;
  const links = [...nav.querySelectorAll('a[href^="#settings-"]')];
  const panels = links.map(link => document.getElementById(link.hash.slice(1))).filter(Boolean);
  // What can match: each settings row, and the few blocks that are not rows.
  const items = () =>
    content.querySelectorAll('.setting-row, .provider-test, #providerList, .reset-row, .help-details');
  const norm = text =>
    String(text || '')
      .toLowerCase()
      .replace(/\s+/g, '');
  let searching = false;
  // restore: back to the category chosen before the search (not when a category was just clicked:
  // that click picks it, and going to the old one first was a needless switch).
  function clear(restore = true) {
    if (!searching) return;
    searching = false;
    document.documentElement.classList.remove('is-searching');
    for (const el of content.querySelectorAll('[data-search-hidden]')) {
      el.hidden = false;
      delete el.dataset.searchHidden;
    }
    if (empty) empty.hidden = true;
    if (restore) (links.find(link => link.getAttribute('aria-selected') === 'true') || links[0])?.click();
  }
  function run() {
    const q = norm(input.value);
    if (!q) {
      clear();
      return;
    }
    searching = true;
    document.documentElement.classList.add('is-searching');
    if (title) title.textContent = '検索結果';
    for (const el of content.querySelectorAll('[data-search-hidden]')) {
      el.hidden = false;
      delete el.dataset.searchHidden;
    }
    for (const panel of panels) panel.hidden = false;
    const hide = el => {
      if (!el.hidden) {
        el.hidden = true;
        el.dataset.searchHidden = 'true';
      }
    };
    let found = 0;
    for (const el of items()) {
      if (el.closest('[data-search-hidden]')) continue;
      // data-search: other words people may look for it by (the old name, synonyms).
      const match =
        norm(el.textContent).includes(q) ||
        norm(el.querySelector('[aria-label]')?.getAttribute('aria-label')).includes(q) ||
        norm(el.dataset.search).includes(q);
      if (match) found++;
      else hide(el);
    }
    // Groups, sections and categories left with nothing to show are hidden too.
    for (const group of content.querySelectorAll('.settings-group')) {
      if (![...group.children].some(child => !child.hidden)) hide(group);
    }
    // A section with several headings: one with nothing left under it goes, with its line of text.
    for (const heading of content.querySelectorAll('.section-title')) {
      const under = [];
      for (let el = heading.nextElementSibling; el && !el.matches('.section-title'); el = el.nextElementSibling) {
        under.push(el);
      }
      const groups = under.filter(el => el.matches('.settings-group'));
      if (!groups.length || groups.some(el => !el.hidden)) continue;
      hide(heading);
      for (const el of under) if (el.matches('.section-description')) hide(el);
    }
    for (const section of content.querySelectorAll('.section')) {
      const shown = [
        ...section.querySelectorAll('.setting-row, .provider-test, #providerList, .reset-row, .help-details')
      ].some(el => !el.hidden && !el.closest('[data-search-hidden]'));
      if (!shown) hide(section);
    }
    for (const panel of panels) {
      if (
        ![...panel.querySelectorAll('.section')]
          .concat(panel.matches('.section') ? [panel] : [])
          .some(s => !s.hidden && !s.closest('[data-search-hidden]'))
      ) {
        hide(panel);
      }
    }
    if (empty) empty.hidden = found > 0;
    content.scrollTop = 0;
  }
  // The clear button buds off the end of the field as a drop of glass once something is typed, and
  // melts back into it when the field is emptied (like Liquid Glass's search). Without motion
  // (アニメーション off or the system's reduced motion) it simply appears and goes.
  const clearButton = document.createElement('button');
  clearButton.type = 'button';
  clearButton.className = 'search-clear';
  clearButton.setAttribute('aria-label', '検索をクリア');
  clearButton.innerHTML =
    '<svg viewBox="0 0 12 12" width="8" height="8" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';
  clearButton.hidden = true;
  input.after(clearButton);
  let motion = true;
  let leaving = null;
  try {
    chrome.storage.local.get({ytmlsExtraMotionEnabled: true}, data => {
      motion = data?.ytmlsExtraMotionEnabled !== false;
    });
    // アニメーション switched in this same page applies at once.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.ytmlsExtraMotionEnabled) {
        motion = changes.ytmlsExtraMotionEnabled.newValue !== false;
      }
    });
  } catch (_) {}
  const moving = () =>
    motion && !matchMedia('(prefers-reduced-motion: reduce)').matches && typeof clearButton.animate === 'function';
  function syncClear() {
    const want = input.value !== '';
    if (want) {
      if (leaving) {
        leaving.cancel();
        leaving = null;
      }
      if (!clearButton.hidden) return;
      clearButton.hidden = false;
      // Pinched off the field's edge: a small stretched bead at the end, a bulge, a wobble, round.
      if (moving()) {
        clearButton.animate(
          [
            {transform: 'translateX(9px) scale(.25, .55)', borderRadius: '40% 999px 999px 40%', opacity: 0.5},
            {transform: 'translateX(-1px) scale(1.25, .82)', opacity: 1, offset: 0.45},
            {transform: 'scale(.93, 1.07)', offset: 0.72},
            {transform: 'none', borderRadius: '999px', opacity: 1}
          ],
          {duration: 420, easing: 'cubic-bezier(.3, .8, .4, 1)'}
        );
      }
    } else if (!clearButton.hidden && !leaving) {
      if (!moving()) {
        clearButton.hidden = true;
        return;
      }
      // Melting back: it bulges once, then flows into the edge it came from.
      leaving = clearButton.animate(
        [
          {transform: 'none', opacity: 1},
          {transform: 'scale(1.15, .85)', offset: 0.35},
          {transform: 'translateX(9px) scale(.2, .5)', borderRadius: '40% 999px 999px 40%', opacity: 0}
        ],
        {duration: 260, easing: 'cubic-bezier(.5, 0, .7, .4)'}
      );
      const anim = leaving;
      anim.onfinish = () => {
        if (leaving === anim) {
          leaving = null;
          clearButton.hidden = true;
        }
      };
    }
  }
  clearButton.addEventListener('click', () => {
    input.value = '';
    clear();
    syncClear();
    input.focus();
  });
  input.addEventListener('input', () => {
    run();
    syncClear();
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      clear();
      syncClear();
    }
  });
  // A click anywhere in the sidebar ends the search: back to one category (the one clicked, if any).
  // Only a plain click on a category opens it by itself (popup-navigation.js leaves ctrl/⌘/shift/alt
  // clicks to the browser), so any other click goes back to the category chosen before.
  nav.addEventListener(
    'click',
    event => {
      if (!searching) return;
      const plain = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
      input.value = '';
      clear(!(plain && event.target?.closest?.('a[href^="#settings-"]')));
      syncClear();
    },
    true
  );
})();
