import { clock, syncClock, link, esc, goFullscreen } from './app.js';

const stage = document.querySelector('#stage');
const badge = document.querySelector('#badge');
const badgeUrl = document.querySelector('#badgeUrl');
const badgeCount = document.querySelector('#badgeCount');
const dot = document.querySelector('#dot');

let cleanup = null;
let lastKey = '';
let joinUrl = '';

syncClock();

const conn = link({
  kind: 'stage',
  name: 'écran',
  onState,
  onDown() { dot.classList.add('down'); },
  onOpen() { dot.classList.remove('down'); },
  onJoin() { dot.classList.remove('down'); },
}).start();

fetch('/api/info')
  .then((r) => r.json())
  .then((i) => {
    joinUrl = i.joinUrl || '';
    badgeUrl.textContent = joinUrl.replace(/^https?:\/\//, '');
  })
  .catch(() => {});

/* ------------------------------------------------------------------ rendu */

function onState(s) {
  const v = s.view || { type: 'idle' };
  const count = s.count || 0;

  badgeCount.textContent = `${count} téléphone${count > 1 ? 's' : ''}`;
  badge.hidden = v.type === 'idle' || count >= 3;
  document.title = s.sceneTitle ? `Régie — ${s.sceneTitle}` : 'Régie';

  const key = JSON.stringify(v);
  if (key === lastKey) return;
  lastKey = key;
  render(v);
}

function render(v) {
  if (cleanup) { cleanup(); cleanup = null; }
  stage.innerHTML = '';
  stage.className = 'stage';
  const fn = VIEW[v.type];
  if (!fn) return;
  cleanup = fn(v) || null;
}

const VIEW = {
  idle(v) {
    stage.innerHTML =
      `<div class="idle">` +
        `<img class="qr" src="/qr.svg" alt="">` +
        `<h2>Rejoins la salle</h2>` +
        `<div class="url">${esc(joinUrl.replace(/^https?:\/\//, '') || '···')}</div>` +
        `<div class="count">${v.count || 0} téléphone${(v.count || 0) > 1 ? 's' : ''} connecté${(v.count || 0) > 1 ? 's' : ''}</div>` +
      `</div>`;
  },

  wall(v) {
    const count = Math.max(1, v.count || 0);
    if (!v.count) return VIEW.idle({ count: 0 });

    const cols = Math.max(1, Math.ceil(Math.sqrt(count * 1.7)));
    const total = count;

    stage.innerHTML = `<div class="wall" style="--cols:${cols}">` +
      Array.from({ length: total }, () => '<div class="tile"></div>').join('') +
      `</div>`;

    const tiles = [...stage.querySelectorAll('.tile')];
    const rainbow = v.mode === 'rainbow';
    let raf = 0;

    const draw = () => {
      const t = clock.now();
      const flash = v.pulseAt && t >= v.pulseAt && t - v.pulseAt < 220;
      for (let i = 0; i < tiles.length; i++) {
        const c = rainbow
          ? `hsl(${(t * 0.04 + i * 22) % 360} 90% 55%)`
          : (v.color || '#222');
        tiles[i].style.background = flash ? '#fff' : c;
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  },

  synchro(v) {
    const period = Number(v.period) || 4000;
    const t0 = Number(v.t0) || 0;

    stage.innerHTML =
      `<div class="synchro">` +
        `<div class="beat" id="beat">1</div>` +
        `<h2>Banc d'essai</h2>` +
        `<p>${v.count || 0} téléphones · ${(period / 1000).toFixed(1)} s</p>` +
      `</div>`;

    const el = stage.querySelector('#beat');
    let raf = 0;

    const draw = () => {
      const t = clock.now();
      const dt = Math.max(0, t - t0);
      const beat = Math.floor(dt / period);
      const phase = (dt % period) / period;
      const flash = phase < 0.06 || (v.pulseAt && t >= v.pulseAt && t - v.pulseAt < 220);

      el.style.background = flash ? '#fff' : `hsl(${(beat * 43) % 360} 85% 52%)`;
      el.textContent = String((beat % 8) + 1);
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  },

  buzzer(v) {
    stage.innerHTML =
      `<div class="buzzer">` +
        `<p class="q">${esc(v.question || '')}</p>` +
        (v.winner
          ? `<div class="winner">${esc(v.winner.name)}</div>`
          : `<div class="winner" style="color:#2b3242">···</div>`) +
        `<div class="rounds">${v.count || 0} téléphones prêts</div>` +
      `</div>`;
  },

  text(v) {
    stage.innerHTML =
      `<div class="synchro"><h2>${esc(v.title || '')}</h2><p>${esc(v.text || '')}</p></div>`;
  },
};

/* ------------------------------------------------------------------ divers */

window.addEventListener('click', () => goFullscreen());
window.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') goFullscreen();
});
