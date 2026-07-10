// Stylised low-poly Sydney Harbour Bridge ("the coathanger").
//
// Local group space: y=0 is water level, +x = east, -z = north, +y = up.
// The steel arch spans the z-axis from z=-251.5 (north) to z=+251.5 (south),
// centred on the group origin, with approach viaducts continuing beyond the
// pylons on both ends. The caller (landmarks/index.js) positions/rotates the
// whole group in world/geographic space — nothing geographic is baked in here.
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Key dimensions (metres, stylised but proportion-correct)
// ---------------------------------------------------------------------------
const HALF_SPAN = 251.5;          // half of the 503 m arch span
const ARCH_TOP_Y = 134;           // top of upper arch chord above water
const ARCH_LOWER_PEAK_Y = 116;    // peak of lower arch chord above water
const DECK_Y = 49;                // deck height above water
const DECK_WIDTH = 49;            // deck width
const DECK_HALF_WIDTH = DECK_WIDTH / 2;
const RIB_HALF_GAP = 15;          // the two arch ribs sit +-15 m either side (30 m apart)
const PYLON_HEIGHT = 89;          // granite pylon height above water
const PYLON_END_Y = 89;           // upper chord meets pylon top height at arch ends
const LOWER_CHORD_END_Y = DECK_Y + 8; // lower chord ties in just above the deck at arch ends

const PIER_SPACING = 48;          // approach piers every ~48 m

// Approach viaduct centrelines in bridge-local metres (+x = east of the
// bridge axis, -z = north, y = deck height). Sampled from the OSM Bradfield
// Hwy carriageway midlines and the baked terrain: the north approach curves
// west past Milsons Point toward the Warringah Fwy, the south approach runs
// straight over The Rocks, and both touch down at the terrain height where
// roads.js resumes the draped ribbons (see CORRIDORS there — keep in sync).
// hw = deck half-width (tapers from the full 49 m deck to motorway width).
const NORTH_APPROACH = [
  { z: -251.5, x: 0,   y: 49.0, hw: 24.5 },
  { z: -330,   x: -10, y: 45.5, hw: 24.5 },
  { z: -400,   x: -22, y: 43.0, hw: 24.5 },
  { z: -450,   x: -40, y: 41.0, hw: 20 },
  { z: -490,   x: -58, y: 39.5, hw: 16 },
  { z: -520,   x: -77, y: 38.8, hw: 13 },
  { z: -548,   x: -97, y: 38.4, hw: 12 },
];
const SOUTH_APPROACH = [
  { z: 251.5, x: 0,  y: 49.0, hw: 24.5 },
  { z: 340,   x: 2,  y: 43.0, hw: 24.5 },
  { z: 420,   x: 2,  y: 37.5, hw: 22 },
  { z: 490,   x: 0,  y: 32.5, hw: 19 },
  { z: 540,   x: -3, y: 29.5, hw: 16 },
  { z: 578,   x: -6, y: 28.2, hw: 14 },
];

// Upper chord parabola: y(z) = ARCH_TOP_Y - kUpper * z^2
const K_UPPER = (ARCH_TOP_Y - PYLON_END_Y) / (HALF_SPAN * HALF_SPAN);
// Lower chord parabola: y(z) = ARCH_LOWER_PEAK_Y - kLower * z^2
const K_LOWER = (ARCH_LOWER_PEAK_Y - LOWER_CHORD_END_Y) / (HALF_SPAN * HALF_SPAN);

function upperChordY(z) {
  return ARCH_TOP_Y - K_UPPER * z * z;
}
function lowerChordY(z) {
  return ARCH_LOWER_PEAK_Y - K_LOWER * z * z;
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
const STEEL_COLOR = 0x5b6570; // "Harbour Bridge grey"
const GRANITE_COLOR = 0x9c9284; // warm grey-gold granite
const ROAD_COLOR = 0x2b2d31;
const RAIL_COLOR = 0x4a5058;

const steelMat = new THREE.MeshStandardMaterial({
  color: STEEL_COLOR,
  metalness: 0.55,
  roughness: 0.55,
  emissive: 0x000000,
  emissiveIntensity: 0,
});
const graniteMat = new THREE.MeshStandardMaterial({
  color: GRANITE_COLOR,
  metalness: 0.05,
  roughness: 0.9,
});
const roadMat = new THREE.MeshStandardMaterial({
  color: ROAD_COLOR,
  metalness: 0.05,
  roughness: 0.95,
});
const railMat = new THREE.MeshStandardMaterial({
  color: RAIL_COLOR,
  metalness: 0.4,
  roughness: 0.6,
});
const pierMat = new THREE.MeshStandardMaterial({
  color: 0x7d7568,
  metalness: 0.05,
  roughness: 0.9,
});
// Deck-edge night glow, shared by the main span and the approach viaducts
// (registered with nightMaterials once, in buildNightLights).
const approachGlowMat = new THREE.MeshStandardMaterial({
  color: 0xffe9c0,
  emissive: 0xffcc77,
  emissiveIntensity: 0,
  metalness: 0,
  roughness: 0.7,
});

const nightMaterials = []; // { mat, baseEmissiveIntensity } faded by setNight

function addMesh(group, geometry, material, x, y, z, castShadow = true) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Build helpers
// ---------------------------------------------------------------------------

// A single arch chord (upper or lower) as a run of angled box segments
// following the parabola, for one rib (given x offset). Returns nothing;
// adds meshes directly to the group.
function buildChordRib(group, xOffset, yFn, zStart, zEnd, segments, thickness) {
  const dz = (zEnd - zStart) / segments;
  for (let i = 0; i < segments; i++) {
    const z0 = zStart + i * dz;
    const z1 = z0 + dz;
    const y0 = yFn(z0);
    const y1 = yFn(z1);
    const midZ = (z0 + z1) / 2;
    const midY = (y0 + y1) / 2;
    const segLen = Math.hypot(z1 - z0, y1 - y0);
    const geo = new THREE.BoxGeometry(thickness, thickness, segLen);
    const mesh = new THREE.Mesh(geo, steelMat);
    mesh.position.set(xOffset, midY, midZ);
    // rotate about x-axis so the box's local z-axis follows the chord slope
    mesh.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

// Diagonal truss-work (X bracing) between upper and lower chords of a single
// rib, cheap thin cylinders placed at intervals.
function buildTrussDiagonals(group, xOffset, zStart, zEnd, count) {
  const dz = (zEnd - zStart) / count;
  const radius = 0.45;
  for (let i = 0; i < count; i++) {
    const za = zStart + i * dz;
    const zb = za + dz;
    const yUa = upperChordY(za);
    const yLb = lowerChordY(zb);
    const yUb = upperChordY(zb);
    const yLa = lowerChordY(za);

    // Only add diagonals where the lower chord is still meaningfully below
    // the upper chord (skip right at the very tips where they converge).
    if (yUa - yLa < 3) continue;

    // Diagonal 1: lower-a to upper-b
    addDiagonal(group, xOffset, za, yLa, zb, yUb, radius);
    // Diagonal 2: upper-a to lower-b
    addDiagonal(group, xOffset, za, yUa, zb, yLb, radius);
  }
}

function addDiagonal(group, x, z0, y0, z1, y1, radius) {
  const len = Math.hypot(z1 - z0, y1 - y0);
  if (len < 0.5) return;
  const geo = new THREE.CylinderGeometry(radius, radius, len, 5);
  const mesh = new THREE.Mesh(geo, steelMat);
  mesh.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2);
  // cylinder's local +y axis needs to point along (z1-z0, y1-y0)
  mesh.rotation.x = Math.atan2(z1 - z0, y1 - y0);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

// ---------------------------------------------------------------------------
// Main factory
// ---------------------------------------------------------------------------
export function createHarbourBridge() {
  const group = new THREE.Group();
  group.name = 'HarbourBridge';

  // --- Deck (arch span; the curved approach viaducts supply the rest) -----
  const spanLength = HALF_SPAN * 2 + 8; // slight overlap into the pylons
  const roadGeo = new THREE.BoxGeometry(DECK_WIDTH, 2.2, spanLength);
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.position.set(0, DECK_Y - 1.1, 0);
  road.castShadow = true;
  road.receiveShadow = true;
  group.add(road);

  // Side railings along the main span.
  const railGeo = new THREE.BoxGeometry(0.6, 1.6, spanLength);
  addMesh(group, railGeo, railMat, -DECK_HALF_WIDTH + 0.3, DECK_Y + 0.8, 0);
  addMesh(group, railGeo, railMat, DECK_HALF_WIDTH - 0.3, DECK_Y + 0.8, 0);

  // --- Arch ribs (upper + lower chords), two ribs either side of the deck -
  const chordThickness = 3.2;
  const chordSegments = 40;
  for (const xOffset of [-RIB_HALF_GAP, RIB_HALF_GAP]) {
    buildChordRib(group, xOffset, upperChordY, -HALF_SPAN, HALF_SPAN, chordSegments, chordThickness);
    buildChordRib(group, xOffset, lowerChordY, -HALF_SPAN, HALF_SPAN, chordSegments, chordThickness * 0.85);
    buildTrussDiagonals(group, xOffset, -HALF_SPAN + 6, HALF_SPAN - 6, 34);
  }

  // Cross-bracing between the two ribs across the top of the arch (upper
  // chords), a handful of horizontal struts plus a couple of X braces.
  {
    const crossCount = 18;
    const crossRadius = 0.5;
    for (let i = 0; i <= crossCount; i++) {
      const z = -HALF_SPAN + 8 + (i * (HALF_SPAN * 2 - 16)) / crossCount;
      const y = upperChordY(z);
      const geo = new THREE.CylinderGeometry(crossRadius, crossRadius, RIB_HALF_GAP * 2, 5);
      const mesh = new THREE.Mesh(geo, steelMat);
      mesh.position.set(0, y, z);
      mesh.rotation.z = Math.PI / 2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    // A few diagonal cross braces (simple X suggestion) between ribs.
    const xBraceCount = 8;
    for (let i = 0; i < xBraceCount; i++) {
      const z0 = -HALF_SPAN + 30 + (i * (HALF_SPAN * 2 - 60)) / xBraceCount;
      const z1 = z0 + (HALF_SPAN * 2 - 60) / xBraceCount;
      const y0 = upperChordY(z0);
      const y1 = upperChordY(z1);
      addBraceBetweenRibs(group, -RIB_HALF_GAP, y0, z0, RIB_HALF_GAP, y1, z1);
      addBraceBetweenRibs(group, RIB_HALF_GAP, y0, z0, -RIB_HALF_GAP, y1, z1);
    }
  }

  // --- Hangers: instanced vertical cylinders from lower chord to deck -----
  buildHangers(group);

  // --- Pylons: 4 granite towers at the arch ends, flanking the deck -------
  const pylonPositions = [
    [-DECK_HALF_WIDTH - 6, -HALF_SPAN],
    [DECK_HALF_WIDTH + 6, -HALF_SPAN],
    [-DECK_HALF_WIDTH - 6, HALF_SPAN],
    [DECK_HALF_WIDTH + 6, HALF_SPAN],
  ];
  for (const [x, z] of pylonPositions) {
    buildPylon(group, x, z);
  }

  // --- Approach viaducts on both ends --------------------------------------
  buildApproach(group, NORTH_APPROACH);
  buildApproach(group, SOUTH_APPROACH);

  // --- Flags at the arch summit --------------------------------------------
  buildFlags(group);

  // --- Night lighting: dotted lights along upper chords + deck glow -------
  buildNightLights(group);

  group.userData.setNight = (f) => {
    const clamped = THREE.MathUtils.clamp(f, 0, 1);
    for (const entry of nightMaterials) {
      entry.mat.emissiveIntensity = entry.base * clamped;
    }
  };

  return group;
}

// ---------------------------------------------------------------------------
// Cross-rib brace (simple diagonal box between the two ribs at the top)
// ---------------------------------------------------------------------------
function addBraceBetweenRibs(group, x0, y0, z0, x1, y1, z1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const geo = new THREE.BoxGeometry(0.6, 0.6, len);
  const mesh = new THREE.Mesh(geo, steelMat);
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  // orient local z-axis along the (dx,dy,dz) direction
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  mesh.quaternion.copy(quat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

// ---------------------------------------------------------------------------
// Hangers (instanced): vertical cylinders every ~15 m between lower chord
// and deck, on both ribs, only where the chord clears the deck meaningfully.
// ---------------------------------------------------------------------------
function buildHangers(group) {
  const spacing = 15;
  const minLen = 2.5;
  const radius = 0.28;

  const positions = [];
  for (const xOffset of [-RIB_HALF_GAP, RIB_HALF_GAP]) {
    for (let z = -HALF_SPAN + spacing / 2; z <= HALF_SPAN - spacing / 2; z += spacing) {
      const chordY = lowerChordY(z);
      const len = chordY - DECK_Y;
      if (len < minLen) continue;
      positions.push({ x: xOffset, z, len, midY: (chordY + DECK_Y) / 2 });
    }
  }

  if (positions.length === 0) return;

  // Use a unit-height cylinder and scale y per-instance for varying hanger
  // lengths.
  const geo = new THREE.CylinderGeometry(radius, radius, 1, 6);
  const mesh = new THREE.InstancedMesh(geo, steelMat, positions.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const m = new THREE.Matrix4();
  positions.forEach((p, i) => {
    m.makeScale(1, p.len, 1);
    m.setPosition(p.x, p.midY, p.z);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
}

// ---------------------------------------------------------------------------
// Granite pylons: square tapering towers with a small stepped top.
// ---------------------------------------------------------------------------
function buildPylon(group, x, z) {
  const baseSize = 18;
  const topSize = 12;
  const shaftHeight = PYLON_HEIGHT * 0.82;
  const capHeight = PYLON_HEIGHT - shaftHeight;

  // Tapering shaft built from a lathe-free approach: use a cylinder-esque
  // tapered box via a custom geometry (a frustum with 4 sides).
  const shaft = buildTaperedBox(baseSize, topSize, shaftHeight);
  const shaftMesh = new THREE.Mesh(shaft, graniteMat);
  shaftMesh.position.set(x, shaftHeight / 2, z);
  shaftMesh.castShadow = true;
  shaftMesh.receiveShadow = true;
  group.add(shaftMesh);

  // Small stepped top: two stacked smaller boxes.
  const step1Size = topSize * 0.85;
  const step1Height = capHeight * 0.5;
  addMesh(group, new THREE.BoxGeometry(step1Size, step1Height, step1Size), graniteMat,
    x, shaftHeight + step1Height / 2, z);

  const step2Size = topSize * 0.6;
  const step2Height = capHeight * 0.5;
  addMesh(group, new THREE.BoxGeometry(step2Size, step2Height, step2Size), graniteMat,
    x, shaftHeight + step1Height + step2Height / 2, z);
}

// Builds a frustum (tapered box) geometry, base centred at y=-h/2, top at y=h/2.
function buildTaperedBox(baseSize, topSize, height) {
  const hb = baseSize / 2;
  const ht = topSize / 2;
  const hh = height / 2;
  const vertices = new Float32Array([
    // bottom face (y = -hh)
    -hb, -hh, -hb,  hb, -hh, -hb,  hb, -hh, hb,  -hb, -hh, hb,
    // top face (y = hh)
    -ht, hh, -ht,  ht, hh, -ht,  ht, hh, ht,  -ht, hh, ht,
  ]);
  const indices = [
    // bottom
    0, 2, 1, 0, 3, 2,
    // top
    4, 5, 6, 4, 6, 7,
    // sides
    0, 1, 5, 0, 5, 4,
    1, 2, 6, 1, 6, 5,
    2, 3, 7, 2, 7, 6,
    3, 0, 4, 3, 4, 7,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Approach viaducts: swept deck ribbons following the NORTH/SOUTH_APPROACH
// centrelines (curving and descending to their touchdown points), with side
// railings, night glow strips, and piers every ~48 m down to the ground.
// ---------------------------------------------------------------------------

// Densify a centreline so no segment exceeds maxSeg metres (keeps the curve
// smooth); linear interpolation of x/y/hw between the authored points.
function densifyLine(pts, maxSeg) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(d / maxSeg));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        hw: a.hw + (b.hw - a.hw) * t,
      });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// One oriented box between two centreline points, at a lateral offset and
// vertical offset from the deck surface. Overlap hides joint wedges.
function addSweptBox(group, a, b, width, height, lateral, vertical, material) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1.5;
  // Horizontal perpendicular for the lateral offset.
  const hLen = Math.hypot(dx, dz) || 1;
  const px = -dz / hLen;
  const pz = dx / hLen;
  const geo = new THREE.BoxGeometry(width, height, len);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(
    (a.x + b.x) / 2 + px * lateral,
    (a.y + b.y) / 2 + vertical,
    (a.z + b.z) / 2 + pz * lateral
  );
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function buildApproach(group, centreline) {
  const pts = densifyLine(centreline, 30);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const hw = (a.hw + b.hw) / 2;
    // Deck slab (top face at the profile height).
    addSweptBox(group, a, b, hw * 2, 2.2, 0, -1.1, roadMat);
    // Railings + night glow strips along both edges.
    for (const side of [-1, 1]) {
      addSweptBox(group, a, b, 0.5, 1.4, side * (hw - 0.3), 0.7, railMat);
      const glow = addSweptBox(group, a, b, 0.3, 0.2, side * (hw - 1.2), 0.15, approachGlowMat);
      glow.castShadow = false;
      glow.receiveShadow = false;
    }
  }

  // Piers: walk the centreline, one pair every ~PIER_SPACING metres, from
  // just under the deck down to y=0 (buried on high ground — harmless).
  let acc = PIER_SPACING * 0.6;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    acc += d;
    if (acc < PIER_SPACING) continue;
    acc = 0;
    const hLen = d || 1;
    const px = -(b.z - a.z) / hLen;
    const pz = (b.x - a.x) / hLen;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const midZ = (a.z + b.z) / 2;
    const hw = (a.hw + b.hw) / 2;
    const pierHeight = midY - 1.1;
    if (pierHeight < 3) continue;
    const pierWidth = 3.5 + pierHeight * 0.03;
    for (const side of [-1, 1]) {
      const geo = new THREE.BoxGeometry(pierWidth, pierHeight, pierWidth);
      const mesh = new THREE.Mesh(geo, pierMat);
      mesh.position.set(midX + px * side * (hw - 5), pierHeight / 2, midZ + pz * side * (hw - 5));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

// ---------------------------------------------------------------------------
// Flags at the arch summit: Australian + Aboriginal, simple coloured quads.
// ---------------------------------------------------------------------------
function buildFlags(group) {
  const poleHeight = 8;
  const poleRadius = 0.3;
  const flagW = 4;
  const flagH = 2.4;
  const summitY = upperChordY(0);

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.5, roughness: 0.5 });
  const flagDefs = [
    { x: -4, color: 0x00247d }, // Australian flag (blue field, simplified)
    { x: 4, color: 0x8b1a1a },  // Aboriginal flag (simplified, red/black/yellow band)
  ];

  for (const def of flagDefs) {
    const poleGeo = new THREE.CylinderGeometry(poleRadius, poleRadius, poleHeight, 6);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(def.x, summitY + poleHeight / 2, 0);
    pole.castShadow = true;
    pole.receiveShadow = true;
    group.add(pole);

    const flagMat = new THREE.MeshStandardMaterial({
      color: def.color,
      side: THREE.DoubleSide,
      metalness: 0.1,
      roughness: 0.8,
    });
    const flagGeo = new THREE.PlaneGeometry(flagW, flagH);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(def.x + (def.x < 0 ? -flagW / 2 : flagW / 2), summitY + poleHeight - flagH / 2, 0);
    flag.castShadow = true;
    flag.receiveShadow = true;
    group.add(flag);
  }
}

// ---------------------------------------------------------------------------
// Night lighting: dotted warm lights along upper chords (instanced spheres)
// plus a soft deck-lighting glow strip. Emissive intensity faded via setNight.
// ---------------------------------------------------------------------------
function buildNightLights(group) {
  const lightSpacing = 12;
  const positions = [];
  for (const xOffset of [-RIB_HALF_GAP, RIB_HALF_GAP]) {
    for (let z = -HALF_SPAN; z <= HALF_SPAN; z += lightSpacing) {
      positions.push({ x: xOffset, y: upperChordY(z) + 1, z });
    }
  }

  const bulbGeo = new THREE.SphereGeometry(0.6, 6, 6);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffdca0,
    emissive: 0xffaa44,
    emissiveIntensity: 0,
    metalness: 0,
    roughness: 0.6,
  });
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, positions.length);
  bulbs.castShadow = false;
  bulbs.receiveShadow = false;
  const m = new THREE.Matrix4();
  positions.forEach((p, i) => {
    m.makeTranslation(p.x, p.y, p.z);
    bulbs.setMatrixAt(i, m);
  });
  bulbs.instanceMatrix.needsUpdate = true;
  group.add(bulbs);
  nightMaterials.push({ mat: bulbMat, base: 1.4 });

  // Deck lighting glow: thin emissive strips along the main-span deck edges
  // (the approach viaducts add their own segments using the same material).
  const glowGeo = new THREE.BoxGeometry(0.3, 0.2, HALF_SPAN * 2);
  for (const gx of [-DECK_HALF_WIDTH + 1.2, DECK_HALF_WIDTH - 1.2]) {
    const glow = new THREE.Mesh(glowGeo, approachGlowMat);
    glow.position.set(gx, DECK_Y + 0.15, 0);
    glow.castShadow = false;
    glow.receiveShadow = false;
    group.add(glow);
  }
  nightMaterials.push({ mat: approachGlowMat, base: 0.9 });
}
