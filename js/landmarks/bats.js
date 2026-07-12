// Dusk easter egg 🦇 — the Sydney flying-fox exodus. Between ~18:15 and
// ~20:45 a stream of grey-headed flying foxes pours out of the Royal
// Botanic Gardens and heads west over the city toward the feeding grounds,
// silhouetted against the sunset sky. One THREE.Points cloud, positions
// walked along the stream each frame; nothing hints at it — you have to be
// looking up at the right hour.
import * as THREE from 'three';
import { toLocal } from '../geo.js';

const N = 750;
const RANGE = 13000; // metres of stream shown before a bat recycles

const COLONY = toLocal(-33.8642, 151.2166); // Botanic Gardens palm grove
const FEED = toLocal(-33.8500, 151.0900); // out toward the western suburbs

// Deterministic per-bat randoms (mulberry32, seed fixed).
function rand(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function createBats() {
  const group = new THREE.Group();
  group.name = 'flyingFoxes';

  const dx = FEED.x - COLONY.x;
  const dz = FEED.z - COLONY.z;
  const dLen = Math.hypot(dx, dz);
  const dir = { x: dx / dLen, z: dz / dLen };
  const perp = { x: -dir.z, z: dir.x };

  const rng = rand(1966); // colony established in the Gardens by the 1980s
  const offset = new Float32Array(N); // start position along the stream
  const lateral = new Float32Array(N);
  const alt = new Float32Array(N);
  const speed = new Float32Array(N);
  const phase = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    offset[i] = rng() * RANGE;
    lateral[i] = (rng() + rng() - 1) * 130; // loose gaussian-ish column
    alt[i] = 95 + rng() * 130;
    speed[i] = 10 + rng() * 5;
    phase[i] = rng() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const mat = new THREE.PointsMaterial({
    color: 0x241a12, // dark wings against the dusk sky
    size: 7, // stylised, like everything else at city scale

    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const cloud = new THREE.Points(geo, mat);
  cloud.frustumCulled = false; // positions move every frame
  group.add(cloud);

  let t = 0;
  group.userData.update = (dt, dayCycle) => {
    const h = dayCycle.hour;
    // Fade in from 18:15, gone by 20:45.
    const f = Math.max(0, Math.min((h - 18.25) / 0.3, (20.75 - h) / 0.5, 1));
    group.visible = f > 0;
    mat.opacity = 0.9 * f;
    if (!group.visible) return;

    t += dt;
    const p = geo.attributes.position.array;
    for (let i = 0; i < N; i++) {
      const d = (offset[i] + t * speed[i]) % RANGE;
      const widen = 1 + (d / RANGE) * 2.5; // column fans out with distance
      const flutter = Math.sin(t * 2.6 + phase[i]) * 2.5;
      const meander = Math.sin(d / 900 + phase[i]) * 60;
      p[i * 3] = COLONY.x + dir.x * d + perp.x * (lateral[i] * widen + meander);
      p[i * 3 + 1] = alt[i] + flutter + Math.sin(d / 1400 + phase[i] * 2) * 14;
      p[i * 3 + 2] = COLONY.z + dir.z * d + perp.z * (lateral[i] * widen + meander);
    }
    geo.attributes.position.needsUpdate = true;
  };

  return group;
}
