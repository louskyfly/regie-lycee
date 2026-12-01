'use strict';
/**
 * La régie — socle des expériences interactives.
 *
 *   http://<ip>:8080        -> écran géant (vidéoprojecteur)
 *   http://<ip>:8080/j      -> téléphones (QR code)
 *   http://<ip>:8080/regie?t=<jeton> -> console du prof
 *
 * Aucune dépendance : `node server.js` et c'est parti.
 * Tout passe par le Wi-Fi local, pas d'internet, pas d'application à installer.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const QR = require('./public/lib/qr');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 8080;
const ROOM = (process.env.ROOM || 'LIVE').toUpperCase();
const TOKEN = crypto.randomBytes(3).toString('hex');
const OFFLINE_GRACE = 90 * 1000;

const now = () => Date.now();
const logErr = (e) => console.error('[régie]', (e && e.stack) || e);

/* ------------------------------------------------------------------ réseau */

function lanIp() {
  const found = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) found.push(n.address);
    }
  }
  const rank = (a) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : a.startsWith('172.') ? 2 : 3);
  found.sort((a, b) => rank(a) - rank(b));
  return found[0] || '127.0.0.1';
}

const IP = lanIp();
// En local on donne l'adresse du réseau ; hébergé, on prend l'URL publique.
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const BASE = PUBLIC_URL || `http://${IP}:${PORT}`;

/**
 * L'adresse vue par le client : derrière un proxy (Render, Codespaces),
 * c'est l'en-tête Host qui dit la vérité, pas l'IP de la machine.
 */
function baseFor(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return BASE;
  return `${proto}://${host}`;
}

/* ------------------------------------------------------------------- état */

const clients = new Map(); // id -> client
const room = { code: ROOM, seq: 0, t0: now(), scene: null, scenes: new Map() };

const ROLES = [
  { id: 'light', label: 'Lampe' },
  { id: 'pixel', label: 'Pixel' },
  { id: 'player', label: 'Joueur' },
  { id: 'singer', label: 'Chanteur' },
];

const scenesDir = path.join(PUB, 'scenes');
for (const file of fs.readdirSync(scenesDir)) {
  if (!file.endsWith('.js')) continue;
  try {
    const sc = require(path.join(scenesDir, file));
    if (sc && sc.id) room.scenes.set(sc.id, sc);
  } catch (e) {
    logErr(e);
  }
}
const sceneList = [...room.scenes.values()].sort((a, b) => (a.order || 99) - (b.order || 99));

/* ------------------------------------------------------- envoi vers clients */

function send(c, event, data) {
  if (!c.res) return;
  try {
    c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch { /* connexion morte */ }
}

function broadcast(event, data) {
  for (const c of clients.values()) send(c, event, data);
}

const phones = () => [...clients.values()].filter((c) => c.kind === 'phone');
const onlinePhones = () => phones().filter((c) => c.res);

const roster = () =>
  phones()
    .sort((a, b) => (a.slot - b.slot) || a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name, role: c.role, slot: c.slot, online: !!c.res }));

function controls() {
  try {
    return room.scene && room.scene.controls ? room.scene.controls(ctx) : [];
  } catch (e) {
    logErr(e);
    return [];
  }
}

function stateFor(c) {
  const sc = room.scene;
  const out = {
    seq: room.seq,
    scene: sc ? sc.id : null,
    sceneTitle: sc ? sc.title : '',
    t0: room.t0,
    count: onlinePhones().length,
  };
  if (c.kind === 'regie') {
    out.controls = controls();
    out.state = sc ? sc.state || {} : {};
    out.scenes = sceneList.map((s) => ({ id: s.id, title: s.title }));
    out.roles = ROLES;
    out.room = room.code;
  }
  try {
    if (c.kind === 'stage' && sc && sc.stage) out.view = sc.stage(ctx);
    else if (c.kind === 'phone' && sc && sc.view) out.view = sc.view(c, ctx);
  } catch (e) {
    logErr(e);
    out.view = { type: 'text', title: 'Erreur de scène', text: String((e && e.message) || e) };
  }
  return out;
}

function push() {
  room.seq++;
  for (const c of clients.values()) {
    if (!c.res) continue;
    send(c, 'state', stateFor(c));
  }
  const regies = [...clients.values()].filter((c) => c.kind === 'regie' && c.res);
  if (regies.length) {
    const r = roster();
    for (const c of regies) send(c, 'roster', r);
  }
}

const ctx = {
  now,
  room,
  push,
  phones: onlinePhones,
  all: phones,
  joinUrl: () => `${BASE}/j`,
  send(cid, event, data) {
    const c = clients.get(cid);
    if (c) send(c, event, data);
  },
  toast(text) {
    broadcast('toast', { text });
  },
};

/* ------------------------------------------------------------------ scènes */

function setScene(id) {
  const sc = room.scenes.get(id);
  if (!sc) return false;
  const prev = room.scene;
  if (prev && prev.onExit) {
    try { prev.onExit(ctx); } catch (e) { logErr(e); }
  }
  room.scene = sc;
  room.t0 = now();
  sc.state = {};
  if (sc.onEnter) {
    try { sc.onEnter(ctx); } catch (e) { logErr(e); }
  }
  push();
  return true;
}

/* ----------------------------------------------------------------- clients */

function freeSlot(role, exceptId) {
  const used = new Set();
  for (const c of clients.values()) {
    if (c.kind === 'phone' && c.role === role && c.id !== exceptId && c.slot >= 0) used.add(c.slot);
  }
  let i = 0;
  while (used.has(i)) i++;
  return i;
}

function defaultName() {
  return `Élève ${phones().length + 1}`;
}

function join(body) {
  const id = typeof body.id === 'string' ? body.id : '';
  let c = id ? clients.get(id) : null;
  if (!c) {
    c = {
      id: crypto.randomBytes(5).toString('hex'),
      kind: body.kind === 'stage' || body.kind === 'regie' ? body.kind : 'phone',
      name: '',
      role: '',
      slot: -1,
      joined: now(),
    };
    clients.set(c.id, c);
  }
  if (typeof body.name === 'string' && body.name.trim()) c.name = body.name.trim().slice(0, 22);
  if (!c.name) c.name = defaultName();
  if (c.kind === 'phone' && !c.role) {
    c.role = (room.scene && room.scene.defaultRole) || 'light';
    c.slot = freeSlot(c.role, c.id);
  }
  return c;
}

function act(c, msg) {
  const sc = room.scene;
  if (!sc || !sc.act || !msg) return;
  try {
    sc.act(c, msg, ctx);
  } catch (e) {
    logErr(e);
  }
}

function regieCmd(msg) {
  const sc = room.scene;
  switch (msg.type) {
    case 'scene':
      return setScene(msg.id);
    case 'assign': {
      const c = clients.get(msg.id);
      if (c && c.kind === 'phone') {
        c.role = msg.role;
        c.slot = freeSlot(c.role, c.id);
        push();
      }
      return true;
    }
    case 'identify': {
      const c = clients.get(msg.id);
      if (c) send(c, 'identify', {});
      return true;
    }
    case 'kick': {
      const c = clients.get(msg.id);
      if (c) {
        if (c.res) { try { c.res.end(); } catch { /* déjà fermé */ } }
        clients.delete(c.id);
        push();
      }
      return true;
    }
    case 'cmd':
      if (sc && sc.cmd) {
        try { sc.cmd(msg.id, msg.value, ctx); } catch (e) { logErr(e); }
      }
      return true;
    default:
      return false;
  }
}

/* -------------------------------------------------------------------- http */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, cb) {
  let data = '';
  let tooBig = false;
  req.on('data', (d) => {
    data += d;
    if (data.length > 1e6) { tooBig = true; req.destroy(); }
  });
  req.on('end', () => {
    if (tooBig) return cb(new Error('trop gros'));
    try { cb(null, data ? JSON.parse(data) : {}); } catch (e) { cb(e); }
  });
  req.on('error', cb);
}

function isLocal(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function serveFile(res, file, code = 200) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); return; }
    res.writeHead(code, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  });
}

const PAGES = {
  '/': 'index.html',
  '/stage': 'index.html',
  '/j': 'join.html',
  '/join': 'join.html',
  '/regie': 'regie.html',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method || 'GET';

  if (method === 'GET' && p === '/api/time') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ now: now() }));
  }

  if (method === 'GET' && p === '/api/info') {
    const sc = room.scene;
    const base = baseFor(req);
    return json(res, 200, {
      room: room.code,
      url: base,
      joinUrl: `${base}/j`,
      scene: sc && sc.id,
      scenes: sceneList.map((s) => ({ id: s.id, title: s.title })),
      count: onlinePhones().length,
    });
  }

  if (method === 'GET' && p === '/qr.svg') {
    const text = url.searchParams.get('u') || `${baseFor(req)}/j`;
    try {
      const svg = QR.svg(QR.matrix(text));
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'max-age=300' });
      return res.end(svg);
    } catch (e) {
      return json(res, 400, { error: String(e.message) });
    }
  }

  if (method === 'GET' && p === '/api/events') {
    const cid = url.searchParams.get('cid') || '';
    const c = clients.get(cid);
    if (!c) return json(res, 404, { error: 'client inconnu' });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': ok\n\n');
    if (res.socket) res.socket.setNoDelay(true);

    if (c.res && c.res !== res) { try { c.res.end(); } catch { /* ignore */ } }
    c.res = res;
    c.lastSeen = now();

    const beat = setInterval(() => {
      try { res.write(':.\n\n'); } catch { /* ignore */ }
    }, 15000);

    const close = () => {
      clearInterval(beat);
      if (c.res === res) {
        c.res = null;
        c.leftAt = now();
      }
      push();
    };
    req.on('close', close);
    res.on('close', close);

    send(c, 'hello', { you: { id: c.id, name: c.name, role: c.role, slot: c.slot }, room: room.code });
    send(c, 'state', stateFor(c));
    if (c.kind === 'regie') send(c, 'roster', roster());
    return;
  }

  if (method === 'POST' && p === '/api/join') {
    return readBody(req, (err, body) => {
      if (err) return json(res, 400, { error: 'corps invalide' });
      const c = join(body || {});
      json(res, 200, { id: c.id, name: c.name, role: c.role, slot: c.slot, kind: c.kind });
    });
  }

  if (method === 'POST' && p === '/api/act') {
    return readBody(req, (err, body) => {
      if (err) return json(res, 400, { error: 'corps invalide' });
      const c = clients.get(body.cid);
      if (!c) return json(res, 404, { error: 'client inconnu' });
      act(c, body);
      json(res, 200, { ok: true });
    });
  }

  if (method === 'POST' && p === '/api/regie') {
    const ok = url.searchParams.get('t') === TOKEN || isLocal(req);
    if (!ok) return json(res, 403, { error: 'jeton invalide' });
    return readBody(req, (err, body) => {
      if (err) return json(res, 400, { error: 'corps invalide' });
      const done = regieCmd(body || {});
      json(res, 200, { ok: !!done });
    });
  }

  if (method === 'GET' && p === '/regie') {
    const ok = url.searchParams.get('t') === TOKEN || isLocal(req);
    if (!ok) {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><body style="font-family:sans-serif;background:#111;color:#eee;padding:3rem"><h1>Régie verrouillée</h1><p>Ouvre le lien affiché au démarrage du serveur, avec le jeton <code>?t=…</code> à la fin.</p></body>');
    }
    return serveFile(res, path.join(PUB, 'regie.html'));
  }

  if (method === 'GET') {
    if (PAGES[p]) return serveFile(res, path.join(PUB, PAGES[p]));

    let clean;
    try {
      clean = path.normalize(decodeURIComponent(p)).replace(/^([/\\])+/, '');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Requête invalide');
    }
    const file = path.join(PUB, clean);
    if (!file.startsWith(PUB)) {
      res.writeHead(403);
      return res.end('Interdit');
    }
    return serveFile(res, file);
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Méthode non autorisée');
});

/* ---------------------------------------------------------------- démarrage */

setInterval(() => {
  const limit = now() - OFFLINE_GRACE;
  let changed = false;
  for (const [id, c] of clients) {
    if (c.kind === 'phone' && !c.res && c.leftAt && c.leftAt < limit) {
      clients.delete(id);
      changed = true;
    }
  }
  if (changed) push();
}, 30000);

server.listen(PORT, '0.0.0.0', () => {
  setScene(sceneList.length ? sceneList[0].id : null);
  const line = '-'.repeat(58);
  console.log('');
  console.log('  REGIE  -  salle ' + room.code);
  console.log('  ' + line);
  console.log('  Ecran geant  ' + BASE + '/');
  console.log('  Telephones   ' + BASE + '/j');
  console.log('  Regie        ' + BASE + '/regie?t=' + TOKEN);
  console.log('  IP locale    ' + IP + '   (port ' + PORT + ')');
  console.log('  Scenes       ' + sceneList.length + ' chargees');
  console.log('  ' + line);
  console.log('');
});
