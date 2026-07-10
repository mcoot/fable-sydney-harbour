// Nature: instanced trees scattered over the baked park polygons, plus a
// few hand-placed water features (fountain + ponds) in the signature parks.
//
// Tree placement is deterministic (hashed PRNG seeded per polygon) so the
// scatter is stable between loads. Two instanced meshes total: trunks and
// canopies, with per-instance transforms and canopy colours.
import * as THREE from 'three';
import { toLocal, LANDMARK_CLEARANCES } from './geo.js';
import { loadHeightfield } from './heightfield.js';

const MAX_TREES = 45000;
const AREA_PER_TREE = 650; // m² of park per tree (sparse, park-like)
const MIN_PARK_AREA = 700; // skip pocket slivers

// ------------------------------------------------------------------ utils

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polygonArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    s += x1 * z2 - x2 * z1;
  }
  return Math.abs(s / 2);
}

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// ------------------------------------------------------------------ trees

const CANOPY_COLORS = [
  new THREE.Color(0x55673c), // eucalypt olive
  new THREE.Color(0x62753f), // brighter gum
  new THREE.Color(0x47593a), // casuarina dark
  new THREE.Color(0x3e5230), // fig deep green
  new THREE.Color(0x6d7a44), // dry sclerophyll
];

function buildTrees(parks, hf, clearances) {
  // Collect placements first, then bake into two instanced meshes.
  const placements = [];
  for (let pi = 0; pi < parks.length && placements.length < MAX_TREES; pi++) {
    const poly = parks[pi];
    const area = polygonArea(poly);
    if (area < MIN_PARK_AREA) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const rand = mulberry32(0x9e3779b9 ^ pi);
    const want = Math.min(Math.round(area / AREA_PER_TREE), 500);
    let placed = 0;
    // Rejection sampling, budgeted so degenerate polygons can't spin.
    for (let tries = want * 6; tries > 0 && placed < want; tries--) {
      const x = minX + rand() * (maxX - minX);
      const z = minZ + rand() * (maxZ - minZ);
      if (!pointInPoly(x, z, poly)) continue;
      const y = hf.heightAt(x, z);
      if (y < 0.6) continue; // water / beach sand
      let blocked = false;
      for (const c of clearances) {
        const dx = x - c.x;
        const dz = z - c.z;
        if (dx * dx + dz * dz < c.r * c.r) { blocked = true; break; }
      }
      if (blocked) continue;
      placements.push({ x, y, z, r: rand });
      placed++;
      if (placements.length >= MAX_TREES) break;
    }
  }

  // Trunks: unit cylinder scaled per-instance; canopies: unit icosphere.
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.7, 1, 5);
  trunkGeo.translate(0, 0.5, 0); // base at y=0
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x82715c, roughness: 0.95 });
  const canopyGeo = new THREE.IcosahedronGeometry(1, 1);
  canopyGeo.scale(1, 0.85, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, placements.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const color = new THREE.Color();

  placements.forEach((t, i) => {
    const rnd = t.r;
    const height = 4.5 + rnd() * 6; // trunk-to-canopy-centre height
    const canopyR = 2.2 + rnd() * 3.2;
    const lean = (rnd() - 0.5) * 0.06;
    q.setFromEuler(new THREE.Euler(lean, rnd() * Math.PI * 2, lean));

    s.set(0.16 * height, height, 0.16 * height);
    p.set(t.x, t.y, t.z);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);

    s.set(canopyR, canopyR, canopyR);
    p.set(t.x, t.y + height, t.z);
    m.compose(p, q, s);
    canopies.setMatrixAt(i, m);

    color.copy(CANOPY_COLORS[Math.floor(rnd() * CANOPY_COLORS.length)]);
    color.offsetHSL(0, 0, (rnd() - 0.5) * 0.05);
    canopies.setColorAt(i, color);
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  canopies.castShadow = true;
  canopies.receiveShadow = true;
  trunks.receiveShadow = true;

  console.log(`[nature] ${placements.length} trees`);
  return [trunks, canopies];
}

// ---------------------------------------------------------- water features

// Hand-placed features in the signature parks. Ponds are irregular discs;
// the fountain gets a basin, pedestal and a stylised jet.
const WATER_FEATURES = [
  { kind: 'fountain', lat: -33.87130, lon: 151.21130, r: 10 },  // Archibald Fountain, Hyde Park
  { kind: 'pond', lat: -33.86420, lon: 151.21660, rx: 42, rz: 26, rot: 0.5 }, // Botanic Gardens main pond
  { kind: 'pond', lat: -33.88690, lon: 151.19130, rx: 34, rz: 22, rot: 0.9 }, // Lake Northam, Victoria Park
  { kind: 'pond', lat: -33.89950, lon: 151.23200, rx: 28, rz: 48, rot: 1.2 }, // Busbys Pond, Centennial Park
];

const pondMat = new THREE.MeshStandardMaterial({
  color: 0x2e5f6e,
  roughness: 0.15,
  metalness: 0.1,
});
const basinMat = new THREE.MeshStandardMaterial({ color: 0xb9b0a2, roughness: 0.8 });
const jetMat = new THREE.MeshStandardMaterial({
  color: 0xdfeef4,
  transparent: true,
  opacity: 0.65,
  roughness: 0.3,
});

// Irregular pond disc: n-gon with deterministic radius jitter, draped just
// above the local ground (flat — fine for the gentle park lawns it sits on).
function buildPond(f, hf) {
  const { x, z } = toLocal(f.lat, f.lon);
  const rand = mulberry32((f.lat * 1e5) ^ (f.lon * 1e5));
  const n = 16;
  const shape = new THREE.Shape();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2 + f.rot;
    const jitter = i === n ? 1 : 0.82 + rand() * 0.36; // last point closes
    const px = Math.cos(a) * f.rx * jitter;
    const pz = Math.sin(a) * f.rz * jitter;
    if (i === 0) shape.moveTo(px, pz);
    else shape.lineTo(px, pz);
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2); // shape XY -> world XZ, normal up
  const mesh = new THREE.Mesh(geo, pondMat);
  // The ground under a 40+ m disc isn't flat; sit at the ~60th percentile
  // of nearby samples so most of the rim meets the grass (a little digging
  // on the high side reads as a bank).
  const samples = [hf.heightAt(x, z)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    samples.push(hf.heightAt(x + Math.cos(a) * f.rx * 0.6, z + Math.sin(a) * f.rz * 0.6));
  }
  samples.sort((a, b) => a - b);
  const y = samples[5];
  mesh.position.set(x, Math.max(0.6, y) + 0.45, z);
  mesh.receiveShadow = true;
  return mesh;
}

function buildFountain(f, hf) {
  const { x, z } = toLocal(f.lat, f.lon);
  const y = hf.heightAt(x, z);
  const g = new THREE.Group();
  g.position.set(x, y, z);

  // Basin ring + water disc.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(f.r, 0.9, 6, 24), basinMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.9;
  ring.castShadow = true;
  g.add(ring);
  const water = new THREE.Mesh(new THREE.CircleGeometry(f.r - 0.4, 24), pondMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.75;
  g.add(water);

  // Central pedestal and stylised jet.
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 2.4, 8), basinMat);
  pedestal.position.y = 1.2;
  pedestal.castShadow = true;
  g.add(pedestal);
  const jet = new THREE.Mesh(new THREE.ConeGeometry(0.7, 5.5, 8), jetMat);
  jet.position.y = 2.4 + 5.5 / 2;
  g.add(jet);
  const spray = new THREE.Mesh(new THREE.ConeGeometry(2.2, 1.6, 10), jetMat);
  spray.rotation.x = Math.PI;
  spray.position.y = 7.4;
  g.add(spray);

  return g;
}

// ------------------------------------------------------------------ build

export async function build(ctx) {
  const hf = await loadHeightfield();
  const group = new THREE.Group();
  group.name = 'nature';

  const data = await fetch('data/parks.json').then((r) => r.json());
  const clearances = LANDMARK_CLEARANCES.map(({ lat, lon, r }) => ({ ...toLocal(lat, lon), r }));
  // Keep the scatter out of the ponds/fountain too.
  for (const f of WATER_FEATURES) {
    clearances.push({ ...toLocal(f.lat, f.lon), r: (f.r ?? Math.max(f.rx, f.rz)) + 4 });
  }

  for (const mesh of buildTrees(data.parks, hf, clearances)) group.add(mesh);

  for (const f of WATER_FEATURES) {
    group.add(f.kind === 'fountain' ? buildFountain(f, hf) : buildPond(f, hf));
  }

  return group;
}
