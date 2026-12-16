'use strict';
/**
 * Kleiner Home-Assistant-Simulator für Entwicklung und Tests.
 *   node test/mock-ha.js            (Port 8123, Token "test")
 *   HA_URL=http://localhost:8123 HA_TOKEN=test node server.js
 */
const http = require('http');
const WebSocket = require('ws');
const config = require('../config');

const ENTITY_RE = /^[a-z_]+\.[a-z0-9_]+$/;
const ids = new Set();
(function collect(o) {
  if (typeof o === 'string') { if (ENTITY_RE.test(o)) ids.add(o); } else if (Array.isArray(o)) o.forEach(collect);
  else if (o && typeof o === 'object') Object.values(o).forEach(collect);
})(config);

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const state = new Map();
const kind = (id) => {
  if (id.startsWith('binary_sensor.')) return 'bin';
  if (id.startsWith('select.')) return id.includes('vehicle_name') ? 'veh' : 'mode';
  if (id.startsWith('climate.')) return 'climate';
  if (id.startsWith('input_datetime')) return 'dt';
  if (/soc$|limit$|solar_percentage/.test(id)) return 'pct';
  if (/leistung|power|modulation/.test(id)) return 'pow';
  if (/wasser/.test(id)) return 'water';
  if (/loxone/.test(id)) return 'roof';
  if (/temp|warmwasser|puffer|vorlauf|ruck|aussen|mischer/.test(id)) return 'temp';
  if (/remaining/.test(id)) return 'secs';
  return 'num';
};
function init(id) {
  switch (kind(id)) {
    case 'bin': return { state: rnd() > 0.7 ? 'on' : 'off', attributes: {} };
    case 'mode': return { state: ['pv', 'minpv', 'now', 'smart'][Math.floor(rnd() * 4)], attributes: {} };
    case 'veh': return { state: id.includes('burzle') ? 'null' : (id.includes('graf') ? 'VW ID.4 GTX' : 'Tesla Model 3'), attributes: {} };
    case 'climate': return { state: 'heat', attributes: { temperature: 55, current_temperature: 51 } };
    case 'dt': return { state: '2026-12-03 16:18:38', attributes: {} };
    case 'pct': return { state: String(Math.round(rnd() * 100)), attributes: {} };
    case 'pow': return { state: String(Math.round(rnd() * 3000 - (id.includes('battery') ? 1500 : 0))), attributes: {} };
    case 'water': return { state: (rnd() * 0.3).toFixed(3), attributes: {} };
    case 'roof': return { state: (rnd() * 25 + 2).toFixed(1), attributes: {} };
    case 'temp': return { state: (rnd() * 35 + 20).toFixed(1), attributes: {} };
    case 'secs': return { state: String(Math.round(rnd() * 20000)), attributes: {} };
    default: return { state: (rnd() * 100).toFixed(1), attributes: {} };
  }
}
for (const id of ids) state.set(id, init(id));
state.set('input_number.legionellenschutz_boiler_1_dauer', { state: '2.55', attributes: {} });
state.set('sensor.evcc_pv_power', { state: '4200', attributes: {} });
state.set('sensor.evcc_grid_power', { state: '-1200', attributes: {} });
state.set('sensor.evcc_battery_power', { state: '-800', attributes: {} });
state.set('sensor.evcc_battery_soc', { state: '64', attributes: {} });
state.set('binary_sensor.evcc_wallbox_graf_connected', { state: 'on', attributes: {} });
state.set('binary_sensor.evcc_wallbox_graf_charging', { state: 'on', attributes: {} });
state.set('sensor.evcc_wallbox_graf_charge_power', { state: '3600', attributes: {} });
state.set('sensor.evcc_burzle_wallbox_charge_power', { state: 'unavailable', attributes: {} });
state.set('binary_sensor.evcc_burzle_wallbox_connected', { state: 'unavailable', attributes: {} });

const entity = (id) => ({ entity_id: id, ...state.get(id), last_changed: new Date().toISOString(), last_updated: new Date().toISOString() });

const server = http.createServer((req, res) => {
  const auth = req.headers.authorization;
  if (auth !== 'Bearer test') { res.writeHead(401); return res.end('unauthorized'); }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/states') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify([...state.keys()].map(entity)));
  }
  if (url.pathname.startsWith('/api/history/period/')) {
    const start = Date.parse(decodeURIComponent(url.pathname.split('/').pop()));
    const end = Date.parse(url.searchParams.get('end_time')) || Date.now();
    const list = (url.searchParams.get('filter_entity_id') || '').split(',').filter(Boolean);
    const out = list.map((id, k) => {
      const rows = [];
      if (id === 'sensor.evcc_home_power') {
        return [[0, '2100'], [0.5, '17110213'], [0.55, '2100']].map(([f, s]) => ({ entity_id: id, state: s, last_changed: new Date(start + f * (end - start)).toISOString() }));
      }
      const bin = kind(id) === 'bin';
      const mod = id.includes('modulation');
      for (let t = start, i = 0; t < end; i++) {
        const dur = bin || mod ? (i % 2 ? 25 : 70 + 40 * ((i + k) % 3)) * 60e3 : 15 * 60e3;
        let s;
        if (bin || mod) s = i % 2 ? (bin ? 'on' : String(40 + (i % 5) * 10)) : (bin ? 'off' : '0');
        else s = String(Math.round(Math.max(0, Math.sin(((t - start) / 86400e3) * Math.PI * 2 - 1.2) * 4000 + 500 + 300 * rnd())));
        rows.push({ entity_id: i === 0 ? id : undefined, state: s, last_changed: new Date(t).toISOString() });
        t += dur;
      }
      return rows;
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(out));
  }
  res.writeHead(404); res.end();
});

const wss = new WebSocket.Server({ server, path: '/api/websocket' });
const sockets = new Set();
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'auth_required', ha_version: 'mock' }));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'auth') {
      if (m.access_token === 'test') { ws.send(JSON.stringify({ type: 'auth_ok' })); sockets.add(ws); } else ws.send(JSON.stringify({ type: 'auth_invalid' }));
    } else if (m.type === 'get_states') {
      ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: [...state.keys()].map(entity) }));
    } else if (m.type === 'subscribe_events') {
      ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: null }));
    }
  });
  ws.on('close', () => sockets.delete(ws));
});

setInterval(() => {
  for (const id of ['sensor.evcc_pv_power', 'sensor.evcc_grid_power', 'sensor.graf_leistung_gesamt']) {
    const v = Math.round(parseFloat(state.get(id).state) + (rnd() - 0.5) * 200);
    state.get(id).state = String(v);
    const ev = JSON.stringify({ id: 2, type: 'event', event: { event_type: 'state_changed', data: { entity_id: id, new_state: entity(id) } } });
    sockets.forEach((s) => s.send(ev));
  }
}, 1500);

if (require.main === module) {
  server.listen(Number(process.env.MOCK_PORT) || 8123, () => console.log('[mock-ha] läuft, Token: test'));
}
module.exports = { server, state };
