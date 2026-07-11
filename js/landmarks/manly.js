// Manly and North Head: the ferry wharf, St Patrick's Seminary on the hill,
// the Corso paving (its shopfronts are real OSM footprints), the surf clubs
// and Norfolk pine rows along the beaches, Fairy Bower (walkway + rock
// pool), Shelly Beach (kiosk, palms, kayaks), the Quarantine Station, the
// North Head lookout — and two residents: a shark doing slow laps of the
// Fairy Bower cove, and a migrating humpback cruising off the Heads
// (say hi to both).
//
// createManlyWharf / createStPatricks follow the standard placed-landmark
// contract. createManlyExtras is an "absolute" module like ferries.js: it is
// registered at the scene origin and positions terrain-following details
// itself via toLocal() + the shared heightfield. The Corso and the Shelly
// Beach sand sit on pads flattened by js/terrainedits.js.
import * as THREE from 'three';
import { toLocal } from '../geo.js';
import { loadHeightfield } from '../heightfield.js';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

const M = {
  cream: std(0xEFE6CE, { roughness: 0.7 }),
  white: std(0xF2EFE6, { roughness: 0.6 }),
  sandstone: std(0xC9AE85),
  roofGreen: std(0x3F6B52, { roughness: 0.8 }),
  roofRed: std(0x9E4A38, { roughness: 0.8 }),
  roofSlate: std(0x5A5F66, { roughness: 0.85 }),
  timber: std(0x8A7358, { roughness: 0.95 }),
  pile: std(0x5C4F3E, { roughness: 0.95 }),
  steel: std(0x9A9A9A, { roughness: 0.5, metalness: 0.5 }),
  pine: std(0x2C4A2E, { roughness: 0.95 }),
  pineDark: std(0x233D26, { roughness: 0.95 }),
  trunk: std(0x6E5A43, { roughness: 0.95 }),
  sign: std(0xD8494A, { roughness: 0.6 }),
  paving: std(0xCFC7B4, { roughness: 0.95 }),
  palm: std(0x3E6B35, { roughness: 0.95 }),
  lawn: std(0x6F8A4A, { roughness: 1 }),
  poolAqua: std(0x7FC4C9, { roughness: 0.25, metalness: 0.1 }),
  flagRed: std(0xD8494A, { roughness: 0.7 }),
  flagYellow: std(0xF2C14E, { roughness: 0.7 }),
  sharkGrey: std(0x7A8994, { roughness: 0.55 }),
  sharkBelly: std(0xE9EFF1, { roughness: 0.55 }),
};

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
  // 45° baked into the geometry: object scale applies before rotation, so
  // scaling a rotated mesh would stretch the roof along the diagonal.
  const geo = new THREE.ConeGeometry(r, h, 4);
  geo.rotateY(Math.PI / 4);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(w / (r * Math.SQRT2) * 1.08, 1, d / (r * Math.SQRT2) * 1.08);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Manly Wharf — the big cream ferry wharf with its arched harbourside gable
// (jetty runs along -z; heading in index.js points it into the cove)
// ---------------------------------------------------------------------------
export function createManlyWharf() {
  const g = new THREE.Group();
  g.name = 'manlyWharf';

  // Long deck over the water on piles.
  const deckLen = 90;
  const deck = box(g, M.timber, 26, 0.6, deckLen, 0, 1.3, -deckLen / 2 + 4);
  deck.castShadow = false;
  const pileGeo = new THREE.CylinderGeometry(0.25, 0.25, 4, 6);
  const piles = new THREE.InstancedMesh(pileGeo, M.pile, 24);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 12; i++) {
    const z = -2 - (i * (deckLen - 10)) / 11;
    m.makeTranslation(-11, -0.6, z);
    piles.setMatrixAt(i * 2, m);
    m.makeTranslation(11, -0.6, z);
    piles.setMatrixAt(i * 2 + 1, m);
  }
  g.add(piles);

  // Main wharf hall with a long shallow hip roof.
  box(g, M.cream, 22, 5.5, 55, 0, 4.3, -35);
  hipRoof(g, M.roofGreen, 23.5, 57, 4.2, 0, 7.05, -35);

  // The famous semicircular harbour-face gable with its red rim.
  const arcRim = new THREE.Mesh(
    new THREE.CylinderGeometry(7.5, 7.5, 1.2, 16, 1, false, 0, Math.PI),
    M.sign
  );
  arcRim.rotation.z = Math.PI / 2;
  arcRim.rotation.y = Math.PI / 2;
  arcRim.position.set(0, 7.2, -63);
  g.add(arcRim);
  const arcFace = new THREE.Mesh(
    new THREE.CylinderGeometry(6.6, 6.6, 0.6, 16, 1, false, 0, Math.PI),
    M.cream
  );
  arcFace.rotation.z = Math.PI / 2;
  arcFace.rotation.y = Math.PI / 2;
  arcFace.position.set(0, 7.2, -62.6);
  g.add(arcFace);

  // Side ferry berths: two narrow finger jetties with dolphin pile clusters.
  for (const side of [-1, 1]) {
    box(g, M.timber, 4, 0.5, 34, side * 17, 1.2, -55).castShadow = false;
    for (const z of [-44, -58, -70]) {
      cyl(g, M.pile, 0.5, 0.5, 4.5, side * 20, 0.7, z, 6);
    }
  }

  // Night lighting along the deck edges.
  const lamp = new THREE.MeshStandardMaterial({
    color: 0xF5EAD0, emissive: new THREE.Color(0xFFD9A0), emissiveIntensity: 0, roughness: 0.5,
  });
  for (const z of [-12, -30, -48, -62]) {
    for (const side of [-1, 1]) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), lamp);
      bulb.position.set(side * 10.5, 4.6, z);
      g.add(bulb);
      cyl(g, M.steel, 0.05, 0.05, 3, side * 10.5, 3, z, 5);
    }
  }

  g.userData.setNight = (f) => {
    lamp.emissiveIntensity = THREE.MathUtils.clamp(f, 0, 1) * 1.8;
  };
  g.userData.setNight(0);
  return g;
}

// ---------------------------------------------------------------------------
// St Patrick's Seminary — the grand sandstone college on the Manly hill
// (long facade faces -z / the heading set in index.js)
// ---------------------------------------------------------------------------
export function createStPatricks() {
  const g = new THREE.Group();
  g.name = 'stPatricks';

  // Main range: long three-storey sandstone block.
  box(g, M.sandstone, 84, 12, 13, 0, 6, 0);
  hipRoof(g, M.roofSlate, 85, 14, 4, 0, 12, 0);

  // Central tower with steep pyramid roof + finial.
  box(g, M.sandstone, 11, 20, 12, 0, 10, -1);
  hipRoof(g, M.roofSlate, 11.5, 12.5, 7, 0, 20, -1);
  cyl(g, M.steel, 0.06, 0.06, 3, 0, 28.5, -1, 5);

  // End pavilions, slightly proud of the facade.
  for (const side of [-1, 1]) {
    box(g, M.sandstone, 15, 14, 15, side * 36, 7, -0.5);
    hipRoof(g, M.roofSlate, 16, 16, 5.5, side * 36, 14, -0.5);
  }

  // Chapel wing behind (+z).
  box(g, M.sandstone, 10, 9, 22, 18, 4.5, 16);
  hipRoof(g, M.roofSlate, 11, 23, 4, 18, 9, 16);

  // Terraced front lawn.
  const lawn = box(g, std(0x6F8A4A, { roughness: 1 }), 90, 1, 26, 0, -0.5, -20);
  lawn.castShadow = false;

  return g;
}

// ---------------------------------------------------------------------------
// Manly extras (absolute module): Norfolk pine rows, Quarantine Station,
// North Head lookout. Terrain-following via the shared heightfield, so the
// group is registered at the scene origin and fills itself asynchronously.
// ---------------------------------------------------------------------------

// One Norfolk pine = 1 trunk instance + 2 stacked cone tiers. The tall dark
// narrow silhouette is the recognisable part.
function plantPines(group, hf, spots) {
  const n = spots.length;
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.4, 6, 5);
  const tierAGeo = new THREE.ConeGeometry(3.2, 10, 7);
  const tierBGeo = new THREE.ConeGeometry(2.0, 9, 7);
  const trunks = new THREE.InstancedMesh(trunkGeo, M.trunk, n);
  const tiersA = new THREE.InstancedMesh(tierAGeo, M.pine, n);
  const tiersB = new THREE.InstancedMesh(tierBGeo, M.pineDark, n);
  tiersA.castShadow = true;
  tiersB.castShadow = true;
  const m = new THREE.Matrix4();
  spots.forEach(({ x, z, s }, i) => {
    const y = Math.max(hf.heightAt(x, z), 1);
    m.makeScale(s, s, s);
    m.setPosition(x, y + 3 * s, z);
    trunks.setMatrixAt(i, m);
    m.makeScale(s, s, s);
    m.setPosition(x, y + (4 + 5) * s, z);
    tiersA.setMatrixAt(i, m);
    m.makeScale(s, s, s);
    m.setPosition(x, y + (10 + 4.5) * s, z);
    tiersB.setMatrixAt(i, m);
  });
  group.add(trunks, tiersA, tiersB);
}

// The Corso: Manly's pedestrian mall from the wharf to the ocean beach.
// Just the paved spine — the shopfronts either side are real OSM footprints
// now (terrain is pre-flattened by the manlyCorso edit).
function buildCorso(group, hf) {
  const A = toLocal(-33.7995, 151.2851); // wharf end
  const B = toLocal(-33.7970, 151.2878); // beach end
  const len = Math.hypot(B.x - A.x, B.z - A.z);
  const dirX = (B.x - A.x) / len, dirZ = (B.z - A.z) / len;
  const ry = Math.atan2(-dirZ, dirX);

  const paving = box(group, M.paving, len + 8, 0.35,
    22, A.x + dirX * len * 0.5, hf.heightAt(A.x + dirX * len * 0.5, A.z + dirZ * len * 0.5) + 0.25,
    A.z + dirZ * len * 0.5, ry);
  paving.castShadow = false;
}

// Surf life saving club: white parapet block facing the beach, with the
// red-and-yellow patrol flags planted on the sand in front.
function buildSurfClub(group, hf, lat, lon, facing) {
  const p = toLocal(lat, lon);
  const y = hf.heightAt(p.x, p.z);
  if (y < 1) return;
  const c = new THREE.Group();
  box(c, M.white, 20, 5, 11, 0, 2.5, 0);
  box(c, M.white, 21, 1, 12, 0, 5.3, 0); // parapet cap
  box(c, M.roofRed, 20.4, 0.9, 0.4, 0, 4.2, -5.6); // beach-face band
  box(c, M.timber, 16, 0.4, 4, 0, 1.4, -7.5).castShadow = false; // deck
  cyl(c, M.steel, 0.06, 0.06, 7, 8, 8.2, -4, 5); // flagpole on the roof
  box(c, M.flagYellow, 1.6, 1, 0.05, 8.9, 10.6, -4);
  c.position.set(p.x, y, p.z);
  c.rotation.y = facing;
  group.add(c);
  // patrol flags on the beach, seaward of the club
  const seaX = Math.sin(facing), seaZ = -Math.cos(facing);
  for (const off of [-14, 14]) {
    const fx = p.x + seaX * 26 + -seaZ * off;
    const fz = p.z + seaZ * 26 + seaX * off;
    const fy = Math.max(hf.heightAt(fx, fz), 0.5);
    cyl(group, M.steel, 0.05, 0.05, 3, fx, fy + 1.5, fz, 4);
    box(group, M.flagRed, 0.9, 0.35, 0.04, fx + 0.45, fy + 2.8, fz);
    box(group, M.flagYellow, 0.9, 0.35, 0.04, fx + 0.45, fy + 2.45, fz);
  }
}

// Fairy Bower: the shoreline walkway from South Steyne around to Shelly
// Beach, and the little triangular rock pool at the water's edge.
function buildFairyBower(group, hf) {
  const pts = [
    [-33.8006, 151.2887], [-33.8013, 151.2909], [-33.8016, 151.2929],
    [-33.8010, 151.2949], [-33.8004, 151.2961],
  ].map(([la, lo]) => toLocal(la, lo));
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    // short overlapping segments so the path hugs the sloping bluff instead
    // of see-sawing into it (long boxes bury their downhill/uphill ends)
    const steps = Math.ceil(len / 11);
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      const mx = a.x + (b.x - a.x) * (t0 + t1) / 2;
      const mz = a.z + (b.z - a.z) * (t0 + t1) / 2;
      const my = hf.heightAt(mx, mz);
      if (my < 0.5) continue; // never plank across open water
      const seg = box(group, M.paving, len / steps + 2.5, 0.5, 3.2, mx, my + 0.2, mz,
        Math.atan2(-(b.z - a.z), b.x - a.x));
      seg.castShadow = false;
    }
  }
  // Rock pool: walk seaward (NNE) from the bower point and keep the last
  // spot that is genuinely low shore (not the bluff top, not open water),
  // so the pool perches on the waterline.
  const P = toLocal(-33.8014, 151.2938);
  let px = P.x, pz = P.z;
  for (let s = 0, x = P.x, z = P.z; s < 130; s++) {
    x += 2 * 0.45; z -= 2 * 0.89; // toward the cove
    const h = hf.heightAt(x, z);
    if (h < 0.3) break;
    if (h < 2.2) { px = x; pz = z; }
  }
  const pool = new THREE.Shape();
  pool.moveTo(-9, 0); pool.lineTo(9, -2); pool.lineTo(2, 12); pool.closePath();
  const water = new THREE.Mesh(new THREE.ShapeGeometry(pool), M.poolAqua);
  water.rotation.x = -Math.PI / 2;
  water.position.set(px, 0.55, pz);
  group.add(water);
  for (const [ax, az, bx, bz] of [[-9, 0, 9, -2], [9, -2, 2, 12], [2, 12, -9, 0]]) {
    const lx = Math.hypot(bx - ax, bz - az);
    const rim = box(group, M.white, lx, 0.7, 0.8, px + (ax + bx) / 2, 0.5, pz + (az + bz) / 2,
      Math.atan2(-(bz - az), bx - ax));
    rim.castShadow = false;
  }
}

// Shelly Beach: kiosk, palms, lawn and beached kayaks on the sand pad the
// shellyBeach terrain edit provides.
function buildShellyBeach(group, hf) {
  const K = toLocal(-33.80065, 151.29655); // kiosk (the Boathouse)
  const ky = Math.max(hf.heightAt(K.x, K.z), 1.8);
  const kiosk = new THREE.Group();
  box(kiosk, M.white, 16, 4, 10, 0, 2, 0);
  hipRoof(kiosk, M.roofGreen, 17.5, 11.5, 2.6, 0, 4, 0);
  box(kiosk, M.timber, 20, 0.35, 6, 0, 0.9, -8).castShadow = false; // deck
  kiosk.position.set(K.x, ky, K.z);
  kiosk.rotation.y = -0.9; // face the cove
  group.add(kiosk);

  const lawn = box(group, M.lawn, 30, 0.5, 22, K.x + 24, ky + 0.1, K.z + 14, -0.9);
  lawn.castShadow = false;

  // palms behind the sand + a couple of pines up the slope
  const palmSpots = [[18, -12], [30, -2], [40, 12], [10, 24], [26, 28]];
  for (const [ox, oz] of palmSpots) {
    const x = K.x + ox, z = K.z + oz;
    const y = hf.heightAt(x, z);
    if (y < 1) continue;
    cyl(group, M.trunk, 0.18, 0.28, 5.5, x, y + 2.75, z, 5);
    const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 0), M.palm);
    canopy.scale.y = 0.55;
    canopy.position.set(x, y + 5.9, z);
    canopy.castShadow = true;
    group.add(canopy);
  }

  // kayaks pulled up on the sand
  const kayakMats = [M.sign, M.flagYellow, M.poolAqua];
  for (let i = 0; i < 3; i++) {
    const x = K.x - 14 - i * 5, z = K.z - 4 + (i % 2) * 6;
    const y = Math.max(hf.heightAt(x, z), 1.8);
    box(group, kayakMats[i], 0.8, 0.35, 4.2, x, y + 0.25, z, 0.6 + i * 0.5);
  }
}

// ---------------------------------------------------------------------------
// The Shelly Beach shark 🦈 — a friendly local doing slow laps of the Fairy
// Bower cove, back and dorsal fin above the water, with an occasional
// breach. Easter egg: not on any fly-to list; you have to spot the fin.
// ---------------------------------------------------------------------------
function buildShark(group, hf) {
  const s = new THREE.Group();
  s.name = 'shellyShark';
  s.scale.setScalar(1.5); // ~8 m local — big enough to spot from a fly-by

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9), M.sharkGrey);
  body.scale.set(1.05, 0.85, 2.6);
  body.castShadow = true;
  s.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.94, 12, 9), M.sharkBelly);
  belly.scale.set(1.0, 0.8, 2.45);
  belly.position.y = -0.28;
  s.add(belly);

  const finShape = new THREE.Shape();
  finShape.moveTo(-0.9, 0);
  finShape.lineTo(0.9, 0);
  finShape.quadraticCurveTo(0.5, 0.6, -0.15, 1.5);
  finShape.quadraticCurveTo(-0.55, 0.8, -0.9, 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.16, bevelEnabled: false });
  const dorsal = new THREE.Mesh(finGeo, M.sharkGrey);
  dorsal.rotation.y = Math.PI / 2;
  dorsal.position.set(0.08, 0.6, 0.2);
  dorsal.castShadow = true;
  s.add(dorsal);
  const tail = new THREE.Mesh(finGeo, M.sharkGrey);
  tail.rotation.y = Math.PI / 2;
  tail.scale.set(0.8, 1.15, 1);
  tail.position.set(0.08, 0.1, 2.45);
  s.add(tail);
  for (const side of [-1, 1]) { // pectoral fins
    const pec = new THREE.Mesh(finGeo, M.sharkGrey);
    pec.rotation.y = Math.PI / 2;
    pec.rotation.x = side * 2.1;
    pec.position.set(side * 0.75, -0.3, -0.4);
    s.add(pec);
  }
  for (const side of [-1, 1]) { // friendly googly eyes
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), M.sharkBelly);
    white.position.set(side * 0.62, 0.28, -1.75);
    s.add(white);
    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 6, 5),
      new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.35 })
    );
    pupil.position.set(side * 0.7, 0.3, -1.86);
    s.add(pupil);
  }

  // Lap circuit: centre of the cove between Manly and Shelly, radius shrunk
  // until the whole loop is comfortably in the model's water.
  const C = toLocal(-33.7993, 151.2953);
  let radius = 90;
  const inWater = (r) => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (hf.heightAt(C.x + Math.cos(a) * r, C.z + Math.sin(a) * r) > -0.5) return false;
    }
    return true;
  };
  while (radius > 30 && !inWater(radius)) radius -= 10;

  let t = Math.random() * 20;
  const BREACH_PERIOD = 26; // seconds between jumps
  const BREACH_LEN = 1.7;
  s.userData.swim = (dt) => {
    t += dt;
    const ang = t * 0.11; // ~57 s per lap
    s.position.set(C.x + Math.cos(ang) * radius, -0.55, C.z + Math.sin(ang) * radius);
    // face along the velocity (tangent) — model forward is -z
    const vx = -Math.sin(ang), vz = Math.cos(ang);
    s.rotation.set(0, Math.atan2(-vx, -vz), Math.sin(t * 2.6) * 0.05);
    const phase = t % BREACH_PERIOD;
    if (phase < BREACH_LEN) {
      const p = phase / BREACH_LEN;
      s.position.y = -0.55 + Math.sin(p * Math.PI) * 3.4;
      s.rotation.x = -Math.cos(p * Math.PI) * 0.55; // nose up, then dive
    } else {
      s.position.y = -0.55 + Math.sin(t * 0.9) * 0.25; // idle bob
    }
  };
  group.add(s);
  return s;
}

// ---------------------------------------------------------------------------
// The North Head humpback 🐋 — winter is whale season on the east coast, and
// one of the migrating locals cruises a wide loop off the Heads: mostly a
// dark back and dorsal hump, a spout when it surfaces, and every minute or
// so a full breach. Easter egg: like the shark, you have to spot it.
// ---------------------------------------------------------------------------
function buildWhale(group, hf) {
  const whaleGrey = std(0x3E4C58, { roughness: 0.6 });
  const whaleWhite = std(0xDCE5E8, { roughness: 0.6 });

  const w = new THREE.Group();
  w.name = 'northHeadWhale';
  w.scale.setScalar(3.4); // ~16 m — humpback-sized

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9), whaleGrey);
  body.scale.set(1.0, 0.78, 2.4);
  body.castShadow = true;
  w.add(body);
  const throat = new THREE.Mesh(new THREE.SphereGeometry(0.92, 12, 9), whaleWhite);
  throat.scale.set(0.9, 0.62, 2.15);
  throat.position.y = -0.34; // keep the surfacing back dark, belly white
  w.add(throat);
  // dorsal hump + knobbly rostrum
  const hump = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), whaleGrey);
  hump.scale.set(0.7, 0.8, 1.2);
  hump.position.set(0, 0.72, 0.55);
  w.add(hump);
  // long white pectorals — the humpback signature
  for (const side of [-1, 1]) {
    const pec = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.09, 0.5), whaleWhite);
    pec.position.set(side * 1.55, -0.25, -0.55);
    pec.rotation.z = side * 0.35;
    pec.rotation.y = side * -0.4;
    pec.castShadow = true;
    w.add(pec);
  }
  // tail stock + flukes
  const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.5, 1.4, 8), whaleGrey);
  stock.rotation.x = Math.PI / 2;
  stock.position.set(0, 0.1, 2.7);
  w.add(stock);
  for (const side of [-1, 1]) {
    const fluke = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.75), whaleGrey);
    fluke.position.set(side * 0.8, 0.15, 3.35);
    fluke.rotation.y = side * 0.45;
    fluke.castShadow = true;
    w.add(fluke);
  }
  // spout: translucent cone, puffed on surfacing
  const spoutMat = new THREE.MeshBasicMaterial({
    color: 0xEAF4F6, transparent: true, opacity: 0, depthWrite: false,
  });
  const spout = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 8), spoutMat);
  spout.position.set(0, 1.1, -0.9);
  w.add(spout);

  // Cruise loop off the Heads: pick the first centre whose circle is all
  // ocean in the model (the baked coastline is coarse out here).
  const candidates = [[-33.8260, 151.3060], [-33.8300, 151.3120], [-33.8210, 151.3150]];
  let C = toLocal(candidates[0][0], candidates[0][1]);
  let radius = 260;
  const allWater = (c, r) => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (hf.heightAt(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r) > -1) return false;
    }
    return true;
  };
  outer: for (const [la, lo] of candidates) {
    const c = toLocal(la, lo);
    for (let r = 260; r >= 120; r -= 35) {
      if (allWater(c, r)) { C = c; radius = r; break outer; }
    }
  }

  let t = Math.random() * 40;
  const SURFACE_PERIOD = 13, SPOUT_LEN = 2.2;
  const BREACH_PERIOD = 61, BREACH_LEN = 2.6;
  w.userData.swim = (dt) => {
    t += dt;
    const ang = t * 0.045; // ~2.3 min per lap, unhurried
    w.position.set(C.x + Math.cos(ang) * radius, -2.6, C.z + Math.sin(ang) * radius);
    const vx = -Math.sin(ang), vz = Math.cos(ang);
    w.rotation.set(0, Math.atan2(-vx, -vz), 0);

    const bPhase = t % BREACH_PERIOD;
    if (bPhase < BREACH_LEN) {
      // full breach: launch nose-first, twist, crash back
      const p = bPhase / BREACH_LEN;
      w.position.y = -2.6 + Math.sin(p * Math.PI) * 9;
      w.rotation.x = -Math.sin(p * Math.PI) * 1.1;
      w.rotation.z = p * 1.4;
      spoutMat.opacity = 0;
      return;
    }
    // regular surfacing with a spout
    const sPhase = t % SURFACE_PERIOD;
    if (sPhase < SPOUT_LEN) {
      const p = sPhase / SPOUT_LEN;
      w.position.y = -2.6 + Math.sin(p * Math.PI) * 1.9;
      spoutMat.opacity = Math.sin(p * Math.PI) * 0.75;
      spout.scale.setScalar(0.6 + p * 1.5);
    } else {
      spoutMat.opacity = 0;
      w.position.y = -2.6 + Math.sin(t * 0.7) * 0.3;
    }
  };
  group.add(w);
  return w;
}

export function createManlyExtras() {
  const g = new THREE.Group();
  g.name = 'manlyExtras';

  // The animation hook must exist synchronously (index.js reads it right
  // after the factory returns); the async terrain load fills it in.
  const swimmers = [];
  g.userData.update = (dt) => {
    for (const swim of swimmers) swim(dt);
  };

  loadHeightfield().then((hf) => {
    buildCorso(g, hf);
    buildSurfClub(g, hf, -33.8007, 151.2872, Math.PI / 2 + 0.25); // South Steyne
    buildSurfClub(g, hf, -33.7946, 151.2898, Math.PI / 2 + 0.1); // North Steyne
    buildFairyBower(g, hf);
    buildShellyBeach(g, hf);
    const shark = buildShark(g, hf);
    swimmers.push(shark.userData.swim);
    const whale = buildWhale(g, hf);
    swimmers.push(whale.userData.swim);

    // --- Norfolk pines along Manly Beach (the Steyne) --------------------
    const beachSpots = [];
    const a = toLocal(-33.79825, 151.28800); // north end of the surviving strip
    const b = toLocal(-33.80195, 151.28640); // south end near the Corso
    const count = 24;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const jitter = Math.sin(i * 12.9898) * 4;
      const x = a.x + (b.x - a.x) * t + jitter * 0.4;
      const z = a.z + (b.z - a.z) * t + jitter * 0.3;
      if (hf.heightAt(x, z) < 1) continue; // skip eroded/water cells
      beachSpots.push({ x, z, s: 0.9 + ((i * 7) % 5) * 0.06 });
    }
    // Short row along the harbour cove near the wharf.
    const c = toLocal(-33.80070, 151.28510);
    const d = toLocal(-33.79920, 151.28610);
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const x = c.x + (d.x - c.x) * t;
      const z = c.z + (d.z - c.z) * t;
      if (hf.heightAt(x, z) < 1) continue;
      beachSpots.push({ x, z, s: 0.8 + ((i * 5) % 4) * 0.07 });
    }
    // North Steyne extension up toward Queenscliff.
    const e = toLocal(-33.79720, 151.28860);
    const f = toLocal(-33.79300, 151.28980);
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const jitter = Math.sin(i * 7.13) * 3;
      const x = e.x + (f.x - e.x) * t + jitter * 0.4;
      const z = e.z + (f.z - e.z) * t + jitter * 0.3;
      if (hf.heightAt(x, z) < 1) continue;
      beachSpots.push({ x, z, s: 0.85 + ((i * 3) % 4) * 0.06 });
    }
    plantPines(g, hf, beachSpots);

    // --- Quarantine Station, inner North Head ----------------------------
    // Start in the harbour and walk east until the model's terrain rises
    // out of the water, then terrace cottages up the slope from that shore.
    {
      const start = toLocal(-33.8205, 151.2860);
      let shoreX = start.x + 700; // fallback: known land on the headland
      for (let x = start.x; x < start.x + 1500; x += 12) {
        if (hf.heightAt(x, start.z) >= 1) { shoreX = x + 12; break; }
      }
      const rows = [
        [shoreX + 20, start.z - 40], [shoreX + 55, start.z + 10],
        [shoreX + 40, start.z + 60], [shoreX + 95, start.z - 20],
        [shoreX + 130, start.z + 45], [shoreX + 90, start.z + 90],
        [shoreX + 170, start.z + 15], [shoreX + 150, start.z - 60],
      ];
      rows.forEach(([x, z], i) => {
        const y = hf.heightAt(x, z);
        if (y < 1) return;
        const w = 9 + (i % 3) * 3;
        const dEpth = 6 + (i % 2) * 2;
        const wallH = 3;
        const c2 = new THREE.Group();
        box(c2, M.white, w, wallH, dEpth, 0, wallH / 2, 0);
        hipRoof(c2, M.roofRed, w + 0.8, dEpth + 0.8, 1.8, 0, wallH, 0);
        c2.position.set(x, y, z);
        c2.rotation.y = (i % 5) * 0.25 - 0.5;
        g.add(c2);
      });
      // Its jetty, poking west into the harbour.
      const jy = hf.heightAt(shoreX, start.z);
      const deck = box(g, M.timber, 3, 0.4, 50, shoreX - 22, Math.max(jy, 0) + 1.2, start.z);
      deck.castShadow = false;
      for (let i = 0; i < 5; i++) {
        cyl(g, M.pile, 0.2, 0.2, 3.5, shoreX - 6 - i * 9, 0.4, start.z + 1.2, 5);
      }
    }

    // --- North Head lookout ----------------------------------------------
    {
      const p = toLocal(-33.81293, 151.29950);
      const y = hf.heightAt(p.x, p.z);
      cyl(g, M.sandstone, 7, 8, 1.4, p.x, y + 0.7, p.z, 12);
      const rail = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.12, 5, 20), M.steel);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(p.x, y + 2.4, p.z);
      g.add(rail);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        cyl(g, M.steel, 0.06, 0.06, 1.1, p.x + Math.cos(ang) * 6.4, y + 1.9, p.z + Math.sin(ang) * 6.4, 4);
      }
      cyl(g, M.steel, 0.08, 0.1, 9, p.x, y + 5.9, p.z, 5); // flagpole
      box(g, std(0x2F5F8F, { roughness: 0.6 }), 2.4, 1.4, 0.06, p.x + 1.2, y + 9.4, p.z);
    }
  });

  return g;
}
