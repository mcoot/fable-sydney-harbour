// Lower north shore detail: the Chatswood tower cluster + The Concourse,
// St Leonards (Forum towers, the new Pacific Hwy high-rises, Royal North
// Shore Hospital), the Crows Nest village strip, Artarmon's industrial
// estate, the two red-and-white TV masts on the Willoughby/Gore Hill ridge,
// and the Waverton foreshore (Coal Loader, HMAS Waterhen, Carradah tank
// terraces, gum-covered Balls Head / Berry Island / Badangi reserves).
//
// createNorthShore is an "absolute" module like ferries.js/createManlyExtras:
// registered at the scene origin, it places terrain-following details itself
// via toLocal() + the shared heightfield. Procedural suburb boxes are kept
// out of the hand-modelled cores by buildings.js (see NS_EXCLUDE there).
import * as THREE from 'three';
import { toLocal } from '../geo.js';
import { loadHeightfield } from '../heightfield.js';
import { addWindowEmissive } from '../buildings.js';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

const M = {
  podium: std(0x8A8F94, { roughness: 0.7 }),
  concrete: std(0x9BA0A3, { roughness: 0.8 }),
  glass: std(0xAEBEC8, { roughness: 0.35, metalness: 0.4 }),
  cream: std(0xEFE6CE, { roughness: 0.7 }),
  sandstone: std(0xC9AE85),
  brick: std(0x8F5B4A, { roughness: 0.9 }),
  roofRed: std(0x9E4A38, { roughness: 0.8 }),
  roofSlate: std(0x5A5F66, { roughness: 0.85 }),
  hospital: std(0xE8E9E4, { roughness: 0.7 }),
  hospGreen: std(0x7FA98F, { roughness: 0.7 }),
  mastRed: std(0xC03A2E, { roughness: 0.6, metalness: 0.2 }),
  mastWhite: std(0xEDEAE2, { roughness: 0.6, metalness: 0.2 }),
  steel: std(0x9A9A9A, { roughness: 0.5, metalness: 0.5 }),
  navy: std(0x8A8F94, { roughness: 0.6, metalness: 0.25 }),
  navyDark: std(0x70767C, { roughness: 0.6, metalness: 0.25 }),
  timber: std(0x8A7358, { roughness: 0.95 }),
  pile: std(0x5C4F3E, { roughness: 0.95 }),
  awning: std(0x4A5A50, { roughness: 0.8 }),
  lawn: std(0x6F8A4A, { roughness: 1 }),
  gumTrunk: std(0xC7BBA8, { roughness: 0.9 }),
  gumA: std(0x5A6E46, { roughness: 0.95 }),
  gumB: std(0x49603E, { roughness: 0.95 }),
};

// Facade tints for the instanced tower cluster (glass blues/greys, plus the
// tan precast of the Forum towers).
const TOWER_TINTS = [0x9FB4C4, 0xA9B2B8, 0x8CA3B8, 0xB4BEC6, 0x93A8B4];
const SHOP_TINTS = [0xEFE0C8, 0xD9B9A0, 0xB98F76, 0xCFC3A6, 0xE6D3B5, 0x9E7B66];
const SHED_TINTS = [0xD8D8D2, 0xC2C6CA, 0xBFC7CE, 0xE2DED2, 0xAeB4B8];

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

function hipRoof(group, mat, w, d, h, x, y, z) {
  const r = Math.hypot(w, d) / 2;
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), mat);
  mesh.scale.set(w / (r * Math.SQRT2) * 1.08, 1, d / (r * Math.SQRT2) * 1.08);
  mesh.rotation.y = Math.PI / 4;
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

// Thin member between two points (mast legs, gantry struts).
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

// rotation.y that points a box's local +x along the world direction (dx, dz).
function rotTo(dx, dz) {
  return Math.atan2(-dz, dx);
}

// Find the western shore of the model's Waverton peninsula on a given z line.
// The baked coastline is coarse (48 m cells) and over-carves Berrys Bay, so
// the real-world anchor may start in water: first walk west to find land at
// all, then cross the land body to its western shore. Returns null if the
// scan line never touches land.
function shoreWest(hf, x0, z, maxDist = 1200) {
  let x = x0;
  while (x > x0 - maxDist && hf.heightAt(x, z) < 1) x -= 10;
  if (hf.heightAt(x, z) < 1) return null;
  while (x > x0 - maxDist && hf.heightAt(x, z) >= 1) x -= 10;
  return x + 10;
}

// Nearest dry x on the given z line (east or west), nudged 20 m inland;
// null if there is no land within maxDist.
function snapToLand(hf, x, z, maxDist = 500) {
  if (hf.heightAt(x, z) >= 1) return x;
  for (let d = 10; d <= maxDist; d += 10) {
    if (hf.heightAt(x - d, z) >= 1) return x - d - 20;
    if (hf.heightAt(x + d, z) >= 1) return x + d + 20;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Instanced tower cluster: one box InstancedMesh for every high-rise on the
// lower north shore, sharing the per-storey/bay night-window shader.
// ---------------------------------------------------------------------------
function buildTowers(group, hf, specs, mat) {
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, specs.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  specs.forEach((t, i) => {
    const y = hf.heightAt(t.x, t.z);
    q.setFromAxisAngle(up, t.rot || 0);
    p.set(t.x, y - 1 + t.h / 2, t.z);
    s.set(t.w, t.h, t.d);
    m.compose(p, q, s);
    inst.setMatrixAt(i, m);
    col.setHex(t.c ?? TOWER_TINTS[i % TOWER_TINTS.length]);
    inst.setColorAt(i, col);
  });
  inst.instanceColor.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;
  group.add(inst);
}

// Mid/low-rise infill so the hand-modelled cores read dense: the procedural
// suburb scatter is excluded from these precincts entirely (buildings.js
// NS_EXCLUDE), so each precinct fills its own circle, avoiding the placed
// towers/podiums.
function infillBlocks(group, hf, mat, cx, cz, r, n, hMin, hMax, avoid, seed) {
  let t = seed >>> 0; // Mulberry32, deterministic per precinct
  const rnd = () => {
    t += 0x6d2b79f5;
    let v = Math.imul(t ^ (t >>> 15), 1 | t);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const tints = [0xb9b2a4, 0xa8a49c, 0xc4bfb0, 0x9aa0a8, 0xcfc9b8];
  let placed = 0;
  for (let i = 0; i < n * 6 && placed < n; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = Math.sqrt(rnd()) * r;
    const x = cx + Math.cos(ang) * rad;
    const z = cz + Math.sin(ang) * rad;
    if (avoid.some(([ax, az, ar]) => (x - ax) * (x - ax) + (z - az) * (z - az) < ar * ar)) continue;
    const y = hf.heightAt(x, z);
    if (y < 2) continue;
    const hgt = hMin + rnd() * (hMax - hMin);
    q.setFromAxisAngle(up, rnd() * Math.PI);
    p.set(x, y - 0.8 + hgt / 2, z);
    s.set(10 + rnd() * 14, hgt, 10 + rnd() * 14);
    m.compose(p, q, s);
    inst.setMatrixAt(placed, m);
    col.setHex(tints[i % 5]).multiplyScalar(0.9 + rnd() * 0.2);
    inst.setColorAt(placed, col);
    placed++;
  }
  inst.count = placed;
  inst.instanceColor.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;
  group.add(inst);
}

// ---------------------------------------------------------------------------
// TV mast: splayed lattice legs, red/white banded shaft, platforms, dishes,
// antenna and blinking aviation beacons (the pair on the Willoughby / Gore
// Hill ridge is the north shore's skyline signature).
// ---------------------------------------------------------------------------
function buildTvMast(group, x, y, z, beaconMat) {
  const legTopH = 42;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    strut(group, M.mastRed,
      x + Math.cos(a) * 13, y, z + Math.sin(a) * 13,
      x + Math.cos(a) * 2.4, y + legTopH, z + Math.sin(a) * 2.4, 0.55);
    // horizontal bracing ring midway up the legs
    strut(group, M.mastWhite,
      x + Math.cos(a) * 7.7, y + legTopH * 0.5, z + Math.sin(a) * 7.7,
      x + Math.cos(a + (Math.PI * 2) / 3) * 7.7, y + legTopH * 0.5,
      z + Math.sin(a + (Math.PI * 2) / 3) * 7.7, 0.3);
  }
  // banded shaft from the leg apex to 230 m
  const shaftBase = y + legTopH;
  const shaftTop = y + 230;
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const h0 = shaftBase + ((shaftTop - shaftBase) * i) / segs;
    const h1 = shaftBase + ((shaftTop - shaftBase) * (i + 1)) / segs;
    const r0 = THREE.MathUtils.lerp(2.6, 1.0, i / segs);
    const r1 = THREE.MathUtils.lerp(2.6, 1.0, (i + 1) / segs);
    cyl(group, i % 2 ? M.mastWhite : M.mastRed, r1, r0, h1 - h0, x, (h0 + h1) / 2, z, 8);
  }
  // work platforms + microwave dishes
  for (const ph of [60, 120, 170]) {
    cyl(group, M.steel, 4.6, 4.6, 1.2, x, y + ph, z, 8);
  }
  for (const [dh, da] of [[74, 0.6], [96, 2.4], [128, 4.2]]) {
    const dish = cyl(group, M.mastWhite, 1.8, 1.8, 1.2, x + Math.cos(da) * 3.4, y + dh, z + Math.sin(da) * 3.4, 8);
    dish.rotation.z = Math.PI / 2;
    dish.rotation.y = -da;
  }
  // antenna + beacons (top and mid); beaconMat blinks via userData.update
  cyl(group, M.mastWhite, 0.35, 0.5, 26, x, shaftTop + 13, z, 6);
  for (const bh of [243, 128]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(1.3, 8, 6), beaconMat);
    b.position.set(x, y + bh, z);
    group.add(b);
  }
}

// ---------------------------------------------------------------------------
// Gum planting: pale-trunked eucalypts with two irregular canopy blobs, for
// the bush headlands (Balls Head, Berry Island, Badangi).
// ---------------------------------------------------------------------------
function plantGums(group, hf, clusters) {
  const spots = [];
  clusters.forEach(({ lat, lon, r, n }, ci) => {
    const c = toLocal(lat, lon);
    // the reserves hug over-carved bays; recentre each cluster on model land
    const cx = snapToLand(hf, c.x, c.z);
    if (cx === null) return;
    c.x = cx;
    for (let i = 0; i < n; i++) {
      const h1 = Math.sin(i * 127.1 + ci * 311.7) * 0.5 + 0.5;
      const h2 = Math.sin(i * 269.5 + ci * 183.3) * 0.5 + 0.5;
      const ang = h1 * Math.PI * 2;
      const rad = Math.sqrt(h2) * r;
      const x = c.x + Math.cos(ang) * rad;
      const z = c.z + Math.sin(ang) * rad;
      if (hf.heightAt(x, z) < 1) continue;
      spots.push({ x, z, s: 1.15 + ((i * 3 + ci) % 5) * 0.13 });
    }
  });
  const n = spots.length;
  if (!n) return;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.45, 7, 5), M.gumTrunk, n);
  const lowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(3.4, 0), M.gumA, n);
  const uppers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.4, 0), M.gumB, n);
  lowers.castShadow = true;
  uppers.castShadow = true;
  const m = new THREE.Matrix4();
  spots.forEach(({ x, z, s }, i) => {
    const y = Math.max(hf.heightAt(x, z), 1);
    m.makeScale(s, s, s);
    m.setPosition(x, y + 3.5 * s, z);
    trunks.setMatrixAt(i, m);
    m.makeScale(s, s * 0.8, s);
    m.setPosition(x + 0.8 * s, y + 7.5 * s, z);
    lowers.setMatrixAt(i, m);
    m.makeScale(s, s * 0.75, s);
    m.setPosition(x - 0.6 * s, y + 9.6 * s, z - 0.5 * s);
    uppers.setMatrixAt(i, m);
  });
  group.add(trunks, lowers, uppers);
}

// ---------------------------------------------------------------------------
// Suburban rail station: brick cottage + twin platform slabs (Waverton,
// Wollstonecraft and Artarmon keep their little North Shore line stations).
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
  box(st, M.brick, 12, 3.6, 4.4, 0, 1.8 + 1.1, 5.5);
  hipRoof(st, M.roofRed, 13.5, 6.2, 1.9, 0, 4.7 + 1.1, 5.5);
  // canopy over the opposite platform
  box(st, M.roofSlate, 16, 0.3, 3.6, 0, 4.2, -5.5).castShadow = false;
  for (const cx of [-6, 6]) cyl(st, M.steel, 0.09, 0.09, 3.6, cx, 2.3, -5.5, 5);
  st.position.set(p.x, y, p.z);
  st.rotation.y = ry;
  group.add(st);
}

// Small grey minehunter/patrol vessel for the HMAS Waterhen wharf.
function buildNavyBoat(group, x, z, ry) {
  const b = new THREE.Group();
  const hull = box(b, M.navyDark, 5.4, 2.4, 26, 0, 0.6, 0);
  hull.castShadow = true;
  box(b, M.navy, 4.2, 2.2, 12, 0, 2.8, -1);
  box(b, M.navy, 3.2, 1.8, 5, 0, 4.6, -3);
  cyl(b, M.steel, 0.1, 0.1, 5, 0, 7.5, -2, 5);
  b.position.set(x, 0, z);
  b.rotation.y = ry;
  group.add(b);
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------
export function createNorthShore() {
  const g = new THREE.Group();
  g.name = 'northShore';

  // Night-driven materials, filled in once the heightfield resolves. setNight
  // and update are attached synchronously so index.js registers them.
  const towersMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.5, metalness: 0.25,
    emissive: 0xff9a3c, emissiveIntensity: 0,
  });
  addWindowEmissive(towersMat);
  const midMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.8, metalness: 0.05,
    emissive: 0xffb066, emissiveIntensity: 0,
  });
  addWindowEmissive(midMat);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xF5EAD0, emissive: 0xFFD9A0, emissiveIntensity: 0, roughness: 0.5,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x3A0F0F, emissive: 0xFF2A20, emissiveIntensity: 0.6, roughness: 0.4,
  });
  let nightF = 0;
  let tAcc = 0;
  g.userData.setNight = (f) => {
    nightF = THREE.MathUtils.clamp(f, 0, 1);
    towersMat.emissiveIntensity = nightF * 0.55;
    midMat.emissiveIntensity = nightF * 0.4;
    lampMat.emissiveIntensity = nightF * 1.8;
  };
  g.userData.update = (dt) => {
    tAcc += dt;
    const on = (tAcc % 1.5) < 0.75 ? 1 : 0.12;
    beaconMat.emissiveIntensity = (0.6 + nightF * 2.6) * on;
  };

  loadHeightfield().then((hf) => {
    const rotHwy = rotTo(-0.542, -0.841); // Pacific Hwy bearing, St Leonards

    // --- Chatswood CBD ----------------------------------------------------
    // Tower cluster around the station spine (rail runs N-S), Victoria Ave
    // heading east to The Concourse, mall podiums south of the avenue.
    const CH = toLocal(-33.7972, 151.1803);
    const chTowers = [
      [-120, -40, 30, 30, 150], [-160, 50, 28, 28, 128],
      [-60, -140, 32, 32, 142], [30, -180, 30, 30, 112],
      [90, -110, 32, 32, 158], [150, -40, 30, 30, 118],
      [210, -90, 26, 26, 96], [-40, 60, 40, 30, 72],
      [60, 40, 34, 30, 100], [-260, -30, 46, 26, 84, 0.2],
      [-300, 70, 42, 24, 66, 0.2], [-90, 210, 36, 28, 88],
      [30, 290, 34, 34, 104], [120, 350, 30, 30, 86],
      [-30, -300, 28, 28, 92], [60, -340, 26, 26, 76],
    ];

    // --- St Leonards --------------------------------------------------------
    // Forum twins over the station, the new residential trio south of the
    // highway, office slabs along the highway, RNSH campus to the west.
    const SL = toLocal(-33.8223, 151.1944);
    const slTowers = [
      [40, -70, 27, 27, 108, 0, 0xC4B49A], [95, -15, 27, 27, 124, 0, 0xC4B49A],
      [-40, 90, 32, 32, 146], [25, 135, 28, 28, 116], [-100, 150, 26, 26, 94],
      [-150, -40, 46, 24, 60, rotHwy], [-215, 30, 42, 22, 54, rotHwy],
      [120, 60, 40, 24, 48, rotHwy],
    ];

    const specs = [];
    for (const [dx, dz, w, d, h, rot, c] of chTowers) {
      specs.push({ x: CH.x + dx, z: CH.z + dz, w, d, h, rot, c });
    }
    for (const [dx, dz, w, d, h, rot, c] of slTowers) {
      specs.push({ x: SL.x + dx, z: SL.z + dz, w, d, h, rot, c });
    }
    buildTowers(g, hf, specs, towersMat);

    // Dense mid-rise infill inside the two excluded precinct circles.
    const chAvoid = chTowers.map(([dx, dz, w, d]) => [CH.x + dx, CH.z + dz, Math.max(w, d) * 0.75 + 8]);
    chAvoid.push(
      [CH.x + 30, CH.z + 90, 115], [CH.x + 90, CH.z + 380, 95],
      [CH.x, CH.z, 85], [CH.x + 314, CH.z - 134, 60]
    );
    infillBlocks(g, hf, midMat, CH.x, CH.z, 460, 130, 8, 34, chAvoid, 77);
    const slAvoid = slTowers.map(([dx, dz, w, d]) => [SL.x + dx, SL.z + dz, Math.max(w, d) * 0.75 + 8]);
    slAvoid.push(
      [SL.x + 65, SL.z - 40, 75], [SL.x - 416, SL.z - 100, 75],
      [SL.x - 486, SL.z - 40, 50], [SL.x - 380, SL.z - 180, 50]
    );
    infillBlocks(g, hf, midMat, SL.x - 184, SL.z - 26, 350, 75, 8, 26, slAvoid, 78);

    // Chatswood podiums, station hall and The Concourse.
    {
      const y = hf.heightAt(CH.x, CH.z);
      box(g, M.podium, 170, 20, 130, CH.x + 30, y + 9, CH.z + 90);          // Westfield
      box(g, M.podium, 130, 16, 110, CH.x + 90, hf.heightAt(CH.x + 90, CH.z + 380) + 7, CH.z + 380); // Chatswood Chase
      box(g, M.glass, 26, 12, 150, CH.x, y + 5, CH.z);                      // station hall over the rail
      box(g, M.concrete, 60, 8, 30, CH.x - 70, y + 3.5, CH.z + 30);         // bus interchange
      // The Concourse: curved shell fronting a lawn, fly tower behind.
      const CC = toLocal(-33.7960, 151.1837);
      const cy = hf.heightAt(CC.x, CC.z);
      const lawn = cyl(g, M.lawn, 42, 42, 0.5, CC.x - 20, cy + 0.25, CC.z, 18);
      lawn.castShadow = false;
      box(g, M.cream, 38, 14, 24, CC.x, cy + 7, CC.z);
      const shell = new THREE.Mesh(
        new THREE.CylinderGeometry(19, 19, 15, 18, 1, true, Math.PI * 0.5, Math.PI),
        M.glass
      );
      shell.position.set(CC.x - 12, cy + 7.5, CC.z);
      shell.castShadow = true;
      g.add(shell);
      box(g, M.cream, 18, 22, 16, CC.x + 8, cy + 11, CC.z + 2);             // fly tower
    }

    // St Leonards podiums + Royal North Shore Hospital.
    {
      const y = hf.heightAt(SL.x + 65, SL.z - 40);
      box(g, M.podium, 110, 14, 80, SL.x + 65, y + 6, SL.z - 40, rotHwy);   // Forum podium over the rail
      const H = { x: SL.x - 416, z: SL.z - 100 };
      const hy = hf.heightAt(H.x, H.z);
      box(g, M.hospital, 90, 40, 35, H.x, hy + 19, H.z, 0.3);               // acute services block
      box(g, M.hospGreen, 90, 2.2, 35, H.x, hy + 40, H.z, 0.3);             // roof plant band
      box(g, M.hospital, 60, 30, 28, H.x - 70, hf.heightAt(H.x - 70, H.z + 60) + 14, H.z + 60, 0.3);
      box(g, M.brick, 70, 22, 20, H.x + 36, hf.heightAt(H.x + 36, H.z - 80) + 10, H.z - 80, 0.3);
      // helipad on the acute block
      const pad = cyl(g, M.concrete, 11, 11, 0.7, H.x, hy + 41.5, H.z, 14);
      pad.castShadow = false;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 5), lampMat);
        light.position.set(H.x + Math.cos(a) * 10, hy + 42.1, H.z + Math.sin(a) * 10);
        g.add(light);
      }
    }

    // --- Crows Nest village -------------------------------------------------
    // Two-to-three storey parapet shopfronts with awnings lining Willoughby
    // Rd from the Five Ways, warm shopfront glow at night; the new metro box
    // sits on the highway a block west.
    {
      const A = toLocal(-33.8262, 151.2004); // Five Ways
      const B = toLocal(-33.8228, 151.1996); // north end of the strip
      const len = Math.hypot(B.x - A.x, B.z - A.z);
      const dirX = (B.x - A.x) / len, dirZ = (B.z - A.z) / len;
      const perpX = -dirZ, perpZ = dirX;
      const ry = rotTo(dirX, dirZ);
      const slots = Math.floor(len / 13);
      const shopSpecs = [];
      for (let i = 0; i < slots; i++) {
        for (const side of [-1, 1]) {
          const h1 = Math.sin(i * 78.233 + side * 12.9898) * 0.5 + 0.5;
          if (h1 < 0.14) continue; // laneway gaps
          const t = (i + 0.5) / slots;
          const x = A.x + dirX * len * t + perpX * side * 14;
          const z = A.z + dirZ * len * t + perpZ * side * 14;
          const y = hf.heightAt(x, z);
          if (y < 1) continue;
          shopSpecs.push({ x, z, y, side, h: 6.5 + Math.floor(h1 * 3) * 1.8, tint: SHOP_TINTS[(i * 3 + side + 7) % SHOP_TINTS.length] });
        }
      }
      const n = shopSpecs.length;
      const shopMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
      const shops = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), shopMat, n);
      const awnings = new THREE.InstancedMesh(new THREE.BoxGeometry(12, 0.35, 3.4), M.awning, n);
      const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(11, 0.3, 0.5), lampMat, n);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const col = new THREE.Color();
      shopSpecs.forEach((sp, i) => {
        p.set(sp.x, sp.y - 0.6 + sp.h / 2, sp.z);
        s.set(12.6, sp.h, 10);
        m.compose(p, q, s);
        shops.setMatrixAt(i, m);
        col.setHex(sp.tint);
        shops.setColorAt(i, col);
        // awning + light strip on the street side of the box
        const ax = sp.x - perpX * sp.side * 6.4;
        const az = sp.z - perpZ * sp.side * 6.4;
        p.set(ax, sp.y + 3.4, az);
        s.set(1, 1, 1);
        m.compose(p, q, s);
        awnings.setMatrixAt(i, m);
        p.set(ax - perpX * sp.side * 1.5, sp.y + 3.1, az - perpZ * sp.side * 1.5);
        m.compose(p, q, s);
        strips.setMatrixAt(i, m);
      });
      shops.instanceColor.needsUpdate = true;
      shops.castShadow = true;
      shops.receiveShadow = true;
      awnings.castShadow = true;
      g.add(shops, awnings, strips);

      // Crows Nest metro: long glass box angled to the highway.
      const MS = toLocal(-33.8259, 151.1972);
      const my = hf.heightAt(MS.x, MS.z);
      box(g, M.glass, 55, 13, 28, MS.x, my + 5.5, MS.z, rotHwy);
      box(g, M.concrete, 58, 1.4, 31, MS.x, my + 12.8, MS.z, rotHwy);

      // Low-rise infill around the strip (back streets of the village).
      const cnAvoid = [[MS.x, MS.z, 50]];
      for (let t = 0; t <= 1; t += 0.08) {
        cnAvoid.push([A.x + dirX * len * t, A.z + dirZ * len * t, 34]);
      }
      infillBlocks(g, hf, midMat, (A.x + B.x) / 2, (A.z + B.z) / 2, 225, 45, 4.5, 11, cnAvoid, 79);
    }

    // --- Artarmon -----------------------------------------------------------
    // Industrial estate in the flat between the freeway and the rail line:
    // loosely gridded big-box warehouses in pale greys.
    {
      const I = toLocal(-33.8095, 151.1793);
      const N = 56;
      const sheds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), N);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      const col = new THREE.Color();
      let placed = 0;
      for (let i = 0; i < N * 3 && placed < N; i++) {
        const h1 = Math.sin(i * 127.1) * 0.5 + 0.5;
        const h2 = Math.sin(i * 269.5) * 0.5 + 0.5;
        const h3 = Math.sin(i * 419.2) * 0.5 + 0.5;
        const x = I.x + (h1 - 0.5) * 720;
        const z = I.z + (h2 - 0.5) * 560;
        const y = hf.heightAt(x, z);
        if (y < 2) continue;
        const slope = Math.abs(hf.heightAt(x + 40, z) - hf.heightAt(x - 40, z)) / 80;
        if (slope > 0.18) continue;
        q.setFromAxisAngle(up, (h3 - 0.5) * 0.3);
        const hgt = 7 + h3 * 6;
        p.set(x, y - 0.8 + hgt / 2, z);
        s.set(26 + h2 * 28, hgt, 20 + h1 * 20);
        m.compose(p, q, s);
        sheds.setMatrixAt(placed, m);
        col.setHex(SHED_TINTS[i % SHED_TINTS.length]);
        sheds.setColorAt(placed, col);
        placed++;
      }
      sheds.count = placed;
      sheds.instanceColor.needsUpdate = true;
      sheds.castShadow = true;
      sheds.receiveShadow = true;
      g.add(sheds);
    }

    // --- TV masts on the ridge ----------------------------------------------
    {
      const gore = toLocal(-33.8180, 151.1840);
      buildTvMast(g, gore.x, hf.heightAt(gore.x, gore.z), gore.z, beaconMat);
      const tcn = toLocal(-33.8043, 151.1976);
      buildTvMast(g, tcn.x, hf.heightAt(tcn.x, tcn.z), tcn.z, beaconMat);
    }

    // --- Waverton foreshore ---------------------------------------------------
    // Coal Loader platform on Balls Head Bay: long concrete deck against the
    // shore with a gantry and a finger wharf out into the bay.
    {
      const z = toLocal(-33.8448, 151.1950).z;
      const x0 = toLocal(-33.8448, 151.1950).x;
      const shoreX = shoreWest(hf, x0, z);
      if (shoreX !== null) {
        // deck height follows the shore, not the slope 24 m inland (the model
        // hillside is steep here); the mass sinks into the hill behind
        const py = Math.min(Math.max(hf.heightAt(shoreX + 12, z), 2), 9);
        box(g, M.sandstone, 40, py + 2, 95, shoreX + 24, (py + 2) / 2, z);  // platform mass
        box(g, M.concrete, 42, 1, 97, shoreX + 24, py + 2.4, z).castShadow = false;
        // gantry across the platform + finger wharf out into the bay
        for (const gz of [z - 25, z + 20]) {
          strut(g, M.steel, shoreX + 8, py + 2.9, gz, shoreX + 8, py + 12, gz, 0.35);
          strut(g, M.steel, shoreX + 40, py + 2.9, gz, shoreX + 40, py + 12, gz, 0.35);
          strut(g, M.steel, shoreX + 8, py + 12, gz, shoreX + 40, py + 12, gz, 0.3);
        }
        const deck = box(g, M.timber, 8, 0.5, 60, shoreX - 12, 1.6, z);
        deck.castShadow = false;
        for (let i = 0; i < 6; i++) {
          cyl(g, M.pile, 0.25, 0.25, 3.5, shoreX - 15, 0.6, z - 25 + i * 10, 6);
          cyl(g, M.pile, 0.25, 0.25, 3.5, shoreX - 9, 0.6, z - 25 + i * 10, 6);
        }
        // Carradah Park tank terraces on the slope above the loader.
        const tx = shoreX + 75;
        const tz = z - 70;
        const ty = hf.heightAt(tx, tz);
        if (ty > 2) {
          cyl(g, M.sandstone, 16, 16, 2.6, tx, ty + 1.3, tz, 18);
          cyl(g, M.lawn, 15.2, 15.2, 2.8, tx, ty + 1.4, tz, 18).castShadow = false;
          const sy = hf.heightAt(tx + 28, tz - 26);
          if (sy > 2) cyl(g, M.sandstone, 11, 11, 2.6, tx + 28, sy + 1.3, tz - 26, 18);
        }
      }
    }

    // HMAS Waterhen: concrete wharf, drill shed, two grey boats alongside.
    {
      const z = toLocal(-33.8412, 151.1950).z;
      const x0 = toLocal(-33.8412, 151.1950).x;
      const shoreX = shoreWest(hf, x0, z);
      if (shoreX !== null) {
        box(g, M.concrete, 16, 1.2, 70, shoreX - 4, 1.6, z).castShadow = false;
        box(g, M.navy, 12, 6, 22, shoreX + 8, Math.max(hf.heightAt(shoreX + 8, z), 2) + 3, z + 18);
        buildNavyBoat(g, shoreX - 16, z - 12, Math.PI / 24);
        buildNavyBoat(g, shoreX - 16, z + 20, -Math.PI / 36);
      }
    }

    // Bush headlands: Balls Head, Berry Island, Badangi Reserve.
    // Cluster centres sit on the MODEL's headland (its coastline erodes the
    // real Balls Head tip); the per-spot water filter trims the edges.
    plantGums(g, hf, [
      { lat: -33.8465, lon: 151.1946, r: 140, n: 60 },
      { lat: -33.8483, lon: 151.1962, r: 130, n: 40 },
      { lat: -33.8422, lon: 151.1928, r: 60, n: 24 },
      { lat: -33.8385, lon: 151.1900, r: 70, n: 20 },
    ]);

    // --- Little North Shore line stations -------------------------------------
    buildStation(g, hf, -33.8380, 151.1936, rotHwy);          // Waverton
    buildStation(g, hf, -33.8330, 151.1912, rotHwy);          // Wollstonecraft
    buildStation(g, hf, -33.8088, 151.1856, rotTo(-0.2, -1)); // Artarmon
  });

  return g;
}
