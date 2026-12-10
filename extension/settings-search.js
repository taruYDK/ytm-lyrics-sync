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
  const items = () => content.querySelectorAll('.setting-row, .provider-test, #providerList, .data-button, .help-details');
  const norm = text => String(text || '').toLowerCase().replace(/\s+/g, '');
  let searching = false;
  // restore: back to the category chosen before the search (not when a category was just clicked:
  // that click picks it, and going to the old one first was a needless switch).
  function clear(restore = true) {
    if (!searching) return;
    searching = false;
    document.documentElement.classList.remove('is-searching');
    for (const el of content.querySelectorAll('[data-search-hidden]')) { el.hidden = false; delete el.dataset.searchHidden; }
    if (empty) empty.hidden = true;
    if (restore) (links.find(link => link.getAttribute('aria-selected') === 'true') || links[0])?.click();
  }
  function run() {
    const q = norm(input.value);
    if (!q) { clear(); return; }
    searching = true;
    document.documentElement.classList.add('is-searching');
    if (title) title.textContent = '検索結果';
    for (const el of content.querySelectorAll('[data-search-hidden]')) { el.hidden = false; delete el.dataset.searchHidden; }
    for (const panel of panels) panel.hidden = false;
    const hide = el => { if (!el.hidden) { el.hidden = true; el.dataset.searchHidden = 'true'; } };
    let found = 0;
    for (const el of items()) {
      if (el.closest('[data-search-hidden]')) continue;
      const match = norm(el.textContent).includes(q) || norm(el.querySelector('[aria-label]')?.getAttribute('aria-label')).includes(q);
      if (match) found++; else hide(el);
    }
    // Groups, sections and categories left with nothing to show are hidden too.
    for (const group of content.querySelectorAll('.settings-group')) if (![...group.children].some(child => !child.hidden)) hide(group);
    for (const section of content.querySelectorAll('.section')) {
      const shown = [...section.querySelectorAll('.setting-row, .provider-test, #providerList, .data-button, .help-details')].some(el => !el.hidden && !el.closest('[data-search-hidden]'));
      if (!shown) hide(section);
    }
    for (const panel of panels) if (![...panel.querySelectorAll('.section')].concat(panel.matches('.section') ? [panel] : []).some(s => !s.hidden && !s.closest('[data-search-hidden]'))) hide(panel);
    if (empty) empty.hidden = found > 0;
    content.scrollTop = 0;
  }
  input.addEventListener('input', run);
  input.addEventListener('keydown', event => { if (event.key === 'Escape' && input.value) { event.preventDefault(); event.stopPropagation(); input.value = ''; clear(); } });
  // A click anywhere in the sidebar ends the search: back to one category (the one clicked, if any).
  // Only a plain click on a category opens it by itself (popup-navigation.js leaves ctrl/⌘/shift/alt
  // clicks to the browser), so any other click goes back to the category chosen before.
  nav.addEventListener('click', event => {
    if (!searching) return;
    const plain = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    input.value = ''; clear(!(plain && event.target?.closest?.('a[href^="#settings-"]')));
  }, true);
})();
