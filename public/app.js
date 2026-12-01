// Socle client : horloge partagée, flux temps réel, appels à la régie.

export const clock = {
  offset: 0,
  rtt: null,
  synced: false,
  // Heure du serveur, estimée côté téléphone.
  now() {
    return Date.now() + this.offset;
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function api(url, body) {
  const res = await fetch(url, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

/**
 * NTP du pauvre : on garde l'échantillon au plus court aller-retour,
 * qui est celui où l'on est le plus proche de la vraie heure du serveur.
 */
export async function syncClock(samples = 4) {
  let best = Infinity;
  let bestOffset = 0;
  for (let i = 0; i < samples; i++) {
    const a = Date.now();
    try {
      const { now: serverNow } = await api('/api/time');
      const b = Date.now();
      const rtt = b - a;
      if (rtt < best) {
        best = rtt;
        bestOffset = serverNow - (a + b) / 2;
      }
    } catch {
      /* on réessaiera */
    }
    await sleep(60);
  }
  if (best !== Infinity) {
    clock.offset = bestOffset;
    clock.rtt = best;
    clock.synced = true;
  }
  return clock;
}

/**
 * Connexion au serveur : s'inscrit, ouvre le flux, et se ré-inscrit
 * tout seul si le Wi-Fi hoquette ou si le serveur redémarre.
 */
export function link(opts) {
  const state = { cid: null, me: null, stopped: false };
  let source = null;

  const emit = (fn, arg) => {
    try { fn && fn(arg); } catch (e) { console.error(e && e.stack ? e.stack : e); }
  };

  function stream(cid) {
    return new Promise((resolve) => {
      source = new EventSource(`/api/events?cid=${encodeURIComponent(cid)}`);
      const on = (name, fn) => source.addEventListener(name, (e) => {
        let data = {};
        try { data = JSON.parse(e.data); } catch { /* ignore */ }
        fn(data);
      });
      on('state', (d) => emit(opts.onState, d));
      on('hello', (d) => { state.me = d.you; emit(opts.onHello, d); });
      on('roster', (d) => emit(opts.onRoster, d));
      on('identify', () => emit(opts.onIdentify));
      on('toast', (d) => emit(opts.onToast, d));
      source.addEventListener('open', () => emit(opts.onOpen));
      source.addEventListener('error', () => {
        try { source.close(); } catch { /* déjà fermé */ }
        resolve();
      });
    });
  }

  async function loop() {
    while (!state.stopped) {
      try {
        const me = await api('/api/join', {
          id: state.cid || opts.id || null,
          name: opts.name,
          kind: opts.kind || 'phone',
        });
        state.cid = me.id;
        state.me = me;
        emit(opts.onJoin, me);
        await stream(me.id);
        emit(opts.onDown);
      } catch {
        emit(opts.onDown);
      }
      if (!state.stopped) await sleep(700);
    }
  }

  return {
    start() { loop(); return this; },
    stop() {
      state.stopped = true;
      try { source && source.close(); } catch { /* ignore */ }
    },
    get cid() { return state.cid; },
    get me() { return state.me; },
    send(msg) {
      if (!state.cid) return;
      api('/api/act', { cid: state.cid, ...msg }).catch(() => {});
    },
    async regie(msg) {
      const t = new URLSearchParams(location.search).get('t');
      return api(`/api/regie${t ? `?t=${encodeURIComponent(t)}` : ''}`, msg);
    },
  };
}

/** Plein écran : à appeler dans le geste de l'utilisateur. */
export function goFullscreen() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fn) {
    try { fn.call(el).catch(() => {}); } catch { /* refusé */ }
  }
}

let wake = null;
export async function keepAwake() {
  if (!('wakeLock' in navigator)) return;
  try {
    wake = await navigator.wakeLock.request('screen');
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible' && wake && wake.released) {
        try { wake = await navigator.wakeLock.request('screen'); } catch { /* ignore */ }
      }
    });
  } catch { /* pas de verrou, tant pis */ }
}

export function vibrate(ms = 25) {
  if (navigator.vibrate) {
    try { navigator.vibrate(ms); } catch { /* ignore */ }
  }
}

export const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
