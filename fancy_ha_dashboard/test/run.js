'use strict';
// Rauchtest: Mock-HA + Server starten und die API prüfen.
const { spawn } = require('child_process');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const root = path.join(__dirname, '..');
  const mock = spawn('node', ['test/mock-ha.js'], { cwd: root, env: { ...process.env, MOCK_PORT: '8133' }, stdio: 'ignore' });
  const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, HA_URL: 'http://localhost:8133', HA_TOKEN: 'test', PORT: '3133' }, stdio: 'ignore' });
  let fail = 0;
  const check = (name, cond) => { console.log(cond ? 'ok  ' : 'FAIL', name); if (!cond) fail++; };
  try {
    await sleep(2500);
    const st = await (await fetch('http://localhost:3133/api/state')).json();
    check('HA verbunden', st.ha.connected);
    check('PV-Leistung vorhanden', typeof st.site.pv.v === 'number');
    check('3 Autos', st.cars.length === 3);
    check('3 Parteien', st.parties.length === 3);
    check('2 Boiler', st.boilers.length === 2);
    check('16 Dachfühler', st.roof.sensors.length === 16);
    const cy = await (await fetch('http://localhost:3133/api/cycles')).json();
    check('Zyklen: 3 Zeilen mit Intervallen', cy.rows.length === 3 && cy.rows.every((r) => r.count > 0));
    const se = await (await fetch(`http://localhost:3133/api/series?id=${st.site.pv.id}&hours=24`)).json();
    check('Zeitreihe PV', (se[st.site.pv.id] || []).length > 50);
    const hr = await (await fetch('http://localhost:3133/api/heating-runs')).json();
    check('Letzte Starts der Heizung', hr.runs.length > 0 && hr.runs[0].start > 0 && hr.runs[0].max > 0);
    const hp = st.site.home.id;
    const sp = await (await fetch(`http://localhost:3133/api/series?id=${hp}&hours=24`)).json();
    check('Modbus-Peak wird gefiltert', sp[hp].some((p) => p.v === 2100) && sp[hp].every((p) => p.v === null || p.v < 100000));
    const bad = await fetch('http://localhost:3133/api/series?id=sensor.nicht_erlaubt');
    check('unbekannte Entität wird abgelehnt', bad.status === 400);
  } finally { mock.kill(); srv.kill(); }
  process.exit(fail ? 1 : 0);
})();
