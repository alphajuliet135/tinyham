// Builds the static airport model from public/airport.json.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const COLORS = {
  ground: 0xdde7df,
  aerodrome: 0xcfe2ca,
  apron: 0xd3d9d9,
  taxiway: 0xbcc4c5,
  runway: 0x5f686a,
  marking: 0xffffff,
  taxiLine: 0xe8c547,
  building: 0xfbfbf8,
  terminal: 0xf1f5fb,
  hangar: 0xeef0ea,
  tower: 0xffffff,
};

// Layer heights (m) to avoid z-fighting between flat surfaces.
const Y = { aerodrome: 0.3, apron: 0.8, taxiway: 1.3, runway: 1.8, marking: 2.3, taxiLine: 2.0 };

const flatMat = (color) => new THREE.MeshLambertMaterial({ color });

function shapeFromRings(rings) {
  const toV = ([x, z]) => new THREE.Vector2(x, -z);
  const shape = new THREE.Shape(rings[0].map(toV));
  for (const hole of rings.slice(1)) shape.holes.push(new THREE.Path(hole.map(toV)));
  return shape;
}

function flatPolygons(polys, y) {
  const geoms = polys.map((rings) => {
    const g = new THREE.ShapeGeometry(shapeFromRings(rings));
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    return g;
  });
  return geoms.length ? mergeGeometries(geoms) : null;
}

// A flat ribbon along a polyline with round joints, in the XZ plane.
function ribbon(line, width, y) {
  const parts = [];
  const hw = width / 2;
  for (let i = 0; i < line.length - 1; i++) {
    const [x1, z1] = line[i];
    const [x2, z2] = line[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.01) continue;
    const g = new THREE.PlaneGeometry(len, width);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-Math.atan2(z2 - z1, x2 - x1));
    g.translate((x1 + x2) / 2, y, (z1 + z2) / 2);
    parts.push(g);
  }
  for (const [x, z] of line) {
    const c = new THREE.CircleGeometry(hw, 12);
    c.rotateX(-Math.PI / 2);
    c.translate(x, y, z);
    parts.push(c);
  }
  return parts;
}

function runwayMarkings(line, width) {
  const parts = [];
  const [x1, z1] = line[0];
  const [x2, z2] = line[line.length - 1];
  const len = Math.hypot(x2 - x1, z2 - z1);
  const ux = (x2 - x1) / len;
  const uz = (z2 - z1) / len;
  const angle = -Math.atan2(uz, ux);
  const quad = (along, across, l, w) => {
    const g = new THREE.PlaneGeometry(l, w);
    g.rotateX(-Math.PI / 2);
    g.rotateY(angle);
    g.translate(x1 + ux * along - uz * across, Y.marking, z1 + uz * along + ux * across);
    parts.push(g);
  };
  // Centreline dashes (exaggerated width so they read at model scale).
  for (let d = 120; d < len - 120; d += 60) quad(d + 15, 0, 30, 2.5);
  // Threshold piano keys at both ends.
  const keys = 8;
  const gap = (width - 6) / keys;
  for (const end of [12, len - 42]) {
    for (let k = 0; k < keys; k++) {
      const across = -width / 2 + 3 + gap * (k + 0.5);
      if (Math.abs(across) < gap * 0.6) continue;
      quad(end + 15, across, 30, gap * 0.6);
    }
  }
  // Touchdown-zone bars.
  for (const d of [300, len - 300]) {
    quad(d, width / 4, 45, 4);
    quad(d, -width / 4, 45, 4);
  }
  return parts;
}

function buildingGeometry(b) {
  const g = new THREE.ExtrudeGeometry(shapeFromRings(b.rings), {
    depth: Math.max(1, b.h - b.min),
    bevelEnabled: false,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, b.min, 0);
  return g;
}

function addMesh(group, geom, material, { cast = false, receive = true } = {}) {
  if (!geom) return;
  const m = new THREE.Mesh(geom, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  group.add(m);
}

export async function loadAirport(url = '/airport.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`airport.json: HTTP ${res.status}`);
  const data = await res.json();
  const group = new THREE.Group();
  group.name = 'airport';

  addMesh(group, flatPolygons(data.aerodrome, Y.aerodrome), flatMat(COLORS.aerodrome));
  addMesh(group, flatPolygons(data.aprons, Y.apron), flatMat(COLORS.apron));

  const taxi = data.taxiways.flatMap((t) => ribbon(t.line, t.width, Y.taxiway));
  if (taxi.length) addMesh(group, mergeGeometries(taxi), flatMat(COLORS.taxiway));

  const taxiLines = data.taxiways
    .filter((t) => t.kind !== 'stopway')
    .flatMap((t) => ribbon(t.line, 1.2, Y.taxiLine));
  if (taxiLines.length) addMesh(group, mergeGeometries(taxiLines), flatMat(COLORS.taxiLine));

  const rw = data.runways.flatMap((r) => ribbon(r.line, r.width, Y.runway));
  if (rw.length) addMesh(group, mergeGeometries(rw), flatMat(COLORS.runway));

  const marks = data.runways.flatMap((r) => runwayMarkings(r.line, r.width));
  if (marks.length) addMesh(group, mergeGeometries(marks), flatMat(COLORS.marking));

  const byKind = {};
  for (const b of data.buildings) {
    try {
      (byKind[b.kind] ??= []).push(buildingGeometry(b));
    } catch {
      // Skip degenerate OSM outlines.
    }
  }
  for (const [kind, geoms] of Object.entries(byKind)) {
    const mat = new THREE.MeshLambertMaterial({ color: COLORS[kind] ?? COLORS.building });
    addMesh(group, mergeGeometries(geoms), mat, { cast: true });
  }

  return { group, data };
}
