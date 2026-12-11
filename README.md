# Tiny HAM

Hamburg Airport (HAM / EDDH) as a live 3D miniature in the browser. Real aircraft from public ADS-B feeds move on a model built from OpenStreetMap.

Inspired by [Tiny SFO](https://tinysfo.com/) and [Tiny VIE](https://tinyvie.at/). Not affiliated with Hamburg Airport. Not for navigation.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:5173. The dev server also serves `/api/aircraft`, a small proxy to the ADS-B feeds (they send no CORS headers).

## Refresh map data

```bash
npm run fetch-osm
```

Writes `public/airport.json` from the Overpass API. A GitHub Action (`Refresh OSM data`) does the same monthly or on demand.

## Deploy (Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- `functions/api/aircraft.js` becomes the `/api/aircraft` endpoint with a 2 s edge cache.

## Structure

| Path | Purpose |
|---|---|
| `src/main.js` | Scene, camera, lighting, picking |
| `src/airport.js` | Builds the model from `airport.json` |
| `src/aircraft.js` | Polling, smoothing, aircraft rendering |
| `src/ui.js` | Status, aircraft card, DE/EN text, adsbdb lookups |
| `server/aircraft.js` | Fetches and normalises ADS-B data (adsb.lol, fallback adsb.fi) |
| `scripts/fetch-osm.js` | OSM → `public/airport.json` |

## Data

© OpenStreetMap contributors (ODbL) · adsb.lol · adsb.fi · adsbdb
