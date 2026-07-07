// Inner-city suburbs around the CBD: Victorian terrace rows and high-street
// shopfront strips for Redfern/Darlington, south Surry Hills, Newtown/
// Erskineville and Glebe; the Woolloomooloo Finger Wharf (over water, so the
// OSM bake drops it); the Anzac Bridge with its cable fans + the Glebe
// Island silos; the Sydney Fish Market; the Carriageworks/Eveleigh rail
// sheds; the Sydney University quadrangle; Redfern and Newtown stations and
// St Stephen's spire.
//
// createInnerSuburbs is an "absolute" module like createNorthShore: it is
// registered at the scene origin and terrain-follows via toLocal() + the
// shared heightfield. buildings.js keeps the procedural scatter out of the
// hand-modelled precincts; roads.js cuts major roads in the Anzac Bridge
// corridor (this model supplies the deck).
import * as THREE from 'three';
import { toLocal } from '../geo.js';
import { loadHeightfield } from '../heightfield.js';
import { addWindowEmissive } from '../buildings.js';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

const M = {
  sandstone: std(0xC9AE85),
  cream: std(0xEFE6CE, { roughness: 0.7 }),
  brick: std(0x7E5147, { roughness: 0.9 }),
  brickDark: std(0x6E4A3F, { roughness: 0.9 }),
  roofSlate: std(0x5A5F66, { roughness: 0.85 }),
  roofRed: std(0x9E4A38, { roughness: 0.8 }),
  shedRoof: std(0x8A8D90, { roughness: 0.8 }),
  iron: std(0x2E3230, { roughness: 0.7 }),
  concrete: std(0x9BA0A3, { roughness: 0.8 }),
  pylon: std(0xB6B9BD, { roughness: 0.7 }),
  deck: std(0x55585E, { roughness: 0.95 }),
  cable: std(0xD8DADC, { roughness: 0.4, metalness: 0.6 }),
  silo: std(0xD5D2C8, { roughness: 0.75 }),
  steel: std(0x9A9A9A, { roughness: 0.5, metalness: 0.5 }),
  timber: std(0x8A7358, { roughness: 0.95 }),
  pile: std(0x5C4F3E, { roughness: 0.95 }),
  awning: std(0x4A5A50, { roughness: 0.8 }),
  lawn: std(0x6F8A4A, { roughness: 1 }),
  glass: std(0xAEBEC8, { roughness: 0.35, metalness: 0.4 }),
  boatWhite: std(0xF2F0E8, { roughness: 0.5 }),
  boatTrim: std(0x2F4A66, { roughness: 0.6 }),
  jacaranda: std(0x9B7EC8, { roughness: 0.95 }),
  trunk: std(0x6E5A43, { roughness: 0.95 }),
};

// Painted-terrace palette (cream, stone, rose, sage, blue-grey, brick).
const TERRACE_TINTS = [0xE8DFC9, 0xC9B8A6, 0xB0857B, 0x9AA48E, 0x8E9BA6, 0xB98F76, 0xD9C9A8];
// Eclectic high-street palette (Newtown/Crown St parapets).
const STRIP_TINTS = [0xEFE0C8, 0xB98F76, 0x9E7B66, 0x5F6B5C, 0xD9B9A0, 0x4E4A48, 0xCFC3A6, 0x7E5147];

function box(group, mat, w, h, d, x, y, z, ry = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  if (ry) mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function cyl(group, mat, rTop, rBot, h, x, y, z, segs = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function hipRoof(group, mat, w, d, h, x, y, z, ry = 0) {
  const r = Math.hypot(w, d) / 2;
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), mat);
  mesh.scale.set(w / (r * Math.SQRT2) * 1.08, 1, d / (r * Math.SQRT2) * 1.08);
  mesh.rotation.y = Math.PI / 4 + ry;
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

function strut(group, mat, ax, ay, az, bx, by, bz, r) {
  const a = new THREE.Vector3(ax, ay, az);
  const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

function rotTo(dx, dz) {
  return Math.atan2(-dz, dx);
}

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let v = Math.imul(t ^ (t >>> 15), 1 | t);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

// Distance from point to a polyline (used to keep terraces off the strips).
function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const vx = bx - ax, vz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
    best = Math.min(best, Math.hypot(x - (ax + vx * t), z - (az + vz * t)));
  }
  return best;
}

// ---------------------------------------------------------------------------
// Victorian terrace rows: instanced bodies + parapets + balcony slabs/rails +
// chimneys. Each unit sits at its own terrain height, so rows step downhill
// the way the real ones do.
// ---------------------------------------------------------------------------
const UNIT_W = 4.65;
function buildTerraces(group, hf, zones, bodyMat, avoid, stripLines) {
  const maxUnits = zones.reduce((s, z) => s + z.rows * 16, 0);
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bodyMat, maxUnits);
  const parapets = new THREE.InstancedMesh(new THREE.BoxGeometry(UNIT_W, 1.0, 0.45), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), maxUnits);
  const slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(UNIT_W - 0.35, 0.22, 2.0), M.cream, maxUnits);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(UNIT_W - 0.35, 0.9, 0.12), M.iron, maxUnits);
  const chimneys = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 1.5, 0.8), M.brick, Math.ceil(maxUnits / 2));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  let u = 0;
  let ch = 0;

  for (const zone of zones) {
    const rnd = mulberry(zone.seed);
    const C = toLocal(zone.lat, zone.lon);
    const centers = [];
    for (let a = 0; a < zone.rows * 8 && centers.length < zone.rows; a++) {
      const ang = rnd() * Math.PI * 2;
      const rad = Math.sqrt(rnd()) * zone.r;
      const cx = C.x + Math.cos(ang) * rad;
      const cz = C.z + Math.sin(ang) * rad;
      if (centers.some(([ox, oz]) => Math.hypot(cx - ox, cz - oz) < 30)) continue;
      const dir = zone.dir + (rnd() - 0.5) * 0.14;
      const alongX = Math.cos(dir), alongZ = Math.sin(dir);
      const n = 7 + Math.floor(rnd() * 9);
      // reject rows that dip into water or straddle a cliff
      const half = ((n - 1) / 2) * UNIT_W;
      const yA = hf.heightAt(cx - alongX * half, cz - alongZ * half);
      const yB = hf.heightAt(cx + alongX * half, cz + alongZ * half);
      if (yA < 1.5 || yB < 1.5 || Math.abs(yA - yB) > 14) continue;
      centers.push([cx, cz]);

      const perpX = -alongZ, perpZ = alongX;
      const side = rnd() < 0.5 ? -1 : 1;
      const rowH = 6.3 + rnd() * 1.2;
      q.setFromAxisAngle(up, rotTo(alongX, alongZ));
      for (let i = 0; i < n && u < maxUnits; i++) {
        const ux = cx + alongX * (i - (n - 1) / 2) * UNIT_W;
        const uz = cz + alongZ * (i - (n - 1) / 2) * UNIT_W;
        const y = hf.heightAt(ux, uz);
        if (y < 1.5) continue;
        if (avoid.some(([ax, az, ar]) => (ux - ax) * (ux - ax) + (uz - az) * (uz - az) < ar * ar)) continue;
        if (stripLines.some((line) => distToPolyline(ux, uz, line) < 26)) continue;
        const h = rowH + ((i * 7) % 3) * 0.15;
        const yTop = y - 0.5 + h;
        p.set(ux, y - 0.5 + h / 2, uz);
        s.set(UNIT_W + 0.05, h, 8.4);
        m.compose(p, q, s);
        bodies.setMatrixAt(u, m);
        col.setHex(TERRACE_TINTS[(i * 5 + zone.seed) % TERRACE_TINTS.length]).multiplyScalar(0.92 + rnd() * 0.16);
        bodies.setColorAt(u, col);
        // parapet + first-floor balcony on the street side, chimney behind
        p.set(ux + perpX * side * 4.0, yTop + 0.35, uz + perpZ * side * 4.0);
        m.compose(p, q, one);
        parapets.setMatrixAt(u, m);
        parapets.setColorAt(u, col);
        p.set(ux + perpX * side * 5.1, y + 3.1, uz + perpZ * side * 5.1);
        m.compose(p, q, one);
        slabs.setMatrixAt(u, m);
        p.set(ux + perpX * side * 6.0, y + 3.65, uz + perpZ * side * 6.0);
        m.compose(p, q, one);
        rails.setMatrixAt(u, m);
        if (i % 2 === 0 && ch < chimneys.count) {
          p.set(ux - perpX * side * 3.2, yTop + 0.6, uz - perpZ * side * 3.2);
          m.compose(p, q, one);
          chimneys.setMatrixAt(ch, m);
          ch++;
        }
        u++;
      }
    }
  }

  for (const inst of [bodies, parapets, slabs, rails]) {
    inst.count = u;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
  }
  chimneys.count = ch;
  chimneys.castShadow = true;
  group.add(bodies, parapets, slabs, rails, chimneys);
}

// ---------------------------------------------------------------------------
// High-street shopfront strip along a polyline: narrow Victorian parapet
// shopfronts + awnings + warm under-awning light strips (same recipe as the
// Crows Nest strip, generalised to segments and skinnier shops).
// ---------------------------------------------------------------------------
function buildStrip(group, hf, pts, lampMat, seed) {
  const rnd = mulberry(seed);
  const specs = [];
  for (let sIdx = 0; sIdx < pts.length - 1; sIdx++) {
    const [A, B] = [pts[sIdx], pts[sIdx + 1]];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const dirX = (B[0] - A[0]) / len, dirZ = (B[1] - A[1]) / len;
    const perpX = -dirZ, perpZ = dirX;
    const ry = rotTo(dirX, dirZ);
    const slots = Math.floor(len / 5.5);
    for (let i = 0; i < slots; i++) {
      for (const side of [-1, 1]) {
        if (rnd() < 0.1) continue; // laneway gaps
        const t = (i + 0.5) / slots;
        const x = A[0] + dirX * len * t + perpX * side * 10.5;
        const z = A[1] + dirZ * len * t + perpZ * side * 10.5;
        const y = hf.heightAt(x, z);
        if (y < 1.5) continue;
        specs.push({
          x, z, y, ry, side, perpX, perpZ,
          h: 6.5 + Math.floor(rnd() * 3) * 1.6,
          tint: STRIP_TINTS[Math.floor(rnd() * STRIP_TINTS.length)],
        });
      }
    }
  }
  const n = specs.length;
  if (!n) return;
  const shops = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), n);
  const awnings = new THREE.InstancedMesh(new THREE.BoxGeometry(5.3, 0.3, 3.2), M.awning, n);
  const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(4.9, 0.28, 0.5), lampMat, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  specs.forEach((sp, i) => {
    q.setFromAxisAngle(up, sp.ry);
    p.set(sp.x, sp.y - 0.6 + sp.h / 2, sp.z);
    s.set(5.55, sp.h, 11);
    m.compose(p, q, s);
    shops.setMatrixAt(i, m);
    col.setHex(sp.tint).multiplyScalar(0.92 + (i % 5) * 0.035);
    shops.setColorAt(i, col);
    const ax = sp.x - sp.perpX * sp.side * 6.9;
    const az = sp.z - sp.perpZ * sp.side * 6.9;
    p.set(ax, sp.y + 3.3, az);
    m.compose(p, q, one);
    awnings.setMatrixAt(i, m);
    p.set(ax - sp.perpX * sp.side * 1.4, sp.y + 3.0, az - sp.perpZ * sp.side * 1.4);
    m.compose(p, q, one);
    strips.setMatrixAt(i, m);
  });
  shops.instanceColor.needsUpdate = true;
  shops.castShadow = true;
  shops.receiveShadow = true;
  awnings.castShadow = true;
  group.add(shops, awnings, strips);
}

// ---------------------------------------------------------------------------
// Small brick rail station (Redfern, Newtown): cottage + twin platforms.
// ---------------------------------------------------------------------------
function buildStation(group, hf, lat, lon, ry) {
  const p = toLocal(lat, lon);
  const y = hf.heightAt(p.x, p.z);
  if (y < 1) return;
  const st = new THREE.Group();
  for (const side of [-1, 1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(64, 1.1, 4), M.concrete);
    slab.position.set(0, 0.55, side * 5.5);
    slab.receiveShadow = true;
    st.add(slab);
  }
  box(st, M.brick, 12, 3.6, 4.4, 0, 2.9, 5.5);
  hipRoof(st, M.roofRed, 13.5, 6.2, 1.9, 0, 5.8, 5.5);
  box(st, M.roofSlate, 16, 0.3, 3.6, 0, 4.2, -5.5).castShadow = false;
  for (const cx of [-6, 6]) cyl(st, M.steel, 0.09, 0.09, 3.6, cx, 2.3, -5.5, 5);
  st.position.set(p.x, y, p.z);
  st.rotation.y = ry;
  group.add(st);
}

// Small moored boat: yacht (white hull + mast) or trawler (cabin, no mast).
function buildBoat(group, x, z, ry, kind) {
  const b = new THREE.Group();
  box(b, M.boatWhite, 2.8, 1.0, 9, 0, 0.5, 0);
  if (kind === 'yacht') {
    cyl(b, M.steel, 0.05, 0.05, 10, 0, 5.5, 0.5, 5);
    box(b, M.boatWhite, 2.2, 0.7, 3.5, 0, 1.3, 1.5);
  } else {
    box(b, M.boatTrim, 2.4, 1.5, 3.2, 0, 1.7, -1.5);
    cyl(b, M.steel, 0.06, 0.06, 4, 0, 4.2, -2.5, 5);
  }
  b.position.set(x, 0, z);
  b.rotation.y = ry;
  group.add(b);
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------
export function createInnerSuburbs() {
  const g = new THREE.Group();
  g.name = 'innerSuburbs';

  const terraceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.8, metalness: 0.05,
    emissive: 0xffb066, emissiveIntensity: 0,
  });
  addWindowEmissive(terraceMat);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xF5EAD0, emissive: 0xFFD9A0, emissiveIntensity: 0, roughness: 0.5,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: 0x3A0F0F, emissive: 0xFF2A20, emissiveIntensity: 0.5, roughness: 0.4,
  });
  g.userData.setNight = (f) => {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    terraceMat.emissiveIntensity = k * 0.35;
    lampMat.emissiveIntensity = k * 1.8;
    redMat.emissiveIntensity = 0.5 + k * 2.2;
  };

  loadHeightfield().then((hf) => {
    // --- High streets ------------------------------------------------------
    const toXZ = (lat, lon) => { const p = toLocal(lat, lon); return [p.x, p.z]; };
    const kingSt = [
      toXZ(-33.8925, 151.1878), // City Rd junction
      toXZ(-33.8963, 151.1793), // Newtown station
      toXZ(-33.9015, 151.1760), // St Peters end
    ];
    const crownSt = [toXZ(-33.8867, 151.2125), toXZ(-33.8905, 151.2115)];
    const glebePointRd = [toXZ(-33.8837, 151.1922), toXZ(-33.8770, 151.1858)];
    buildStrip(g, hf, kingSt, lampMat, 11);
    buildStrip(g, hf, crownSt, lampMat, 12);
    buildStrip(g, hf, glebePointRd, lampMat, 13);

    // --- Landmark avoid circles (shared by the terrace scatter) -------------
    const uniQ = toLocal(-33.8875, 151.1873);
    const carr = toLocal(-33.8950, 151.1920);
    const stStephens = toLocal(-33.8967, 151.1747);
    const avoid = [
      [uniQ.x, uniQ.z, 140],
      [carr.x, carr.z, 180],
      [stStephens.x, stStephens.z, 45],
    ];

    // --- Terrace rows --------------------------------------------------------
    // dir = street bearing the rows run along (radians, x-east/z-south frame).
    buildTerraces(g, hf, [
      { lat: -33.8935, lon: 151.2015, r: 350, rows: 110, dir: 0.25, seed: 21 }, // Redfern/Darlington
      { lat: -33.8890, lon: 151.2120, r: 250, rows: 62, dir: 1.45, seed: 22 },  // south Surry Hills
      { lat: -33.8985, lon: 151.1815, r: 300, rows: 88, dir: 1.08, seed: 23 },  // Newtown/Erskineville
      { lat: -33.8785, lon: 151.1845, r: 260, rows: 64, dir: -0.67, seed: 24 }, // Glebe
    ], terraceMat, avoid, [kingSt, crownSt, glebePointRd]);

    // --- Woolloomooloo marina -------------------------------------------------
    // The Finger Wharf itself survives the bake as an OSM extrusion (its
    // footprint touches the seawall), so only dress it: yacht rows moored
    // along both sides of the wharf.
    {
      const A = toLocal(-33.8695, 151.2211); // shore end of the OSM wharf
      const B = toLocal(-33.8666, 151.2218); // bay end
      const len = Math.hypot(B.x - A.x, B.z - A.z);
      const dirX = (B.x - A.x) / len, dirZ = (B.z - A.z) / len;
      const ry = rotTo(dirX, dirZ);
      for (let i = 0; i < 7; i++) {
        const t = (i + 1) / 9;
        buildBoat(g, A.x + dirX * t * len - dirZ * -35, A.z + dirZ * t * len + dirX * -35, ry + 1.5 + (i % 3) * 0.1, 'yacht');
      }
      for (let i = 0; i < 3; i++) {
        const t = (i + 1.5) / 5;
        buildBoat(g, A.x + dirX * t * len - dirZ * 35, A.z + dirZ * t * len + dirX * 35, ry - 1.6 + (i % 2) * 0.12, 'yacht');
      }
    }

    // --- Anzac Bridge + Glebe Island silos -----------------------------------
    // roads.js cuts the Western Distributor in this corridor; the model
    // supplies the deck. A-frame pylons with a single-plane cable fan.
    // Abutments are the midline of the two OSM carriageways' water-crossing
    // segments in arterials.json — the deck must land exactly where the road
    // ribbons stop (heading is WNW: Glebe Island is NORTH of the Pyrmont
    // end, which an earlier version had backwards).
    {
      const E = toLocal(-33.86998, 151.18872); // Pyrmont abutment
      const W = toLocal(-33.86806, 151.18155); // Glebe Island abutment
      const len = Math.hypot(W.x - E.x, W.z - E.z);
      const dirX = (W.x - E.x) / len, dirZ = (W.z - E.z) / len;
      const ry = rotTo(dirX, dirZ);
      const deckY = 24;
      const cx = (E.x + W.x) / 2, cz = (E.z + W.z) / 2;
      box(g, M.deck, len, 1.8, 16, cx, deckY, cz, ry);
      for (const t of [0.28, 0.72]) {
        const px = E.x + dirX * len * t;
        const pz = E.z + dirZ * len * t;
        const apexY = 104;
        for (const side of [-1, 1]) {
          strut(g, M.pylon, px - dirZ * side * 13, 0, pz + dirX * side * 13, px, apexY, pz, 2.1);
        }
        strut(g, M.pylon, px - dirZ * 14, deckY - 2.6, pz + dirX * 14, px + dirZ * 14, deckY - 2.6, pz - dirX * 14, 1.5);
        // cable fan down the deck in both directions (radius fat enough to
        // survive distance rendering; hairlines sparkle into dots)
        for (let i = 1; i <= 7; i++) {
          const d = 26 + i * 17;
          const ay = apexY - 3 - i * 3.6;
          for (const s2 of [-1, 1]) {
            strut(g, M.cable, px, ay, pz, px + dirX * s2 * d, deckY + 1, pz + dirZ * s2 * d, 0.16);
          }
        }
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), redMat);
        beacon.position.set(px, apexY + 1.2, pz);
        g.add(beacon);
      }
      // approach ramps pitch down to the road ribbons at each end
      // (sgn +1 = east abutment, ramp extends back east against dir; the
      // bridge-side end lands on the box's local +x, so +z-pitch raises it)
      for (const [ex, ez, sgn] of [[E.x, E.z, 1], [W.x, W.z, -1]]) {
        const rampLen = 150;
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(rampLen, 1.6, 15), M.deck);
        ramp.rotation.order = 'YZX';
        ramp.rotation.y = ry;
        ramp.rotation.z = sgn * 0.11;
        ramp.position.set(ex - dirX * sgn * (rampLen / 2 - 8), deckY - 8.2, ez - dirZ * sgn * (rampLen / 2 - 8));
        ramp.castShadow = true;
        g.add(ramp);
      }
      // Glebe Island silos south of the west approach
      const S = toLocal(-33.8700, 151.1806);
      const sy = Math.max(hf.heightAt(S.x, S.z), 1);
      for (let i = 0; i < 10; i++) {
        const row = Math.floor(i / 5);
        cyl(g, M.silo, 4.4, 4.4, 26, S.x - 22 + (i % 5) * 9.5, sy + 13, S.z - 6 + row * 10, 10);
      }
      box(g, M.silo, 30, 5, 9, S.x - 3, sy + 28.5, S.z - 1);
    }

    // --- Sydney Fish Market (Blackwattle Bay) --------------------------------
    {
      // the model's Blackwattle Bay over-carves the shore; walk east onto
      // the Pyrmont side and anchor the market there
      const F = toLocal(-33.8731, 151.1890);
      let fx = F.x;
      while (fx < F.x + 500 && hf.heightAt(fx, F.z) < 1) fx += 10;
      fx += 34;
      const fy = Math.max(hf.heightAt(fx, F.z), 1.2);
      const ry = -0.55;
      box(g, M.concrete, 75, 7, 48, fx, fy + 3.5, F.z, ry);
      box(g, M.glass, 40, 3, 46, fx + 8, fy + 8.5, F.z + 4, ry); // clerestory
      box(g, M.cream, 50, 6, 36, fx - 30, hf.heightAt(fx - 30, F.z + 38) > 1 ? hf.heightAt(fx - 30, F.z + 38) + 3 : 4, F.z + 38, ry);
      const deck = box(g, M.timber, 90, 0.8, 10, fx - 40, 1.6, F.z - 20, ry);
      deck.castShadow = false;
      for (let i = 0; i < 4; i++) {
        buildBoat(g, fx - 62 + i * 14, F.z - 26 + (i % 2) * 5, ry + 1.55, 'trawler');
      }
    }

    // --- Carriageworks / Eveleigh rail yards ----------------------------------
    // Long parallel brick sheds beside the rail corridor + the Locomotive
    // Workshop sheds at the ATP end.
    {
      const railDirX = -0.943, railDirZ = 0.334;
      const ry = rotTo(railDirX, railDirZ);
      const perpX = -railDirZ, perpZ = railDirX;
      for (let i = 0; i < 4; i++) {
        const x = carr.x + perpX * (i - 1.5) * 26;
        const z = carr.z + perpZ * (i - 1.5) * 26;
        const y = hf.heightAt(x, z);
        if (y < 1.5) continue;
        box(g, M.brickDark, 150, 8, 20, x, y + 3.5, z, ry);
        box(g, M.shedRoof, 150, 0.6, 8, x, y + 7.9, z, ry).castShadow = false;
      }
      const atp = toLocal(-33.8942, 151.1958);
      for (let i = 0; i < 2; i++) {
        const x = atp.x + perpX * i * 32;
        const z = atp.z + perpZ * i * 32;
        const y = hf.heightAt(x, z);
        box(g, M.brickDark, 120, 9, 26, x, y + 4, z, ry);
        box(g, M.shedRoof, 120, 0.6, 10, x, y + 8.8, z, ry).castShadow = false;
      }
    }

    // --- Sydney University quadrangle -----------------------------------------
    {
      const uni = new THREE.Group();
      const qy = hf.heightAt(uniQ.x, uniQ.z);
      // four sandstone ranges around the lawn
      box(uni, M.sandstone, 96, 11, 13, 0, 5.5, -41.5);
      box(uni, M.sandstone, 96, 11, 13, 0, 5.5, 41.5);
      box(uni, M.sandstone, 13, 11, 70, -41.5, 5.5, 0);
      box(uni, M.sandstone, 13, 11, 70, 41.5, 5.5, 0);
      for (const [rx, rz, rw, rd] of [[0, -41.5, 97, 14.5], [0, 41.5, 97, 14.5], [-41.5, 0, 14.5, 71], [41.5, 0, 14.5, 71]]) {
        hipRoof(uni, M.roofSlate, rw, rd, 3.6, rx, 11, rz);
      }
      const lawn = box(uni, M.lawn, 66, 0.5, 66, 0, 0.25, 0);
      lawn.castShadow = false;
      // clocktower on the east range + corner pinnacles
      box(uni, M.sandstone, 13, 24, 13, 41.5, 12, 0);
      hipRoof(uni, M.roofSlate, 11, 11, 6, 41.5, 24, 0);
      for (const [px2, pz2] of [[36.5, -5], [46.5, -5], [36.5, 5], [46.5, 5]]) {
        cyl(uni, M.sandstone, 0.5, 0.7, 4, px2, 25, pz2, 6);
      }
      // Great Hall off the north-west corner
      box(uni, M.sandstone, 30, 13, 14, -20, 6.5, -50);
      hipRoof(uni, M.roofSlate, 31, 15, 6.5, -20, 13, -50);
      // jacaranda in the south-west corner of the lawn
      cyl(uni, M.trunk, 0.35, 0.5, 4, -22, 2, 22, 5);
      const jac = new THREE.Mesh(new THREE.IcosahedronGeometry(6, 0), M.jacaranda);
      jac.position.set(-22, 8, 22);
      jac.scale.y = 0.7;
      jac.castShadow = true;
      uni.add(jac);
      uni.position.set(uniQ.x, qy, uniQ.z);
      uni.rotation.y = 0.25;
      g.add(uni);
      // a few faculty blocks around the quad
      for (const [dx, dz, w, h, d] of [[150, 40, 46, 14, 22], [120, -90, 38, 18, 24], [-60, 120, 40, 12, 26]]) {
        const y = hf.heightAt(uniQ.x + dx, uniQ.z + dz);
        if (y > 1.5) box(g, M.sandstone, w, h, d, uniQ.x + dx, y + h / 2 - 0.5, uniQ.z + dz, 0.25);
      }
    }

    // --- St Stephen's Newtown (spire over the terrace roofs) ------------------
    {
      const y = hf.heightAt(stStephens.x, stStephens.z);
      if (y > 1.5) {
        const c = new THREE.Group();
        box(c, M.sandstone, 24, 7, 10, 0, 3.5, 0);
        hipRoof(c, M.roofSlate, 25, 11, 5, 0, 7, 0);
        box(c, M.sandstone, 7, 15, 7, 15.5, 7.5, 0);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(4.4, 14, 8), M.roofSlate);
        spire.position.set(15.5, 22, 0);
        spire.castShadow = true;
        c.add(spire);
        c.position.set(stStephens.x, y, stStephens.z);
        c.rotation.y = 2.15;
        g.add(c);
      }
    }

    // --- Stations ---------------------------------------------------------------
    buildStation(g, hf, -33.8917, 151.1983, rotTo(-0.943, 0.334)); // Redfern
    buildStation(g, hf, -33.8966, 151.1797, rotTo(-0.63, 0.78));   // Newtown
  });

  return g;
}
