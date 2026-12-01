'use strict';
// Encodeur QR minimal, sans dépendance.
// Mode octet, correction L, versions 1 à 5 (un seul bloc : assez pour une URL).
// Vérifié matrice par matrice contre la librairie de référence `qrcode`.
// Marche côté Node (module.exports) et côté navigateur (globalThis.RegieQR).

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RegieQR = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ECC_L = 1;                          // bits de format pour le niveau L
  const DATA_CW = [0, 19, 34, 55, 80, 108]; // mots de code utiles, par version
  const ECC_CW = [0, 7, 10, 15, 20, 26];    // mots de code de correction

  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x = (x << 1) ^ ((x & 0x80) ? 0x11d : 0);
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  const mul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

  const toBytes = (text) => (typeof Buffer !== 'undefined')
    ? Buffer.from(text, 'utf8')
    : new TextEncoder().encode(text);

  function genPoly(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
      const next = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= mul(g[j], EXP[i]);
      }
      g = next;
    }
    return g;
  }

  function rsEcc(data, n) {
    const gen = genPoly(n);
    const buf = new Uint8Array(data.length + n);
    buf.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (!coef) continue;
      for (let j = 0; j < gen.length; j++) buf[i + j] ^= mul(gen[j], coef);
    }
    return buf.slice(data.length);
  }

  function versionFor(len) {
    for (let v = 1; v < DATA_CW.length; v++) {
      if (4 + 8 + 8 * len <= DATA_CW[v] * 8) return v;
    }
    throw new Error('Texte trop long pour un QR (max 106 octets)');
  }

  function codewords(text, version) {
    const bytes = toBytes(text);
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    put(0b0100, 4);
    put(bytes.length, 8);
    for (const b of bytes) put(b, 8);
    const cap = DATA_CW[version] * 8;
    put(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    const cw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      cw.push(v);
    }
    const pads = [0xec, 0x11];
    let k = 0;
    while (cw.length < DATA_CW[version]) cw.push(pads[k++ % 2]);
    return Uint8Array.from(cw);
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
    (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
    (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0,
  ];

  function formatBits(mask) {
    const data = (ECC_L << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
  }

  function build(version, data, ecc, mask) {
    const n = version * 4 + 17;
    const m = Array.from({ length: n }, () => new Uint8Array(n));
    const fixed = Array.from({ length: n }, () => new Uint8Array(n));

    const set = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      m[r][c] = dark ? 1 : 0;
      fixed[r][c] = 1;
    };

    const finder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const ring = inBox && (r === 0 || r === 6 || c === 0 || c === 6);
          const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          set(r0 + r, c0 + c, ring || core);
        }
      }
    };
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);

    for (let i = 8; i < n - 8; i++) {
      if (!fixed[6][i]) set(6, i, i % 2 === 0);
      if (!fixed[i][6]) set(i, 6, i % 2 === 0);
    }

    if (version >= 2) {
      const p = n - 7;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          set(p + r, p + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }

    for (let i = 0; i < 9; i++) {
      if (!fixed[8][i]) set(8, i, 0);
      if (!fixed[i][8]) set(i, 8, 0);
    }
    for (let i = 0; i < 8; i++) {
      set(8, n - 1 - i, 0);
      set(n - 1 - i, 8, 0);
    }

    const all = new Uint8Array(data.length + ecc.length);
    all.set(data); all.set(ecc, data.length);

    let bit = 0;
    for (let right = n - 1; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let vert = 0; vert < n; vert++) {
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          const up = ((right + 1) & 2) === 0;
          const r = up ? n - 1 - vert : vert;
          if (fixed[r][c]) continue;
          let dark = 0;
          if (bit < all.length * 8) dark = (all[bit >> 3] >> (7 - (bit & 7))) & 1;
          bit++;
          if (MASKS[mask](r, c)) dark ^= 1;
          m[r][c] = dark;
        }
      }
    }

    const fmt = formatBits(mask);
    for (let i = 0; i < 15; i++) {
      const dark = ((fmt >> i) & 1) === 1;
      if (i < 6) m[i][8] = dark ? 1 : 0;
      else if (i < 8) m[i + 1][8] = dark ? 1 : 0;
      else m[n - 15 + i][8] = dark ? 1 : 0;

      if (i < 8) m[8][n - i - 1] = dark ? 1 : 0;
      else if (i < 9) m[8][15 - i - 1 + 1] = dark ? 1 : 0;
      else m[8][15 - i - 1] = dark ? 1 : 0;
    }
    m[n - 8][8] = 1;

    return m;
  }

  function penalty(m) {
    const n = m.length;
    let score = 0;

    const runScore = (get) => {
      for (let a = 0; a < n; a++) {
        let run = 1;
        for (let b = 1; b < n; b++) {
          if (get(a, b) === get(a, b - 1)) run++;
          else { if (run >= 5) score += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) score += 3 + (run - 5);
      }
    };
    runScore((a, b) => m[a][b]);
    runScore((a, b) => m[b][a]);

    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }

    const pattern = [1, 0, 1, 1, 1, 0, 1];
    const check = (get) => {
      for (let a = 0; a < n; a++) {
        for (let b = 0; b <= n - 7; b++) {
          let ok = true;
          for (let k = 0; k < 7; k++) if (get(a, b + k) !== pattern[k]) { ok = false; break; }
          if (!ok) continue;
          let before = true, after = true;
          for (let k = 1; k <= 4; k++) {
            if (b - k >= 0 && get(a, b - k) !== 0) before = false;
            if (b + 6 + k < n && get(a, b + 6 + k) !== 0) after = false;
          }
          if (before || after) score += 40;
        }
      }
    };
    check((a, b) => m[a][b]);
    check((a, b) => m[b][a]);

    let dark = 0;
    for (const row of m) for (const v of row) dark += v;
    score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
    return score;
  }

  function matrix(text, opts = {}) {
    const version = opts.version || versionFor(toBytes(text).length);
    const data = codewords(text, version);
    const ecc = rsEcc(data, ECC_CW[version]);
    let best = null, bestScore = Infinity;
    const only = Number.isInteger(opts.mask) ? [opts.mask] : [0, 1, 2, 3, 4, 5, 6, 7];
    for (const mask of only) {
      const m = build(version, data, ecc, mask);
      const s = penalty(m);
      if (s < bestScore) { bestScore = s; best = m; }
    }
    return best;
  }

  function svg(m, opts = {}) {
    const n = m.length;
    const quiet = opts.quiet == null ? 2 : opts.quiet;
    const size = n + quiet * 2;
    let path = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (m[r][c]) path += `M${c + quiet} ${r + quiet}h1v1h-1z`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
      `<rect width="${size}" height="${size}" fill="#fff"/>` +
      `<path d="${path}" fill="#000"/></svg>`;
  }

  const svgFor = (text, opts) => svg(matrix(text, opts));

  return { matrix, svg, svgFor, versionFor };
});
