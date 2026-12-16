# FancyHADashboard

<img src="docs/social-preview.png" alt="Fancy HA Dashboard" width="640">

Mobiles, interaktives Node.js-Dashboard für Home Assistant (nur Lesezugriff):

- **Energie**: evcc-Energiefluss (Solar, Netz, Batterie, Haus), 24-h-Verlauf, 16 Dachtemperaturen, Wechselrichter
- **Autos**: Wallboxen Graf, Wetli, Bürzle mit Ladestand, Leistung, Modus, Solar-Anteil
- **Verbrauch**: Strom pro Partei (inkl. Phasen), Heizen/Kühlen, Wasser kalt/warm heute
- **Technik**: Heizung (Speicher, Vor-/Rücklauf, Status), Boiler 1/2 inkl. Legionellenschutz, **Einschaltzyklen der letzten 24 h**
- Jeden Wert antippen: Verlauf (6 h bis 7 Tage) mit Min/Ø/Max
- Responsive, Hell/Dunkel automatisch, als App auf den Homescreen legbar

## Installation als Home-Assistant-App (empfohlen)

1. Home Assistant > Einstellungen > Apps (Add-ons) > App-Store > Menü (⋮) > **Repositories**
2. `https://github.com/tinur5/FancyHADashboard` hinzufügen
3. **Fancy HA Dashboard** installieren und starten
4. Es erscheint ein Eintrag **Haus** in der Seitenleiste (auch in der Companion-App). Kein Token nötig, der Zugriff läuft über den Supervisor.

## Als Dashboard-Ansicht einbetten (Docker ausserhalb von HA)

```bash
cp fancy_ha_dashboard/.env.example fancy_ha_dashboard/.env   # HA_URL und HA_TOKEN eintragen
docker compose up -d                                         # Port 3000
```

Dann in HA ein Dashboard mit Ansicht im Panel-Modus und einer Webseiten-Karte auf `http://<server>:3000` anlegen
(Dashboard über HTTPS: Dashboard ebenfalls über HTTP aufrufen oder den Server hinter einen HTTPS-Proxy stellen).

## Anpassen

Alle Entitäten stehen in `fancy_ha_dashboard/config.js`. Nicht vorhandene Entitäten erscheinen als «–».
Die Zyklen-Erkennung steht unter `cycles`: Boiler = Verdichter oder Heizstab «on», Heizung = Modulation > 0.

## Entwickeln ohne Home Assistant

```bash
cd fancy_ha_dashboard && npm install
npm run mock             # Simulator auf :8123, Token "test"
HA_URL=http://localhost:8123 HA_TOKEN=test npm start
npm test
```
