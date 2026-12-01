// Client MQTT 3.1.1 minimal sur WebSocket — QoS 0 seulement.
// Sert de relais public quand il n'y a pas de serveur : tout le monde
// publie et écoute sur le même sujet, le navigateur trie.
const enc = new TextEncoder();

const u16 = (n) => [(n >> 8) & 255, n & 255];
const varint = (n) => {
  const out = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 0x80;
    out.push(d);
  } while (n > 0);
  return out;
};

function packet(type, flags, body) {
  const l = varint(body.length);
  const out = new Uint8Array(1 + l.length + body.length);
  out[0] = (type << 4) | flags;
  out.set(l, 1);
  out.set(body, 1 + l.length);
  return out;
}

function str(s) {
  const b = enc.encode(s);
  return [...u16(b.length), ...b];
}

export class Bus {
  constructor(url, opts = {}) {
    this.url = url;
    this.opts = opts;
    this.ws = null;
    this.buf = new Uint8Array(0);
    this.subs = new Set();
    this.handlers = new Set();
    this.ready = false;
    this.tries = 0;
    this.ping = 0;
    this.stopped = false;
    this.connect();
  }

  connect() {
    if (this.stopped) return;
    let ws;
    try {
      ws = new WebSocket(this.url, 'mqtt');
    } catch {
      return this.retry();
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      const cid = 'r' + Math.random().toString(16).slice(2, 10);
      const body = [
        ...str('MQTT'), 4, 0x02, ...u16(60),
        ...str(cid),
      ];
      ws.send(packet(1, 0, body)); // CONNECT
    };

    ws.onmessage = (e) => this.read(new Uint8Array(e.data));

    ws.onclose = () => {
      this.ready = false;
      if (this.opts.onClose) { try { this.opts.onClose(); } catch { /* ignore */ } }
      this.retry();
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  retry() {
    if (this.stopped) return;
    this.tries++;
    const wait = Math.min(8000, 400 * this.tries);
    setTimeout(() => this.connect(), wait);
  }

  read(chunk) {
    const all = new Uint8Array(this.buf.length + chunk.length);
    all.set(this.buf);
    all.set(chunk, this.buf.length);
    this.buf = all;

    for (;;) {
      if (this.buf.length < 2) return;

      let len = 0;
      let mult = 1;
      let i = 1;
      let complete = false;
      for (; i < this.buf.length && i <= 4; i++) {
        const d = this.buf[i];
        len += (d & 127) * mult;
        mult *= 128;
        if ((d & 128) === 0) { complete = true; i++; break; }
      }
      if (!complete) return;
      if (this.buf.length < i + len) return;

      const type = this.buf[0] >> 4;
      const body = this.buf.subarray(i, i + len);
      this.buf = this.buf.subarray(i + len);
      this.handle(type, this.buf.length ? new Uint8Array(body) : body);
    }
  }

  handle(type, body) {
    if (type === 2) { // CONNACK
      this.ready = true;
      this.tries = 0;
      for (const t of this.subs) this.sub(t);
      this.keepalive();
      if (this.opts.onOpen) this.opts.onOpen();
      return;
    }
    if (type === 3) { // PUBLISH
      const tl = (body[0] << 8) | body[1];
      const topic = new TextDecoder().decode(body.subarray(2, 2 + tl));
      const payload = new TextDecoder().decode(body.subarray(2 + tl));
      for (const fn of this.handlers) fn(topic, payload);
    }
  }

  keepalive() {
    clearInterval(this.ping);
    this.ping = setInterval(() => {
      try { if (this.ws && this.ws.readyState === 1) this.ws.send(packet(12, 0, [])); } catch { /* ignore */ }
    }, 25000);
  }

  sub(topic) {
    if (!this.ws || this.ws.readyState !== 1) return;
    const body = [...u16(1), ...str(topic), 0];
    try { this.ws.send(packet(8, 2, body)); } catch { /* ignore */ }
  }

  subscribe(topic) {
    this.subs.add(topic);
    if (this.ready) this.sub(topic);
  }

  publish(topic, payload, opts = {}) {
    if (!this.ws || this.ws.readyState !== 1 || !this.ready) return false;
    const body = [...str(topic), ...new TextEncoder().encode(payload)];
    try {
      this.ws.send(packet(3, opts.retain ? 1 : 0, body));
      return true;
    } catch {
      return false;
    }
  }

  on(fn) { this.handlers.add(fn); }

  close() {
    this.stopped = true;
    clearInterval(this.ping);
    try { this.ws && this.ws.close(); } catch { /* ignore */ }
  }
}
