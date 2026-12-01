import { link } from './net.js';
import { esc } from './app.js';

const $ = (s) => document.querySelector(s);

let roles = [{ id: 'light', label: 'Lampe' }, { id: 'pixel', label: 'Pixel' }];
let lastScene = null;
let lastScenesKey = '';

const conn = link({
  kind: 'regie',
  name: 'régie',
  onState,
  onRoster: renderRoster,
  onDown() { document.body.style.opacity = '0.75'; },
  onOpen() { document.body.style.opacity = '1'; },
}).start();

boot();

async function boot() {
  let joinUrl = new URL('join.html', location.href).href;
  let room = '';
  try {
    const r = await fetch('api/info', { cache: 'no-store' });
    if (!r.ok) throw new Error('pas de serveur');
    const info = await r.json();
    joinUrl = info.joinUrl || joinUrl;
    room = info.room || '';
  } catch { /* mode statique : pas de salle, pas de serveur */ }

  $('#url').textContent = joinUrl.replace(/^https?:\/\//, '');
  $('#qr').src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(globalThis.RegieQR.svgFor(joinUrl));

  if (room) {
    $('#room').textContent = room;
    $('#room2').textContent = room;
  } else {
    $('#roomWrap').hidden = true;
    $('#room2').parentElement.hidden = true;
  }
}

/* ------------------------------------------------------------------ état */

function onState(s) {
  $('#count').textContent = s.count || 0;
  $('#countUnit').textContent = (s.count || 0) > 1 ? 'téléphones' : 'téléphone';
  document.title = `Régie — ${s.sceneTitle || ''}`;

  const scenesKey = JSON.stringify(s.scenes || []);
  if (scenesKey !== lastScenesKey) {
    lastScenesKey = scenesKey;
    renderTabs(s.scenes || [], s.scene);
  } else {
    document.querySelectorAll('#scenes .tab').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.scene === s.scene));
    });
  }

  if (s.roles && s.roles.length) roles = s.roles;

  if (s.scene !== lastScene) {
    lastScene = s.scene;
    buildControls(s.controls || []);
  } else {
    syncControls(s.controls || []);
  }
}

function renderTabs(scenes, current) {
  $('#scenes').innerHTML = scenes
    .map((s) => `<button class="tab" data-scene="${esc(s.id)}" aria-pressed="${s.id === current}">${esc(s.title)}</button>`)
    .join('');
}

/* --------------------------------------------------------------- réglages */

$('#scenes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-scene]');
  if (b) conn.regie({ type: 'scene', id: b.dataset.scene });
});

function buildControls(list) {
  const el = $('#controls');
  if (!list.length) { el.innerHTML = '<div class="empty">Aucun réglage pour cette scène.</div>'; return; }

  el.innerHTML = list.map((c) => {
    if (c.type === 'range') {
      return `<div class="ctl"><label>${esc(c.label)} · <span data-out="${esc(c.id)}">${c.value}${esc(c.unit || '')}</span></label>
        <input type="range" data-id="${esc(c.id)}" data-kind="range" min="${c.min}" max="${c.max}" step="${c.step || 1}" value="${c.value}"></div>`;
    }
    if (c.type === 'text') {
      return `<div class="ctl"><label>${esc(c.label)}</label>
        <input type="text" data-id="${esc(c.id)}" data-kind="text" value="${esc(c.value)}"></div>`;
    }
    if (c.type === 'colors') {
      return `<div class="ctl"><label>${esc(c.label)}</label><div class="row">` +
        c.colors.map((col) =>
          `<button class="swatch" data-id="${esc(c.id)}" data-kind="color" data-value="${esc(col)}" style="background:${esc(col)}" aria-pressed="${col === c.value}" title="${esc(col)}"></button>`
        ).join('') +
        `<input type="color" data-id="${esc(c.id)}" data-kind="color" value="${esc(c.value)}" style="width:2.2rem;height:2.2rem;border:0;background:none;padding:0">` +
        `</div></div>`;
    }
    return `<div class="ctl"><button class="btn-s ${c.tone === 'primary' ? 'primary' : ''}" data-id="${esc(c.id)}" data-kind="button">${esc(c.label)}</button></div>`;
  }).join('');
}

function syncControls(list) {
  for (const c of list) {
    const input = document.querySelector(`#controls [data-id="${CSS.escape(c.id)}"][data-kind="range"]`);
    if (input && document.activeElement !== input) {
      input.value = c.value;
      const out = document.querySelector(`[data-out="${CSS.escape(c.id)}"]`);
      if (out) out.textContent = `${c.value}${c.unit || ''}`;
    }
    const text = document.querySelector(`#controls [data-id="${CSS.escape(c.id)}"][data-kind="text"]`);
    if (text && document.activeElement !== text && text.value !== c.value) text.value = c.value;

    document.querySelectorAll(`#controls .swatch[data-id="${CSS.escape(c.id)}"]`).forEach((sw) => {
      sw.setAttribute('aria-pressed', String(sw.dataset.value === c.value));
    });

    const btn = document.querySelector(`#controls [data-id="${CSS.escape(c.id)}"][data-kind="button"]`);
    if (btn) btn.classList.toggle('primary', c.tone === 'primary');
  }
}

$('#controls').addEventListener('click', (e) => {
  const sw = e.target.closest('.swatch');
  if (sw) return conn.regie({ type: 'cmd', id: sw.dataset.id, value: sw.dataset.value });

  const btn = e.target.closest('[data-kind="button"]');
  if (btn) return conn.regie({ type: 'cmd', id: btn.dataset.id });
});

$('#controls').addEventListener('input', (e) => {
  const r = e.target.closest('[data-kind="range"]');
  if (!r) return;
  const out = document.querySelector(`[data-out="${CSS.escape(r.dataset.id)}"]`);
  if (out) out.textContent = `${r.value}`;
});

$('#controls').addEventListener('change', (e) => {
  const el = e.target.closest('[data-id]');
  if (!el) return;
  if (el.dataset.kind === 'range') conn.regie({ type: 'cmd', id: el.dataset.id, value: Number(el.value) });
  if (el.dataset.kind === 'color') conn.regie({ type: 'cmd', id: el.dataset.id, value: el.value });
  if (el.dataset.kind === 'text') conn.regie({ type: 'cmd', id: el.dataset.id, value: el.value });
});

$('#controls').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const el = e.target.closest('[data-kind="text"]');
  if (el) conn.regie({ type: 'cmd', id: el.dataset.id, value: el.value });
});

/* ------------------------------------------------------------- téléphones */

function renderRoster(list) {
  const el = $('#phones');
  const online = list.filter((p) => p.online).length;
  $('#online').textContent = `${online} en ligne`;

  if (!list.length) {
    el.innerHTML = '<div class="empty">Personne pour l\'instant. Montre le QR code aux élèves.</div>';
    return;
  }

  el.innerHTML = list.map((p) => `
    <div class="phone-row ${p.online ? '' : 'off'}" data-id="${esc(p.id)}">
      <div class="slot">${p.slot >= 0 ? p.slot : '—'}</div>
      <div class="name">${esc(p.name)}</div>
      <select data-role="${esc(p.id)}">
        ${roles.map((r) => `<option value="${esc(r.id)}" ${r.id === p.role ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
      </select>
      <button class="icon-btn" data-act="identify" title="Faire clignoter ce téléphone">repérer</button>
      <button class="icon-btn" data-act="kick" title="Déconnecter">×</button>
    </div>`).join('');
}

$('#phones').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-role]');
  if (sel) conn.regie({ type: 'assign', id: sel.dataset.role, role: sel.value });
});

$('#phones').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const row = b.closest('[data-id]');
  if (!row) return;
  conn.regie({ type: b.dataset.act, id: row.dataset.id });
});
