import { clock, syncClock, api, goFullscreen, keepAwake, vibrate, esc } from './app.js';
import { link } from './net.js';

const $ = (s) => document.querySelector(s);
const gate = $('#gate');
const view = $('#view');
const nameInput = $('#name');
const goBtn = $('#go');

const store = {
  get id() { try { return localStorage.getItem('regie.id') || null; } catch { return null; } },
  set id(v) { try { localStorage.setItem('regie.id', v); } catch { /* ignore */ } },
  get name() { try { return localStorage.getItem('regie.name') || ''; } catch { return ''; } },
  set name(v) { try { localStorage.setItem('regie.name', v); } catch { /* ignore */ } },
};

let conn = null;
let cleanup = null;
let lastKey = '';

/* ------------------------------------------------------------------ entrée */

nameInput.value = store.name;

api('api/info')
  .then((info) => { $('#room').textContent = info.room; })
  .catch(() => { $('#title').textContent = 'Rejoins la régie'; });

goBtn.addEventListener('click', enter);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });

async function enter() {
  const name = nameInput.value.trim();
  if (name) store.name = name;

  goFullscreen();          // doit rester dans le geste
  keepAwake();
  vibrate(20);

  gate.hidden = true;
  view.hidden = false;
  render(null);

  syncClock().then(() => console.info('horloge', Math.round(clock.rtt) + ' ms de RTT'));

  conn = link({
    id: store.id,
    kind: 'phone',
    name: store.name,
    onJoin(me) {
      store.id = me.id;
    },
    onState,
    onIdentify: identify,
    onToast(d) { if (d.text === 'flash') vibrate(80); },
    onDown() {
      view.dataset.down = '1';
    },
    onOpen() {
      delete view.dataset.down;
    },
  }).start();
}

/* ------------------------------------------------------------------ rendu */

function onState(s) {
  const v = s.view;
  const key = JSON.stringify(v);
  if (key === lastKey) return;
  lastKey = key;
  render(v);
}

function render(v) {
  if (cleanup) { cleanup(); cleanup = null; }
  view.style.background = '';
  view.className = 'view';
  view.innerHTML = '';

  if (!v) {
    view.innerHTML = '<div class="wait"><div class="dot"></div><p>Connexion à la régie…</p></div>';
    return;
  }

  const fn = RENDER[v.type];
  if (!fn) {
    view.innerHTML = `<div class="center"><h2>${esc(v.title || 'Prêt')}</h2><p>${esc(v.text || '')}</p></div>`;
    return;
  }
  cleanup = fn(v) || null;
}

const RENDER = {
  idle(v) {
    view.innerHTML = `<div class="center"><h2>${esc(v.title || 'Prêt')}</h2><p>${esc(v.text || 'Regarde l\'écran géant.')}</p></div>`;
  },

  text(v) {
    view.innerHTML = `<div class="center"><h2>${esc(v.title || '')}</h2><p>${esc(v.text || '')}</p></div>`;
  },

  color(v) {
    const draw = () => {
      const t = clock.now();
      const flash = v.pulseAt && t >= v.pulseAt && t - v.pulseAt < 220;
      view.style.background = flash ? '#fff' : (v.color || '#000');
    };
    draw();
    const iv = setInterval(draw, 55);
    if (v.label) view.innerHTML = `<div class="label-bottom" style="color:rgba(255,255,255,.7)">${esc(v.label)}</div>`;
    return () => clearInterval(iv);
  },

  flow(v) {
    const idx = Number(v.index) || 0;
    const period = Number(v.period) || 4000;
    const t0 = Number(v.t0) || 0;
    let raf = 0;

    const draw = () => {
      const t = clock.now();
      let flash = false;
      let color;

      if (v.mode === 'rainbow') {
        color = `hsl(${(t * 0.04 + idx * 22) % 360} 90% 55%)`;
      } else {
        const dt = Math.max(0, t - t0);
        const phase = (dt % period) / period;
        const beat = Math.floor(dt / period);
        flash = phase < 0.06;
        color = `hsl(${(beat * 43 + idx * 17) % 360} 85% 52%)`;
      }

      if (v.pulseAt && t >= v.pulseAt && t - v.pulseAt < 220) flash = true;
      view.style.background = flash ? '#fff' : color;
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  },

  pad(v) {
    view.classList.add('pad');
    view.innerHTML =
      `<div class="pad-head">` +
        (v.title ? `<h2>${esc(v.title)}</h2>` : '') +
        (v.text ? `<p>${esc(v.text)}</p>` : '') +
      `</div>` +
      `<div class="pad-body" style="grid-template-columns:${v.big ? '1fr' : 'repeat(2,minmax(0,1fr))'}">` +
        (v.buttons || []).map((b) =>
          `<button class="btn btn-${esc(b.tone || 'plain')}" data-target="${esc(b.id)}">${esc(b.label)}</button>`
        ).join('') +
      `</div>`;

    view.querySelectorAll('button[data-target]').forEach((btn) => {
      btn.addEventListener('pointerdown', () => {
        btn.classList.add('hit');
        vibrate(25);
        if (conn) conn.send({ type: 'press', target: btn.dataset.target });
        setTimeout(() => btn.classList.remove('hit'), 160);
      });
    });
  },

  result(v) {
    view.classList.add('result');
    view.innerHTML =
      `<div><div class="small">${esc(v.label || '')}</div>` +
      `<div class="big">${esc(v.value || '')}</div></div>`;
  },
};

/* ------------------------------------------------------------------ divers */

function identify() {
  vibrate([60, 50, 60]);
  let n = 0;
  const iv = setInterval(() => {
    view.style.outline = n % 2 ? 'none' : '14px solid #fff';
    view.style.outlineOffset = '-14px';
    if (++n > 5) { clearInterval(iv); view.style.outline = 'none'; }
  }, 200);
}

// Empêche le zoom accidentel pendant une activité.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
