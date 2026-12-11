import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadAirport, COLORS } from './airport.js';
import { Traffic } from './aircraft.js';
import { applyTranslations, setStatus, showCard, refreshCard, t } from './ui.js';

applyTranslations();

const canvas = document.getElementById('scene');
const isMobile = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const BG = 0xf3f8f5;
const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 9000, 26000);

const camera = new THREE.PerspectiveCamera(35, 1, 40, 60000);
camera.position.set(-3300, 3300, 3700);

const controls = new OrbitControls(camera, canvas);
controls.target.set(-350, 0, -600);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.46;
controls.minDistance = 300;
controls.maxDistance = 22000;
controls.screenSpacePanning = false;

// Lighting: soft sky fill plus a low sun for model-like shadows.
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c8bd, 1.25));
const sun = new THREE.DirectionalLight(0xfffaf0, 2.6);
sun.position.set(-3350, 3400, 1400);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(isMobile ? 2048 : 4096);
sun.target.position.set(-350, 0, -600);
scene.add(sun.target);
Object.assign(sun.shadow.camera, { left: -3200, right: 3200, top: 3200, bottom: -3200, near: 100, far: 12000 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// Base ground disc covering the live radius (~14 NM).
const ground = new THREE.Mesh(new THREE.CircleGeometry(30000, 96), new THREE.MeshLambertMaterial({ color: COLORS.ground }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

loadAirport()
  .then(({ group }) => scene.add(group))
  .catch((err) => {
    console.error(err);
    setStatus({ message: t.modelError });
  });

const traffic = new Traffic(scene, {
  onStatus: (s) => {
    setStatus(s);
    refreshCard(traffic.planes);
  },
});
traffic.start();

if (import.meta.env.DEV) window.__tinyham = { scene, camera, traffic, controls };

// Picking.
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
canvas.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(traffic.hitTargets, false)[0];
  showCard(hit ? hit.object.userData.plane : null);
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.1);
  traffic.tick(dt);
  controls.update();
  renderer.render(scene, camera);
});
