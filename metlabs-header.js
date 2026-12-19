/* MetLabs shared site header.
   Include <script src="metlabs-header.js" defer></script> in each HTML page.
   The existing page header remains as a fallback if this file fails to load. */
(() => {
  'use strict';
  function mountHeader() {
    if (document.getElementById('metlabs-shared-header')) return;
    // Keep the original compact experience for radar's embedded point soundings.
    if (window.self !== window.top) return;
    const previousNav = document.querySelector('nav[aria-label="Main navigation"]');
    if (!previousNav || !Element.prototype.attachShadow) return;

    const previous = previousNav.parentElement?.tagName === 'HEADER' &&
      previousNav.parentElement.querySelector('.brand') ? previousNav.parentElement : previousNav;

    const host = document.createElement('div');
    host.id = 'metlabs-shared-header';
    host.setAttribute('role', 'banner');
    Object.assign(host.style, {
      display: 'block', maxWidth: '1440px', width: '100%',
      margin: '0 auto', position: 'sticky', top: '0', zIndex: '1200'
    });

    // Shadow DOM keeps Radar, Forecast and other page-specific styles from
    // changing the navigation's appearance.
    const shadow = host.attachShadow({mode: 'open'});
    shadow.innerHTML = `
      <style>
        :host { font-family: Arial, Helvetica, sans-serif; color: #f7f9fc; }
        *, *::before, *::after { box-sizing: border-box; }
        .bar {
          display: flex; align-items: center; justify-content: space-between;
          min-height: 82px; padding: 15px 38px; gap: 24px;
          background: #07172d; border-bottom: 1px solid rgba(99,164,222,.26);
        }
        .brand { display: inline-flex; align-items: center; gap: 12px; color: #f7f9fc;
          flex: 0 0 auto; font-size: 20px; font-weight: 900; letter-spacing: -.5px; text-decoration: none; }
        .brand img { display: block; width: 48px; height: 48px; object-fit: contain; }
        nav { display: flex; align-items: center; justify-content: flex-end; gap: 28px; }
        nav a { color: #9db2ca; font-size: 13px; font-weight: 700; line-height: 1.4;
          text-decoration: none; white-space: nowrap; padding: 10px 0; }
        nav a:hover, nav a[aria-current="page"] { color: #f7f9fc; }
        nav a[aria-current="page"] { text-decoration: underline; text-decoration-color: #54b4ff;
          text-decoration-thickness: 2px; text-underline-offset: 7px; }
        nav .contact { padding: 12px 18px; border: 1px solid #1688ff; border-radius: 999px; color: #f7f9fc; }
        nav .contact:hover { background: rgba(22,136,255,.15); }
        .menu-button { display: none; align-items: center; gap: 9px; cursor: pointer;
          padding: 10px 14px; color: #f7f9fc; background: transparent;
          border: 1px solid rgba(99,164,222,.33); border-radius: 9px;
          font: 700 13px Arial,Helvetica,sans-serif; }
        .menu-icon { display: grid; gap: 4px; width: 17px; }
        .menu-icon i { display: block; height: 2px; border-radius: 2px; background: currentColor; }
        a:focus-visible, button:focus-visible { outline: 2px solid #54b4ff; outline-offset: 4px; }
        @media (max-width: 960px) {
          .bar { padding: 15px 24px; gap: 18px; }
          nav { gap: 18px; }
        }
        @media (max-width: 760px) {
          .bar { min-height: 70px; flex-wrap: wrap; gap: 0 14px; padding: 12px 20px; }
          .brand img { width: 40px; height: 40px; }
          .brand { font-size: 18px; }
          .menu-button { display: flex; }
          nav { display: none; width: 100%; flex: 1 0 100%; padding-top: 12px; flex-direction: column; align-items: stretch; gap: 0; }
          .bar[data-open="true"] nav { display: flex; }
          nav a { padding: 13px 6px; }
          nav a[aria-current="page"] { text-underline-offset: 5px; }
          nav .contact { align-self: flex-start; margin-top: 7px; padding: 10px 16px; }
        }
        @media (max-width: 340px) {
          .bar { padding: 12px 13px; }
          .brand { font-size: 16px; gap: 8px; }
          .menu-button { padding: 9px 10px; }
        }
      </style>
      <div class="bar" data-open="false">
        <a class="brand" href="index.html" aria-label="MetLabs home">
          <img src="Met%20Labs%20Storm%20Cloud%20Logo.webp" alt="" width="48" height="48">
          <span>METLABS</span>
        </a>
        <button class="menu-button" type="button" aria-controls="shared-nav-links" aria-expanded="false">
          <span class="menu-icon" aria-hidden="true"><i></i><i></i><i></i></span> Menu
        </button>
        <nav id="shared-nav-links" aria-label="Main navigation">
          <a href="radar.html" data-page="radar">Radar</a>
          <a href="forecast.html" data-page="forecast">Forecast</a>
          <a href="analytics.html" data-page="analytics">Analytics</a>
          <a href="thermodynamics-fixed%20(1).html" data-page="thermodynamics">Thermodynamics</a>
          <a href="index.html#about" data-page="about">About</a>
          <a href="mailto:hello@metlab.us" class="contact">Get in touch</a>
        </nav>
      </div>
    `;

    const bar = shadow.querySelector('.bar');
    const menu = shadow.querySelector('.menu-button');
    const links = [...shadow.querySelectorAll('nav a')];
    function closeMenu() {
      bar.dataset.open = 'false';
      menu.setAttribute('aria-expanded', 'false');
    }
    menu.addEventListener('click', () => {
      const opened = bar.dataset.open !== 'true';
      bar.dataset.open = String(opened);
      menu.setAttribute('aria-expanded', String(opened));
    });
    shadow.addEventListener('keydown', event => {
      if (event.key === 'Escape' && bar.dataset.open === 'true') {
        closeMenu();
        menu.focus();
      }
    });
    for (const link of links) link.addEventListener('click', closeMenu);
    function updateCurrent() {
      let filename = location.pathname.split('/').pop() || 'index.html';
      try { filename = decodeURIComponent(filename); } catch (_) {}
      filename = filename.toLowerCase();
      const section = filename.startsWith('thermodynamics') ? 'thermodynamics' :
        filename === 'index.html' && location.hash === '#about' ? 'about' : filename.replace(/\.html$/, '');
      for (const link of links) {
        if (link.dataset.page === section) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    }
    updateCurrent();
    window.addEventListener('hashchange', updateCurrent);
    // Prevent a sticky header from covering anchor targets on the home page.
    if (!document.documentElement.style.scrollPaddingTop) {
      document.documentElement.style.scrollPaddingTop = '92px';
    }

    previous.replaceWith(host);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountHeader, {once:true});
  else mountHeader();
})();
