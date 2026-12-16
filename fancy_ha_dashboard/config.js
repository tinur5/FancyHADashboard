'use strict';
/**
 * Zuordnung der Home-Assistant-Entitäten.
 * Alles, was das Dashboard anzeigt, steht hier. Fehlende oder nicht verfügbare
 * Entitäten werden im Dashboard einfach als "–" angezeigt.
 */

const car = (id, name, owner, p) => ({
  id, name, owner,
  e: {
    connected: `binary_sensor.${p}_connected`,
    charging: `binary_sensor.${p}_charging`,
    power: `sensor.${p}_charge_power`,
    soc: `sensor.${p}_vehicle_soc`,
    limit: `sensor.${p}_effective_limit_soc`,
    mode: `select.${p}_mode`,
    vehicle: `select.${p}_vehicle_name`,
    energy: `sensor.${p}_session_energy`,
    solar: `sensor.${p}_session_solar_percentage`,
    remaining: `sensor.${p}_charge_remaining_duration`,
    range: `sensor.${p}_vehicle_range`,
  },
});

const party = (id, name, color) => ({
  id, name, color,
  e: {
    power: `sensor.${id}_leistung_gesamt`,
    l1: `sensor.${id}_leistung_l1`,
    l2: `sensor.${id}_leistung_l2`,
    l3: `sensor.${id}_leistung_l3`,
    heat: `sensor.${id}_warme_leistung`,
    cold: `sensor.${id}_kalte_leistung`,
    waterCold: `sensor.wasser_${id}_kalt_heute`,
    waterWarm: `sensor.wasser_${id}_warm_heute`,
  },
});

const boiler = (n) => ({
  id: `b${n}`,
  name: `Boiler ${n}`,
  e: {
    temp: `sensor.oekoboiler_${n}_warmwasser`,
    target: `climate.oekoboiler_${n}_aktive_solltemperatur`,
    compressor: `binary_sensor.oekoboiler_${n}_verdichter_aktiv`,
    heater: `binary_sensor.oekoboiler_${n}_heizstab_aktiv`,
    legionella: `binary_sensor.legionellenschutz_boiler_${n}_aktiv`,
    legionellaStart: `input_datetime.legionellenschutz_boiler_${n}_letzter_start`,
    legionellaHours: `input_number.legionellenschutz_boiler_${n}_dauer`,
    legionellaMax: `input_number.legionellenschutz_boiler_${n}_max_temperatur`,
    power: `sensor.oekoboiler_${n}_leistung_geschatzt`,
    evccCharging: `binary_sensor.evcc_boiler_${n}_charging`,
    solar: `sensor.evcc_boiler_${n}_session_solar_percentage`,
  },
});

const roofIds = [
  's01_m132', 's02_m140', 's03_m124', 's04_m116', 's05_m75', 's06_m78', 's07_m60', 's08_m37',
  's09_m56', 's10_m33', 's11_m29', 's12_m88', 's13_m84', 's14_m80', 's15_m25', 's16_m64',
].map((x) => `sensor.loxone_${x}_${x.split('_')[0]}_${x.split('_')[1]}`);

const H = 'sensor.heizungsraum_hoval_twin_22';

module.exports = {
  title: 'Haus Dashboard',
  locale: 'de-CH',

  site: {
    pv: 'sensor.evcc_pv_power',
    grid: 'sensor.evcc_grid_power', // positiv = Bezug, negativ = Einspeisung
    home: 'sensor.evcc_home_power',
    battery: 'sensor.evcc_battery_power', // positiv = Entladen, negativ = Laden (evcc)
    batterySoc: 'sensor.evcc_battery_soc',
    batteryCapacity: 'sensor.evcc_battery_capacity',
    invMasterAir: 'sensor.master_wechselrichter_inverter_temperature_air',
    invMasterRad: 'sensor.master_wechselrichter_inverter_temperature_radiator',
    invSlaveAir: 'sensor.wechselrichter_slave_inverter_temperature_air',
    invSlaveRad: 'sensor.wechselrichter_slave_inverter_temperature_radiator',
    batteryTempMaster: 'sensor.master_wechselrichter_battery_temperature',
    batteryTempSlave: 'sensor.wechselrichter_slave_battery_temperature',
  },

  roof: roofIds,

  cars: [
    car('graf', 'Wallbox Graf', 'Graf', 'evcc_wallbox_graf'),
    car('wetli', 'Wallbox Wetli', 'Wetli', 'evcc_wallbox_wetli'),
    car('burzle', 'Wallbox Bürzle', 'Bürzle', 'evcc_burzle_wallbox'),
  ],

  parties: [
    party('graf', 'Graf', '#e0794f'),
    party('wetli', 'Wetli', '#3f9d8c'),
    party('burzle', 'Bürzle', '#d1a02a'),
  ],
  general: { power: 'sensor.allgemein_leistung_gesamt' },
  total: { power: 'sensor.gesamt_leistung' },

  // Heizen oder Kühlen: wird aus diesem Climate-Entity gelesen (heat / cool)
  heating: {
    climate: 'climate.heizungsraum_hoval_twin_22_heizkreis_1',
    status: `${H}_status`,
    statusCircuit: `${H}_status_heizkreis_1`,
    outdoor: `${H}_aussentemperaturfuhler`,
    bufferTop: `${H}_pufferspeichertemperatur_puffermodul_143`,
    bufferBottom: `${H}_puffertemperatur_pf2`,
    bufferTarget: `${H}_puffer_soll`,
    flow: `${H}_vorlauf_ist_temperatur_heizkreis_1`,
    flowTarget: `${H}_vorlauf_soll_temperatur_heizkreis_1`,
    generatorReturn: `${H}_warmeerzeuger_rucklauftemperatur`,
    mixer: `${H}_mischer_heizkreis_1`,
    modulation: `${H}_modulation`,
    strategy: `${H}_regelstrategie_heizkreis_1`,
    generator: `${H}_warmeerzeuger_ist_temperatur`,
    generatorTarget: `${H}_warmeerzeuger_soll_temperatur`,
    smartGrid: 'select.heat_pump_smart_grid_steuerung',
    switchCycles: `${H}_schaltzyklen_warmeerzeuger`,
    runHours: `${H}_betriebsstunden_warmeerzeuger`,
    error: `${H}_fehlercode_vom_automaten`,
    evccCharging: 'binary_sensor.evcc_hoval_thermalia_twin_22_charging',
  },

  boilers: [boiler(1), boiler(2)],

  /**
   * Einschaltzyklen der letzten 24 h. type "binary": Zustand "on" zählt als Lauf.
   * type "threshold": numerischer Wert > threshold zählt als Lauf.
   * Bei mehreren Entitäten gilt "ODER".
   */
  cycles: [
    {
      id: 'b1', label: 'Boiler 1', color: 'var(--b1)', type: 'binary',
      entities: ['binary_sensor.oekoboiler_1_verdichter_aktiv', 'binary_sensor.oekoboiler_1_heizstab_aktiv'],
    },
    {
      id: 'b2', label: 'Boiler 2', color: 'var(--b2)', type: 'binary',
      entities: ['binary_sensor.oekoboiler_2_verdichter_aktiv', 'binary_sensor.oekoboiler_2_heizstab_aktiv'],
    },
    {
      id: 'heat', label: 'Heizung', color: 'var(--heat)', type: 'threshold', threshold: 0,
      entities: [`${H}_modulation`],
    },
  ],
};
