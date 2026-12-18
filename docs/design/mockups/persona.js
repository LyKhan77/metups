/* Persona "Comi": makhluk lubang hitam kosmik. Cakram akresi = aura Metups. API: Persona.mount(el,{state,size}), Persona.set(el,state), Persona.demo(el,cb). Mockup saja. */
(function () {
  let uid = 0;
  const LABEL = {
    idle: 'Comi, asisten rapat, siap membantu',
    listening: 'Comi sedang mendengarkan',
    thinking: 'Comi sedang mencari di data rapat',
    speaking: 'Comi sedang menjawab',
    notfound: 'Comi tidak menemukan datanya',
  };
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const UP = 'M12 122 A88 16 0 0 1 188 122';
  const LO = 'M12 122 A88 16 0 0 0 188 122';

  function markup() {
    const n = ++uid;
    const disk = (d, cls, flow) => `<g class="disk ${cls}"><g transform="rotate(-10 100 122)">
      <path d="${d}" fill="none" stroke="url(#pd${n})" stroke-width="15" stroke-linecap="round" opacity=".5" filter="url(#pg${n})"/>
      <path d="${d}" fill="none" stroke="url(#pd${n})" stroke-width="8" stroke-linecap="round"/>
      <path class="fl ${flow}" d="${d}" fill="none" stroke="#fff6e0" stroke-opacity=".8" stroke-width="2.4" stroke-linecap="round"/></g></g>`;
    const spark = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="spark ${c}" d="M0 -5 L1.4 -1.4 L5 0 L1.4 1.4 L0 5 L-1.4 1.4 L-5 0 L-1.4 -1.4Z" fill="#fff1cf"/></g>`;
    return `<svg class="persona" viewBox="0 0 200 200" role="img" aria-label="">
<defs>
  <radialGradient id="pa${n}" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ff9a3d" stop-opacity=".9"/><stop offset=".55" stop-color="#ff4f8b" stop-opacity=".6"/><stop offset="1" stop-color="#c13bd6" stop-opacity="0"/></radialGradient>
  <linearGradient id="pd${n}" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="190" y2="0"><stop offset="0" stop-color="#c13bd6"/><stop offset=".22" stop-color="#ff4f8b"/><stop offset=".5" stop-color="#ffe3a3"/><stop offset=".78" stop-color="#ff9a3d"/><stop offset="1" stop-color="#ff4f8b"/></linearGradient>
  <linearGradient id="pp${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1cf"/><stop offset=".5" stop-color="#ff9a3d"/><stop offset="1" stop-color="#ff4f8b"/></linearGradient>
  <radialGradient id="pb${n}" cx="50%" cy="34%" r="70%"><stop offset="0" stop-color="#201a28"/><stop offset=".65" stop-color="#07060b"/><stop offset="1" stop-color="#000"/></radialGradient>
  <linearGradient id="pj${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3a3" stop-opacity="0"/><stop offset="1" stop-color="#ffe3a3" stop-opacity=".95"/></linearGradient>
  <filter id="pf${n}" x="-35%" y="-35%" width="170%" height="170%">
    <feGaussianBlur stdDeviation="13" result="b"/>
    <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="4" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.8 0 0 0 -.72" result="w"/>
    <feComposite in="w" in2="b" operator="in" result="g"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="g"/></feMerge>
  </filter>
  <filter id="pg${n}" x="-10%" y="-200%" width="120%" height="500%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<g class="aura" filter="url(#pf${n})"><circle cx="100" cy="108" r="82" fill="url(#pa${n})"/></g>
<g class="stars">${spark(30, 52, 1, 'a')}${spark(172, 58, .8, 'b')}${spark(164, 172, .65, 'c')}${spark(38, 160, .75, 'b')}</g>
<g class="rig"><g class="lean">
  <g class="jets"><rect x="96.5" y="20" width="7" height="52" rx="3.5" fill="url(#pj${n})"/><rect x="96.5" y="128" width="7" height="52" rx="3.5" fill="url(#pj${n})" transform="rotate(180 100 154)"/></g>
  <circle class="halo" cx="100" cy="100" r="58" fill="none" stroke="url(#pp${n})" stroke-width="3" stroke-opacity=".5" filter="url(#pg${n})"/>
  <g class="ripples"><circle cx="100" cy="100" r="52" fill="none" stroke="#ffd7a6" stroke-width="2"/><circle cx="100" cy="100" r="52" fill="none" stroke="#ffd7a6" stroke-width="2"/><circle cx="100" cy="100" r="52" fill="none" stroke="#ffd7a6" stroke-width="2"/></g>
  ${disk(UP, 'b', 'fl-b')}
  <g class="horizon"><circle cx="100" cy="100" r="48" fill="url(#pb${n})"/><circle class="photon" cx="100" cy="100" r="48.5" fill="none" stroke="url(#pp${n})" stroke-width="2.6"/></g>
  ${disk(LO, 'f', 'fl-f')}
  <g class="infall">
    <g class="in i1"><circle cx="100" cy="26" r="2.4" fill="#ffe3a3"/><circle cx="172" cy="112" r="1.8" fill="#ff9a3d"/><circle cx="52" cy="150" r="2" fill="#ff6b9d"/></g>
    <g class="in i2"><circle cx="150" cy="40" r="2" fill="#ff9a3d"/><circle cx="28" cy="98" r="2.4" fill="#ffe3a3"/><circle cx="130" cy="176" r="1.8" fill="#ff6b9d"/></g>
    <g class="in i3"><circle cx="60" cy="38" r="1.8" fill="#ff6b9d"/><circle cx="176" cy="150" r="2.2" fill="#ffe3a3"/><circle cx="84" cy="182" r="2" fill="#ff9a3d"/></g>
  </g>
  <g class="face">
    <circle cx="68" cy="111" r="7.5" fill="#ff4f8b" fill-opacity=".55"/><circle cx="132" cy="111" r="7.5" fill="#ff4f8b" fill-opacity=".55"/>
    <rect class="eye l" x="76" y="80" width="11" height="24" rx="5.5" fill="#fcf6e6"/><rect class="eye r" x="113" y="80" width="11" height="24" rx="5.5" fill="#fcf6e6"/>
    <path class="m-smile" d="M90 114 Q100 123 110 114" fill="none" stroke="#fcf6e6" stroke-width="4" stroke-linecap="round"/>
    <path class="m-flat" d="M88 118 q4 -4.5 8 0 t8 0 t8 0" fill="none" stroke="#fcf6e6" stroke-width="3.6" stroke-linecap="round"/>
    <circle class="m-o" cx="100" cy="117" r="5" fill="none" stroke="#fcf6e6" stroke-width="3.6"/>
    <path class="drop" d="M139 68 q-7 11 0 15.5 q7 -4.5 0 -15.5z" fill="#8fd3ff"/>
  </g>
</g></g></svg>`;
  }

  function set(el, state) {
    if (!LABEL[state]) state = 'idle';
    el.dataset.state = state;
    const svg = el.querySelector('svg');
    if (svg) svg.setAttribute('aria-label', LABEL[state]);
    clearInterval(el._amp);
    el.style.setProperty('--amp', 1);
    if (state === 'speaking' && !reduce()) {
      // amplitudo inti mengikuti ritme aliran teks (di produk: dipicu per token)
      el._amp = setInterval(() => el.style.setProperty('--amp', (0.95 + Math.random() * 0.14).toFixed(3)), 140);
    }
    el.dispatchEvent(new CustomEvent('persona-state', { detail: state, bubbles: true }));
  }

  function mount(el, o = {}) {
    el.classList.add('persona-wrap');
    el.innerHTML = markup();
    if (o.size) el.style.setProperty('--ps', o.size + 'px');
    set(el, o.state || 'idle');
  }

  function demo(el, cb) {
    const seq = [['listening', 1800], ['thinking', 2400], ['speaking', 3800], ['idle', 0]];
    clearTimeout(el._demo);
    let i = 0;
    return new Promise((done) => {
      (function step() {
        const [s, t] = seq[i++];
        set(el, s);
        if (cb) cb(s);
        if (!t) return done();
        el._demo = setTimeout(step, t);
      })();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-persona]').forEach((el) =>
      mount(el, { state: el.dataset.state || 'idle', size: el.dataset.size })
    );
  });
  window.Persona = { mount, set, demo, STATES: Object.keys(LABEL) };
})();
