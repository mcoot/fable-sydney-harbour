// Roads: flat ribbons draped over the terrain, merged into one geometry
// per road class. Detail-area streets and paths (see DETAIL_AREAS in
// geo.js) come from roads_detail.json; arterials across the whole extent
// from arterials.json.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';

// By class: motorway, major, secondary, tertiary, minor street,
// pedestrian mall, walking path/steps/trail.
const WIDTH = [19, 13, 10, 7.5, 5.5, 8, 2.2];
const LIFT = 0.45; // metres above terrain (z-fighting)
// Subdivide long segments to follow the terrain: sampling coarser than the
// 48 m heightmap cells lets ribbons cut straight through ridges between
// sample points.
const MAX_SEG = 24;

// Bridge corridors where a custom landmark model supplies the deck and
// approaches, so motorway/primary ways there would duplicate it (a fat
// ribbon lerping shore-to-shore). Harbour Bridge: heading ~27.5 deg east of
// north, matching the OSM Bradfield Highway crossing and the bridge model in
// landmarks/index.js; the rect covers the curved approach viaducts too
// (NORTH/SOUTH_APPROACH in landmarks/bridge.js — keep in sync: the viaducts
// touch down right where ribbons resume outside the rect). Anzac Bridge:
// axis Pyrmont -> Glebe Island, matching the cable-stayed model in
// landmarks/innersuburbs.js.
const HB_HEADING = (27.5 * Math.PI) / 180;
const CORRIDORS = [
  { cx: 0, cz: 5, ax: Math.sin(HB_HEADING), az: -Math.cos(HB_HEADING), halfLen: 530, halfWidth: 70 },
  { cx: -2373, cz: 1858, ax: -0.9522, az: -0.3057, halfLen: 500, halfWidth: 42 },
  // Pyrmont Bridge (landmarks/city.js): the mapped footbridge across Cockle
  // Bay would shadow the swing-bridge model.
  { cx: -943, cz: 2013, ax: 0.9715, az: 0.2371, halfLen: 150, halfWidth: 55 },
];
function inBridgeCorridor([x, z]) {
  for (const c of CORRIDORS) {
    const dx = x - c.cx;
    const dz = z - c.cz;
    const along = dx * c.ax + dz * c.az;
    const across = -dx * c.az + dz * c.ax;
    if (Math.abs(along) < c.halfLen && Math.abs(across) < c.halfWidth) return true;
  }
  return false;
}

// `offset` staggers polygonOffset per class so overlapping ribbons (a street
// tee-ing into an arterial, a path crossing a road) resolve deterministically
// instead of z-fighting — higher offset draws on top.
function buildRibbons(roads, hf, color, offset = 2, opacity = 1) {
  const verts = [];
  const idx = [];
  const piers = []; // [x, deckY, z] under long water crossings
  const a = new THREE.Vector2();

  for (const rawRoad of roads) {
    // Split roads around the bridge corridor: major roads are cut anywhere
    // inside it (the model has its own deck); any road loses water-crossing
    // points there (no ribbons shadowing the bridge span).
    const segments = [];
    let cur = [];
    for (const p of rawRoad.p) {
      const cut = inBridgeCorridor(p) && (rawRoad.c <= 1 || hf.heightAt(p[0], p[1]) <= 0);
      if (cut) {
        if (cur.length >= 2) segments.push(cur);
        cur = [];
        continue;
      }
      // The bridge walkway/cycleway ways cross the water as one land-to-land
      // segment, so no *point* is over water — sever any segment whose
      // midpoint is over water inside a corridor (the deck model owns it).
      if (cur.length) {
        const q = cur[cur.length - 1];
        const mx = (p[0] + q[0]) / 2;
        const mz = (p[1] + q[1]) / 2;
        if (inBridgeCorridor([mx, mz]) && hf.heightAt(mx, mz) <= 0) {
          if (cur.length >= 2) segments.push(cur);
          cur = [];
        }
      }
      cur.push(p);
    }
    if (cur.length >= 2) segments.push(cur);

    for (const seg of segments) buildOne({ c: rawRoad.c, p: seg });
  }

  function buildOne(road) {
    const wHalf = (WIDTH[road.c] ?? 5) / 2;
    // subdivide
    const pts = [];
    for (let i = 0; i < road.p.length; i++) {
      const [x, z] = road.p[i];
      if (i > 0) {
        const [px, pz] = road.p[i - 1];
        const d = Math.hypot(x - px, z - pz);
        const steps = Math.floor(d / MAX_SEG);
        for (let s = 1; s <= steps; s++) {
          const t = s / (steps + 1);
          pts.push([px + (x - px) * t, pz + (z - pz) * t]);
        }
      }
      pts.push([x, z]);
    }
    if (pts.length < 2) return;

    // Elevation profile. Water crossings (bridges) interpolate linearly
    // between the shore heights; long crossings get a gentle navigation
    // arch and piers so Gladesville/Iron Cove/the Spit read as bridges
    // rather than causeways floating on the water.
    const ys = pts.map(([x, z]) => hf.heightAt(x, z));
    for (let i = 0; i < ys.length; i++) {
      if (ys[i] > 0) continue;
      let a0 = i - 1;
      while (a0 >= 0 && ys[a0] <= 0) a0--;
      let b0 = i;
      while (b0 < ys.length && ys[b0] <= 0) b0++;
      const ya = a0 >= 0 ? ys[a0] : 4;
      const yb = b0 < ys.length ? ys[b0] : 4;
      const ka = Math.max(a0, 0);
      const kb = Math.min(b0, ys.length - 1);
      const span = Math.hypot(pts[kb][0] - pts[ka][0], pts[kb][1] - pts[ka][1]);
      const arch = span >= 150 && road.c <= 2 ? Math.min(16, span * 0.05) : 0;
      for (let k = Math.max(a0 + 1, 0); k < Math.min(b0, ys.length); k++) {
        const t = (k - a0) / (b0 - a0);
        ys[k] = Math.max(3, ya + (yb - ya) * t + arch * Math.sin(t * Math.PI));
      }
      // piers every ~64 m, leaving the middle open as a shipping channel
      // on the longest spans; the landmark-bridge corridors are excluded
      if (span >= 80 && road.c <= 4) {
        let since = 0;
        for (let k = Math.max(a0 + 1, 1); k < Math.min(b0, ys.length); k++) {
          since += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
          if (since < 64) continue;
          since = 0;
          const t = (k - a0) / (b0 - a0);
          if (span > 220 && t > 0.36 && t < 0.64) continue;
          if (inBridgeCorridor(pts[k])) continue;
          piers.push([pts[k][0], ys[k], pts[k][1]]);
        }
      }
      i = b0;
    }

    const base = verts.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      const [nx, nz] = pts[Math.min(i + 1, pts.length - 1)];
      const [px, pz] = pts[Math.max(i - 1, 0)];
      a.set(nx - px, nz - pz).normalize();
      const ox = -a.y * wHalf;
      const oz = a.x * wHalf;
      const overWater = hf.heightAt(x, z) <= 0;
      const yl = overWater ? ys[i] : hf.heightAt(x + ox, z + oz) + LIFT;
      const yr = overWater ? ys[i] : hf.heightAt(x - ox, z - oz) + LIFT;
      verts.push(x + ox, yl, z + oz, x - ox, yr, z - oz);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const v = base + i * 2;
      idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.98,
    metalness: 0,
    transparent: opacity < 1,
    opacity,
    polygonOffset: true,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  if (!piers.length) return mesh;

  const out = new THREE.Group();
  out.add(mesh);
  const pierGeo = new THREE.CylinderGeometry(1.5, 2.0, 1, 8);
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x8d9094, roughness: 0.9 });
  const inst = new THREE.InstancedMesh(pierGeo, pierMat, piers.length);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < piers.length; i++) {
    const [x, deckY, z] = piers[i];
    const h = deckY + 3; // waterline-ish (-3) up to the deck
    m4.makeScale(1, h, 1);
    m4.setPosition(x, deckY - h / 2, z);
    inst.setMatrixAt(i, m4);
  }
  inst.castShadow = true;
  out.add(inst);
  return out;
}

export async function build(ctx) {
  const hf = await loadHeightfield();
  const group = new THREE.Group();
  group.name = 'roads';

  const [detail, art] = await Promise.all([
    fetch('data/roads_detail.json').then((r) => r.json()),
    fetch('data/arterials.json').then((r) => r.json()),
  ]);

  // Arterials: majors only, muted. Covers the whole extent — the detail
  // extracts carry the same class-0/1 ways, so drawing those too would put
  // two identical coplanar ribbons on top of each other (z-fight shimmer).
  group.add(buildRibbons(art.roads, hf, 0x4c4f55, 2));
  // Detail areas: full street grid, slightly lighter.
  group.add(buildRibbons(detail.roads.filter((r) => r.c >= 2 && r.c <= 4), hf, 0x585b60, 3));
  // Pedestrian malls and walking paths: warm paving tones.
  group.add(buildRibbons(detail.roads.filter((r) => r.c === 5), hf, 0x8b8577, 4));
  group.add(buildRibbons(detail.roads.filter((r) => r.c === 6), hf, 0x93876e, 5));

  return group;
}
