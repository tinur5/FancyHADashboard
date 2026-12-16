'use strict';
/* Haus Dashboard – Frontend (ohne Abhängigkeiten) */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOC = 'de-CH';

let S = null;              // letzter Snapshot
let cycles = null;         // Zyklen der letzten 24 h
let runs = null;           // letzte Starts der Heizung
let energySeries = null;   // Verlauf PV / Netz / Haus
let energyHours = 24;
const energyOn = { pv: true, grid: true, home: true };
let selSeg = null;
let view = (location.hash || '#home').slice(1);

/* ---------------- Formatierung ---------------- */
const nf = (v, d = 0) => Number(v).toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d });
const nv = (o) => (o && o.v != null ? o.v : null);
const W = (w) => (w == null ? '–' : Math.abs(w) >= 1000 ? `${nf(w / 1000, 2)} kW` : `${nf(w)} W`);
const T = (t) => (t == null ? '–' : `${nf(t, 1)} °C`);
const P = (p) => (p == null ? '–' : `${nf(p)} %`);
const L = (m3) => (m3 == null ? '–' : `${nf(m3 * 1000)} L`);
const dur = (sec) => {
  if (sec == null) return '–';
  const m = Math.round(sec / 60); const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};
const durMs = (ms) => dur(ms / 1000);
const hm = (ms) => new Date(ms).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' });
const dm = (ms) => new Date(ms).toLocaleDateString(LOC, { day: '2-digit', month: '2-digit' });
const UNIT = { W: W, '°C': T, '%': P, L: L };
const pretty = (s) => (s ? esc(String(s).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) : '–');
const STATUS = {
  switched_off: 'Aus', normal_heating: 'Heizbetrieb', normal_operation: 'Normalbetrieb', standby: 'Bereit',
  reduced_heating: 'Absenkbetrieb', heating_mode: 'Heizbetrieb', condenser_pump_lead_time: 'Pumpenvorlauf',
  stage_2_delay: 'Wartet auf Stufe 2', lock: 'Gesperrt', preferred_operation: 'Vorzugsbetrieb', weather_compensated: 'Witterungsgeführt', no_error: 'Kein Fehler',
};
const stat = (s) => (s ? esc(STATUS[s] || String(s).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) : '–');
const MODE = { pv: 'Solar', minpv: 'Min+Solar', now: 'Schnell', off: 'Aus', smart: 'Smart' };

const tap = (o, label, unit) => (o && o.id ? `class="tap" data-id="${esc(o.id)}" data-label="${esc(label)}" data-u="${esc(unit)}"` : '');
const tapAttr = (o, label, unit) => (o && o.id ? ` data-id="${esc(o.id)}" data-label="${esc(label)}" data-u="${esc(unit)}"` : '');

/* Temperaturfarbe: kalt = blau, warm = rot */
function tempColor(t, lo = -5, hi = 60, l = 62) {
  if (t == null) return null;
  const k = Math.max(0, Math.min(1, (t - lo) / (hi - lo)));
  return `hsl(${Math.round(215 - 215 * k)} 80% ${l}%)`;
}

/* ---------------- Bausteine ---------------- */
function ring(pct, color, big, small) {
  const r = 34; const c = 2 * Math.PI * r;
  const p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  return `<div class="ring" style="--c:${color}"><svg viewBox="0 0 84 84"><circle class="bgc" cx="42" cy="42" r="${r}" fill="none" stroke-width="9"/>
    <circle class="fg" cx="42" cy="42" r="${r}" fill="none" stroke-width="9" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}"/></svg>
    <b><span>${big}</span><small>${small || ''}</small></b></div>`;
}

function flowSVG(s) {
  const f = s.site.flows;
  const A = 20;
  const line = (d, active, rev, color) => `<path class="line" d="${d}"/><path class="line ${active ? 'on' : ''} ${rev ? 'rv' : ''}" style="--c:${color}" d="${d}"/>`;
  const node = (x, y, ic, val, lab, color, o, unit, r = 27) => `<g class="node${o ? ' tap' : ''}" style="--c:${color}" ${o ? tapAttr(o, lab, unit) : ''}>
      <circle cx="${x}" cy="${y}" r="${r}"/><text class="i" x="${x}" y="${y + 1}">${ic}</text>
      <text class="v" x="${x}" y="${y + r + 15}">${val}</text><text class="l" x="${x}" y="${y + r + 28}">${lab}</text></g>`;
  const soc = nv(s.site.batterySoc);
  const bIcon = soc == null ? '🔋' : soc < 15 ? '🪫' : '🔋';
  return `<svg viewBox="0 0 320 182" role="img" aria-label="Energiefluss">
    ${line('M160 62 L160 84', f.pv > A, false, 'var(--pv)')}
    ${line('M73 118 L124 118', Math.abs(f.grid) > A, f.grid < 0, 'var(--grid)')}
    ${line('M247 118 L196 118', Math.abs(f.battery) > A, f.battery < 0, 'var(--batt)')}
    <g class="node tap" style="--c:var(--pv)"${tapAttr(s.site.pv, 'Solarleistung', 'W')}><circle cx="160" cy="36" r="26"/><text class="i" x="160" y="37">☀️</text>
      <text class="v" x="196" y="33" style="text-anchor:start">${W(f.pv)}</text><text class="l" x="196" y="47" style="text-anchor:start">Solar</text></g>
    ${node(46, 118, '🔌', (f.grid < -A ? '↑ ' : '') + W(Math.abs(f.grid)), f.grid < -A ? 'Einspeisung' : 'Netzbezug', 'var(--grid)', s.site.grid, 'W')}
    ${node(274, 118, bIcon, P(soc), f.battery < -A ? 'Lädt' : f.battery > A ? 'Entlädt' : 'Batterie', 'var(--batt)', s.site.batterySoc, '%')}
    <g class="node house" style="--c:var(--home)"><circle cx="160" cy="118" r="36"/><text class="i" x="160" y="106" style="font-size:24px">🏠</text>
      <text class="v" x="160" y="136" style="font-size:12px">${W(s.site.consumption)}</text></g>
    <text class="l" x="160" y="173" style="font-size:10.5px;text-anchor:middle;fill:var(--muted);font-weight:700">Verbrauch</text>
  </svg>`;
}

/* ---------------- Charts ---------------- */
const charts = {};
function chartSVG(id, series, opt = {}) {
  const w = 320; const h = opt.h || 150; const pl = 34; const pr = 8; const pt = 8; const pb = 20;
  const all = series.flatMap((s) => s.points.filter((p) => p.v != null));
  if (all.length < 2) return '<div class="empty">Keine Verlaufsdaten</div>';
  const t0 = Math.min(...all.map((p) => p.t)); const t1 = Math.max(...all.map((p) => p.t));
  let lo = Math.min(...all.map((p) => p.v)); let hi = Math.max(...all.map((p) => p.v));
  if (opt.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const padv = (hi - lo) * 0.08; hi += padv; if (!opt.zero || lo < 0) lo -= padv;
  const X = (t) => pl + ((t - t0) / (t1 - t0 || 1)) * (w - pl - pr);
  const Y = (v) => pt + (1 - (v - lo) / (hi - lo)) * (h - pt - pb);
  const fm = opt.fmt || ((v) => nf(v, 1));
  let g = '';
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3; const y = Y(v);
    g += `<line class="g" x1="${pl}" x2="${w - pr}" y1="${y}" y2="${y}"/><text x="${pl - 4}" y="${y + 3}" text-anchor="end">${esc(opt.axis ? opt.axis(v) : nf(v, Math.abs(hi - lo) < 10 ? 1 : 0))}</text>`;
  }
  const span = t1 - t0;
  const tickEvery = span > 48 * 3600e3 ? 24 * 3600e3 : span > 12 * 3600e3 ? 6 * 3600e3 : 2 * 3600e3;
  for (let t = Math.ceil(t0 / tickEvery) * tickEvery; t <= t1; t += tickEvery) {
    g += `<text x="${X(t)}" y="${h - 5}" text-anchor="middle">${span > 48 * 3600e3 ? dm(t) : hm(t)}</text>`;
  }
  if (opt.zero && lo < 0 && hi > 0) g += `<line x1="${pl}" x2="${w - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/>`;
  let body = '';
  series.forEach((s) => {
    let d = ''; let pen = false; let first = null; let last = null;
    s.points.forEach((p) => {
      if (p.v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`; pen = true;
      if (!first) first = p; last = p;
    });
    if (series.length === 1 && first) {
      body += `<path d="${d} L${X(last.t).toFixed(1)} ${Y(Math.max(lo, 0)).toFixed(1)} L${X(first.t).toFixed(1)} ${Y(Math.max(lo, 0)).toFixed(1)}Z" fill="${s.color}" opacity=".16"/>`;
    }
    body += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  });
  charts[id] = { series, t0, t1, X, w, pl, pr, fmt: fm };
  return `<div class="chartbox" data-chart="${id}"><svg viewBox="0 0 ${w} ${h}">${g}${body}<line class="cur" y1="${pt}" y2="${h - pb}" stroke="var(--ink)" stroke-width="1" opacity="0"/></svg><div class="tip"></div></div>`;
}

function chartPointer(e) {
  const box = e.target.closest && e.target.closest('.chartbox[data-chart]');
  if (!box) return;
  const c = charts[box.dataset.chart]; if (!c) return;
  const svg = box.querySelector('svg'); const r = svg.getBoundingClientRect();
  const vx = ((e.clientX - r.left) / r.width) * c.w;
  const t = c.t0 + ((vx - c.pl) / (c.w - c.pl - c.pr)) * (c.t1 - c.t0);
  const base = c.series[0].points;
  let bi = 0; let bd = Infinity;
  base.forEach((p, i) => { const d = Math.abs(p.t - t); if (d < bd) { bd = d; bi = i; } });
  const tt = base[bi].t;
  const cur = svg.querySelector('.cur'); const x = c.X(tt);
  cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.setAttribute('opacity', '.5');
  const tip = box.querySelector('.tip');
  const vals = c.series.map((s) => {
    const p = s.points.reduce((a, b) => (Math.abs(b.t - tt) < Math.abs(a.t - tt) ? b : a));
    return p.v == null ? null : `<span style="color:${s.color};filter:brightness(1.6)">●</span> ${s.name ? esc(s.name) + ' ' : ''}${c.fmt(p.v)}`;
  }).filter(Boolean);
  tip.innerHTML = `${hm(tt)} · ${vals.join(' · ')}`;
  tip.style.display = 'block';
  const pct = (x / c.w) * 100;
  tip.style.left = `${Math.max(18, Math.min(82, pct))}%`;
}
document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || e.buttons === 0) chartPointer(e); });
document.addEventListener('pointerdown', chartPointer);

/* ---------------- Detail-Sheet ---------------- */
const sheet = { id: null, hours: 24 };
async function openSheet(id, label, unit) {
  sheet.id = id; sheet.label = label; sheet.unit = unit;
  $('#sheet').hidden = false; document.body.style.overflow = 'hidden';
  $('#sh-title').textContent = label;
  await loadSheet();
}
async function loadSheet() {
  const fmt = UNIT[sheet.unit] || ((v) => nf(v, 1));
  $('#sh-chart').innerHTML = '<div class="empty">Lade …</div>'; $('#sh-stats').innerHTML = '';
  document.querySelectorAll('#sh-range button').forEach((b) => b.classList.toggle('on', Number(b.dataset.h) === sheet.hours));
  try {
    const r = await fetch(`api/series?id=${encodeURIComponent(sheet.id)}&hours=${sheet.hours}`);
    const d = await r.json();
    const pts = d[sheet.id] || [];
    const vals = pts.map((p) => p.v).filter((v) => v != null);
    const unitScale = sheet.unit === 'L' ? 1000 : 1; // Wasser kommt in m³
    const conv = (v) => v * unitScale;
    const series = [{ color: 'var(--car)', points: pts.map((p) => ({ t: p.t, v: p.v == null ? null : conv(p.v) })) }];
    const showFmt = sheet.unit === 'L' ? (v) => `${nf(v)} L` : fmt;
    $('#sh-chart').innerHTML = chartSVG('sheet', series, { h: 190, fmt: showFmt, zero: sheet.unit === 'W' });
    const cur = vals.length ? vals[vals.length - 1] : null;
    $('#sh-val').textContent = cur == null ? '–' : showFmt(conv(cur));
    if (vals.length) {
      const mn = Math.min(...vals); const mx = Math.max(...vals); const av = vals.reduce((a, b) => a + b, 0) / vals.length;
      $('#sh-stats').innerHTML = [['Min', mn], ['Ø', av], ['Max', mx]].map(([k, v]) => `<div class="mini"><small>${k}</small><b>${showFmt(conv(v))}</b></div>`).join('');
    }
  } catch { $('#sh-chart').innerHTML = '<div class="empty">Verlauf nicht verfügbar</div>'; }
}
function closeSheet() { $('#sheet').hidden = true; document.body.style.overflow = ''; sheet.id = null; }

/* ---------------- Views ---------------- */
function carStatus(c) {
  if (!c.available) return ['Nicht verfügbar', 'mute'];
  if (c.charging) return ['Lädt', 'on'];
  if (c.connected) return ['Verbunden', ''];
  return ['Frei', 'mute'];
}
function carCard(c, compact) {
  const [st, cls] = carStatus(c);
  const soc = nv(c.soc);
  const hasSoc = soc != null && soc > 0;
  const name = c.vehicle || c.name;
  if (compact) {
    return `<div class="row"><div class="grow"><div class="t">${esc(name)}</div><div class="s">${esc(c.owner)} · ${c.mode ? esc(MODE[c.mode] || c.mode) : '–'}</div></div>
      ${c.charging ? `<span class="val" ${tapAttr(c.power, 'Ladeleistung ' + c.owner, 'W')}>${W(nv(c.power))}</span>` : ''}
      ${hasSoc ? `<span class="chip">${P(soc)}</span>` : ''}<span class="chip ${cls}">${st}</span></div>`;
  }
  return `<div class="car ${c.available ? '' : 'off'}">
    ${ring(hasSoc ? soc : null, 'var(--car)', hasSoc ? P(soc) : '–', hasSoc ? (c.limit ? `Ziel ${nf(c.limit)} %` : '') : 'SOC unbekannt')}
    <div><h3>${esc(name)}</h3>
      <div class="meta"><span class="chip ${cls}">${st}</span><span class="chip">${esc(c.owner)}</span>${c.mode ? `<span class="chip">${esc(MODE[c.mode] || c.mode)}</span>` : ''}</div>
      <div class="grid2">
        <span ${tap(c.power, 'Ladeleistung ' + c.owner, 'W')}>Leistung <b>${W(nv(c.power))}</b></span>
        <span>Geladen <b>${c.energy != null ? `${nf(c.energy, 1)} kWh` : '–'}</b></span>
        <span>Solar-Anteil <b>${c.solar != null ? P(c.solar) : '–'}</b></span>
        <span>Restzeit <b>${c.charging && c.remaining ? dur(c.remaining) : '–'}</b></span>
        ${c.range ? `<span>Reichweite <b>${nf(c.range)} km</b></span>` : ''}
      </div></div></div>`;
}

function partyHeat(p, s) {
  const cool = s.heating.mode === 'cool';
  const o = cool ? p.cold : p.heat;
  const v = nv(o);
  return { label: cool ? 'Kühlen' : 'Heizen', o, v: v == null ? null : Math.max(0, v) };
}

function viewHome(s) {
  const f = s.site.flows;
  const b = [];
  b.push(['flow', 'card flow wide', `<h2>Energiefluss<span class="sp"></span><span class="tag">${s.ha.connected ? 'live' : 'getrennt'}</span></h2>${flowSVG(s)}`]);
  b.push(['kpi', 'card wide', `<div class="kpis">
    <div class="kpi tap" style="--c:var(--pv)"${tapAttr(s.site.pv, 'Solarleistung', 'W')}><small>Solar</small><b>${W(f.pv)}</b></div>
    <div class="kpi tap" style="--c:var(--grid)"${tapAttr(s.site.grid, 'Netz (Bezug +, Einspeisung −)', 'W')}><small>${f.grid < 0 ? 'Einspeisung' : 'Netzbezug'}</small><b>${W(Math.abs(f.grid))}</b></div>
    <div class="kpi" style="--c:var(--home)"><small>Verbrauch</small><b>${W(s.site.consumption)}</b></div>
    <div class="kpi tap" style="--c:var(--batt)"${tapAttr(s.site.batterySoc, 'Batterie-Ladestand', '%')}><small>Batterie</small><b>${P(nv(s.site.batterySoc))}</b><em>${f.battery < -20 ? 'lädt ' + W(-f.battery) : f.battery > 20 ? 'entlädt ' + W(f.battery) : 'ruht'}</em></div></div>`]);
  b.push(['cars', 'card', `<h2>Autos</h2>${s.cars.map((c) => carCard(c, true)).join('')}`]);
  const sum = s.parties.reduce((a, p) => a + Math.max(0, nv(p.power) || 0), 0) + Math.max(0, nv(s.general.power) || 0);
  const seg = (v, c) => `<i style="width:${sum ? (Math.max(0, v || 0) / sum) * 100 : 0}%;--c:${c}"></i>`;
  b.push(['parties', 'card', `<h2>Verbrauch jetzt<span class="sp"></span><span class="tag">${W(sum)}</span></h2>
    <div class="bar big">${s.parties.map((p) => seg(nv(p.power), p.color)).join('')}${seg(nv(s.general.power), 'var(--muted)')}</div>
    <div class="legend">${s.parties.map((p) => `<span style="--c:${p.color}">${esc(p.name)} ${W(nv(p.power))}</span>`).join('')}<span style="--c:var(--muted)">Allgemein ${W(nv(s.general.power))}</span></div>`]);
  const hot = s.heating; const run = (nv(hot.modulation) || 0) > 0;
  b.push(['tech', 'card wide', `<h2>Technik</h2>
    <div class="row"><div class="grow"><div class="t">Heizung</div><div class="s">${hot.mode === 'cool' ? 'Kühlbetrieb' : 'Heizbetrieb'} · Aussen ${T(nv(hot.outdoor))}</div></div><span class="chip ${run ? (hot.mode === 'cool' ? 'cool' : 'warm') : 'mute'}">${run ? 'Läuft ' + P(nv(hot.modulation)) : 'Pause'}</span></div>
    ${s.boilers.map((x) => `<div class="row"><div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${x.legionella ? 'Legionellenschutz' : x.evccCharging ? 'evcc lädt' : 'Bereit'}</div></div><span class="val" ${tapAttr(x.temp, x.name + ' Temperatur', '°C')}>${T(nv(x.temp))}</span><span class="chip ${x.compressor || x.heater ? 'warm' : 'mute'}">${x.heater ? 'Heizstab' : x.compressor ? 'Läuft' : 'Aus'}</span></div>`).join('')}
    <div class="row"><div class="grow"><div class="t">Dach</div><div class="s">${s.roof.n} Fühler</div></div><span class="val">${T(s.roof.max)}</span><span class="chip">Max</span></div>`]);
  return b;
}

function viewEnergy(s) {
  const b = [];
  b.push(['flow', 'card flow wide', `<h2>Energiefluss</h2>${flowSVG(s)}`]);
  const defs = [['pv', 'Solar', 'var(--pv)', s.site.pv.id], ['grid', 'Netz', 'var(--grid)', s.site.grid.id], ['home', 'Haus ohne Autos', 'var(--home)', s.site.home.id]];
  let ch = '<div class="empty">Lade Verlauf …</div>';
  if (energySeries) {
    const series = defs.filter((d) => energyOn[d[0]] && energySeries[d[3]]).map((d) => ({ name: d[1], color: d[2], points: energySeries[d[3]] }));
    ch = series.length ? chartSVG('energy', series, { h: 170, zero: true, fmt: W, axis: (v) => (Math.abs(v) >= 1000 ? nf(v / 1000, 1) + 'k' : nf(v)) }) : '<div class="empty">Wähle eine Linie</div>';
  }
  b.push(['chart', 'card wide', `<h2>Verlauf 24 h</h2><div class="chips">${defs.map((d) => `<button class="${energyOn[d[0]] ? 'on' : ''}" style="--c:${d[2]}" data-toggle="${d[0]}">${d[1]}</button>`).join('')}</div>${ch}`]);
  const roofBtn = (r, i) => {
    const col = tempColor(r.v, -5, 55);
    return `<button class="${r.v == null ? 'na' : ''}" style="${col ? `--h:${col}` : ''}" data-id="${esc(r.id)}" data-label="Dachfühler ${i + 1}" data-u="°C"><small>S${String(i + 1).padStart(2, '0')}</small>${r.v == null ? '–' : nf(r.v, 1)}</button>`;
  };
  b.push(['roof', 'card', `<h2>Dachtemperaturen<span class="sp"></span><span class="tag">Max ${T(s.roof.max)}</span></h2><div class="roof">${s.roof.sensors.map(roofBtn).join('')}</div>
    <div class="legend"><span style="--c:var(--cold)">Min ${T(s.roof.min)}</span><span style="--c:var(--muted)">Ø ${T(s.roof.avg)}</span><span style="--c:var(--heat)">Max ${T(s.roof.max)}</span></div>`]);
  b.push(['inv', 'card', `<h2>Wechselrichter & Batterie</h2>${s.site.inverters.map((i) => `<div class="row"><div class="grow"><div class="t">${esc(i.name)}</div><div class="s">Luft ${T(nv(i.air))} · Kühlkörper ${T(nv(i.rad))}</div></div><span class="val tap"${tapAttr(i.bat, i.name + ' Batterie', '°C')}>${T(nv(i.bat))}</span></div>`).join('')}
    <div class="row"><div class="grow"><div class="t">Batterie</div><div class="s">${s.site.batteryCapacity ? nf(s.site.batteryCapacity, 1) + ' kWh Kapazität' : ''}</div></div><span class="val tap"${tapAttr(s.site.batterySoc, 'Batterie-Ladestand', '%')}>${P(nv(s.site.batterySoc))}</span></div>`]);
  return b;
}

function viewCars(s) {
  const b = s.cars.map((c) => [`car-${c.id}`, 'card', `<h2>${esc(c.name)}</h2>${carCard(c, false)}`]);
  return b;
}

function viewUsage(s) {
  const b = [];
  const total = s.parties.reduce((a, p) => a + Math.max(0, nv(p.power) || 0), 0) + Math.max(0, nv(s.general.power) || 0);
  b.push(['sum', 'card wide', `<h2>Gesamtverbrauch<span class="sp"></span><span class="tag">${W(nv(s.total.power) ?? total)}</span></h2>
    <div class="bar big">${s.parties.map((p) => `<i style="width:${total ? (Math.max(0, nv(p.power) || 0) / total) * 100 : 0}%;--c:${p.color}"></i>`).join('')}<i style="width:${total ? (Math.max(0, nv(s.general.power) || 0) / total) * 100 : 0}%;--c:var(--muted)"></i></div>
    <div class="legend">${s.parties.map((p) => `<span style="--c:${p.color}">${esc(p.name)}</span>`).join('')}<span style="--c:var(--muted)">Allgemein ${W(nv(s.general.power))}</span></div>`]);
  s.parties.forEach((p) => {
    const ph = [['L1', p.l1], ['L2', p.l2], ['L3', p.l3]];
    const mx = Math.max(1, ...ph.map((x) => nv(x[1]) || 0));
    const h = partyHeat(p, s);
    const wc = nv(p.waterCold); const ww = nv(p.waterWarm);
    const wt = (wc || 0) + (ww || 0);
    b.push([`p-${p.id}`, 'card party', `<h2 style="color:${p.color}">${esc(p.name)}</h2>
      <div class="big tap"${tapAttr(p.power, 'Leistung ' + p.name, 'W')}>${W(nv(p.power))}</div>
      ${ph.map(([n, o]) => `<div class="phase"><span>${n}</span><div class="bar"><i style="width:${((nv(o) || 0) / mx) * 100}%;--c:${p.color}"></i></div><b>${W(nv(o))}</b></div>`).join('')}
      <div class="cols">
        <div class="mini tap"${tapAttr(h.o, h.label + ' ' + p.name, 'W')}><small>${h.label === 'Heizen' ? '🔥' : '❄️'} ${h.label}</small><b>${W(h.v)}</b></div>
        <div class="mini tap"${tapAttr(p.waterCold, 'Kaltwasser heute ' + p.name, 'L')}><small>💧 Kalt heute</small><b>${L(wc)}</b></div>
        <div class="mini tap"${tapAttr(p.waterWarm, 'Warmwasser heute ' + p.name, 'L')}><small>♨️ Warm heute</small><b>${L(ww)}</b></div>
      </div>
      <div class="bar" style="margin-top:12px"><i style="width:${wt ? ((wc || 0) / wt) * 100 : 0}%;--c:var(--cold)"></i><i style="width:${wt ? ((ww || 0) / wt) * 100 : 0}%;--c:var(--heat)"></i></div>`]);
  });
  const wsum = s.parties.reduce((a, p) => a + (nv(p.waterCold) || 0) + (nv(p.waterWarm) || 0), 0);
  b.push(['water', 'card', `<h2>Wasser heute</h2>${s.parties.map((p) => `<div class="row"><div class="grow"><div class="t">${esc(p.name)}</div><div class="s">kalt ${L(nv(p.waterCold))} · warm ${L(nv(p.waterWarm))}</div></div><span class="val">${L((nv(p.waterCold) || 0) + (nv(p.waterWarm) || 0))}</span></div>`).join('')}
    <div class="row"><div class="grow"><div class="t">Gesamt</div></div><span class="val">${L(wsum)}</span></div>`]);
  return b;
}

function loadsCard(s) {
  const loads = [...s.boilers.map((x) => ({ n: x.name, on: x.evccCharging, sol: x.solar })), { n: 'Wärmepumpe', on: s.heating.evccCharging, sol: null }];
  return ['loads', 'card', `<h2>Warmwasser & Heizung über evcc</h2>${loads.map((l) => `<div class="row"><div class="grow"><div class="t">${esc(l.n)}</div><div class="s">${l.sol != null ? 'Solar-Anteil ' + P(l.sol) : '&nbsp;'}</div></div><span class="chip ${l.on ? 'on' : 'mute'}">${l.on ? 'evcc aktiv' : 'inaktiv'}</span></div>`).join('')}`];
}

/* Erklärt in Klartext, warum die Wärmepumpe läuft oder nicht */
function heatingReason(h) {
  const mod = nv(h.modulation); const top = nv(h.bufferTop); const soll = nv(h.bufferTarget);
  const known = top != null && soll != null;
  const buf = known ? `Puffer oben ${T(top)}, Soll ${T(soll)}.` : '';
  const pv = h.smartGrid === 'preferred_operation' ? ' evcc fordert wegen PV-Überschuss Vorzugsbetrieb an.' : '';
  if (h.error && !['no_error', 'unknown', 'unavailable'].includes(h.error)) return ['Störung', `Die Hoval meldet: ${h.error}`];
  if (h.smartGrid === 'locked' && !(mod > 0)) return ['Läuft nicht: gesperrt', `Über Smart Grid gesperrt. ${buf}`];
  if (h.status === 'lock') return ['Läuft nicht: gesperrt', `Die Hoval hat den Wärmeerzeuger gerade gesperrt. ${buf}`];
  if (h.status === 'condenser_pump_lead_time') return ['Startet gleich', `Die Pumpe läuft vor, danach startet der Verdichter. ${buf}${pv}`];
  if (h.status === 'stage_2_delay') return ['Läuft auf Stufe 1', `Stufe 2 kommt erst nach einer Wartezeit dazu. ${buf}${pv}`];
  if (mod > 0) return [`Läuft mit ${P(mod)}`, `${known && top < soll ? 'Der Puffer ist unter Soll und wird geladen.' : 'Der Puffer wird geladen, bis die Hoval abschaltet.'} ${buf}${pv}`];
  if (mod == null) return ['Keine Daten', 'Von der Hoval kommt gerade kein Wert.'];
  if (h.statusCircuit === 'switched_off') return ['Läuft nicht', `Heizkreis 1 ist ausgeschaltet, es wird keine Wärme angefordert. ${buf}`];
  if (known && top >= soll) return ['Läuft nicht: Puffer ist warm genug', `${buf} Sie startet wieder, wenn er genug abgekühlt ist.${pv}`];
  if (known) return ['Läuft nicht: wartet', `${buf} Er ist ${nf(soll - top, 1)} K unter Soll. Vermutlich ist die Einschaltschwelle noch nicht erreicht oder eine Sperrzeit läuft (beides meldet die Hoval nicht direkt).${pv}`];
  return ['Läuft nicht', `Keine Wärmeanforderung erkennbar.${pv}`];
}

function runsHTML() {
  if (!runs || !runs.runs) return '<div class="empty">Lade Starts …</div>';
  if (!runs.runs.length) return '<div class="empty">Kein Start in den letzten 3 Tagen</div>';
  return runs.runs.map((r) => `<div class="row"><div class="grow"><div class="t">${dm(r.start)} · ${r.before ? 'vor ' : ''}${hm(r.start)} – ${r.end ? hm(r.end) : 'jetzt'}</div><div class="s">bis ${P(r.max)} Modulation</div></div><span class="val">${durMs((r.end || Date.now()) - r.start)}</span></div>`).join('');
}

function cycleRow(r, start, end) {
  const W0 = 288; const span = end - start;
  const X = (t) => ((t - start) / span) * W0;
  let grid = '';
  for (let i = 1; i < 24; i++) grid += `<line x1="${(i * W0) / 24}" x2="${(i * W0) / 24}" y1="${i % 6 ? 26 : 20}" y2="34" stroke="var(--line)" stroke-width="1"/>`;
  const segs = r.intervals.map((iv, i) => `<rect class="seg ${selSeg === `${r.id}:${i}` ? 'sel' : ''}" x="${X(iv[0]).toFixed(1)}" y="5" width="${Math.max(2, X(iv[1]) - X(iv[0])).toFixed(1)}" height="22" rx="3" data-seg="${r.id}:${i}" data-s="${iv[0]}" data-e="${iv[1]}" data-on="${iv[2] ? 1 : 0}" data-l="${esc(r.label)}"/>`).join('');
  const ticks = [0, 6, 12, 18, 24].map((h) => hm(start + (h / 24) * span));
  return `<div class="cyc" style="--c:${r.color}"><div class="h"><span>${esc(r.label)} ${r.running ? '<span class="chip on">läuft</span>' : ''}</span><small>${r.count}× · ${durMs(r.totalMs)}</small></div>
    <svg viewBox="0 0 ${W0} 34" preserveAspectRatio="none">${grid}${segs}</svg><div class="axis">${ticks.map((t) => `<span>${t}</span>`).join('')}</div></div>`;
}

function viewTech(s) {
  const b = [];
  const h = s.heating; const run = (nv(h.modulation) || 0) > 0;
  const top = nv(h.bufferTop); const bot = nv(h.bufferBottom);
  const [why, detail] = heatingReason(h);
  b.push(['heat', 'card', `<h2>Heizung<span class="sp"></span><span class="tag">${h.mode === 'cool' ? '❄️ Kühlen' : '🔥 Heizen'}</span></h2>
    <div class="info" style="margin:0 0 14px;text-align:left"><b style="display:block;margin-bottom:3px">${esc(why)}</b>${esc(detail)}</div>
    <div class="tank"><div class="vessel" style="--top:${tempColor(top, 15, 60, 52) || '#999'};--bot:${tempColor(bot, 15, 60, 52) || '#999'}"><b class="t">${T(top)}</b><b class="b">${T(bot)}</b></div>
    <div class="kv">
      <span>Betrieb</span><b><span class="chip ${run ? (h.mode === 'cool' ? 'cool' : 'warm') : 'mute'}">${run ? 'Läuft ' + P(nv(h.modulation)) : 'Pause'}</span></b>
      <span>Status</span><b>${stat(h.status)}</b>
      <span>Heizkreis</span><b>${stat(h.statusCircuit)}</b>
      <span>Regelung</span><b>${stat(h.strategy)}</b>
      <span>Aussen</span><b class="t"${tapAttr(h.outdoor, 'Aussentemperatur', '°C')}>${T(nv(h.outdoor))}</b>
      <span>Vorlauf</span><b class="t"${tapAttr(h.flow, 'Vorlauf Heizkreis', '°C')}>${T(nv(h.flow))} <small style="color:var(--muted)">/ ${T(nv(h.flowTarget))}</small></b>
      <span>Rücklauf Erzeuger</span><b class="t"${tapAttr(h.generatorReturn, 'Rücklauf Wärmeerzeuger', '°C')}>${T(nv(h.generatorReturn))}</b>
      <span>Puffer oben</span><b class="t"${tapAttr(h.bufferTop, 'Puffer oben', '°C')}>${T(top)}</b>
      <span>Puffer unten</span><b class="t"${tapAttr(h.bufferBottom, 'Puffer unten', '°C')}>${T(bot)}</b>
      <span>Puffer Soll</span><b class="t"${tapAttr(h.bufferTarget, 'Puffer Soll', '°C')}>${T(nv(h.bufferTarget))}</b>
      <span>Wärmeerzeuger</span><b class="t"${tapAttr(h.generator, 'Wärmeerzeuger', '°C')}>${T(nv(h.generator))} <small style="color:var(--muted)">/ ${T(nv(h.generatorTarget))}</small></b>
      <span>Smart Grid</span><b>${stat(h.smartGrid)}</b>
      <span>Mischer</span><b class="t"${tapAttr(h.mixer, 'Mischer Heizkreis', '%')}>${P(nv(h.mixer))}</b>
      <span>Schaltzyklen gesamt</span><b>${h.switchCycles != null ? nf(h.switchCycles) : '–'}</b>
      <span>Betriebsstunden</span><b>${h.runHours != null ? nf(h.runHours) + ' h' : '–'}</b>
    </div></div>${h.error && h.error !== 'no_error' ? `<div class="info err" style="margin-top:12px">Fehler: ${esc(h.error)}</div>` : ''}`]);
  b.push(['runs', 'card', `<h2>Letzte Starts Heizung</h2>${runsHTML()}`]);
  b.push(loadsCard(s));
  s.boilers.forEach((x) => {
    const t = nv(x.temp);
    const ls = x.legionellaStart ? new Date(x.legionellaStart.replace(' ', 'T')).getTime() : null;
    b.push([x.id, 'card', `<h2>${esc(x.name)}<span class="sp"></span>${x.evccCharging ? '<span class="tag">evcc</span>' : ''}</h2>
      <div class="boiler"><div class="tap"${tapAttr(x.temp, x.name + ' Temperatur', '°C')}>${ring(t == null ? null : (t / 70) * 100, tempColor(t, 20, 65, 58) || 'var(--muted)', t == null ? '–' : nf(t, 1), x.target ? `Soll ${nf(x.target)} °` : '°C')}</div>
      <div><div class="meta" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <span class="chip ${x.compressor ? 'warm' : 'mute'}"><span class="led ${x.compressor ? 'on' : ''}"></span>Verdichter</span>
        <span class="chip ${x.heater ? 'warm' : 'mute'}"><span class="led ${x.heater ? 'on' : ''}"></span>Heizstab</span>
        ${x.legionella ? '<span class="chip bad">Legionellenschutz aktiv</span>' : ''}</div>
      <div class="kv"><span>Leistung (geschätzt)</span><b>${W(nv(x.power))}</b>
        <span>Letzter Legionellenlauf</span><b>${ls ? `${dm(ls)} ${hm(ls)}` : '–'}</b>
        <span>… Dauer</span><b>${x.legionellaHours != null ? dur(x.legionellaHours * 3600) : '–'}</b>
        <span>… erreicht</span><b>${T(x.legionellaMax)}</b></div></div></div>`]);
  });
  let cy = '<div class="empty">Lade Zyklen …</div>';
  if (cycles && cycles.rows) {
    const sel = selSeg ? (() => { const [rid, i] = selSeg.split(':'); const r = cycles.rows.find((x) => x.id === rid); const iv = r && r.intervals[Number(i)]; return iv ? `${r.label}: ${hm(iv[0])} – ${iv[2] ? 'läuft noch' : hm(iv[1])} · ${durMs(iv[1] - iv[0])}` : null; })() : null;
    cy = cycles.rows.map((r) => cycleRow(r, cycles.start, cycles.end)).join('') + `<div class="info" id="cycinfo">${sel ? esc(sel) : 'Balken antippen für Details'}</div>`;
  }
  b.push(['cycles', 'card wide', `<h2>Einschaltzyklen · letzte 24 h</h2>${cy}`]);
  return b;
}

const VIEWS = { home: viewHome, energy: viewEnergy, cars: viewCars, usage: viewUsage, tech: viewTech };

/* ---------------- Rendering mit Block-Diff ---------------- */
const blocks = new Map();
function render() {
  const root = $('#view');
  if (!S) { if (!root.querySelector('.ph')) root.innerHTML = '<section class="card wide ph"><div class="empty">Lade …</div></section>'; return; }
  const ph = root.querySelector('.ph'); if (ph) ph.remove();
  $('#title').textContent = S.title || 'Haus Dashboard';
  $('#dot').className = `dot${S.ha.connected ? ' ok' : ''}`;
  const list = (VIEWS[view] || viewHome)(S);
  const ids = new Set(list.map((x) => `${view}:${x[0]}`));
  for (const [k, el] of blocks) if (!ids.has(k)) { el.remove(); blocks.delete(k); }
  let prev = null;
  list.forEach(([id, cls, html]) => {
    const key = `${view}:${id}`;
    let el = blocks.get(key);
    if (!el) { el = document.createElement('section'); blocks.set(key, el); }
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
    el.className = cls;
    const want = prev ? prev.nextSibling : root.firstChild;
    if (want !== el) root.insertBefore(el, want);
    prev = el;
  });
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.v === view));
}

/* ---------------- Daten ---------------- */
async function loadCycles() {
  try { cycles = await (await fetch('api/cycles')).json(); if (view === 'tech') render(); } catch { /* ignore */ }
}
async function loadRuns() {
  try { runs = await (await fetch('api/heating-runs')).json(); if (view === 'tech') render(); } catch { /* ignore */ }
}
async function loadEnergy() {
  if (!S) return;
  const ids = [S.site.pv.id, S.site.grid.id, S.site.home.id];
  try { energySeries = await (await fetch(`api/series?id=${ids.join(',')}&hours=${energyHours}`)).json(); if (view === 'energy') render(); } catch { /* ignore */ }
}
function onView() {
  if (view === 'tech') { loadCycles(); loadRuns(); }
  if (view === 'energy') loadEnergy();
  window.scrollTo(0, 0);
}
function connect() {
  const es = new EventSource('api/stream');
  es.onmessage = (m) => { S = JSON.parse(m.data); render(); };
  es.onerror = () => { $('#dot').className = 'dot'; };
}

/* ---------------- Events ---------------- */
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('[data-close]')) return closeSheet();
  const rb = t.closest('#sh-range button');
  if (rb) { sheet.hours = Number(rb.dataset.h); return loadSheet(); }
  const tg = t.closest('[data-toggle]');
  if (tg) { energyOn[tg.dataset.toggle] = !energyOn[tg.dataset.toggle]; return render(); }
  const sg = t.closest('[data-seg]');
  if (sg) { selSeg = sg.dataset.seg === selSeg ? null : sg.dataset.seg; return render(); }
  const d = t.closest('[data-id]');
  if (d && !$('#sheet').contains(d)) openSheet(d.dataset.id, d.dataset.label || d.dataset.id, d.dataset.u || '');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('hashchange', () => { view = (location.hash || '#home').slice(1); if (!VIEWS[view]) view = 'home'; selSeg = null; render(); onView(); });

function tick() { $('#clock').textContent = new Date().toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }); }
tick(); setInterval(tick, 15000);
setInterval(() => { if (view === 'tech') { loadCycles(); loadRuns(); } if (view === 'energy') loadEnergy(); }, 60000);
if (!VIEWS[view]) view = 'home';
render(); connect(); onView();
