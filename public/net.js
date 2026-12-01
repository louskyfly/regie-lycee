// Deux façons de brancher la salle :
//  - « http »   : un serveur Node (server.js) — le mode solide, en local.
//  - « static » : aucun serveur, un relais MQTT public et l'écran géant comme chef
//                 d'orchestre. C'est ce qui tourne sur GitHub Pages.
// Le mode est deviné tout seul : si /api/info répond, il y a un serveur.
import { clock } from './app.js';
import { Bus } from './bus.js';

const BROKERS = ['wss://broker.emqx.io:8084/mqtt'];
const TOPIC = 'regie-lycee/';

const ROLES = [
  { id: 'light', label: 'Lampe' },
  { id: 'pixel', label: 'Pixel' },
  { id: 'player', label: 'Joueur' },
  { id: 'singer', label: 'Chanteur' },
];

let MODE = null;

export async function mode() {
  if (MODE) return MODE;
  try {
    const r = await fetch('api/info', { cache: 'no-store' });
    MODE = r.ok ? 'http' : 'static';
  } catch {
    MODE = 'static';
  }
  return MODE;
}

/** La salle est déduite du dossier du site : tout le monde tombe sur la même. */
export function roomId() {
  const url = new URL(location.href);
  const dir = url.pathname.replace(/[^/]*$/, '');
  const s = url.host + dir;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return 'rl' + Math.abs(h).toString(36);
}

export const topic = () => TOPIC + roomId();

const uid = () => Math.random().toString(36).slice(2, 10);

const scenes = () => (globalThis.RegieScenes || []).slice().sort((a, b) => (a.order || 99) - (b.order || 99));

/* ------------------------------------------------------------------ serveur */

function httpLink(opts) {
  const state = { cid: null, me: null, stopped: false };
  let source = null;
  const emit = (fn, arg) => { try { fn && fn(arg); } catch (e) { console.error(e); } };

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
        const res = await fetch('/api/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: state.cid || opts.id || null, name: opts.name, kind: opts.kind || 'phone' }),
        });
        const me = await res.json();
        state.cid = me.id;
        state.me = me;
        emit(opts.onJoin, me);
        await stream(me.id);
        emit(opts.onDown);
      } catch {
        emit(opts.onDown);
      }
      if (!state.stopped) await new Promise((r) => setTimeout(r, 700));
    }
  }

  return {
    start() { loop(); return this; },
    stop() { state.stopped = true; try { source && source.close(); } catch { /* ignore */ } },
    get cid() { return state.cid; },
    get me() { return state.me; },
    send(msg) {
      if (!state.cid) return;
      fetch('/api/act', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cid: state.cid, ...msg }),
      }).catch(() => {});
    },
    regie(msg) {
      const t = new URLSearchParams(location.search).get('t');
      return fetch(`/api/regie${t ? `?t=${encodeURIComponent(t)}` : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
      }).then((r) => r.json());
    },
  };
}

/* ------------------------------------------------------------------ statique */

function busLink(opts) {
  const kind = opts.kind || 'phone';
  const id = opts.id || uid();
  const t = topic();
  const bus = new Bus(BROKERS[0]);
  const byId = {};
  scenes().forEach((s) => { byId[s.id] = s; });

  let last = null;
  let me = null;
  let lastHello = 0;
  const emit = (fn, arg) => { try { fn && fn(arg); } catch (e) { console.error(e); } };

  const say = (o) => bus.publish(t, JSON.stringify({ from: id, ...o }));

  function hello(force) {
    const now = Date.now();
    if (!force && now - lastHello < 4000) return;
    lastHello = now;
    say({ t: 'hello', name: opts.name, kind });
  }

  function syncClock() {
    let best = Infinity;
    let bestOffset = 0;
    let n = 0;
    const ping = () => {
      const c = Date.now();
      bus.publish(t, JSON.stringify({ t: 'ping', from: id, c, n: n++ }));
    };
    const onPong = (m) => {
      const now = Date.now();
      const rtt = now - m.c;
      if (rtt < best) {
        best = rtt;
        bestOffset = m.s + rtt / 2 - now;
        clock.offset = bestOffset;
        clock.rtt = best;
        clock.synced = true;
      }
    };
    for (let i = 0; i < 5; i++) setTimeout(ping, i * 250);
    return onPong;
  }
  let onPong = null;

  bus.on((tp, raw) => {
    if (tp !== t) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.t === 'pong' && m.to === id) { onPong && onPong(m); return; }
    if (m.t === 'identify' && m.to === id) { emit(opts.onIdentify); return; }
    if (m.t === 'toast') { emit(opts.onToast, m); return; }
    if (m.t !== 'state') return;

    last = m;
    if (kind === 'regie') {
      emit(opts.onState, {
        seq: m.seq,
        scene: m.scene,
        sceneTitle: m.sceneTitle,
        count: m.count,
        view: null,
        controls: m.controls || [],
        scenes: m.scenes || [],
        roles: m.roles || [],
        state: m.state || {},
      });
      emit(opts.onRoster, m.clients || []);
      return;
    }

    const mine = (m.clients || []).find((c) => c.id === id) || null;
    if (!mine) {
      hello();
      emit(opts.onState, { seq: m.seq, scene: m.scene, sceneTitle: m.sceneTitle, count: m.count, view: { type: 'idle', title: 'En attente', text: "L'écran géant ne répond pas encore." } });
      emit(opts.onRoster, m.clients || []);
      return;
    }
    me = mine;
    emit(opts.onJoin, mine);

    const sc = byId[m.scene];
    let view = { type: 'idle', title: 'Prêt', text: '' };
    if (sc) {
      sc.state = m.state || {};
      try { view = sc.view(mine) || view; } catch (e) { console.error(e); }
    }

    emit(opts.onState, {
      seq: m.seq,
      scene: m.scene,
      sceneTitle: m.sceneTitle,
      t0: m.t0,
      count: m.count,
      view,
    });
    emit(opts.onRoster, m.clients || []);
  });

  bus.opts.onOpen = () => {
    hello(true);
    onPong = syncClock();
    emit(opts.onOpen);
  };
  bus.readyHooks = true;

  return {
    start() {
      bus.subscribe(t);
      setTimeout(() => hello(true), 300);
      setInterval(() => hello(true), 12000);
      return this;
    },
    stop() { bus.close(); },
    get cid() { return id; },
    get me() { return me; },
    send(msg) { say({ t: 'act', ...msg }); },
    regie(msg) { say({ t: 'cmd', ...msg }); return Promise.resolve({ ok: true }); },
  };
}

/* --------------------------------------------------------------------- hub */

/** L'écran géant tient le rôle du serveur : il garde la salle et les scènes. */
export class Hub {
  constructor(bus, opts = {}) {
    this.bus = bus;
    this.opts = opts;
    this.t = topic();
    this.clients = new Map();
    this.seq = 0;
    this.list = scenes();
    this.scene = this.list[0] || null;
    this.bus.on((tp, raw) => { if (tp === this.t) this.receive(raw); });
    this.bus.subscribe(this.t);

    this.ctx = {
      now: () => Date.now(),
      push: () => this.publish(),
      phones: () => this.phones(),
      all: () => [...this.clients.values()],
      joinUrl: () => this.opts.joinUrl || location.href,
      toast: (text) => this.send({ t: 'toast', text }),
      send: (id, t, data) => this.send({ t, to: id, ...data }),
    };

    if (this.scene) this.enter(this.scene);
    setInterval(() => this.prune(), 15000);
    setInterval(() => this.publish(), 8000);
    setTimeout(() => this.publish(), 200);
  }

  phones() { return [...this.clients.values()].filter((c) => c.kind === 'phone'); }

  send(o) { this.bus.publish(this.t, JSON.stringify({ from: 'hub', ...o })); }

  freeSlot(role, exceptId) {
    const used = new Set();
    for (const c of this.clients.values()) {
      if (c.role === role && c.id !== exceptId && c.slot >= 0) used.add(c.slot);
    }
    let i = 0;
    while (used.has(i)) i++;
    return i;
  }

  enter(scene) {
    if (!scene) return;
    this.scene = scene;
    scene.state = {};
    if (scene.onEnter) {
      try { scene.onEnter(this.ctx); } catch (e) { console.error(e); }
    }
    this.publish();
  }

  receive(raw) {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.from === 'hub') return;

    if (m.t === 'hello') {
      let c = this.clients.get(m.from);
      if (!c) {
        c = { id: m.from, kind: m.kind === 'regie' ? 'regie' : 'phone', name: '', role: '', slot: -1 };
        this.clients.set(c.id, c);
      }
      c.kind = m.kind === 'regie' ? 'regie' : 'phone';
      if (m.name) c.name = String(m.name).slice(0, 22);
      if (!c.name) c.name = `Élève ${this.phones().length + 1}`;
      if (c.kind === 'phone' && !c.role) {
        c.role = (this.scene && this.scene.defaultRole) || 'light';
        c.slot = this.freeSlot(c.role, c.id);
      }
      c.seen = Date.now();
      this.publish();
      return;
    }

    if (m.t === 'ping') {
      this.send({ t: 'pong', to: m.from, c: m.c, s: Date.now() });
      return;
    }

    if (m.t === 'act') {
      const c = this.clients.get(m.from);
      if (!c || !this.scene || !this.scene.act) return;
      c.seen = Date.now();
      try { this.scene.act(c, m, this.ctx); } catch (e) { console.error(e); }
      return;
    }

    if (m.t === 'cmd') {
      if (m.type === 'scene') {
        const sc = this.list.find((s) => s.id === m.id);
        if (sc) this.enter(sc);
        return;
      }
      if (m.type === 'assign') {
        const c = this.clients.get(m.id);
        if (c) { c.role = m.role; c.slot = this.freeSlot(m.role, c.id); this.publish(); }
        return;
      }
      if (m.type === 'identify') { this.send({ t: 'identify', to: m.id }); return; }
      if (m.type === 'kick') {
        if (this.clients.delete(m.id)) this.publish();
        return;
      }
      if (m.type === 'cmd' && this.scene && this.scene.cmd) {
        try { this.scene.cmd(m.id, m.value, this.ctx); } catch (e) { console.error(e); }
      }
    }
  }

  prune() {
    const limit = Date.now() - 45000;
    let changed = false;
    for (const [id, c] of this.clients) {
      if (c.seen && c.seen < limit) { this.clients.delete(id); changed = true; }
    }
    if (changed) this.publish();
  }

  publish() {
    this.seq++;
    const sc = this.scene;
    let controls = [];
    try { controls = sc && sc.controls ? sc.controls(this.ctx) : []; } catch { /* ignore */ }

    const payload = {
      t: 'state',
      seq: this.seq,
      scene: sc ? sc.id : null,
      sceneTitle: sc ? sc.title : '',
      t0: (sc && sc.state && sc.state.t0) || Date.now(),
      state: sc ? sc.state || {} : {},
      controls,
      roles: ROLES,
      scenes: this.list.map((s) => ({ id: s.id, title: s.title })),
      count: this.phones().length,
      clients: this.phones().map((c) => ({ id: c.id, name: c.name, role: c.role, slot: c.slot, online: true })),
    };
    this.bus.publish(this.t, JSON.stringify(payload), { retain: true });

    if (this.opts.onUpdate) {
      let view = null;
      try { view = sc && sc.stage ? sc.stage(this.ctx) : null; } catch (e) { console.error(e); }
      this.opts.onUpdate({
        seq: this.seq,
        scene: payload.scene,
        sceneTitle: payload.sceneTitle,
        t0: payload.t0,
        count: payload.count,
        view,
        clients: payload.clients,
        controls,
        scenes: payload.scenes,
        roles: ROLES,
        state: payload.state,
      });
    }
  }
}

/* -------------------------------------------------------------------- lien */

export function link(opts) {
  let impl = null;
  return {
    start() {
      (async () => {
        const m = await mode();
        impl = m === 'static' ? busLink(opts) : httpLink(opts);
        if (impl.start) impl.start();
      })();
      return this;
    },
    stop() { impl && impl.stop && impl.stop(); },
    get cid() { return impl && impl.cid; },
    get me() { return impl && impl.me; },
    send(msg) { impl && impl.send(msg); },
    regie(msg) { return impl ? impl.regie(msg) : Promise.resolve({ ok: false }); },
  };
}

export { BROKERS };
