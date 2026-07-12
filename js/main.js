import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { toLocal } from './geo.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DayCycle } from './lighting.js';
import { createWater } from './water.js';

const app = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  55, window.innerWidth / window.innerHeight, 2, 120000
);

// Start looking at the bridge/opera house from the north-east, elevated.
camera.position.set(2600, 1800, -2600);

const controls = new MapControls(camera, renderer.domElement);
controls.target.set(300, 0, 500);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 60;
controls.maxDistance = 45000;
controls.zoomToCursor = true;

// Environment map so metallic materials (bridge steel, tower glass) have
// something to reflect; intensity follows the day cycle.
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
}

const dayCycle = new DayCycle(scene, renderer);
const water = createWater();
scene.add(water);

// --- World modules -------------------------------------------------------
// Each module exports build(ctx) -> Object3D | Object3D[] | null and is
// loaded independently, so a missing/broken module never takes the app down.
const ctx = { scene, renderer, dayCycle, THREE, toLocal };

const WORLD_MODULES = [
  './terrain.js',
  './roads.js',
  './rail.js',
  './buildings.js',
  './nature.js',
  './landmarks/index.js',
];

for (const path of WORLD_MODULES) {
  import(path)
    .then(async (m) => {
      const built = await m.build(ctx);
      const objs = Array.isArray(built) ? built : built ? [built] : [];
      for (const o of objs) scene.add(o);
    })
    .catch((err) => console.warn(`[world] ${path} not loaded:`, err.message));
}

// --- HUD ------------------------------------------------------------------
const slider = document.getElementById('time-slider');
const clock = document.getElementById('clock');
const playBtn = document.getElementById('play-toggle');
const gotoSel = document.getElementById('goto');

let playing = false;

function fmtHour(h) {
  const hh = Math.floor(h) % 24;
  const mm = Math.floor((h % 1) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function setHour(h) {
  dayCycle.setHour(h);
  slider.value = h;
  clock.textContent = fmtHour(h);
}
slider.addEventListener('input', () => {
  playing = false;
  playBtn.textContent = '▶ cycle';
  setHour(parseFloat(slider.value));
});
playBtn.addEventListener('click', () => {
  playing = !playing;
  playBtn.textContent = playing ? '⏸ cycle' : '▶ cycle';
});

// Fly-to points of interest (camera offset chosen per site).
const POIS = [
  { name: 'Harbour Bridge', lat: -33.8523, lon: 151.2108, dist: 1400 },
  { name: 'Opera House', lat: -33.8568, lon: 151.2153, dist: 900 },
  { name: 'Sydney CBD', lat: -33.8705, lon: 151.2093, dist: 2600 },
  { name: 'Circular Quay', lat: -33.8608, lon: 151.2106, dist: 900 },
  { name: 'Darling Harbour', lat: -33.8715, lon: 151.2000, dist: 1600 },
  { name: 'Hyde Park & St Mary\'s', lat: -33.8725, lon: 151.2120, dist: 1300 },
  { name: 'Central Station', lat: -33.8832, lon: 151.2060, dist: 1400 },
  { name: 'SCG & Moore Park', lat: -33.8916, lon: 151.2246, dist: 1400 },
  { name: 'Cockatoo Island', lat: -33.8475, lon: 151.1715, dist: 1400 },
  { name: 'Luna Park', lat: -33.8478, lon: 151.2097, dist: 800 },
  { name: 'Barangaroo', lat: -33.8636, lon: 151.2016, dist: 1500 },
  { name: 'Pyrmont & Anzac Bridge', lat: -33.8693, lon: 151.1860, dist: 1800 },
  { name: 'Newtown & Sydney Uni', lat: -33.8930, lon: 151.1820, dist: 2600 },
  { name: 'Surry Hills & Redfern', lat: -33.8900, lon: 151.2070, dist: 2400 },
  { name: 'Chatswood', lat: -33.7969, lon: 151.1810, dist: 2600 },
  { name: 'Crows Nest & St Leonards', lat: -33.8243, lon: 151.1972, dist: 2000 },
  { name: 'Waverton & Balls Head', lat: -33.8445, lon: 151.1950, dist: 1500 },
  { name: 'Manly & North Head', lat: -33.8000, lon: 151.2850, dist: 4000 },
  { name: 'The Heads', lat: -33.8330, lon: 151.2800, dist: 5000 },
  { name: 'Parramatta', lat: -33.8136, lon: 151.0034, dist: 3000 },
  { name: 'Botany Bay', lat: -33.9950, lon: 151.1850, dist: 9000 },
  { name: 'Cronulla', lat: -34.0540, lon: 151.1530, dist: 4000 },
];
for (const p of POIS) {
  const opt = document.createElement('option');
  opt.value = p.name;
  opt.textContent = p.name;
  gotoSel.appendChild(opt);
}

const flyState = { active: false, t: 0, fromPos: new THREE.Vector3(), toPos: new THREE.Vector3(), fromTgt: new THREE.Vector3(), toTgt: new THREE.Vector3() };

gotoSel.addEventListener('change', () => {
  const p = POIS.find((q) => q.name === gotoSel.value);
  if (!p) return;
  const { x, z } = toLocal(p.lat, p.lon);
  flyState.fromPos.copy(camera.position);
  flyState.fromTgt.copy(controls.target);
  flyState.toTgt.set(x, 0, z);
  // Approach from the south-east at ~35 degrees elevation.
  flyState.toPos.set(x + p.dist * 0.55, p.dist * 0.6, z + p.dist * 0.55);
  flyState.t = 0;
  flyState.active = true;
  gotoSel.selectedIndex = 0;
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Frame loop -----------------------------------------------------------
const timer = new THREE.Clock();
let frameCount = 0;

function frame() {
  requestAnimationFrame(frame);
  frameCount++;
  const dt = Math.min(timer.getDelta(), 0.1);

  if (playing) {
    setHour((dayCycle.hour + dt * 0.6) % 24); // ~40s per full day
  }

  if (flyState.active) {
    flyState.t = Math.min(1, flyState.t + dt / 1.8);
    const e = flyState.t * flyState.t * (3 - 2 * flyState.t); // smoothstep
    camera.position.lerpVectors(flyState.fromPos, flyState.toPos, e);
    controls.target.lerpVectors(flyState.fromTgt, flyState.toTgt, e);
    if (flyState.t >= 1) flyState.active = false;
  }

  // Every top-level scene object may carry an update hook; walking the
  // dozen children directly beats keeping a registration list in sync.
  for (const u of scene.children) u.userData.update?.(dt, dayCycle, scene);
  controls.update();

  // Depth precision: a fixed near=2 against far=120000 starves the depth
  // buffer at city-wide zooms (seabed banding through the water plane, road
  // shimmer). Scale near with the view distance instead; the camera's ground
  // clearance is at least ~0.031x its target distance (maxPolarAngle), so
  // 0.015x never clips terrain.
  const near = THREE.MathUtils.clamp(
    camera.position.distanceTo(controls.target) * 0.015, 2, 400
  );
  if (Math.abs(near - camera.near) > camera.near * 0.05) {
    camera.near = near;
    camera.updateProjectionMatrix();
  }

  renderer.render(scene, camera);
}

setHour(13);
frame();

// Debug bridge: dev tooling dispatches `x-debug` CustomEvents on window and
// reads the JSON reply from #debug-out (works across isolated JS worlds).
const dbgOut = document.createElement('div');
dbgOut.id = 'debug-out';
dbgOut.style.display = 'none';
document.body.appendChild(dbgOut);
window.addEventListener('x-debug', (e) => {
  const d = e.detail || {};
  let out = null;
  try {
    if (d.cmd === 'landmarks') {
      const lm = scene.getObjectByName('landmarks');
      out = lm ? lm.children.map((c) => ({
        name: c.name || c.children[0]?.name || '?',
        pos: [c.position.x, c.position.y, c.position.z].map((v) => Math.round(v)),
        kids: c.children.length,
      })) : 'no landmarks group';
    } else if (d.cmd === 'scene') {
      out = scene.children.map((c) => `${c.name || c.type}:${c.children.length}`);
      let tris = 0;
      scene.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh) {
          const g = o.geometry;
          const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
          tris += o.isInstancedMesh ? n * o.count : n;
        }
      });
      out.push('tris=' + Math.round(tris));
    } else if (d.cmd === 'trains') {
      const rail = scene.getObjectByName('rail');
      out = rail ? rail.children
        .filter((c) => c.userData.cars)
        .map((t) => t.userData.cars.map((car) => [
          car.visible ? 1 : 0,
          Math.round(car.position.x), Math.round(car.position.y), Math.round(car.position.z),
        ])[0]) : 'no rail group';
    } else if (d.cmd === 'train-set') {
      const rail = scene.getObjectByName('rail');
      const c = rail?.userData.controllers?.[d.i];
      if (c) {
        c.t = d.frac * c.cycle;
        c.update(0);
        out = 'ok';
      } else out = 'no controller';
    } else if (d.cmd === 'cam') {
      camera.position.set(d.pos[0], d.pos[1], d.pos[2]);
      controls.target.set(d.tgt[0], d.tgt[1], d.tgt[2]);
      controls.update();
      out = 'ok';
    } else if (d.cmd === 'hour') {
      setHour(d.hour);
      out = 'ok';
    } else if (d.cmd === 'shot') {
      renderer.render(scene, camera);
      renderer.domElement.toBlob((blob) => {
        fetch(d.path || 'docs/screenshot.png', { method: 'PUT', body: blob })
          .then((r) => { dbgOut.textContent = JSON.stringify('saved ' + r.status); });
      }, 'image/png');
      out = 'saving';
    } else if (d.cmd === 'fw') {
      const lm = scene.getObjectByName('landmarks');
      const fw = lm && lm.getObjectByName('fireworks');
      if (!fw) out = 'no fireworks group';
      else {
        // {pump: N} fast-forwards N thirtieths of a second through the real
        // update path — preview drivers' rAF only fires while painting, so
        // per-frame animation barely advances between tool calls.
        for (let i = 0; i < (d.pump || 0); i++) lm.userData.update(1 / 30, dayCycle);
        out = {
          frames: frameCount,
          lmTicks: lm.userData.ticks,
          fw: fw.userData.dbg ? fw.userData.dbg() : 'no dbg',
          visible: fw.visible,
          hour: dayCycle.hour,
        };
      }
    } else if (d.cmd === 'bats') {
      const b = scene.getObjectByName('flyingFoxes');
      const pts = b?.children[0];
      if (!b) out = 'no group';
      else {
        const arr = pts.geometry.attributes.position.array;
        const v = new THREE.Vector3();
        const onscreen = [];
        for (let i = 0; i < arr.length / 3; i++) {
          v.set(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]).project(camera);
          if (v.x > -1 && v.x < 1 && v.y > -1 && v.y < 1 && v.z < 1) {
            onscreen.push([Math.round((v.x + 1) / 2 * 100), Math.round((1 - v.y) / 2 * 100)]);
          }
        }
        out = { visible: b.visible, opacity: pts.material.opacity, onscreen: onscreen.length, sample: onscreen.slice(0, 8) };
      }
    } else if (d.cmd === 'pick') {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(d.ndc[0], d.ndc[1]), camera);
      const hits = ray.intersectObjects(scene.children, true);
      out = hits.slice(0, 3).map((h) => {
        const chain = [];
        let o = h.object;
        while (o) { chain.unshift(o.name || o.type); o = o.parent; }
        return { chain: chain.join('>'), pt: [h.point.x, h.point.y, h.point.z].map((v) => Math.round(v)) };
      });
    }
  } catch (err) {
    out = 'ERR: ' + err.message;
  }
  dbgOut.textContent = JSON.stringify(out);
});
