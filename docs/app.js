// Socle client : horloge partagée, appels au serveur, plein écran, verrouillage.

export const clock = {
  offset: 0,
  rtt: null,
  synced: false,
  // Heure de référence (celle du serveur, ou de l'écran géant en mode statique).
  now() {
    return Date.now() + this.offset;
  },
};

export async function api(url, body) {
  const res = await fetch(url, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

/**
 * NTP du pauvre : on garde l'échantillon au plus court aller-retour,
 * celui où l'on est le plus proche de la vraie heure du serveur.
 */
export async function syncClock(samples = 4) {
  let best = Infinity;
  let bestOffset = 0;
  for (let i = 0; i < samples; i++) {
    const a = Date.now();
    try {
      const { now: serverNow } = await api('api/time');
      const b = Date.now();
      const rtt = b - a;
      if (rtt < best) {
        best = rtt;
        bestOffset = serverNow - (a + b) / 2;
      }
    } catch {
      /* pas de serveur : le lien s'en occupe */
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  if (best !== Infinity) {
    clock.offset = bestOffset;
    clock.rtt = best;
    clock.synced = true;
  }
  return clock;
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
