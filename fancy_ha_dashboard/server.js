'use strict';
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');
const config = require('./config');

// Als Home-Assistant-App: Zugriff über den Supervisor-Proxy, kein Token nötig
const ADDON = Boolean(process.env.SUPERVISOR_TOKEN) && !process.env.HA_TOKEN;
const HA_URL = (ADDON ? 'http://supervisor/core' : (process.env.HA_URL || 'http://homeassistant.local:8123')).replace(/\/+$/, '');
const HA_TOKEN = ADDON ? process.env.SUPERVISOR_TOKEN : (process.env.HA_TOKEN || '');
const PORT = Number(process.env.PORT) || 3000;
const DASH_USER = process.env.DASH_USER || '';
const DASH_PASS = process.env.DASH_PASS || '';

/* ------------------------------------------------------------------ */
/* Entitäten sammeln, die das Dashboard braucht                        */
/* ------------------------------------------------------------------ */
const ENTITY_RE = /^[a-z_]+\.[a-z0-9_]+$/;
const watched = new Set();
(function collect(o) {
  if (typeof o === 'string') {
    if (ENTITY_RE.test(o)) watched.add(o);
  } else if (Array.isArray(o)) o.forEach(collect);
  else if (o && typeof o === 'object') Object.values(o).forEach(collect);
})([config.site, config.roof, config.cars, config.parties, config.general, config.total,
  config.heating, config.boilers, config.cycles.map((c) => c.entities)]);

/* ------------------------------------------------------------------ */
/* Zustandsspeicher                                                    */
/* ------------------------------------------------------------------ */
const states = new Map(); // id -> { s, a }
const ha = { connected: false, lastEvent: null, error: null };
let dirty = false;

function keepAttrs(a) {
  if (!a) return {};
  const out = {};
  for (const k of ['temperature', 'current_temperature', 'unit_of_measurement']) if (a[k] !== undefined) out[k] = a[k];
  return out;
}
function setState(st) {
  if (!st || !watched.has(st.entity_id)) return;
  states.set(st.entity_id, { s: st.state, a: keepAttrs(st.attributes) });
  dirty = true;
}

const S = (id) => states.get(id);
const str = (id) => { const x = S(id); return x ? x.s : null; };
const num = (id) => {
  const x = S(id);
  if (!x) return null;
  const n = parseFloat(x.s);
  return Number.isFinite(n) ? n : null;
};
const on = (id) => str(id) === 'on';
const ok = (id) => { const s = str(id); return s !== null && s !== 'unavailable' && s !== 'unknown'; };
const ref = (id) => ({ v: num(id), id });

/* ------------------------------------------------------------------ */
/* Snapshot für das Frontend                                           */
/* ------------------------------------------------------------------ */
function stats(values) {
  const v = values.filter((x) => x != null);
  if (!v.length) return { max: null, min: null, avg: null, n: 0 };
  return { max: Math.max(...v), min: Math.min(...v), avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length };
}

function buildSnapshot() {
  const c = config;
  const pv = Math.max(0, num(c.site.pv) ?? 0);
  const grid = num(c.site.grid) ?? 0;
  const bat = num(c.site.battery) ?? 0;
  const consumption = Math.max(0, pv + grid + bat);

  const roofVals = c.roof.map((id) => ({ id, v: num(id) }));
  const rs = stats(roofVals.map((r) => r.v));

  const h = c.heating;
  const mode = str(h.climate);
  const heatingMode = mode === 'cool' ? 'cool' : 'heat';

  return {
    ts: Date.now(),
    ha: { ...ha },
    title: c.title,
    site: {
      pv: ref(c.site.pv),
      grid: ref(c.site.grid),
      home: ref(c.site.home),
      battery: ref(c.site.battery),
      batterySoc: ref(c.site.batterySoc),
      batteryCapacity: num(c.site.batteryCapacity),
      consumption,
      flows: { pv, grid, battery: bat },
      inverters: [
        { name: 'Wechselrichter Master', air: ref(c.site.invMasterAir), rad: ref(c.site.invMasterRad), bat: ref(c.site.batteryTempMaster) },
        { name: 'Wechselrichter Slave', air: ref(c.site.invSlaveAir), rad: ref(c.site.invSlaveRad), bat: ref(c.site.batteryTempSlave) },
      ],
    },
    roof: { sensors: roofVals, ...rs },
    cars: c.cars.map((x) => {
      const e = x.e;
      const vehicle = str(e.vehicle);
      return {
        id: x.id, name: x.name, owner: x.owner,
        available: ok(e.connected) || ok(e.power),
        vehicle: vehicle && vehicle !== 'null' && ok(e.vehicle) ? vehicle : null,
        connected: on(e.connected),
        charging: on(e.charging),
        power: ref(e.power),
        soc: ref(e.soc),
        limit: num(e.limit),
        mode: ok(e.mode) ? str(e.mode) : null,
        energy: num(e.energy),
        solar: num(e.solar),
        remaining: num(e.remaining),
        range: num(e.range),
      };
    }),
    parties: c.parties.map((p) => {
      const e = p.e;
      return {
        id: p.id, name: p.name, color: p.color,
        power: ref(e.power), l1: ref(e.l1), l2: ref(e.l2), l3: ref(e.l3),
        heat: ref(e.heat), cold: ref(e.cold),
        waterCold: ref(e.waterCold), waterWarm: ref(e.waterWarm), // m³ heute
      };
    }),
    general: { power: ref(c.general.power) },
    total: { power: ref(c.total.power) },
    heating: {
      mode: heatingMode,
      climate: mode,
      status: str(h.status),
      statusCircuit: str(h.statusCircuit),
      strategy: str(h.strategy),
      smartGrid: str(h.smartGrid),
      generator: ref(h.generator),
      generatorTarget: ref(h.generatorTarget),
      error: str(h.error),
      outdoor: ref(h.outdoor),
      bufferTop: ref(h.bufferTop),
      bufferBottom: ref(h.bufferBottom),
      bufferTarget: ref(h.bufferTarget),
      flow: ref(h.flow),
      flowTarget: ref(h.flowTarget),
      generatorReturn: ref(h.generatorReturn),
      mixer: ref(h.mixer),
      modulation: ref(h.modulation),
      switchCycles: num(h.switchCycles),
      runHours: num(h.runHours),
      evccCharging: on(h.evccCharging),
    },
    boilers: c.boilers.map((b) => {
      const e = b.e;
      return {
        id: b.id, name: b.name,
        temp: ref(e.temp),
        target: S(e.target)?.a?.temperature ?? null,
        compressor: on(e.compressor),
        heater: on(e.heater),
        legionella: on(e.legionella),
        legionellaStart: ok(e.legionellaStart) ? str(e.legionellaStart) : null,
        legionellaHours: num(e.legionellaHours),
        legionellaMax: num(e.legionellaMax),
        power: ref(e.power),
        evccCharging: on(e.evccCharging),
        solar: num(e.solar),
      };
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Home-Assistant-Verbindung (WebSocket)                               */
/* ------------------------------------------------------------------ */
let wsConn = null;
let reconnectTimer = null;

function connectHA() {
  clearTimeout(reconnectTimer);
  if (!HA_TOKEN) {
    ha.error = 'HA_TOKEN fehlt';
    console.error('[ha] HA_TOKEN ist nicht gesetzt – siehe README');
    return;
  }
  const url = HA_URL.replace(/^http/, 'ws') + (ADDON ? '/websocket' : '/api/websocket');
  console.log('[ha] verbinde', url);
  const ws = new WebSocket(url);
  wsConn = ws;
  let msgId = 1;
  let refreshTimer = null;
  const send = (o) => ws.send(JSON.stringify({ id: msgId++, ...o }));

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.type === 'auth_required') {
      ws.send(JSON.stringify({ type: 'auth', access_token: HA_TOKEN }));
    } else if (m.type === 'auth_ok') {
      ha.connected = true; ha.error = null; dirty = true;
      console.log('[ha] verbunden');
      send({ type: 'get_states' });
      send({ type: 'subscribe_events', event_type: 'state_changed' });
      refreshTimer = setInterval(() => send({ type: 'get_states' }), 5 * 60 * 1000);
    } else if (m.type === 'auth_invalid') {
      ha.error = 'Token ungültig';
      console.error('[ha] Token ungültig');
    } else if (m.type === 'result' && Array.isArray(m.result)) {
      m.result.forEach(setState);
    } else if (m.type === 'event' && m.event && m.event.event_type === 'state_changed') {
      ha.lastEvent = Date.now();
      const d = m.event.data;
      if (d && d.new_state) setState(d.new_state);
    }
  });
  const lost = (why) => {
    clearInterval(refreshTimer);
    if (ha.connected) console.warn('[ha] Verbindung verloren:', why);
    ha.connected = false; dirty = true;
    reconnectTimer = setTimeout(connectHA, 5000);
  };
  ws.on('close', () => lost('close'));
  ws.on('error', (e) => { ha.error = e.message; try { ws.terminate(); } catch { /* ignore */ } });
}

async function haGet(pathname) {
  const r = await fetch(HA_URL + pathname, { headers: { Authorization: `Bearer ${HA_TOKEN}` } });
  if (!r.ok) throw new Error(`HA ${r.status} ${pathname.slice(0, 60)}`);
  return r.json();
}

/* ------------------------------------------------------------------ */
/* Verlauf: Zyklen & Zeitreihen                                        */
/* ------------------------------------------------------------------ */
async function history(ids, startMs, endMs) {
  const q = `filter_entity_id=${encodeURIComponent(ids.join(','))}&end_time=${encodeURIComponent(new Date(endMs).toISOString())}&minimal_response&no_attributes&significant_changes_only=0`;
  const data = await haGet(`/api/history/period/${encodeURIComponent(new Date(startMs).toISOString())}?${q}`);
  const out = {};
  for (const rows of data) {
    if (!rows.length) continue;
    const id = rows[0].entity_id;
    out[id] = rows.map((r) => ({ t: Date.parse(r.last_changed || r.last_updated), s: r.state }));
  }
  return out;
}

function intervals(rows, isOn, startMs, endMs) {
  const res = [];
  let open = null;
  for (const r of rows) {
    const t = Math.max(r.t, startMs);
    const o = isOn(r.s);
    if (o && open === null) open = t;
    else if (!o && open !== null) { res.push([open, t]); open = null; }
  }
  if (open !== null) res.push([open, endMs, true]);
  return res;
}
function mergeIntervals(list) {
  list.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const iv of list) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) {
      last[1] = Math.max(last[1], iv[1]);
      last[2] = last[2] || iv[2];
    } else out.push([...iv]);
  }
  return out;
}

const cache = new Map();
async function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}

async function getHeatingRuns() {
  return cached('heating-runs', 60_000, async () => {
    const end = Date.now();
    const start = end - 72 * 3600e3;
    const id = config.heating.modulation;
    const rows = (await history([id], start, end))[id] || [];
    const runs = [];
    let open = null;
    for (const r of rows) {
      const v = parseFloat(r.s);
      if (!Number.isFinite(v)) continue;
      if (v > 0 && !open) open = { start: Math.max(r.t, start), end: null, max: v, before: r.t <= start };
      else if (v > 0) open.max = Math.max(open.max, v);
      else if (open) { runs.push({ ...open, end: r.t }); open = null; }
    }
    if (open) runs.push(open);
    return { runs: runs.reverse().slice(0, 8) };
  });
}

async function getCycles() {
  return cached('cycles', 30_000, async () => {
    const end = Date.now();
    const start = end - 24 * 3600e3;
    const ids = [...new Set(config.cycles.flatMap((c) => c.entities))];
    const h = await history(ids, start, end);
    return {
      start, end,
      rows: config.cycles.map((c) => {
        const isOn = c.type === 'threshold'
          ? (s) => { const n = parseFloat(s); return Number.isFinite(n) && n > (c.threshold ?? 0); }
          : (s) => s === 'on';
        const all = c.entities.flatMap((id) => (h[id] ? intervals(h[id], isOn, start, end) : []));
        const iv = mergeIntervals(all);
        return {
          id: c.id, label: c.label, color: c.color,
          intervals: iv,
          count: iv.length,
          totalMs: iv.reduce((a, x) => a + (x[1] - x[0]), 0),
          running: iv.some((x) => x[2]),
        };
      }),
    };
  });
}

// Modbus-Lesefehler (GoodWe meldet vereinzelt 17 bzw. 210 MW) nicht zeichnen
const MAX_PLAUSIBLE_W = 100_000;
const isPower = (id) => /power|leistung/.test(id);

async function getSeries(ids, hours) {
  const key = `series:${ids.join(',')}:${hours}`;
  return cached(key, 30_000, async () => {
    const end = Date.now();
    const start = end - hours * 3600e3;
    const h = await history(ids, start, end);
    const buckets = 96;
    const step = (end - start) / buckets;
    const out = {};
    for (const id of ids) {
      const rows = (h[id] || []).map((r) => {
        let v = parseFloat(r.s);
        if (r.s === 'on') v = 1; else if (r.s === 'off') v = 0;
        if (isPower(id) && Math.abs(v) > MAX_PLAUSIBLE_W) v = NaN;
        return { t: r.t, v: Number.isFinite(v) ? v : null };
      });
      const pts = [];
      let i = 0; let last = null;
      for (let b = 0; b <= buckets; b++) {
        const t = start + b * step;
        while (i < rows.length && rows[i].t <= t) { if (rows[i].v !== null) last = rows[i].v; i++; }
        pts.push({ t, v: last });
      }
      out[id] = pts;
    }
    return out;
  });
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */
const app = express();
app.disable('x-powered-by');

if (DASH_USER && DASH_PASS) {
  const want = Buffer.from(`${DASH_USER}:${DASH_PASS}`);
  app.use((req, res, next) => {
    const h = req.headers.authorization || '';
    if (h.startsWith('Basic ')) {
      const got = Buffer.from(h.slice(6), 'base64');
      if (got.length === want.length && crypto.timingSafeEqual(got, want)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Dashboard"').status(401).send('Anmeldung erforderlich');
  });
}

app.get('/api/state', (req, res) => res.json(buildSnapshot()));

app.get('/api/cycles', async (req, res) => {
  try { res.json(await getCycles()); } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/heating-runs', async (req, res) => {
  try { res.json(await getHeatingRuns()); } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/series', async (req, res) => {
  const ids = String(req.query.id || '').split(',').filter((x) => watched.has(x)).slice(0, 8);
  const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
  if (!ids.length) return res.status(400).json({ error: 'unbekannte Entität' });
  try { res.json(await getSeries(ids, hours)); } catch (e) { res.status(502).json({ error: e.message }); }
});

const clients = new Set();
app.get('/api/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify(buildSnapshot())}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

app.use(express.static(path.join(__dirname, 'public'), { maxAge: '5m' }));

setInterval(() => {
  if (!dirty || !clients.size) { dirty = false; return; }
  dirty = false;
  const payload = `data: ${JSON.stringify(buildSnapshot())}\n\n`;
  for (const c of clients) c.write(payload);
}, 1000);
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 20_000);

const server = http.createServer(app);
server.listen(PORT, () => {
  console.log(`[dash] läuft auf http://0.0.0.0:${PORT}  (HA: ${HA_URL}, ${watched.size} Entitäten)`);
  connectHA();
});
process.on('SIGTERM', () => { try { wsConn && wsConn.close(); } catch { /* ignore */ } server.close(() => process.exit(0)); });
