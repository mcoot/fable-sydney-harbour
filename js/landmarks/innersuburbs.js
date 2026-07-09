// Inner-city landmarks real OSM footprints can't supply: yacht rows along
// the Woolloomooloo Finger Wharf, the Anzac Bridge with its cable fans + the
// Glebe Island silos, the Sydney Fish Market (the model's Blackwattle Bay
// over-carves the real site), the Sydney University quadrangle, Redfern and
// Newtown stations and St Stephen's spire. The terrace rows and high-street
// strips these suburbs used to fake now come from the OSM detail extract
// (see DETAIL_AREAS in geo.js); the bake drops footprints around the kept
// models (EXCLUDE in scripts/bake-data.mjs).
//
// createInnerSuburbs is an "absolute" module like createNorthShore: it is
// registered at the scene origin and terrain-follows via toLocal() + the
// shared heightfield. roads.js cuts major roads in the Anzac Bridge corridor
// (this model supplies the deck).
import * as THREE from 'three';
import { toLocal } from '../geo.js';
import { loadHeightfield } from '../heightfield.js';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

const M = {
  sandstone: std(0xC9AE85),
  cream: std(0xEFE6CE, { roughness: 0.7 }),
  brick: std(0x7E5147, { roughness: 0.9 }),
  roofSlate: std(0x5A5F66, { roughness: 0.85 }),
  roofRed: std(0x9E4A38, { roughness: 0.8 }),
  concrete: std(0x9BA0A3, { roughness: 0.8 }),
  pylon: std(0xB6B9BD, { roughness: 0.7 }),
  deck: std(0x55585E, { roughness: 0.95 }),
  cable: std(0xD8DADC, { roughness: 0.4, metalness: 0.6 }),
  silo: std(0xD5D2C8, { roughness: 0.75 }),
  steel: std(0x9A9A9A, { roughness: 0.5, metalness: 0.5 }),
  timber: std(0x8A7358, { roughness: 0.95 }),
  pile: std(0x5C4F3E, { roughness: 0.95 }),
  lawn: std(0x6F8A4A, { roughness: 1 }),
  glass: std(0xAEBEC8, { roughness: 0.35, metalness: 0.4 }),
  boatWhite: std(0xF2F0E8, { roughness: 0.5 }),
  boatTrim: std(0x2F4A66, { roughness: 0.6 }),
  jacaranda: std(0x9B7EC8, { roughness: 0.95 }),
  trunk: std(0x6E5A43, { roughness: 0.95 }),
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

function hipRoof(group, mat, w, d, h, x, y, z, ry = 0) {
  const r = Math.hypot(w, d) / 2;
  // The 45° that puts the cone's base corners on the footprint corners is
  // baked into the geometry: object scale applies BEFORE object rotation,
  // so scaling a rotated mesh would stretch the roof along the diagonal.
  const geo = new THREE.ConeGeometry(r, h, 4);
  geo.rotateY(Math.PI / 4);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(w / (r * Math.SQRT2) * 1.08, 1, d / (r * Math.SQRT2) * 1.08);
  if (ry) mesh.rotation.y = ry;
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

  const redMat = new THREE.MeshStandardMaterial({
    color: 0x3A0F0F, emissive: 0xFF2A20, emissiveIntensity: 0.5, roughness: 0.4,
  });
  g.userData.setNight = (f) => {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    redMat.emissiveIntensity = 0.5 + k * 2.2;
  };

  loadHeightfield().then((hf) => {
    const uniQ = toLocal(-33.8875, 151.1873);
    const stStephens = toLocal(-33.8967, 151.1747);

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
