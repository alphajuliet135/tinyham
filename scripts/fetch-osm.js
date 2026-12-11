#!/usr/bin/env node
// Downloads HAM airport geometry from OpenStreetMap (Overpass API) and writes
// a compact, pre-projected file to public/airport.json.
//
//   npm run fetch-osm
//
// Data © OpenStreetMap contributors, ODbL.

import { writeFileSync } from 'node:fs';
import { project, REF } from '../src/geo.js';

const OVERPASS = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';

// south, west, north, east
const AIRPORT_BBOX = '53.612,9.945,53.652,10.035';

const QUERY = `
[out:json][timeout:120];
(
  nwr["aeroway"="aerodrome"]["icao"="EDDH"];
  way["aeroway"~"^(runway|taxiway|taxilane|apron|stopway|helipad)$"](${AIRPORT_BBOX});
  relation["aeroway"="apron"](${AIRPORT_BBOX});
  node["aeroway"="parking_position"](${AIRPORT_BBOX});
  way["building"](${AIRPORT_BBOX});
  relation["building"](${AIRPORT_BBOX});
  way["aeroway"~"^(terminal|hangar)$"](${AIRPORT_BBOX});
);
out geom;
`;

const round = (v) => Math.round(v * 10) / 10;
const toXZ = (pts) => pts.map((p) => project(p.lat, p.lon).map(round));

// Joins open way segments of a multipolygon into closed rings.
function stitch(segments) {
  const rings = [];
  const open = segments.map((s) => s.slice());
  const same = (a, b) => a.lat === b.lat && a.lon === b.lon;
  while (open.length) {
    let ring = open.shift();
    let grown = true;
    while (!same(ring[0], ring[ring.length - 1]) && grown) {
      grown = false;
      for (let i = 0; i < open.length; i++) {
        const s = open[i];
        const end = ring[ring.length - 1];
        if (same(end, s[0])) ring = ring.concat(s.slice(1));
        else if (same(end, s[s.length - 1])) ring = ring.concat(s.slice(0, -1).reverse());
        else continue;
        open.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

// Returns [outer, ...holes] polygons as projected rings.
function polygons(el) {
  if (el.type === 'way') return el.geometry ? [[toXZ(el.geometry)]] : [];
  if (el.type !== 'relation') return [];
  const ways = (role) =>
    el.members.filter((m) => m.type === 'way' && m.role === role && m.geometry).map((m) => m.geometry);
  const outers = stitch(ways('outer'));
  const inners = stitch(ways('inner'));
  // Simple assignment: all holes go to the first outer (good enough for aprons/terminals).
  return outers.map((o, i) => [toXZ(o), ...(i === 0 ? inners.map(toXZ) : [])]);
}

// OSM splits runways into several ways (e.g. displaced thresholds).
// Join segments that share an endpoint into one centreline per runway.
function joinRunways(segments) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const open = segments.map((s) => ({ ...s, line: s.line.slice() }));
  const joined = [];
  while (open.length) {
    const rw = open.shift();
    let grown = true;
    while (grown) {
      grown = false;
      for (let i = 0; i < open.length; i++) {
        const s = open[i];
        const head = rw.line[0];
        const tail = rw.line[rw.line.length - 1];
        if (same(tail, s.line[0])) rw.line.push(...s.line.slice(1));
        else if (same(tail, s.line.at(-1))) rw.line.push(...s.line.slice(0, -1).reverse());
        else if (same(head, s.line.at(-1))) rw.line.unshift(...s.line.slice(0, -1));
        else if (same(head, s.line[0])) rw.line.unshift(...s.line.slice(1).reverse());
        else continue;
        rw.ref ||= s.ref;
        rw.width = Math.max(rw.width, s.width);
        open.splice(i, 1);
        grown = true;
        break;
      }
    }
    joined.push(rw);
  }
  return joined;
}

const BUILDING_MARGIN_M = 400;

function pointInRing([x, z], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToRing([x, z], ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz)));
  }
  return best;
}

// True if the outline's centroid lies inside the aerodrome or within `margin` m of it.
function nearAerodrome(outer, aerodrome, margin) {
  if (!aerodrome.length) return true;
  const c = outer.reduce((acc, [x, z]) => [acc[0] + x / outer.length, acc[1] + z / outer.length], [0, 0]);
  return aerodrome.some(([ring]) => pointInRing(c, ring) || distToRing(c, ring) < margin);
}

function buildingHeight(tags) {
  const h = parseFloat(tags.height);
  if (h > 0) return h;
  const levels = parseFloat(tags['building:levels']);
  if (levels > 0) return levels * 3.5;
  if (tags.aeroway === 'terminal' || tags.building === 'terminal') return 18;
  if (tags.aeroway === 'hangar' || tags.building === 'hangar') return 20;
  if (tags.building === 'parking' || tags.amenity === 'parking') return 14;
  return 8;
}

function buildingKind(tags) {
  if (tags.aeroway === 'terminal' || tags.building === 'terminal') return 'terminal';
  if (tags.aeroway === 'hangar' || tags.building === 'hangar') return 'hangar';
  if (tags.man_made === 'tower' || tags['tower:type'] === 'airport_control') return 'tower';
  return 'building';
}

async function main() {
  console.log(`Querying ${OVERPASS} …`);
  const res = await fetch(OVERPASS, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'tinyham/0.1' },
    body: 'data=' + encodeURIComponent(QUERY),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}: ${await res.text()}`);
  const { elements } = await res.json();

  const out = {
    ref: REF,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL)',
    aerodrome: [],
    aprons: [],
    runways: [],
    taxiways: [],
    buildings: [],
    stands: [],
  };
  const seenBuildings = new Set();

  for (const el of elements) {
    const t = el.tags || {};
    if (t.aeroway === 'aerodrome') {
      out.aerodrome.push(...polygons(el));
    } else if (t.aeroway === 'apron' || t.aeroway === 'helipad') {
      out.aprons.push(...polygons(el));
    } else if (t.aeroway === 'runway' && el.type === 'way') {
      if (t.area === 'yes') continue;
      out.runways.push({ ref: t.ref || '', width: parseFloat(t.width) || 45, line: toXZ(el.geometry) });
    } else if (t.aeroway === 'stopway' && el.type === 'way') {
      out.taxiways.push({ width: parseFloat(t.width) || 45, line: toXZ(el.geometry), kind: 'stopway' });
    } else if ((t.aeroway === 'taxiway' || t.aeroway === 'taxilane') && el.type === 'way') {
      if (t.area === 'yes') {
        out.aprons.push(...polygons(el));
        continue;
      }
      const w = parseFloat(t.width) || (t.aeroway === 'taxilane' ? 12 : 23);
      out.taxiways.push({ width: w, line: toXZ(el.geometry), ref: t.ref || '' });
    } else if (t.aeroway === 'parking_position' && el.type === 'node') {
      const [x, z] = project(el.lat, el.lon).map(round);
      out.stands.push({ ref: t.ref || '', x, z });
    } else if (t.building || t.aeroway === 'terminal' || t.aeroway === 'hangar') {
      const id = `${el.type}/${el.id}`;
      if (seenBuildings.has(id)) continue;
      seenBuildings.add(id);
      const minH = parseFloat(t.min_height) || 0;
      for (const rings of polygons(el)) {
        out.buildings.push({ h: round(buildingHeight(t)), min: minH, kind: buildingKind(t), rings });
      }
    }
  }

  out.runways = joinRunways(out.runways);
  const before = out.buildings.length;
  out.buildings = out.buildings.filter((b) => nearAerodrome(b.rings[0], out.aerodrome, BUILDING_MARGIN_M));
  console.log(`Kept ${out.buildings.length} of ${before} buildings within ${BUILDING_MARGIN_M} m of the aerodrome`);

  const file = new URL('../public/airport.json', import.meta.url);
  writeFileSync(file, JSON.stringify(out));
  console.log(
    `Wrote public/airport.json: ${out.runways.length} runways, ${out.taxiways.length} taxiways, ` +
      `${out.aprons.length} aprons, ${out.buildings.length} buildings, ${out.stands.length} stands`,
  );
}

export { joinRunways, nearAerodrome, BUILDING_MARGIN_M };

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
