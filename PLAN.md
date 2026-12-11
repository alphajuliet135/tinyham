# Tiny HAM – Plan

Hamburg Airport (HAM / EDDH) as a live 3D miniature in the browser, in the spirit of [Tiny VIE](https://tinyvie.at/) and [Tiny SFO](https://tinysfo.com/). Written from scratch; credits both.

## Goal

A static web page showing the airport as an architectural model with real aircraft moving on it in near real time. Free, no login, mobile-friendly.

## Airport facts

| | |
|---|---|
| Reference point | 53.6304 N, 9.9882 E |
| Runways | 05/23 (3,250 m), 15/33 (3,666 m) |
| Terminals | T1, T2, Airport Plaza, piers |
| Live radius | ~14 NM around reference point |

## Data sources

| Layer | Source | Notes |
|---|---|---|
| Geometry | OpenStreetMap via Overpass (`aeroway=*`, `building=*`) | Baked to static GeoJSON at build time |
| Live positions | adsb.fi, adsb.lol (`/v2/lat/53.6304/lon/9.9882/dist/14`) | Poll every 2 s; second feed as fallback |
| Aircraft metadata | adsbdb.com | Type, registration, operator; cached |
| Flights / gates (Phase 2) | hamburg-airport.de | No API → scraping; check ToS first |
| Terrain / aerial (Phase 3) | Geoportal Hamburg (open data) | Optional, area is flat |

## Architecture

```
Browser (Three.js, plain JS, Vite)
  ├─ static: model.glb / airport.geojson (built from OSM)
  └─ live:   ADS-B JSON  ──►  directly (Phase 1, if CORS allows)
                          └► via backend proxy/cache (Phase 2)

Backend (Phase 2, small Node service)
  ├─ ADS-B proxy + rate-limit cache
  ├─ parked-aircraft memory (last known stand)
  └─ flight/gate scraper
```

## Phases

### Phase 1 – Static model + live aircraft (MVP)
1. Repo setup: Vite, Three.js, ESLint, `npm run dev/build`.
2. OSM export script (`scripts/fetch-osm.js`): runways, taxiways, aprons, terminals, hangars → `public/airport.geojson`.
3. Geo → local metric projection centred on the reference point.
4. Scene: extruded buildings, flat painted runways/taxiways (with markings), soft lighting, orbit camera with limits.
5. ADS-B client: poll, parse, filter to radius, handle feed failover.
6. Aircraft rendering: instanced low-poly models by size class, altitude scaling, interpolation between updates, ground vs. airborne state.
7. Aircraft card on click: callsign, type, registration, altitude, speed, heading.
8. UI: legend, data attribution, about/imprint, German + English.
9. Deploy as static site (Cloudflare Pages or GitHub Pages).

### Phase 2 – Backend + flight info
1. Node service: ADS-B proxy with cache (also solves CORS / rate limits).
2. Parked aircraft: remember last stand position when transponder turns off; mark source on card.
3. Flight matching: callsign → flight number, origin/destination, time, gate (scraped, ToS-checked).
4. Departures/arrivals ticker.

### Phase 3 – Polish (optional)
- Terrain and aerial imagery from Geoportal Hamburg.
- Day/night lighting based on real sun position, weather (METAR).
- Daily stats panel (movements, busiest runway, top airlines).

## Status

**Phase 1 implemented** (v0.1): model from OSM, live aircraft, aircraft card, DE/EN.

Findings:
- adsb.lol / adsb.fi send **no CORS headers** → a proxy is required from day one (`functions/api/aircraft.js`, Cloudflare Pages Function).
- adsbdb **is** CORS-enabled and also returns **callsign routes** (origin → destination), so part of Phase 2 works without scraping.
- OSM runways are split into several ways; the build script joins them.

Open:
- Deploy to Cloudflare Pages; domain (e.g. `tinyham.de`) optional.
- ToS check of hamburg-airport.de before Phase 2 gate scraping.
- Plane models per type (narrow/wide body), airline liveries.
- Labels for nearby aircraft, URL with selected aircraft.

## Risks

| Risk | Mitigation |
|---|---|
| ADS-B feeds rate-limit or change | Two feeds + backend cache |
| Airport site changes / forbids scraping | Phase 2 optional; ADS-B-only mode works |
| Performance on phones | Instancing, LOD, capped pixel ratio |
| Confusion with official airport | Clear "not affiliated" note, no airport branding |

## Attribution

OpenStreetMap contributors (ODbL), adsb.fi, adsb.lol, adsbdb, idea by Tiny SFO / Tiny VIE.
