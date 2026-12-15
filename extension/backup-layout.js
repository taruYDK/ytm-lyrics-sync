// The backup page: the version under the title. (The section links below are for a page with a
// sidebar; the plain page has none, so they find nothing and do nothing.)
(() => {
  'use strict';
  const version = document.getElementById('backupVersion');
  try { if (version) version.textContent = `v${chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version}`; } catch (_) {}
  const content = document.querySelector('.settings-content');
  const links = [...document.querySelectorAll('.settings-nav a[href^="#"]')];
  const targets = links.map(link => document.getElementById(link.hash.slice(1)));
  const mark = index => links.forEach((link, i) => { if (i === index) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current'); });
  links.forEach((link, i) => link.addEventListener('click', event => {
    if (!targets[i] || !content) return;
    event.preventDefault();
    const top = i === 0 ? 0 : content.scrollTop + targets[i].getBoundingClientRect().top - content.getBoundingClientRect().top - 64;
    lockUntil = performance.now() + 700;
    content.scrollTo({top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    mark(i);
  }));
  // The part whose top has reached the toolbar, or the last part once the page is scrolled to its end.
  let lockUntil = 0;
  content?.addEventListener('scroll', () => {
    if (performance.now() < lockUntil) return;
    const line = content.getBoundingClientRect().top + 90;
    let index = 0;
    targets.forEach((target, i) => { if (target && target.getBoundingClientRect().top <= line) index = i; });
    if (content.scrollTop + content.clientHeight >= content.scrollHeight - 2) index = targets.length - 1;
    mark(index);
  }, {passive: true});
})();
