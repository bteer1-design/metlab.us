/* Shared MetLabs navbar behavior. The HTML links work without JavaScript. */
(() => {
  'use strict';
  function init() {
    const header = document.getElementById('metlabs-site-header');
    if (!header || header.dataset.enhanced === 'true') return;
    const button = header.querySelector('.ml-menu-button');
    const links = [...header.querySelectorAll('a[data-page]')];
    if (!button) return;

    function setOpen(open) {
      header.dataset.open = String(open);
      button.setAttribute('aria-expanded', String(open));
    }

    button.addEventListener('click', () => setOpen(header.dataset.open !== 'true'));
    header.addEventListener('keydown', e => {
      if (e.key === 'Escape' && header.dataset.open === 'true') {
        setOpen(false);
        button.focus();
      }
    });
    for (const link of links) link.addEventListener('click', () => setOpen(false));

    // Match all existing Thermodynamics variants; highlight About for its anchor.
    function updateCurrent() {
      let page = location.pathname.split('/').pop() || 'index.html';
      try { page = decodeURIComponent(page); } catch (_) {}
      page = page.toLowerCase().replace(/\.html$/, '');
      if (page.startsWith('thermodynamics')) page = 'thermodynamics';
      if (page === 'index' && location.hash === '#about') page = 'about';
      for (const link of links) {
        if (link.dataset.page !== 'contact' && link.dataset.page === page) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    }
    window.addEventListener('hashchange', updateCurrent);
    window.addEventListener('pageshow', updateCurrent);
    window.matchMedia('(max-width: 1200px)').addEventListener('change', () => setOpen(false));
    updateCurrent();
    setOpen(false);
    button.hidden = false;
    header.dataset.enhanced = 'true';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
