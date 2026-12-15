# FancyHADashboard

Mobiles, interaktives Node.js-Dashboard für Home Assistant (nur Lesezugriff):

- **Energie**: evcc-Energiefluss (Solar, Netz, Batterie, Haus), 24-h-Verlauf, 16 Dachtemperaturen, Wechselrichter
- **Autos**: Wallboxen Graf, Wetli, Bürzle mit Ladestand, Leistung, Modus, Solar-Anteil
- **Verbrauch**: Strom pro Partei (inkl. Phasen), Heizen/Kühlen, Wasser kalt/warm heute
- **Technik**: Heizung (Speicher, Vor-/Rücklauf, Status), Boiler 1/2 inkl. Legionellenschutz, **Einschaltzyklen der letzten 24 h**
- Jeden Wert antippen: Verlauf (6 h bis 7 Tage) mit Min/Ø/Max
- Responsive, Hell/Dunkel automatisch, als App auf den Homescreen legbar

## Start

```bash
cp .env.example .env     # HA_URL und HA_TOKEN eintragen
npm install
npm start                # http://localhost:3000
```

Token: Home Assistant > Profil > Sicherheit > Langlebige Zugriffstokens.

### Docker

```bash
docker compose up -d     # Image aus ghcr.io/tinur5/fancyhadashboard (baut GitHub Actions)
```

Der Server muss Home Assistant erreichen. Er läuft am besten im Heimnetz (NAS, Raspberry Pi, HA-Host).
GitHub Pages kann Node nicht ausführen. Für Zugriff von unterwegs: VPN (z. B. WireGuard/Tailscale) oder Reverse-Proxy,
dann `DASH_USER`/`DASH_PASS` setzen.

## Anpassen

Alle Entitäten stehen in `config.js`. Nicht vorhandene Entitäten erscheinen als «–».
Die Zyklen-Erkennung steht unter `cycles`: Boiler = Verdichter oder Heizstab «on», Heizung = Modulation > 0.

## Entwickeln ohne Home Assistant

```bash
npm run mock             # Simulator auf :8123, Token "test"
HA_URL=http://localhost:8123 HA_TOKEN=test npm start
npm test
```
