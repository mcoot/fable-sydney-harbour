// Barangaroo precinct — Crown Sydney + International Towers Sydney.
//
// Module contract (see docs/architecture.md):
//   export function createBarangaroo() -> THREE.Group
//   - units are metres; y=0 is ground level at the group origin
//   - built with +x = east, -z = north; the group origin sits at Crown
//     Sydney, with the other towers offset to the south (+z)
//   - group.userData.setNight(nightFactor 0..1) fades window emissives
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------

function makeCrownGlassMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xb9cbd6,
    metalness: 0.85,
    roughness: 0.12,
    envMapIntensity: 1.4,
  });
}

function makeTowerGlassMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x6e7d8c,
    metalness: 0.6,
    roughness: 0.28,
  });
}

function makeFinMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xa8703c,
    metalness: 0.75,
    roughness: 0.35,
  });
}

function makePodiumMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x8a8f94,
    metalness: 0.3,
    roughness: 0.6,
  });
}

function makeTimberMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x9c7a4d,
    metalness: 0.05,
    roughness: 0.75,
  });
}

// Emissive window-strip material used for night lighting. Starts fully off
// (emissiveIntensity 0) and is faded in by setNight().
function makeWindowMaterial(color) {
  return new THREE.MeshStandardMaterial({
    color: 0x2a2f36,
    metalness: 0.2,
    roughness: 0.5,
    emissive: color,
    emissiveIntensity: 0,
  });
}

// ---------------------------------------------------------------------------
// Crown Sydney — three twisting curved "petal" volumes lofted from rounded
// cross-sections that rotate and taper with height.
// ---------------------------------------------------------------------------

// Builds one tapering, twisting petal as a lofted BufferGeometry.
// The cross-section is a lens/petal shape (two arcs) scaled and rotated per
// level, producing the sculptural curved-glass look cheaply (no textures,
// modest triangle count).
function buildPetalGeometry({
  baseHeight,
  topHeight,
  segments = 10,
  radial = 14,
  baseRadius = 15,
  topRadius = 6,
  bulgeAt = 0.72, // where along height the flare-out peak sits (0..1)
  bulgeAmount = 1.18,
  twistTurns = 0.28,
  petalSquash = 0.55, // flattens the lens cross-section
}) {
  const positions = [];
  const normals = [];
  const indices = [];
  const ringPoints = []; // per level: array of {x,z}

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 at base, 1 at top
    const y = baseHeight + (topHeight - baseHeight) * t;

    // Height-based radius profile: taper toward top but flare near bulgeAt.
    let radiusT;
    if (t <= bulgeAt) {
      const local = t / bulgeAt;
      radiusT = THREE.MathUtils.lerp(1, bulgeAmount, Math.sin(local * Math.PI * 0.5));
    } else {
      const local = (t - bulgeAt) / (1 - bulgeAt);
      radiusT = THREE.MathUtils.lerp(bulgeAmount, topRadius / baseRadius, local * local);
    }
    const radius = baseRadius * radiusT;
    const twist = twistTurns * Math.PI * 2 * t;

    const ring = [];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      // Lens/petal cross-section: squash radius depending on angle so the
      // petal reads as a curved triangular volume rather than a cylinder.
      const lobe = 0.65 + 0.35 * Math.cos(a * 1.0);
      const rx = radius * lobe;
      const rz = radius * lobe * petalSquash;
      const x = Math.cos(a + twist) * rx;
      const z = Math.sin(a + twist) * rz;
      ring.push({ x, y, z });
    }
    ringPoints.push(ring);
  }

  for (const ring of ringPoints) {
    for (const p of ring) positions.push(p.x, p.y, p.z);
  }

  const ringCount = ringPoints.length;
  const perRing = radial + 1;
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * perRing + j;
      const b = i * perRing + j + 1;
      const c = (i + 1) * perRing + j;
      const d = (i + 1) * perRing + j + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCrownTower() {
  const group = new THREE.Group();
  const glassMat = makeCrownGlassMaterial();
  const windowMat = makeWindowMaterial(0xfff2c8);

  const podiumHeight = 20;
  const towerBase = podiumHeight;
  const towerTop = 271;

  // Podium at the base.
  const podiumGeo = new THREE.CylinderGeometry(24, 27, podiumHeight, 8, 1);
  const podium = new THREE.Mesh(podiumGeo, makePodiumMaterial());
  podium.position.y = podiumHeight / 2;
  podium.castShadow = true;
  podium.receiveShadow = true;
  group.add(podium);

  // Three twisting petals arranged 120 degrees apart, footprint ~60x40 m
  // overall (petals overlap near the core so the combined footprint reads
  // as one sculptural mass).
  const petalConfigs = [
    { angle: 0, baseRadius: 17, topRadius: 5.5, bulgeAmount: 1.22, twistTurns: 0.30 },
    { angle: (Math.PI * 2) / 3, baseRadius: 15.5, topRadius: 5, bulgeAmount: 1.16, twistTurns: 0.26 },
    { angle: (Math.PI * 4) / 3, baseRadius: 16, topRadius: 4.8, bulgeAmount: 1.20, twistTurns: 0.33 },
  ];

  const windowStrips = [];

  for (const cfg of petalConfigs) {
    const geo = buildPetalGeometry({
      baseHeight: towerBase,
      topHeight: towerTop,
      segments: 12,
      radial: 12,
      baseRadius: cfg.baseRadius,
      topRadius: cfg.topRadius,
      bulgeAmount: cfg.bulgeAmount,
      twistTurns: cfg.twistTurns,
      petalSquash: 0.5,
    });
    const mesh = new THREE.Mesh(geo, glassMat);
    mesh.position.set(Math.cos(cfg.angle) * 6, 0, Math.sin(cfg.angle) * 6);
    mesh.rotation.y = cfg.angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Cheap window-strip banding: a few thin emissive rings wrapped around
    // each petal near mid/upper height, reused for the night crown glow.
    for (const frac of [0.35, 0.55, 0.75, 0.9]) {
      const y = towerBase + (towerTop - towerBase) * frac;
      const bandGeo = new THREE.CylinderGeometry(
        cfg.baseRadius * 0.55,
        cfg.baseRadius * 0.55,
        1.6,
        12,
        1,
        true
      );
      const band = new THREE.Mesh(bandGeo, windowMat);
      band.position.set(Math.cos(cfg.angle) * 6, y, Math.sin(cfg.angle) * 6);
      band.rotation.y = cfg.angle;
      band.castShadow = false;
      band.receiveShadow = false;
      group.add(band);
      windowStrips.push(band);
    }
  }

  // Subtle crown glow at the very top, used only at night.
  const glowGeo = new THREE.SphereGeometry(6, 10, 8);
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x22262c,
    emissive: 0xfff2c8,
    emissiveIntensity: 0,
    metalness: 0.1,
    roughness: 0.4,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.y = towerTop + 2;
  group.add(glow);

  return { group, windowMat, glowMat };
}

// ---------------------------------------------------------------------------
// International Towers Sydney — three rounded-rectangle slabs with bronze
// vertical fin accents.
// ---------------------------------------------------------------------------

// Rounded-rectangle footprint used as an extrude profile for the slab shell.
function roundedRectShape(width, depth, radius) {
  const w = width / 2;
  const d = depth / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-w + radius, -d);
  shape.lineTo(w - radius, -d);
  shape.absarc(w - radius, -d + radius, radius, -Math.PI / 2, 0, false);
  shape.lineTo(w, d - radius);
  shape.absarc(w - radius, d - radius, radius, 0, Math.PI / 2, false);
  shape.lineTo(-w + radius, d);
  shape.absarc(-w + radius, d - radius, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(-w, -d + radius);
  shape.absarc(-w + radius, -d + radius, radius, Math.PI, Math.PI * 1.5, false);
  return shape;
}

function buildOfficeTower({ width, depth, height, radius, finColor, glassMat, finMat, windowMat }) {
  const group = new THREE.Group();

  // Gentle taper: extrude the rounded rect, then slightly scale the top via
  // a second stacked segment for a subtle setback (keeps triangle count low
  // while reading as a tapered slab rather than a plain box).
  const lowerHeight = height * 0.82;
  const upperHeight = height - lowerHeight;

  const lowerShape = roundedRectShape(width, depth, radius);
  const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
    depth: lowerHeight,
    bevelEnabled: false,
    curveSegments: 8,
  });
  lowerGeo.rotateX(-Math.PI / 2);
  const lower = new THREE.Mesh(lowerGeo, glassMat);
  lower.castShadow = true;
  lower.receiveShadow = true;
  group.add(lower);

  const upperShape = roundedRectShape(width * 0.82, depth * 0.82, radius * 0.82);
  const upperGeo = new THREE.ExtrudeGeometry(upperShape, {
    depth: upperHeight,
    bevelEnabled: false,
    curveSegments: 8,
  });
  upperGeo.rotateX(-Math.PI / 2);
  const upper = new THREE.Mesh(upperGeo, glassMat);
  upper.position.y = lowerHeight;
  upper.castShadow = true;
  upper.receiveShadow = true;
  group.add(upper);

  // Bronze/copper vertical fin accents on the long (east/west) facades —
  // thin instanced boxes, cheap and reads as the signature look.
  const finCount = 14;
  const finWidth = 0.9;
  const finDepth = 0.6;
  const finHeight = lowerHeight * 0.98;
  const finGeo = new THREE.BoxGeometry(finWidth, finHeight, finDepth);
  const finsPerSide = finCount;
  const totalFins = finsPerSide * 2;
  const finMesh = new THREE.InstancedMesh(finGeo, finMat, totalFins);
  finMesh.castShadow = true;
  finMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let idx = 0;
  const halfW = width / 2;
  const halfD = depth / 2;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < finsPerSide; i++) {
      const t = (i + 0.5) / finsPerSide - 0.5;
      dummy.position.set(t * width * 0.92, finHeight / 2 + 0.2, side * (halfD + finDepth / 2 - 0.05));
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      finMesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  group.add(finMesh);

  // Window strip bands on the short (glass) faces for night lighting.
  const windowStrips = [];
  const bandCount = 6;
  for (let i = 0; i < bandCount; i++) {
    const frac = (i + 0.5) / bandCount;
    const y = lowerHeight * 0.06 + frac * lowerHeight * 0.9;
    const bandGeo = new THREE.BoxGeometry(width * 0.9, lowerHeight / bandCount * 0.35, depth * 0.9 + 0.4);
    const band = new THREE.Mesh(bandGeo, windowMat);
    band.position.y = y;
    group.add(band);
    windowStrips.push(band);
  }

  // Flat roof cap.
  const roofGeo = new THREE.ExtrudeGeometry(upperShape, {
    depth: 0.6,
    bevelEnabled: false,
    curveSegments: 8,
  });
  roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, finMat);
  roof.position.y = height;
  roof.castShadow = true;
  group.add(roof);

  return { group, windowStrips };
}

// ---------------------------------------------------------------------------
// Low timber-toned "House" buildings for texture between Crown and the
// office towers.
// ---------------------------------------------------------------------------

function buildHouseBuilding({ width, depth, height }) {
  const group = new THREE.Group();
  const timberMat = makeTimberMaterial();

  const shape = roundedRectShape(width, depth, Math.min(width, depth) * 0.12);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 6,
  });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, timberMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  // A few horizontal timber datum bands for visual texture.
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x7a5b34,
    metalness: 0.05,
    roughness: 0.8,
  });
  const bands = 3;
  for (let i = 1; i <= bands; i++) {
    const y = (height / (bands + 1)) * i;
    const bandGeo = new THREE.BoxGeometry(width + 0.4, 0.6, depth + 0.4);
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = y;
    band.castShadow = true;
    group.add(band);
  }

  return group;
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export function createBarangaroo() {
  const group = new THREE.Group();
  group.name = 'barangaroo';

  const lit = []; // { setIntensity(f) } style callbacks collected below
  const windowMaterials = [];
  const glowMaterials = [];

  // --- Crown Sydney at the group origin -----------------------------------
  const crown = buildCrownTower();
  group.add(crown.group);
  windowMaterials.push(crown.windowMat);
  glowMaterials.push(crown.glowMat);

  // --- International Towers Sydney: south of Crown along +z, stepping ----
  // east (+x) as they go south. ~130 m apart.
  const towerGlassMat = makeTowerGlassMaterial();
  const finMat = makeFinMaterial();
  const towerWindowMat = makeWindowMaterial(0xdce8ff);
  windowMaterials.push(towerWindowMat);

  const officeTowerSpecs = [
    // Tower 3: northmost of the three, closest to Crown.
    { z: 150, x: 20, height: 168, width: 68, depth: 44 },
    // Tower 2: middle.
    { z: 280, x: 42, height: 178, width: 70, depth: 45 },
    // Tower 1: southmost, tallest.
    { z: 410, x: 66, height: 217, width: 72, depth: 46 },
  ];

  for (const spec of officeTowerSpecs) {
    const { group: towerGroup, windowStrips } = buildOfficeTower({
      width: spec.width,
      depth: spec.depth,
      height: spec.height,
      radius: 6,
      finColor: 0xa8703c,
      glassMat: towerGlassMat,
      finMat,
      windowMat: towerWindowMat,
    });
    towerGroup.position.set(spec.x, 0, spec.z);
    group.add(towerGroup);
  }

  // --- Low timber "House" buildings between Crown and the towers ---------
  const houseSpecs = [
    { x: 8, z: 60, width: 30, depth: 22, height: 22 },
    { x: -6, z: 95, width: 26, depth: 20, height: 25 },
  ];
  for (const spec of houseSpecs) {
    const house = buildHouseBuilding({ width: spec.width, depth: spec.depth, height: spec.height });
    house.position.set(spec.x, 0, spec.z);
    group.add(house);
  }

  // --- Night lighting -------------------------------------------------------
  group.userData.setNight = (f) => {
    const clamped = THREE.MathUtils.clamp(f, 0, 1);
    for (const mat of windowMaterials) mat.emissiveIntensity = clamped * 1.6;
    for (const mat of glowMaterials) mat.emissiveIntensity = clamped * 2.2;
  };

  return group;
}
