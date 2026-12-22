(() => {
  'use strict';
  const nav = document.querySelector('.settings-nav');
  const links = [...nav.querySelectorAll('a[href^="#settings-"]')];
  const panels = links.map(link => document.getElementById(link.hash.slice(1)));
  if (!links.length || panels.some(panel => !panel)) return;
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-orientation', 'vertical');
  links.forEach((link, i) => {
    link.id = 'nav-' + panels[i].id;
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-controls', panels[i].id);
    panels[i].setAttribute('role', 'tabpanel');
    panels[i].setAttribute('aria-labelledby', link.id);
    panels[i].tabIndex = 0;
  });
  // Each category's own heading is shown in the toolbar above the content (like System Settings), so
  // its first heading in the page is marked and hidden there (settings-search.js shows it while searching).
  panels.forEach(panel => panel.querySelector('.section-title')?.classList.add('is-panel-title'));
  const toolbarTitle = document.getElementById('contentTitle');
  function show(index, focus = false) {
    // The highlight slides from the category that was selected to the new one (selection-glide.js).
    const was = links.find(link => link.getAttribute('aria-selected') === 'true');
    const wasRect = was && was !== links[index] ? was.getBoundingClientRect() : null;
    links.forEach((link, i) => {
      link.setAttribute('aria-selected', String(i === index));
      link.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    if (toolbarTitle) toolbarTitle.textContent = links[index].textContent.trim();
    if (wasRect) globalThis.ytmlsGlide?.(nav, wasRect, links[index]);
    document.dispatchEvent(new CustomEvent('ytmls-settings-shown'));
    document.querySelector('.settings-content').scrollTop = 0;
    if (focus) links[index].focus();
  }
  links.forEach((link, i) => {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      show(i);
    });
    link.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowDown') next = (i + 1) % links.length;
      else if (event.key === 'ArrowUp') next = (i + links.length - 1) % links.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = links.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        show(next, true);
      }
    });
  });
  function fromHash() {
    // #open-…: the category without the browser focusing it, which drew a frame around it (backup-view.js).
    const target = document.getElementById(location.hash.slice(1).replace(/^open-/, ''));
    const index = panels.findIndex(panel => target && panel.contains(target));
    show(index < 0 ? 0 : index);
    if (index >= 0 && target !== panels[index]) target.scrollIntoView({block: 'start'});
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
