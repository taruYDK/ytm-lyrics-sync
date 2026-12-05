  // ---------- side menu ----------
  function guideSections() {
    const renderer = q('ytmusic-guide-renderer#guide-renderer') || q('ytmusic-guide-renderer#mini-guide-renderer') || q('ytmusic-guide-renderer') || q('ytmusic-mini-guide-renderer');
    if (!renderer) return [];
    let sections = [...renderer.querySelectorAll('ytmusic-guide-section-renderer')];
    if (!sections.length) sections = [renderer];
    return sections.map((section, sectionIndex) => [...section.querySelectorAll('ytmusic-guide-entry-renderer, ytmusic-mini-guide-entry-renderer')]
      .map(entry => {
        const titleEl = entry.querySelector('.title-column .title, .title-group, .title');
        const title = (titleEl || entry).textContent.replace(/\s+/g, ' ').trim();
        return {entry, title, active: entry.hasAttribute('active'), icon: iconFor(title, sectionIndex)};
      })
      .filter(item => item.title))
      .filter(items => items.length);
  }

  function renderGuide() {
    if (!ui.nav) return;
    const sections = guideSections();
    const signature = JSON.stringify(sections.map(items => items.map(item => [item.title, item.active])));
    if (signature === guideSignature) return;
    guideSignature = signature;
    ui.nav.replaceChildren();
    sections.forEach((items, index) => {
      const group = document.createElement('div');
      group.className = 'ytmls-am-group';
      if (index > 0) {
        const heading = document.createElement('div');
        heading.className = 'ytmls-am-heading';
        heading.textContent = 'プレイリスト';
        group.append(heading);
      }
      for (const item of items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ytmls-am-item';
        button.setAttribute('aria-label', item.title);
        if (item.active) { button.classList.add('is-active'); button.setAttribute('aria-current', 'page'); }
        // The icon's name goes into an attribute as data, never into the markup (only the fixed
        // icon drawings are markup).
        const iconBox = document.createElement('span');
        iconBox.className = 'ytmls-am-item-icon';
        iconBox.dataset.icon = String(item.icon || '');
        iconBox.innerHTML = ICONS[item.icon] || '';
        button.append(iconBox);
        const label = document.createElement('span');
        label.className = 'ytmls-am-item-label';
        label.textContent = item.title;
        button.append(label);
        button.addEventListener('click', () => {
          closeDrawer();
          // Going to a page from the sidebar also leaves the Now Playing page, so the page shows.
          closePlayerPage();
          // YouTube Music may have drawn its menu again with the same titles: then the entry with
          // this title is looked up again (the old one is no longer on the page).
          let entry = item.entry;
          // (In the same section and place when titles repeat, e.g. two playlists with one name.)
          if (!entry.isConnected) {
            const sectionsNow = guideSections();
            entry = sectionsNow[index]?.[items.indexOf(item)]?.title === item.title ? sectionsNow[index][items.indexOf(item)].entry
              : sectionsNow.flat().find(other => other.title === item.title)?.entry || entry;
          }
          press(entry.querySelector('tp-yt-paper-item') || entry);
        });
        group.append(button);
      }
      ui.nav.append(group);
    });
  }

  function runSearch(query) {
    const text = String(query || '').trim();
    if (!text) return;
    const input = q('ytmusic-search-box input#input') || q('ytmusic-search-box input');
    closeDrawer();
    if (!input) { location.assign(`/search?q=${encodeURIComponent(text)}`); return; }
    input.value = text;
    input.dispatchEvent(new Event('input', {bubbles: true, composed: true}));
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, composed: true}));
    // If YouTube Music did not take the search, open the results page directly; not when the person
    // went somewhere else meanwhile (the page changed).
    const from = location.href;
    setTimeout(() => {
      if (location.href === from && !location.pathname.startsWith('/search')) location.assign(`/search?q=${encodeURIComponent(text)}`);
    }, 1500);
  }

  function guideButton() {
    return q('ytmusic-nav-bar #guide-button') || q('ytmusic-nav-bar yt-icon-button.guide-button') || q('#guide-button');
  }
  function closeDrawer() {
    root.classList.remove('ytmls-am-drawer-open');
    ui.searchBox?.classList.remove('is-open');
  }

