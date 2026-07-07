// Manly and North Head: the ferry wharf, St Patrick's Seminary on the hill,
// the Norfolk pine rows along the beaches, the Quarantine Station and the
// North Head lookout.
//
// createManlyWharf / createStPatricks follow the standard placed-landmark
// contract. createManlyExtras is an "absolute" module like ferries.js: it is
// registered at the scene origin and positions terrain-following details
// itself via toLocal() + the shared heightfield.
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
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), mat);
  mesh.scale.set(w / (r * Math.SQRT2) * 1.08, 1, d / (r * Math.SQRT2) * 1.08);
  mesh.rotation.y = Math.PI / 4;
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

export function createManlyExtras() {
  const g = new THREE.Group();
  g.name = 'manlyExtras';

  loadHeightfield().then((hf) => {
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
