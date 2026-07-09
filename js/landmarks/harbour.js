// Small harbour landmarks between the city and the Heads: Fort Denison,
// lighthouses, wharves, naval ships, memorials. Each factory follows the
// landmark module contract (see index.js): metres, y=0 = local ground,
// +x = east, -z = north before the caller applies heading.
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Shared materials + tiny builder helpers
// ---------------------------------------------------------------------------
function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

const M = {
  sandstone: std(0xC9AE85),
  sandstoneDark: std(0xB59A73),
  white: std(0xF2EFE6, { roughness: 0.6 }),
  red: std(0xC03A2E, { roughness: 0.6 }),
  green: std(0x2E5F45, { roughness: 0.7 }),
  cream: std(0xEFE6CE, { roughness: 0.7 }),
  roofRed: std(0x9E4A38, { roughness: 0.8 }),
  roofGreen: std(0x3F6B52, { roughness: 0.8 }),
  timber: std(0x8A7358, { roughness: 0.95 }),
  pile: std(0x5C4F3E, { roughness: 0.95 }),
  navy: std(0x8A8F94, { roughness: 0.6, metalness: 0.25 }),
  navyDark: std(0x70767C, { roughness: 0.6, metalness: 0.25 }),
  steel: std(0x9A9A9A, { roughness: 0.5, metalness: 0.5 }),
  glassLantern: std(0xBFD8DC, { roughness: 0.2, metalness: 0.3 }),
  bronze: std(0x6B5537, { roughness: 0.5, metalness: 0.5 }),
  foliage: std(0x35502E, { roughness: 0.95 }),
  trunk: std(0x6E5A43, { roughness: 0.95 }),
  planeWhite: std(0xF5F2EA, { roughness: 0.5 }),
  planeTrim: std(0x2E5F8A, { roughness: 0.5 }),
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

// 4-sided pyramid hip roof (cone rotated 45deg), sized to overhang w x d.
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

// Cottage: walls + hip roof, the basic unit of wharves and old stations.
function cottage(group, wallMat, roofMat, w, wallH, d, x, y, z, ry = 0) {
  const c = new THREE.Group();
  box(c, wallMat, w, wallH, d, 0, wallH / 2, 0);
  hipRoof(c, roofMat, w + 0.8, d + 0.8, wallH * 0.55, 0, wallH, 0);
  c.position.set(x, y, z);
  c.rotation.y = ry;
  group.add(c);
  return c;
}

// Timber jetty along -z: deck + instanced piles. length from z=0 out to -length.
function jetty(group, width, length, deckY, z0 = 0) {
  const deck = box(group, M.timber, width, 0.5, length, 0, deckY, z0 - length / 2);
  deck.castShadow = false;
  const rows = Math.max(2, Math.floor(length / 8));
  const pileGeo = new THREE.CylinderGeometry(0.22, 0.22, deckY + 2.5, 6);
  const piles = new THREE.InstancedMesh(pileGeo, M.pile, rows * 2);
  const m = new THREE.Matrix4();
  for (let i = 0; i < rows; i++) {
    const z = z0 - 3 - (i * (length - 6)) / (rows - 1);
    m.makeTranslation(-width / 2 + 0.4, (deckY + 2.5) / 2 - 2.5, z);
    piles.setMatrixAt(i * 2, m);
    m.makeTranslation(width / 2 - 0.4, (deckY + 2.5) / 2 - 2.5, z);
    piles.setMatrixAt(i * 2 + 1, m);
  }
  group.add(piles);
  return deck;
}

// Collect emissive lamp materials so setNight can fade them per-factory.
function makeLamp(color = 0xFFD9A0) {
  return new THREE.MeshStandardMaterial({
    color: 0xF5EAD0,
    emissive: new THREE.Color(color),
    emissiveIntensity: 0,
    roughness: 0.5,
  });
}

function attachNight(group, lampMats, base = 1.6) {
  group.userData.setNight = (f) => {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    for (const m of lampMats) m.emissiveIntensity = base * k;
  };
  group.userData.setNight(0);
}

// ---------------------------------------------------------------------------
// Fort Denison — Martello tower island fort ("Pinchgut")
// ---------------------------------------------------------------------------
export function createFortDenison() {
  const g = new THREE.Group();
  g.name = 'fortDenison';

  // Island apron: low sandstone platform ringed by a parapet wall.
  const apron = cyl(g, M.sandstone, 24, 26, 2.5, 0, 1.25 - 1, 0, 14);
  apron.scale.z = 0.62; // oval island, long axis east-west
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(23, 0.9, 5, 18),
    M.sandstoneDark
  );
  ring.rotation.x = Math.PI / 2;
  ring.scale.y = 0.62; // torus local y maps to world z after the x-rotation
  ring.position.y = 1.8;
  ring.castShadow = true;
  g.add(ring);

  // Martello tower at the western end.
  const tower = cyl(g, M.sandstone, 6.2, 7.2, 9, -12, 4.5 + 1.5, 0, 14);
  tower.castShadow = true;
  // Parapet merlons around the top.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    box(g, M.sandstoneDark, 1.6, 1.2, 1.0, -12 + Math.cos(a) * 5.9, 10.6 + 1.5, Math.sin(a) * 5.9, -a);
  }

  // Barracks block + gun battery step on the eastern half.
  box(g, M.sandstone, 16, 4, 9, 6, 2 + 1.5, 0);
  hipRoof(g, M.sandstoneDark, 16.6, 9.6, 2, 6, 4 + 1.5, 0);
  box(g, M.sandstoneDark, 8, 1.6, 7, 16, 0.8 + 1.5, 0);

  // Flagpole + light beacon (lit at night: it is a working navigation mark).
  cyl(g, M.steel, 0.08, 0.1, 7, -12, 14.5 + 1.5, 0, 5);
  const lamp = makeLamp(0xFFE9B0);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), lamp);
  beacon.position.set(-12, 11.6 + 1.5, 0);
  g.add(beacon);

  // Tiny landing jetty on the southern face.
  const j = new THREE.Group();
  j.rotation.y = Math.PI; // extend +z (south)
  jetty(j, 2.5, 12, 1.2);
  j.position.set(2, 0, 13);
  g.add(j);

  attachNight(g, [lamp], 2.2);
  return g;
}

// ---------------------------------------------------------------------------
// Hornby Lighthouse — red-and-white striped tower on South Head
// ---------------------------------------------------------------------------
export function createHornbyLighthouse() {
  const g = new THREE.Group();
  g.name = 'hornbyLighthouse';

  const H = 9;
  cyl(g, M.white, 1.9, 2.3, H, 0, H / 2, 0, 12);
  // Vertical red stripes: thin curved-ish boxes standing just proud.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    box(g, M.red, 1.15, H * 0.96, 0.25, Math.cos(a) * 2.05, H / 2, Math.sin(a) * 2.05, -a + Math.PI / 2);
  }
  // Gallery, lantern, red dome cap.
  cyl(g, M.white, 2.5, 2.5, 0.5, 0, H + 0.25, 0, 12);
  const lamp = makeLamp(0xFFF2C8);
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.8, 10), lamp);
  lantern.position.set(0, H + 1.4, 0);
  g.add(lantern);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.35, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    M.red
  );
  dome.position.set(0, H + 2.3, 0);
  dome.castShadow = true;
  g.add(dome);

  // Keeper's cottages just inland (south).
  cottage(g, M.white, M.roofRed, 7, 3, 5, -6, 0, 8, 0.2);
  cottage(g, M.white, M.roofRed, 6, 2.8, 4.5, 4, 0, 11, -0.15);

  attachNight(g, [lamp], 2.6);
  return g;
}

// ---------------------------------------------------------------------------
// Macquarie Lighthouse — Australia's first lighthouse, on the ocean ridge
// ---------------------------------------------------------------------------
export function createMacquarieLighthouse() {
  const g = new THREE.Group();
  g.name = 'macquarieLighthouse';

  const H = 22;
  cyl(g, M.white, 2.7, 3.4, H, 0, H / 2, 0, 14);
  cyl(g, M.white, 3.6, 3.6, 0.7, 0, H + 0.35, 0, 14); // gallery
  const lamp = makeLamp(0xFFF2C8);
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.4, 12), lamp);
  lantern.position.set(0, H + 1.9, 0);
  g.add(lantern);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.8, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    M.bronze
  );
  dome.position.set(0, H + 3.1, 0);
  dome.castShadow = true;
  g.add(dome);

  // Symmetric two-storey keepers' wings flanking the tower (the 1883 design).
  box(g, M.white, 9, 6.5, 8, -9.5, 3.25, 0);
  hipRoof(g, M.bronze, 9.8, 8.8, 2.2, -9.5, 6.5, 0);
  box(g, M.white, 9, 6.5, 8, 9.5, 3.25, 0);
  hipRoof(g, M.bronze, 9.8, 8.8, 2.2, 9.5, 6.5, 0);
  box(g, M.white, 12, 4.5, 6, 0, 2.25, 1); // linking block

  attachNight(g, [lamp], 2.6);
  return g;
}

// ---------------------------------------------------------------------------
// Watsons Bay — ferry wharf + waterfront pavilion (Doyle's corner)
// ---------------------------------------------------------------------------
export function createWatsonsBayWharf() {
  const g = new THREE.Group();
  g.name = 'watsonsBayWharf';

  jetty(g, 4, 55, 1.2, -4);
  // Wharf shelter out at the head.
  cottage(g, M.cream, M.roofGreen, 7, 3, 9, 0, 1.4, -52);
  // Waterfront restaurant strip on the shore end.
  cottage(g, M.cream, M.roofRed, 14, 3.5, 7, 6, 0.2, 4, 0.06);
  cottage(g, M.white, M.roofGreen, 8, 3, 6, -8, 0.2, 6, -0.1);

  // A couple of moored dinghies.
  for (const [x, z, ry] of [[-8, -30, 0.4], [7, -38, -0.7], [-12, -16, 1.2]]) {
    const hull = box(g, M.white, 1.6, 0.6, 4, x, 0.9, z, ry);
    hull.castShadow = false;
  }

  const lamp = makeLamp();
  for (const z of [-10, -30, -50]) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), lamp);
    bulb.position.set(1.7, 4.2, z);
    g.add(bulb);
    cyl(g, M.steel, 0.05, 0.05, 2.6, 1.7, 2.9, z, 5);
  }

  attachNight(g, [lamp]);
  return g;
}

// ---------------------------------------------------------------------------
// Bradleys Head — HMAS Sydney (I) mast memorial on the point
// ---------------------------------------------------------------------------
export function createBradleysHead() {
  const g = new THREE.Group();
  g.name = 'bradleysHead';

  // Stone base ring at the water's edge.
  cyl(g, M.sandstone, 4.5, 5.2, 1.6, 0, 0.8, 0, 12);

  // Tripod warship mast: main pole, two raked legs, fighting top, topmast.
  const main = cyl(g, M.steel, 0.22, 0.3, 24, 0, 12 + 1.6, 0, 8);
  main.castShadow = true;
  for (const side of [-1, 1]) {
    const leg = cyl(g, M.steel, 0.14, 0.18, 20, side * 2.4, 10 + 1.6, 1.6, 6);
    leg.rotation.z = side * 0.12;
    leg.rotation.x = -0.08;
  }
  // Fighting top platform + small lookout drum.
  const top = cyl(g, M.navyDark, 1.5, 1.5, 0.5, 0, 18 + 1.6, 0, 10);
  top.castShadow = true;
  cyl(g, M.navyDark, 0.9, 0.9, 1.2, 0, 19 + 1.6, 0, 8);
  // Topmast + yard.
  cyl(g, M.steel, 0.08, 0.12, 10, 0, 28 + 1.6, 0, 6);
  const yard = cyl(g, M.steel, 0.07, 0.07, 9, 0, 21.5 + 1.6, 0, 6);
  yard.rotation.z = Math.PI / 2;

  // The small Bradleys Head channel light just offshore (east).
  const lightBase = cyl(g, M.white, 1.3, 1.5, 1, 26, 0.5 - 1.5, 14, 8);
  lightBase.castShadow = false;
  cyl(g, M.white, 0.5, 0.6, 3.5, 26, 2.2 - 1.5, 14, 8);
  const lamp = makeLamp(0x9AFFB0);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), lamp);
  beacon.position.set(26, 4.2 - 1.5, 14);
  g.add(beacon);

  attachNight(g, [lamp], 2.4);
  return g;
}

// ---------------------------------------------------------------------------
// Taronga Zoo — Athol wharf, hillside pavilions, Sky Safari cableway
// (built with -z pointing at the water; the hill rises along +z)
// ---------------------------------------------------------------------------
export function createTaronga() {
  const g = new THREE.Group();
  g.name = 'taronga';

  // Ferry wharf at the shore.
  jetty(g, 5, 38, 1.4);
  cottage(g, M.cream, M.roofGreen, 8, 3.2, 10, 0, 1.6, -30);

  // Hillside pavilions stepping up the slope (+z). y values follow the
  // ~0.15 gradient of the terrain here; verified against the heightmap.
  const slope = (z) => Math.max(0, z * 0.147 - 1.4);
  cottage(g, M.cream, M.roofRed, 12, 4, 9, -14, slope(70), 70, 0.3);
  cottage(g, M.cream, M.roofGreen, 10, 3.5, 8, 16, slope(120), 120, -0.2);
  cottage(g, M.cream, M.roofRed, 14, 4, 10, -6, slope(230), 230, 0.15);

  // The heritage Elephant Temple: white drum, dome and finial.
  {
    const z = 300;
    const y = slope(z);
    cyl(g, M.white, 5, 5.5, 6, 12, y + 3, z, 10);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(5.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      M.roofRed
    );
    dome.position.set(12, y + 6, z);
    dome.castShadow = true;
    g.add(dome);
    cyl(g, M.bronze, 0.15, 0.3, 3, 12, y + 12, z, 6);
  }

  // Upper entrance building on the ridge.
  cottage(g, M.cream, M.roofGreen, 16, 4.5, 8, 0, slope(390), 390, 0);

  // Sky Safari cableway: two pylons + cables + a few gondolas.
  const pylonA = { x: 6, z: 60, y: slope(60) };
  const pylonB = { x: 6, z: 330, y: slope(330) };
  const pylonH = 16;
  for (const p of [pylonA, pylonB]) {
    cyl(g, M.steel, 0.35, 0.5, pylonH, p.x, p.y + pylonH / 2, p.z, 8);
    const arm = cyl(g, M.steel, 0.15, 0.15, 6, p.x, p.y + pylonH, p.z, 6);
    arm.rotation.z = Math.PI / 2;
  }
  const a = new THREE.Vector3(pylonA.x, pylonA.y + pylonH, pylonA.z);
  const b = new THREE.Vector3(pylonB.x, pylonB.y + pylonH, pylonB.z);
  const span = a.distanceTo(b);
  for (const off of [-2.4, 2.4]) {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, span, 4), M.steel);
    cable.position.copy(a).lerp(b, 0.5);
    cable.position.x += off;
    cable.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      b.clone().sub(a).normalize()
    );
    g.add(cable);
  }
  for (const t of [0.2, 0.45, 0.7, 0.9]) {
    const side = t < 0.5 ? -2.4 : 2.4;
    const gondola = box(g, M.red, 1.6, 1.8, 1.6,
      a.x + (b.x - a.x) * t + side,
      a.y + (b.y - a.y) * t - 1.4,
      a.z + (b.z - a.z) * t);
    gondola.castShadow = true;
  }

  // Scattered zoo greenery.
  for (const [x, z] of [[-20, 100], [22, 180], [-16, 190], [8, 260], [-20, 300], [20, 350]]) {
    const y = slope(z);
    cyl(g, M.trunk, 0.25, 0.35, 3, x, y + 1.5, z, 5);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(3.2, 7, 5), M.foliage);
    crown.position.set(x, y + 5, z);
    crown.scale.y = 0.8;
    crown.castShadow = true;
    g.add(crown);
  }

  const lamp = makeLamp();
  attachNight(g, [lamp]);
  return g;
}

// ---------------------------------------------------------------------------
// Garden Island — two grey RAN warships alongside
// ---------------------------------------------------------------------------
function warship(length, beam) {
  const s = new THREE.Group();
  const hullH = 5;
  // Hull with pointed bow (-z): main box + wedge nose.
  box(s, M.navy, beam, hullH, length * 0.82, 0, hullH / 2 - 1.4, length * 0.07);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(beam / 2, length * 0.24, 4), M.navy);
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.z = Math.PI / 4;
  bow.scale.x = 1.35;
  bow.position.set(0, hullH / 2 - 1.4, -length * 0.34 - length * 0.1);
  bow.castShadow = true;
  s.add(bow);
  // Superstructure blocks + angular mast + funnel.
  box(s, M.navyDark, beam * 0.72, 3.4, length * 0.3, 0, hullH + 0.3, -length * 0.08);
  box(s, M.navyDark, beam * 0.6, 2.6, length * 0.16, 0, hullH + 3.2, -length * 0.12);
  const mast = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 4), M.navyDark);
  mast.position.set(0, hullH + 6.5, -length * 0.05);
  mast.castShadow = true;
  s.add(mast);
  box(s, M.navyDark, beam * 0.4, 3, length * 0.08, 0, hullH + 1.8, length * 0.14);
  // Forward gun mount.
  box(s, M.navyDark, 2.4, 1.4, 3.4, 0, hullH + 0.4, -length * 0.32);
  cyl(s, M.navyDark, 0.16, 0.16, 5, 0, hullH + 1.0, -length * 0.36, 5).rotation.x = Math.PI / 2.2;
  return s;
}

export function createGardenIsland() {
  const g = new THREE.Group();
  g.name = 'gardenIsland';

  const shipA = warship(140, 17);
  shipA.position.set(0, 0, 0);
  g.add(shipA);

  const shipB = warship(112, 14);
  shipB.position.set(34, 0, -95);
  shipB.rotation.y = 0.06;
  g.add(shipB);

  const lamp = makeLamp(0xD8E4FF);
  for (const [x, z] of [[0, -40], [0, 30], [34, -110]]) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 5), lamp);
    bulb.position.set(x, 13, z);
    g.add(bulb);
  }
  attachNight(g, [lamp], 1.2);
  return g;
}

// ---------------------------------------------------------------------------
// Rose Bay — seaplane base: pontoon + moored floatplanes
// ---------------------------------------------------------------------------
function seaplane() {
  const p = new THREE.Group();
  // Floats.
  for (const side of [-1, 1]) {
    const f = box(p, M.planeWhite, 0.7, 0.6, 7.5, side * 1.5, 0.3, 0);
    f.castShadow = false;
  }
  // Fuselage + nose + tail.
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 8, 8), M.planeWhite);
  fus.rotation.x = Math.PI / 2;
  fus.position.set(0, 2.2, 0.4);
  fus.castShadow = true;
  p.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.6, 8), M.planeTrim);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 2.2, -4.4);
  p.add(nose);
  // High wing.
  box(p, M.planeWhite, 14, 0.22, 2.1, 0, 3.1, -0.8);
  // Tailplane + fin.
  box(p, M.planeWhite, 4.6, 0.18, 1.3, 0, 2.6, 4.1);
  box(p, M.planeTrim, 0.16, 2.0, 1.6, 0, 3.4, 4.2);
  // Prop disc hint.
  const prop = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.06, 10), M.steel);
  prop.rotation.x = Math.PI / 2;
  prop.position.set(0, 2.2, -5.3);
  p.add(prop);
  return p;
}

export function createRoseBay() {
  const g = new THREE.Group();
  g.name = 'roseBaySeaplanes';

  // Shore jetty; the bay is shallow sand flats here, so the planes moor at
  // a floating pontoon out where the model's water actually starts (~180 m).
  jetty(g, 3, 24, 1.0);
  const pontoon = box(g, M.white, 10, 0.6, 7, 0, 0.5, -195);
  pontoon.castShadow = false;

  const planeA = seaplane();
  planeA.position.set(-13, 0.4, -190);
  planeA.rotation.y = 0.5;
  g.add(planeA);

  const planeB = seaplane();
  planeB.position.set(6, 0.4, -232);
  planeB.rotation.y = -1.1;
  g.add(planeB);

  const lamp = makeLamp();
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), lamp);
  bulb.position.set(3, 3.4, -20);
  g.add(bulb);
  cyl(g, M.steel, 0.05, 0.05, 2.4, 3, 2.2, -20, 5);

  attachNight(g, [lamp]);
  return g;
}

// ---------------------------------------------------------------------------
// Shark Island — picnic island: trees, gazebo, tiny beacon
// ---------------------------------------------------------------------------
export function createSharkIsland() {
  const g = new THREE.Group();
  g.name = 'sharkIsland';

  for (const [x, z, s] of [[-14, 2, 1.2], [-4, -8, 1], [6, -3, 1.4], [14, 6, 0.9], [2, 9, 1.1]]) {
    cyl(g, M.trunk, 0.22, 0.3, 2.6 * s, x, 1.3 * s, z, 5);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(2.8 * s, 7, 5), M.foliage);
    crown.position.set(x, (2.6 + 2.0) * s, z);
    crown.scale.y = 0.75;
    crown.castShadow = true;
    g.add(crown);
  }

  // Round white gazebo with a red conical roof.
  cyl(g, M.white, 2.6, 2.6, 0.4, -6, 0.2, 8, 10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cyl(g, M.white, 0.09, 0.09, 2.4, -6 + Math.cos(a) * 2.2, 1.6, 8 + Math.sin(a) * 2.2, 5);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.0, 1.6, 8), M.roofRed);
  roof.position.set(-6, 3.6, 8);
  roof.castShadow = true;
  g.add(roof);

  // Navigation beacon on the western tip.
  cyl(g, M.white, 0.3, 0.4, 3, -18, 1.5 - 2, -2, 6);
  const lamp = makeLamp(0xFFB0A0);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 5), lamp);
  bulb.position.set(-18, 3.2 - 2, -2);
  g.add(bulb);

  attachNight(g, [lamp], 2);
  return g;
}
