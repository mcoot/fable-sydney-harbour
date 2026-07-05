// Sydney Tower (Centrepoint) — stylised model.
// Units metres. y=0 is street/roof-base level at the site.
// +x = east, -z = north, +y = up. Centred on origin (podium footprint centre).
import * as THREE from 'three';

const PODIUM_SIZE = 90; // plan footprint, m
const PODIUM_HEIGHT = 28; // m, tower shaft rises from its roof
const SHAFT_DIAMETER = 7;
const SHAFT_TOP = 224; // m above street level, where the turret starts
const TURRET_BOTTOM = 224;
const TURRET_TOP = 260;
const TURRET_DIAMETER = 24;
const SPIRE_TOP = 309; // total structure height
const CABLE_ANCHOR_HEIGHT = 180; // m, where stay cables meet the shaft

function addMesh(group, geometry, material, y, castShadow = true, receiveShadow = true) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = y;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  group.add(mesh);
  return mesh;
}

export function createSydneyTower() {
  const group = new THREE.Group();
  group.name = 'sydneyTower';

  // ---- Materials ------------------------------------------------------
  const podiumMat = new THREE.MeshStandardMaterial({
    color: 0x5a4636, // muted brown-bronze glazing
    metalness: 0.5,
    roughness: 0.45,
  });
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0xf2ede1, // white/cream
    metalness: 0.15,
    roughness: 0.55,
  });
  const turretBandMat = new THREE.MeshStandardMaterial({
    color: 0xb8862f, // bronze-gold
    metalness: 0.75,
    roughness: 0.3,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const turretLipMat = new THREE.MeshStandardMaterial({
    color: 0x8a6423,
    metalness: 0.8,
    roughness: 0.25,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xf5f2ea, // white cap
    metalness: 0.2,
    roughness: 0.4,
  });
  const spireWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf5f2ea,
    metalness: 0.3,
    roughness: 0.4,
  });
  const spireRedMat = new THREE.MeshStandardMaterial({
    color: 0xb02020,
    metalness: 0.2,
    roughness: 0.4,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xcfcfcf,
    metalness: 0.9,
    roughness: 0.35,
  });

  // ---- Podium (Westfield / Centrepoint building) -----------------------
  const podiumGeo = new THREE.BoxGeometry(PODIUM_SIZE, PODIUM_HEIGHT, PODIUM_SIZE);
  addMesh(group, podiumGeo, podiumMat, PODIUM_HEIGHT / 2);

  // Subtle podium roof detail (parapet lip) for silhouette interest.
  const parapetGeo = new THREE.BoxGeometry(PODIUM_SIZE + 1, 1.2, PODIUM_SIZE + 1);
  addMesh(group, parapetGeo, podiumMat, PODIUM_HEIGHT + 0.6);

  // ---- Shaft ------------------------------------------------------------
  const shaftHeight = SHAFT_TOP - PODIUM_HEIGHT;
  const shaftGeo = new THREE.CylinderGeometry(
    SHAFT_DIAMETER / 2,
    SHAFT_DIAMETER / 2 + 0.6, // very slight taper, wider at base
    shaftHeight,
    20
  );
  addMesh(group, shaftGeo, shaftMat, PODIUM_HEIGHT + shaftHeight / 2);

  // ---- Turret (golden "bucket") -----------------------------------------
  const turretGroup = new THREE.Group();
  group.add(turretGroup);

  // Lip at bottom of turret (slightly wider flare where it meets the shaft).
  const lipHeight = 4;
  const lipGeo = new THREE.CylinderGeometry(
    TURRET_DIAMETER / 2 * 0.55,
    SHAFT_DIAMETER / 2 + 0.6,
    lipHeight,
    20
  );
  addMesh(turretGroup, lipGeo, turretLipMat, TURRET_BOTTOM + lipHeight / 2);

  // Banded levels: observation deck + revolving restaurant stack, built as a
  // few stacked truncated cones/cylinders of slightly different radii.
  const bandDefs = [
    { yBottom: TURRET_BOTTOM + lipHeight, h: 10, rBottom: 0.55, rTop: 1.0 }, // flare out
    { yBottom: TURRET_BOTTOM + lipHeight + 10, h: 9, rBottom: 1.0, rTop: 1.0 }, // observation deck, full width
    { yBottom: TURRET_BOTTOM + lipHeight + 19, h: 8, rBottom: 1.0, rTop: 0.92 }, // revolving restaurant
    { yBottom: TURRET_BOTTOM + lipHeight + 27, h: 6, rBottom: 0.92, rTop: 0.7 }, // taper toward top
  ];
  const turretMaxR = TURRET_DIAMETER / 2;
  for (const b of bandDefs) {
    const geo = new THREE.CylinderGeometry(
      b.rTop * turretMaxR,
      b.rBottom * turretMaxR,
      b.h,
      24
    );
    addMesh(turretGroup, geo, turretBandMat, b.yBottom + b.h / 2);
  }

  // White cap on top of the turret.
  const capBottomY = bandDefs[bandDefs.length - 1].yBottom + bandDefs[bandDefs.length - 1].h;
  const capHeight = TURRET_TOP - capBottomY;
  const capGeo = new THREE.CylinderGeometry(
    SHAFT_DIAMETER / 2 * 0.9,
    bandDefs[bandDefs.length - 1].rTop * turretMaxR,
    Math.max(capHeight, 0.1),
    20
  );
  addMesh(turretGroup, capGeo, capMat, capBottomY + capHeight / 2);

  // Turret "windows" band used purely for the night emissive glow — a thin
  // cylinder slightly larger in radius than the observation-deck band so it
  // reads as a lit ring without needing textures.
  const windowBandGeo = new THREE.CylinderGeometry(
    turretMaxR * 1.005,
    turretMaxR * 1.005,
    9,
    24,
    1,
    true
  );
  const windowBandMat = new THREE.MeshStandardMaterial({
    color: 0x3a2c14,
    metalness: 0.2,
    roughness: 0.6,
    emissive: 0x000000,
    emissiveIntensity: 0,
    side: THREE.DoubleSide,
  });
  const windowBand = addMesh(
    turretGroup,
    windowBandGeo,
    windowBandMat,
    TURRET_BOTTOM + lipHeight + 10 + 9 / 2,
    false,
    false
  );

  // ---- Spire / antenna ----------------------------------------------------
  const spireGroup = new THREE.Group();
  group.add(spireGroup);

  const spireHeight = SPIRE_TOP - TURRET_TOP;
  const whiteSpireHeight = spireHeight * 0.65;
  const redSpireHeight = spireHeight - whiteSpireHeight;

  const spireWhiteGeo = new THREE.CylinderGeometry(0.35, 0.9, whiteSpireHeight, 12);
  addMesh(spireGroup, spireWhiteGeo, spireWhiteMat, TURRET_TOP + whiteSpireHeight / 2);

  const spireRedGeo = new THREE.CylinderGeometry(0.12, 0.35, redSpireHeight, 12);
  addMesh(
    spireGroup,
    spireRedGeo,
    spireRedMat,
    TURRET_TOP + whiteSpireHeight + redSpireHeight / 2
  );

  // Aviation beacon at the very tip.
  const beaconGeo = new THREE.SphereGeometry(0.55, 10, 8);
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2020,
    emissive: 0xff0000,
    emissiveIntensity: 0,
  });
  const beacon = addMesh(spireGroup, beaconGeo, beaconMat, SPIRE_TOP + 0.4, true, false);
  const beaconLight = new THREE.PointLight(0xff2020, 0, 60, 2);
  beaconLight.position.y = SPIRE_TOP + 0.4;
  spireGroup.add(beaconLight);

  // ---- Stay cables --------------------------------------------------------
  // Real tower: 56 stay cables from the turret base fanning down to the
  // podium roof. Stylised as 16 thin cylinders anchored in 4 groups at the
  // podium roof corners, fanning up to the shaft at ~180 m.
  const cableGroup = new THREE.Group();
  group.add(cableGroup);

  const cableTopY = CABLE_ANCHOR_HEIGHT;
  const cableTopRadius = SHAFT_DIAMETER / 2 + 0.3;
  const cablesPerCorner = 4;
  const cornerInset = PODIUM_SIZE / 2 - 3; // anchor points near roof corners
  const corners = [
    { x: cornerInset, z: cornerInset },
    { x: -cornerInset, z: cornerInset },
    { x: -cornerInset, z: -cornerInset },
    { x: cornerInset, z: -cornerInset },
  ];

  for (const corner of corners) {
    for (let i = 0; i < cablesPerCorner; i++) {
      // Spread each corner's cables across a small arc of top anchor angles
      // for a fanned appearance, rather than all converging on one point.
      const spread = (i - (cablesPerCorner - 1) / 2) * 0.28;
      const cornerAngle = Math.atan2(corner.x, corner.z);
      const angle = cornerAngle + spread;
      const topX = Math.sin(angle) * cableTopRadius;
      const topZ = Math.cos(angle) * cableTopRadius;

      const bottom = new THREE.Vector3(corner.x, PODIUM_HEIGHT, corner.z);
      const top = new THREE.Vector3(topX, cableTopY, topZ);
      const mid = bottom.clone().add(top).multiplyScalar(0.5);
      const length = bottom.distanceTo(top);

      const cableGeo = new THREE.CylinderGeometry(0.05, 0.05, length, 5);
      const cable = new THREE.Mesh(cableGeo, cableMat);
      cable.position.copy(mid);
      cable.lookAt(top);
      cable.rotateX(Math.PI / 2);
      cable.castShadow = true;
      cable.receiveShadow = false;
      cableGroup.add(cable);
    }
  }

  // ---- Night lighting & beacon animation ----------------------------------
  let beaconClock = 0;
  const BEACON_PERIOD = 1.0; // seconds

  group.userData.setNight = (f) => {
    const glow = THREE.MathUtils.clamp(f, 0, 1);
    turretBandMat.emissive.setHex(0xffaa33);
    turretBandMat.emissiveIntensity = glow * 0.9;
    windowBandMat.emissive.setHex(0xffcc66);
    windowBandMat.emissiveIntensity = glow * 1.4;
    shaftMat.emissive.setHex(0x8899ff);
    shaftMat.emissiveIntensity = glow * 0.12;
    spireRedMat.emissive.setHex(0xff2020);
    spireRedMat.emissiveIntensity = glow * 0.5;
  };

  group.userData.update = (dt) => {
    beaconClock = (beaconClock + dt) % BEACON_PERIOD;
    // Sharp on/off blink rather than a smooth pulse (aviation beacons snap).
    const on = beaconClock < BEACON_PERIOD * 0.5 ? 1 : 0;
    beaconMat.emissiveIntensity = on * 2.2;
    beaconLight.intensity = on * 3;
  };

  return group;
}
