// Roads: flat ribbons draped over the terrain, merged into one geometry
// per road class. CBD/lower-north-shore streets come from roads_cbd.json;
// arterials across the whole extent from arterials.json.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';

const WIDTH = [19, 13, 10, 7.5, 5.5]; // by class: motorway..minor
const LIFT = 0.55; // metres above terrain (z-fighting)
const MAX_SEG = 70; // subdivide long segments to follow terrain

// The Harbour Bridge corridor: the custom bridge model supplies the deck and
// approaches, so motorway/primary ways here would duplicate it (a fat ribbon
// lerping shore-to-shore). Clip major-road points inside the corridor, which
// runs at the bridge's real heading (~27.5 deg east of north, matching the
// OSM Bradfield Highway crossing and the bridge model in landmarks/index.js).
const BRIDGE_CENTER = { x: 0, z: 5 };
const BRIDGE_HEADING = (27.5 * Math.PI) / 180;
const BRIDGE_AXIS = { x: Math.sin(BRIDGE_HEADING), z: -Math.cos(BRIDGE_HEADING) };
const CORRIDOR_HALF_LEN = 530; // arch span/2 + approaches + margin
const CORRIDOR_HALF_WIDTH = 60; // covers both carriageway ways + ribbon width
function inBridgeCorridor([x, z]) {
  const dx = x - BRIDGE_CENTER.x;
  const dz = z - BRIDGE_CENTER.z;
  const along = dx * BRIDGE_AXIS.x + dz * BRIDGE_AXIS.z;
  const across = -dx * BRIDGE_AXIS.z + dz * BRIDGE_AXIS.x;
  return Math.abs(along) < CORRIDOR_HALF_LEN && Math.abs(across) < CORRIDOR_HALF_WIDTH;
}

function buildRibbons(roads, hf, color, opacity = 1) {
  const verts = [];
  const idx = [];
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
      } else cur.push(p);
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
    // between the shore heights instead of dropping to sea level.
    const ys = pts.map(([x, z]) => hf.heightAt(x, z));
    for (let i = 0; i < ys.length; i++) {
      if (ys[i] > 0) continue;
      let a0 = i - 1;
      while (a0 >= 0 && ys[a0] <= 0) a0--;
      let b0 = i;
      while (b0 < ys.length && ys[b0] <= 0) b0++;
      const ya = a0 >= 0 ? ys[a0] : 4;
      const yb = b0 < ys.length ? ys[b0] : 4;
      for (let k = Math.max(a0 + 1, 0); k < Math.min(b0, ys.length); k++) {
        const t = (k - a0) / (b0 - a0);
        ys[k] = Math.max(3, ya + (yb - ya) * t);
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
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export async function build(ctx) {
  const hf = await loadHeightfield();
  const group = new THREE.Group();
  group.name = 'roads';

  const [cbd, art] = await Promise.all([
    fetch('data/roads_cbd.json').then((r) => r.json()),
    fetch('data/arterials.json').then((r) => r.json()),
  ]);

  // Arterials: majors only, muted.
  group.add(buildRibbons(art.roads, hf, 0x4c4f55));
  // CBD & lower north shore: full street grid, slightly lighter.
  group.add(buildRibbons(cbd.roads.filter((r) => r.c >= 2), hf, 0x585b60));
  group.add(buildRibbons(cbd.roads.filter((r) => r.c < 2), hf, 0x4c4f55));

  return group;
}
