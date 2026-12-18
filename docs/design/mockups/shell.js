/* Shell mockup: ikon (SVG berstroke seragam 1.75) + sidebar. Mockup saja. */
(function () {
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    check: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="m8 12 3 3 5-6"/>',
    chat: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
    upload: '<path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    sliders: '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    voice: '<path d="M4 12v0M8 9v6M12 5v14M16 8v8M20 11v2"/>',
    play: '<path d="M7.5 5v14l11-7z"/>',
    pause: '<path d="M8.5 5v14M15.5 5v14"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
    download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M4 19h16"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    send: '<path d="M12 19V5m0 0-6 6m6-6 6 6"/>',
    shield: '<path d="M12 3 5 6v5.5c0 4.2 3 7.6 7 9.5 4-1.9 7-5.3 7-9.5V6z"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 7.4M18.5 14.2A6.5 6.5 0 0 1 21.5 20"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5"/>',
    tick: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4 3 19.5h18zM12 10v4.5M12 17.2v.1"/>',
    server: '<rect x="3.5" y="4" width="17" height="6.5" rx="2"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="2"/><path d="M7 7.2v.1M7 16.8v.1"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
  };
  window.icon = (n, s = 20) =>
    `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

  const NAV = [
    ['beranda', '01-beranda.html', 'home', 'Beranda'],
    ['rapat', '03-rapat.html', 'calendar', 'Rapat'],
    ['assistant', '04-assistant.html', 'chat', 'Tanya Comi'],
  ];
  const FOOT = [
    ['suara', '06-suara.html', 'voice', 'Suara saya'],
    ['admin', '07-admin.html', 'sliders', 'Pengaturan'],
  ];
  const link = ([k, href, ic, label], cur) =>
    `<a href="${href}" ${cur === k ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;

  document.addEventListener('DOMContentLoaded', () => {
    const cur = document.body.dataset.page;
    const hydrate = () => document.querySelectorAll('[data-ic]').forEach((e) => {
      e.insertAdjacentHTML('afterend', icon(e.dataset.ic, +e.dataset.s || 20));
      const s = e.nextElementSibling;
      if (e.getAttribute('style')) s.setAttribute('style', e.getAttribute('style'));
      if (e.className) s.classList.add(...e.className.split(' '));
      e.remove();
    });
    const side = document.getElementById('side');
    if (side)
      side.innerHTML = `
      <div class="brand"><i></i><span>metups</span></div>
      <a class="btn btn-aura btn-lg" href="02-rekam.html" ${cur === 'rekam' ? 'aria-current="page"' : ''}>${icon('mic')}<span>Rekam rapat</span></a>
      <nav class="nav" aria-label="Utama">${NAV.map((n) => link(n, cur)).join('')}</nav>
      <div class="side-foot">
        <nav class="nav" aria-label="Akun">${FOOT.map((n) => link(n, cur)).join('')}</nav>
        <div class="me"><span class="av s1">RW</span><div><b>Rani Wulandari</b><span>Admin</span></div></div>
      </div>`;
    if (document.body.dataset.fab !== undefined) {
      const f = document.createElement('a');
      f.className = 'fab';
      f.href = '04-assistant.html';
      f.setAttribute('aria-label', 'Tanya Comi, asisten rapat');
      f.innerHTML = '<span class="tip">Tanya Comi</span><span data-persona data-size="72"></span>';
      document.body.appendChild(f);
      Persona.mount(f.querySelector('[data-persona]'), { size: 72 });
    }
    const tag = document.createElement('div');
    tag.className = 'demo-tag';
    tag.textContent = 'Mockup · data contoh sintetis';
    document.body.appendChild(tag);
    hydrate();
  });
})();
