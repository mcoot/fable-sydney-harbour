// City landmarks the OSM footprints can't supply: the Circular Quay ferry
// wharves (lined up with the ferries.js dock points), the Central Station
// clock tower, St Mary's Cathedral (the bake drops its footprint — see
// LANDMARK_CLEARANCES), the Pyrmont Bridge across Cockle Bay (roads.js cuts
// the mapped footbridge in its corridor), the SCG light towers, the White
// Bay Power Station chimneys and the Cockatoo Island shipyard cranes.
//
// createCityExtras is an "absolute" module like createInnerSuburbs: it is
// registered at the scene origin and terrain-follows via toLocal() + the
// shared heightfield.
import * as THREE from 'three';
import { toLocal } from '../geo.js';
import { loadHeightfield } from '../heightfield.js';

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

const M = {
  sandstone: std(0xC9AE85),
  sandstoneDark: std(0xB09468),
  cream: std(0xEFE6CE, { roughness: 0.7 }),
  roofSlate: std(0x5A5F66, { roughness: 0.85 }),
  copper: std(0x6E9B8E, { roughness: 0.6, metalness: 0.3 }),
  concrete: std(0x9BA0A3, { roughness: 0.8 }),
  steel: std(0x9A9A9A, { roughness: 0.5, metalness: 0.5 }),
  steelDark: std(0x5C6166, { roughness: 0.55, metalness: 0.4 }),
  timber: std(0x8A7358, { roughness: 0.95 }),
  pile: std(0x5C4F3E, { roughness: 0.95 }),
  deckGrey: std(0x55585E, { roughness: 0.95 }),
  wharfGreen: std(0x3F6B4F, { roughness: 0.8 }),
  brick: std(0x8A5A48, { roughness: 0.9 }),
  chimney: std(0xB8AFA2, { roughness: 0.85 }),
  craneGrey: std(0x7A8288, { roughness: 0.6, metalness: 0.35 }),
  lawn: std(0x6F8A4A, { roughness: 1 }),
  pitch: std(0xC9B98A, { roughness: 1 }),
  white: std(0xF2F0E8, { roughness: 0.5 }),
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

// Gable roof: triangular prism, ridge along local x.
function gableRoof(group, mat, w, d, h, x, y, z, ry = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(0, h);
  shape.lineTo(d / 2, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-w / 2, 0, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (ry) mesh.rotation.y = ry;
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Circular Quay: five ferry wharves fanned along the southern shore of
// Sydney Cove, each a timber jetty + gabled canopy + end pontoon, matched to
// the model's coastline by probing the heightfield northward, plus a paved
// promenade apron along the wharf roots.
// ---------------------------------------------------------------------------
function buildCircularQuay(group, hf, nightMats) {
  const WHARF_LONS = [151.2090, 151.2098, 151.2106, 151.2114, 151.2122];
  const shoreZ = [];
  for (const lon of WHARF_LONS) {
    // walk north from inside the city block until the water starts
    const p = toLocal(-33.8630, lon);
    let z = p.z;
    while (z > p.z - 500 && hf.heightAt(p.x, z) > 0) z -= 6;
    shoreZ.push({ x: p.x, z });
  }

  // promenade apron along the wharf roots (the model's quay shore is
  // near enough E-W; anchor it to the southernmost root so it stays on land)
  {
    const cx = (shoreZ[0].x + shoreZ[shoreZ.length - 1].x) / 2;
    const cz = Math.max(...shoreZ.map((s) => s.z)) + 12;
    const len = Math.abs(shoreZ[shoreZ.length - 1].x - shoreZ[0].x) + 44;
    const apron = box(group, M.cream, len, 0.8, 24, cx, 2.2, cz);
    apron.castShadow = false;
  }

  const LEN = 58, DECKW = 12;
  for (let i = 0; i < shoreZ.length; i++) {
    const { x, z } = shoreZ[i];
    const w = new THREE.Group();
    // jetty deck reaching into the cove, root buried under the apron
    const deck = box(w, M.timber, DECKW, 1.0, LEN, 0, 2.2, -LEN / 2 + 6);
    deck.castShadow = false;
    for (let k = 1; k <= 4; k++) {
      for (const s of [-1, 1]) cyl(w, M.pile, 0.45, 0.45, 6, s * (DECKW / 2 - 0.8), -0.5, -k * (LEN / 5) + 4, 6);
    }
    // gabled canopy hall (cream walls, deep green roof — the CQ look)
    box(w, M.cream, DECKW - 3, 3.4, LEN * 0.6, 0, 4.4, -LEN * 0.34);
    gableRoof(w, M.wharfGreen, DECKW - 1.6, LEN * 0.64, 2.6, 0, 6.1, -LEN * 0.34);
    // wharf number totem at the root
    box(w, M.wharfGreen, 2.4, 5.5, 0.6, DECKW / 2 - 1, 5.2, 2);
    // end pontoon + gangway
    const pont = box(w, M.deckGrey, 10, 0.7, 8, 0, 0.55, -LEN + 2.5);
    pont.castShadow = false;
    box(w, M.steel, 2.2, 0.25, 7, 3, 1.5, -LEN + 7.5);
    w.position.set(x, 0, z + 4);
    group.add(w);
  }
}

// ---------------------------------------------------------------------------
// Central Station clock tower (1921): sandstone shaft, cream clock stage
// with four faces, parapet and a small copper pyramid + flagpole. The
// terminus building itself survives as an OSM extrusion; the tower stands
// at its north-west corner above Railway Square.
// ---------------------------------------------------------------------------
function buildCentralTower(group, hf, nightMats) {
  const p = toLocal(-33.88226, 151.20627);
  const y = hf.heightAt(p.x, p.z);
  const t = new THREE.Group();
  box(t, M.sandstone, 12, 4, 12, 0, 2, 0); // plinth
  box(t, M.sandstone, 10, 34, 10, 0, 21, 0); // shaft
  for (const [cx, cz] of [[-4.4, -4.4], [4.4, -4.4], [-4.4, 4.4], [4.4, 4.4]]) {
    box(t, M.sandstoneDark, 1.6, 36, 1.6, cx, 22, cz); // corner pilasters
  }
  box(t, M.cream, 11.5, 9, 11.5, 0, 42.5, 0); // clock stage
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xF6F1E4, emissive: 0xFFF4CE, emissiveIntensity: 0, roughness: 0.5,
  });
  nightMats.push({ mat: faceMat, base: 1.1 });
  for (let i = 0; i < 4; i++) {
    const face = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 0.4, 20), faceMat);
    face.rotation.z = Math.PI / 2;
    face.rotation.y = (i * Math.PI) / 2;
    const a = (i * Math.PI) / 2;
    face.position.set(Math.sin(a) * 5.85, 43, Math.cos(a) * 5.85);
    face.rotation.order = 'YZX';
    t.add(face);
    // hands, frozen at ten past ten
    const hub = new THREE.Vector3(Math.sin(a) * 6.1, 43, Math.cos(a) * 6.1);
    box(t, M.roofSlate, 0.25, 2.2, 0.25, hub.x, hub.y + 0.9, hub.z);
  }
  box(t, M.sandstone, 12.5, 1.6, 12.5, 0, 47.8, 0); // cornice
  for (const [cx, cz] of [[-5.4, -5.4], [5.4, -5.4], [-5.4, 5.4], [5.4, 5.4]]) {
    cyl(t, M.sandstone, 0.6, 0.8, 3, cx, 50, cz, 6); // corner urns
  }
  const pyr = new THREE.Mesh(new THREE.ConeGeometry(6.4, 6, 4), M.copper);
  pyr.geometry.rotateY(Math.PI / 4);
  pyr.position.y = 51.5;
  pyr.castShadow = true;
  t.add(pyr);
  cyl(t, M.steel, 0.09, 0.09, 8, 0, 57, 0, 5); // flagpole
  t.position.set(p.x, Math.max(y, 1), p.z);
  t.rotation.y = 0.12; // square to the terminus building
  group.add(t);
}

// ---------------------------------------------------------------------------
// St Mary's Cathedral: gothic revival in sandstone — long nave on a NNE
// axis beside Hyde Park, transepts, squat crossing tower, and the twin
// south spires (2000) facing the park. The bake drops the OSM footprint.
// ---------------------------------------------------------------------------
function buildStMarys(group, hf) {
  const p = toLocal(-33.87120, 151.21330);
  const y = hf.heightAt(p.x, p.z);
  const c = new THREE.Group();
  const NAVE_L = 96, NAVE_W = 22, WALL_H = 17, RIDGE_H = 12;

  box(c, M.sandstone, NAVE_W, WALL_H, NAVE_L, 0, WALL_H / 2, 0);
  gableRoof(c, M.roofSlate, NAVE_W + 1.5, NAVE_L + 1, RIDGE_H, 0, WALL_H, 0, Math.PI / 2);
  // side aisles with lean-to roofs
  for (const s of [-1, 1]) {
    box(c, M.sandstone, 7, 10, NAVE_L * 0.9, s * (NAVE_W / 2 + 3.5), 5, 0);
    const lean = box(c, M.sandstoneDark, 7.6, 1.2, NAVE_L * 0.9, s * (NAVE_W / 2 + 3.5), 10.6, 0);
    lean.rotation.z = s * 0.32;
  }
  // buttresses down both aisles
  for (let k = -4; k <= 4; k++) {
    for (const s of [-1, 1]) {
      box(c, M.sandstoneDark, 1.4, 9, 2, s * (NAVE_W / 2 + 6.6), 4.5, k * 10.5);
    }
  }
  // transepts (crossing sits north of centre)
  const crossZ = -14;
  box(c, M.sandstone, 52, WALL_H, 16, 0, WALL_H / 2, crossZ);
  gableRoof(c, M.roofSlate, 53, 17, 10, 0, WALL_H, crossZ, 0);
  // squat crossing tower
  box(c, M.sandstone, 13, 10, 13, 0, WALL_H + RIDGE_H / 2 + 4, crossZ);
  const crossPyr = new THREE.Mesh(new THREE.ConeGeometry(8.2, 7, 4), M.copper);
  crossPyr.geometry.rotateY(Math.PI / 4);
  crossPyr.position.set(0, WALL_H + RIDGE_H / 2 + 9 + 3.2, crossZ);
  crossPyr.castShadow = true;
  c.add(crossPyr);
  // twin towers + spires on the south front, facing Hyde Park south
  const frontZ = NAVE_L / 2 - 4;
  for (const s of [-1, 1]) {
    box(c, M.sandstone, 9.5, 30, 9.5, s * 8.5, 15, frontZ);
    for (const [dx, dz] of [[-4.2, -4.2], [4.2, -4.2], [-4.2, 4.2], [4.2, 4.2]]) {
      cyl(c, M.sandstoneDark, 0.5, 0.7, 4.5, s * 8.5 + dx, 31, frontZ + dz, 6);
    }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(4.6, 22, 8), M.sandstoneDark);
    spire.position.set(s * 8.5, 41, frontZ);
    spire.castShadow = true;
    c.add(spire);
  }
  // gable + rose window plate between the towers
  box(c, M.sandstone, 8, 24, 3, 0, 12, frontZ + 2);
  const rose = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.6, 0.4, 16),
    std(0x37507A, { roughness: 0.4 })
  );
  rose.rotation.x = Math.PI / 2;
  rose.position.set(0, 17, frontZ + 3.7);
  c.add(rose);

  c.position.set(p.x, Math.max(y, 1), p.z);
  c.rotation.y = -0.32; // long axis along College St (NNE)
  group.add(c);
}

// ---------------------------------------------------------------------------
// Pyrmont Bridge: low timber-trestle swing bridge across Cockle Bay, with
// the steel centre swing span and its control cabin. roads.js cuts the
// mapped footbridge inside PYRMONT_CORRIDOR so this model owns the crossing.
// ---------------------------------------------------------------------------
function buildPyrmontBridge(group) {
  const W = toLocal(-33.87005, 151.19925);
  const E = toLocal(-33.87060, 151.20195);
  const len = Math.hypot(E.x - W.x, E.z - W.z);
  const dirX = (E.x - W.x) / len, dirZ = (E.z - W.z) / len;
  const ry = Math.atan2(-dirZ, dirX);
  const DECK_Y = 7;

  // approach decks either side of the swing span
  const sideLen = (len - 58) / 2;
  for (const [t0, t1] of [[0, sideLen / len], [1 - sideLen / len, 1]]) {
    const cx = W.x + dirX * len * (t0 + t1) / 2;
    const cz = W.z + dirZ * len * (t0 + t1) / 2;
    box(group, M.timber, sideLen, 1.1, 9, cx, DECK_Y, cz, ry);
    // railings
    for (const s of [-1, 1]) {
      box(group, M.steelDark, sideLen, 0.5, 0.25, cx - dirZ * s * 4.2, DECK_Y + 1.1, cz + dirX * s * 4.2, ry);
    }
  }
  // trestle bents
  for (let k = 1; k <= 9; k++) {
    const t = k / 10;
    if (t > 0.38 && t < 0.62) continue; // swing span owns the middle
    const px = W.x + dirX * len * t;
    const pz = W.z + dirZ * len * t;
    for (const s of [-1, 1]) cyl(group, M.pile, 0.5, 0.5, DECK_Y + 4, px - dirZ * s * 3.2, DECK_Y / 2 - 2, pz + dirX * s * 3.2, 6);
    box(group, M.pile, 1, 0.8, 9, px, DECK_Y - 0.9, pz, ry + Math.PI / 2);
  }
  // steel swing span over the centre pivot island
  const cx = W.x + dirX * len / 2, cz = W.z + dirZ * len / 2;
  cyl(group, M.concrete, 6.5, 7.5, DECK_Y + 2, cx, DECK_Y / 2 - 1.5, cz, 12); // pivot pier
  box(group, M.steelDark, 58, 1.4, 9.5, cx, DECK_Y + 0.4, cz, ry);
  // through-truss sides
  for (const s of [-1, 1]) {
    const tx = cx - dirZ * s * 4.4, tz = cz + dirX * s * 4.4;
    box(group, M.steel, 58, 0.6, 0.4, tx, DECK_Y + 4.6, tz, ry);
    for (let k = -3; k <= 3; k++) {
      const bx = tx + dirX * k * 8, bz = tz + dirZ * k * 8;
      strut(group, M.steel, bx, DECK_Y + 0.8, bz, bx + dirX * 4, DECK_Y + 4.6, bz + dirZ * 4, 0.14);
      strut(group, M.steel, bx, DECK_Y + 0.8, bz, bx - dirX * 4, DECK_Y + 4.6, bz - dirZ * 4, 0.14);
    }
  }
  // control cabin above the deck
  box(group, M.cream, 5, 2.6, 4, cx, DECK_Y + 6.6, cz, ry);
  gableRoof(group, M.wharfGreen, 5.4, 4.4, 1.2, cx, DECK_Y + 7.9, cz, ry);
}

// ---------------------------------------------------------------------------
// SCG + Moore Park: the oval, its six light towers (lit at night) and a
// low stand ring — the stands' OSM footprints are patchy at this scale.
// ---------------------------------------------------------------------------
function buildSCG(group, hf, nightMats) {
  const p = toLocal(-33.89165, 151.22465);
  const y = Math.max(hf.heightAt(p.x, p.z), 1);
  const g = new THREE.Group();

  // oval + pitch square
  const oval = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.5, 28), M.lawn);
  oval.scale.set(72, 1, 82);
  oval.position.y = 0.25;
  oval.receiveShadow = true;
  g.add(oval);
  box(g, M.pitch, 4, 0.15, 22, 0, 0.55, 0);

  // stand ring: trapezoid segments tilted back, gap-toothed like the real mix
  const SEGS = 14;
  for (let i = 0; i < SEGS; i++) {
    const a = (i / SEGS) * Math.PI * 2;
    const rx = 88, rz = 98;
    const sx = Math.cos(a) * rx, sz = Math.sin(a) * rz;
    const stand = box(g, M.concrete, 38, 14, 10, sx, 7, sz, -a + Math.PI / 2);
    stand.rotation.order = 'YXZ';
    stand.rotation.x = -0.18;
    const roof = box(g, M.steelDark, 38, 0.8, 12, sx * 1.04, 15, sz * 1.04, -a + Math.PI / 2);
    roof.castShadow = false;
  }

  // six light towers
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xDDE2E6, emissive: 0xFFF6D8, emissiveIntensity: 0, roughness: 0.4,
  });
  nightMats.push({ mat: headMat, base: 2.4 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const sx = Math.cos(a) * 118, sz = Math.sin(a) * 128;
    cyl(g, M.concrete, 1.1, 1.6, 58, sx, 29, sz, 8);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 5.5, 4, 12), headMat);
    head.position.set(sx, 60, sz);
    head.castShadow = true;
    g.add(head);
  }
  g.position.set(p.x, y, p.z);
  group.add(g);
}

// ---------------------------------------------------------------------------
// White Bay Power Station: the pair of concrete chimneys and gantry over
// the brick halls (which survive as OSM extrusions).
// ---------------------------------------------------------------------------
function buildWhiteBay(group, hf) {
  const p = toLocal(-33.85840, 151.18020);
  const y = Math.max(hf.heightAt(p.x, p.z), 1);
  for (const [dx, dz] of [[0, 0], [16, 6]]) {
    cyl(group, M.chimney, 2.4, 3.6, 52, p.x + dx, y + 26, p.z + dz, 12);
    cyl(group, M.brick, 3.9, 4.4, 6, p.x + dx, y + 3, p.z + dz, 12);
  }
  // coal gantry toward the wharf
  box(group, M.steelDark, 4, 2.5, 34, p.x - 14, y + 15, p.z - 10, 0.35);
  for (const k of [-1, 0, 1]) {
    cyl(group, M.steelDark, 0.35, 0.35, 15, p.x - 14 - Math.sin(0.35) * k * 12, y + 7.5, p.z - 10 - Math.cos(0.35) * k * 12, 6);
  }
}

// ---------------------------------------------------------------------------
// Cockatoo Island: two electric shipyard cranes on the eastern apron and a
// slipway running into the water off the north shore.
// ---------------------------------------------------------------------------
function buildCockatoo(group, hf) {
  const sites = [
    { lat: -33.84660, lon: 151.17320, ry: 0.6 },
    { lat: -33.84780, lon: 151.17380, ry: 2.4 },
  ];
  for (const s of sites) {
    const p = toLocal(s.lat, s.lon);
    const y = Math.max(hf.heightAt(p.x, p.z), 1);
    const cr = new THREE.Group();
    // tapering lattice tower: four legs + cross braces
    const H = 22;
    for (const [lx, lz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) {
      strut(cr, M.craneGrey, lx, 0, lz, lx * 0.45, H, lz * 0.45, 0.22);
    }
    for (const lvl of [6, 12, 18]) {
      const w = 5.2 * (1 - lvl / H * 0.55);
      box(cr, M.craneGrey, w, 0.3, w, 0, lvl, 0);
    }
    // machinery house + jib and counter-jib
    box(cr, M.craneGrey, 4.5, 3, 6, 0, H + 1.5, 0);
    const jib = strut(cr, M.craneGrey, 0, H + 2.5, -2, 0, H + 13, -24, 0.35);
    jib.castShadow = true;
    strut(cr, M.craneGrey, 0, H + 2.5, 2, 0, H + 6, 8, 0.3);
    strut(cr, M.craneGrey, 0, H + 6, 8, 0, H + 13, -24, 0.12); // tie
    // hook cable
    strut(cr, M.steelDark, 0, H + 13, -24, 0, H - 4, -24, 0.06);
    cr.position.set(p.x, y, p.z);
    cr.rotation.y = s.ry;
    group.add(cr);
  }
  // slipway on the north shore, dipping below the waterline
  const sp = toLocal(-33.84620, 151.16960);
  let z = sp.z;
  while (z > sp.z - 200 && hf.heightAt(sp.x, z) > 0.5) z -= 5;
  const ramp = box(group, M.concrete, 14, 1, 46, sp.x, 2.4, z + 8);
  ramp.rotation.x = 0.1;
  ramp.castShadow = false;
  for (const s of [-1, 1]) box(group, M.steelDark, 0.8, 6, 0.8, sp.x + s * 6, 5, z + 26);
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------
export function createCityExtras() {
  const g = new THREE.Group();
  g.name = 'cityExtras';

  const nightMats = []; // { mat, base } — emissive faded in by setNight
  g.userData.setNight = (f) => {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    for (const e of nightMats) e.mat.emissiveIntensity = e.base * k;
  };

  loadHeightfield().then((hf) => {
    buildCircularQuay(g, hf, nightMats);
    buildCentralTower(g, hf, nightMats);
    buildStMarys(g, hf);
    buildPyrmontBridge(g);
    buildSCG(g, hf, nightMats);
    buildWhiteBay(g, hf);
    buildCockatoo(g, hf);
  });

  return g;
}
