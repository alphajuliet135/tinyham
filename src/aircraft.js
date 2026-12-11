// Live aircraft: polling, smoothing and rendering.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { project, FIELD_ELEVATION_FT, FT, KT } from './geo.js';

// Aircraft are drawn larger than life so they read on the model.
const PLANE_SCALE = 3;
const POLL_MS = 2000;
const STALE_S = 60;

// Relative size by ADS-B emitter category.
const CATEGORY_SCALE = { A1: 0.35, A2: 0.55, A3: 1, A4: 1.15, A5: 1.6, A6: 0.6, A7: 0.4, B1: 0.3, B4: 0.3 };

function buildPlaneGeometry() {
  // Unit plane ~38 m long (A320-ish), nose pointing to -z.
  const parts = [];
  const fuselage = new THREE.CylinderGeometry(2, 2, 34, 10);
  fuselage.rotateX(Math.PI / 2);
  parts.push(fuselage);
  const nose = new THREE.SphereGeometry(2, 10, 6);
  nose.translate(0, 0, -17);
  parts.push(nose);
  const tailCone = new THREE.ConeGeometry(2, 6, 10);
  tailCone.rotateX(Math.PI / 2);
  tailCone.translate(0, 0, 20);
  parts.push(tailCone);
  const wing = new THREE.BoxGeometry(35, 0.6, 6);
  wing.translate(0, -0.8, 1);
  parts.push(wing);
  const stab = new THREE.BoxGeometry(12, 0.4, 3.5);
  stab.translate(0, 0.5, 18);
  parts.push(stab);
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

function buildFinGeometry() {
  const fin = new THREE.BoxGeometry(0.5, 7, 4.5);
  fin.translate(0, 4, 18);
  return fin;
}

const PLANE_GEOM = buildPlaneGeometry();
const FIN_GEOM = buildFinGeometry();
const HIT_GEOM = new THREE.SphereGeometry(28, 8, 6);
const BODY_MAT = new THREE.MeshLambertMaterial({ color: 0xffffff });
const SHADOW_MAT = new THREE.MeshBasicMaterial({ color: 0x1f2a2e, transparent: true, opacity: 0.16, depthWrite: false });
const HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });
const DROP_MAT = new THREE.LineBasicMaterial({ color: 0x5b6c73, transparent: true, opacity: 0.35 });
const SELECT_MAT = new THREE.MeshBasicMaterial({ color: 0xe0503c });

const finMaterials = new Map();
function finMaterial(flight) {
  const key = (flight || '???').slice(0, 3);
  if (!finMaterials.has(key)) {
    let h = 0;
    for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 360;
    finMaterials.set(key, new THREE.MeshLambertMaterial({ color: new THREE.Color(`hsl(${h}, 55%, 52%)`) }));
  }
  return finMaterials.get(key);
}

const altitudeMetres = (a) => (a.ground || a.alt == null ? 0 : Math.max(0, (a.alt - FIELD_ELEVATION_FT) * FT));

class Plane {
  constructor(a, scene) {
    this.hex = a.hex;
    this.root = new THREE.Group();
    this.model = new THREE.Group();
    this.body = new THREE.Mesh(PLANE_GEOM, BODY_MAT);
    this.body.castShadow = true;
    this.fin = new THREE.Mesh(FIN_GEOM, finMaterial(a.flight));
    this.fin.castShadow = true;
    this.model.add(this.body, this.fin);
    this.hit = new THREE.Mesh(HIT_GEOM, HIT_MAT);
    this.hit.userData.plane = this;
    this.model.add(this.hit);
    this.root.add(this.model);

    this.shadow = new THREE.Mesh(PLANE_GEOM, SHADOW_MAT);
    this.shadow.scale.y = 0.01;
    this.shadow.renderOrder = 1;
    scene.add(this.shadow);

    const dropGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.drop = new THREE.Line(dropGeom, DROP_MAT);
    scene.add(this.drop);
    scene.add(this.root);

    this.display = null;
    this.update(a, performance.now() / 1000);
  }

  update(a, nowS) {
    this.data = a;
    const [x, z] = project(a.lat, a.lon);
    const y = altitudeMetres(a);
    // Position was reported `seen` seconds ago.
    this.state = { x, y, z, t: nowS - (a.seen || 0), gs: a.gs * KT, track: a.track, rate: (a.rate / 60) * FT };
    if (a.ground) this.state.rate = 0;
    this.lastSeen = nowS;
    this.fin.material = finMaterial(a.flight);
    const s = PLANE_SCALE * (CATEGORY_SCALE[a.cat] ?? 1);
    this.model.scale.setScalar(s);
    this.shadow.scale.set(s, 0.01, s);
    if (!this.display) this.display = this.predict(nowS);
  }

  predict(nowS) {
    const s = this.state;
    const dt = Math.min(nowS - s.t, 20);
    const rad = (s.track * Math.PI) / 180;
    return {
      x: s.x + Math.sin(rad) * s.gs * dt,
      z: s.z - Math.cos(rad) * s.gs * dt,
      y: Math.max(0, s.y + s.rate * dt),
      heading: s.track,
    };
  }

  tick(nowS, dt) {
    const p = this.predict(nowS);
    const d = this.display;
    const k = 1 - Math.exp(-dt * 3);
    d.x += (p.x - d.x) * k;
    d.y += (p.y - d.y) * k;
    d.z += (p.z - d.z) * k;
    let dh = ((p.heading - d.heading + 540) % 360) - 180;
    d.heading = (d.heading + dh * k + 360) % 360;

    // Planes sit on the ground with their gear (~3 m) below the fuselage.
    const lift = 3 * this.model.scale.x;
    this.root.position.set(d.x, d.y + lift, d.z);
    this.root.rotation.y = (-d.heading * Math.PI) / 180;
    this.shadow.position.set(d.x, 2.6, d.z);
    this.shadow.rotation.y = this.root.rotation.y;
    this.shadow.visible = d.y > 5;

    const pos = this.drop.geometry.attributes.position;
    pos.setXYZ(0, d.x, 2.6, d.z);
    pos.setXYZ(1, d.x, d.y + lift, d.z);
    pos.needsUpdate = true;
    this.drop.visible = d.y > 20;
  }

  setSelected(on) {
    this.body.material = on ? SELECT_MAT : BODY_MAT;
  }

  dispose(scene) {
    scene.remove(this.root, this.shadow, this.drop);
    this.drop.geometry.dispose();
  }
}

export class Traffic {
  constructor(scene, { onStatus } = {}) {
    this.scene = scene;
    this.planes = new Map();
    this.onStatus = onStatus || (() => {});
    this.hitTargets = [];
  }

  start() {
    const poll = async () => {
      try {
        const res = await fetch('/api/aircraft', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.ingest(await res.json());
      } catch (err) {
        this.onStatus({ error: err.message });
      } finally {
        setTimeout(poll, POLL_MS);
      }
    };
    poll();
  }

  ingest(json) {
    const nowS = performance.now() / 1000;
    for (const a of json.aircraft) {
      const p = this.planes.get(a.hex);
      if (p) p.update(a, nowS);
      else this.planes.set(a.hex, new Plane(a, this.scene));
    }
    for (const [hex, p] of this.planes) {
      if (nowS - p.lastSeen > STALE_S) {
        p.dispose(this.scene);
        this.planes.delete(hex);
      }
    }
    this.hitTargets = [...this.planes.values()].map((p) => p.hit);
    const list = [...this.planes.values()].map((p) => p.data);
    this.onStatus({
      total: list.length,
      ground: list.filter((a) => a.ground).length,
      source: json.source,
    });
  }

  tick(dt) {
    const nowS = performance.now() / 1000;
    for (const p of this.planes.values()) p.tick(nowS, dt);
  }
}
