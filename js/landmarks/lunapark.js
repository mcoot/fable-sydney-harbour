// Luna Park Sydney, Milsons Point — stylised low-poly funfair.
// The famous grinning entrance face + art-deco towers face -z (the harbour).
// Behind it (along +z) sits a small boardwalk strip with Coney Island and a
// couple of sideshow buildings, plus the Ferris wheel.
import * as THREE from 'three';

function makeMaterials() {
  return {
    towerWhite: new THREE.MeshStandardMaterial({ color: 0xf2ede0, roughness: 0.75 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.4, metalness: 0.6 }),
    flesh: new THREE.MeshStandardMaterial({ color: 0xe8b48a, roughness: 0.8 }),
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
    teeth: new THREE.MeshStandardMaterial({ color: 0xfdf6e3, roughness: 0.5 }),
    mouth: new THREE.MeshStandardMaterial({ color: 0x611414, roughness: 0.8 }),
    eyeWhite: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }),
    eyeBlack: new THREE.MeshStandardMaterial({ color: 0x181818, roughness: 0.3 }),
    rayYellow: new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.5 }),
    rayOrange: new THREE.MeshStandardMaterial({ color: 0xff8c1a, roughness: 0.5 }),
    tunnelDark: new THREE.MeshStandardMaterial({ color: 0x2a2020, roughness: 0.9 }),
    creamWall: new THREE.MeshStandardMaterial({ color: 0xf3e6c8, roughness: 0.8 }),
    redStripe: new THREE.MeshStandardMaterial({ color: 0xc23b3b, roughness: 0.6 }),
    flagBlue: new THREE.MeshStandardMaterial({ color: 0x2f5f8f, roughness: 0.6 }),
    flagRed: new THREE.MeshStandardMaterial({ color: 0xc23b3b, roughness: 0.6 }),
    boardwalk: new THREE.MeshStandardMaterial({ color: 0x8a7358, roughness: 0.95 }),
    sideshowA: new THREE.MeshStandardMaterial({ color: 0x7fb2b0, roughness: 0.75 }),
    sideshowB: new THREE.MeshStandardMaterial({ color: 0xd88a5a, roughness: 0.75 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8f8f8f, roughness: 0.5, metalness: 0.5 }),
    gondola: new THREE.MeshStandardMaterial({ color: 0xd23c3c, roughness: 0.6 }),
    bulbWarm: new THREE.MeshStandardMaterial({
      color: 0xfff2c0, emissive: new THREE.Color(0xffcf6b), emissiveIntensity: 0,
    }),
  };
}

// --- Entrance face -----------------------------------------------------------
function buildFace(mats) {
  const face = new THREE.Group();
  face.name = 'entranceFace';

  // Flesh-tone dome head (roughly 9m across the crown assembly).
  const headGeo = new THREE.SphereGeometry(4.6, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const head = new THREE.Mesh(headGeo, mats.flesh);
  head.castShadow = true;
  head.receiveShadow = true;
  face.add(head);

  // Sun-ray spiky crown: alternating yellow/orange low-poly triangle cones.
  const rayCount = 14;
  const rayGeo = new THREE.ConeGeometry(0.55, 2.4, 3);
  for (let i = 0; i < rayCount; i++) {
    const a = (i / rayCount) * Math.PI - Math.PI / 2 - Math.PI / 2;
    const mat = i % 2 === 0 ? mats.rayYellow : mats.rayOrange;
    const ray = new THREE.Mesh(rayGeo, mat);
    const r = 4.0;
    ray.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.9 + 1.0, -0.3);
    ray.rotation.z = a - Math.PI / 2;
    ray.rotation.y = Math.PI * 0.15;
    ray.castShadow = true;
    face.add(ray);
    face.userData.rays = face.userData.rays || [];
    face.userData.rays.push(ray);
  }

  // Eyes: big white ovals with black pupils.
  for (const side of [-1, 1]) {
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(1.05, 8, 6), mats.eyeWhite);
    eyeWhite.position.set(side * 1.7, 1.0, 3.7);
    eyeWhite.scale.set(1, 1.25, 0.5);
    eyeWhite.castShadow = true;
    face.add(eyeWhite);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), mats.eyeBlack);
    pupil.position.set(side * 1.7, 0.9, 4.15);
    face.add(pupil);
  }

  // Wide grinning mouth with teeth: a curved dark cavity + a row of white boxes.
  const mouthGeo = new THREE.BoxGeometry(5.6, 1.7, 1.2);
  const mouth = new THREE.Mesh(mouthGeo, mats.mouth);
  mouth.position.set(0, -1.9, 3.6);
  mouth.rotation.x = -0.12;
  face.add(mouth);

  const toothCount = 8;
  const toothGeo = new THREE.BoxGeometry(0.55, 0.6, 0.3);
  for (let i = 0; i < toothCount; i++) {
    const t = (i / (toothCount - 1) - 0.5) * 5.0;
    const upper = new THREE.Mesh(toothGeo, mats.teeth);
    upper.position.set(t, -1.25, 4.15);
    upper.castShadow = true;
    face.add(upper);
  }

  face.position.set(0, 15.5, 0);
  return face;
}

// --- Art-deco towers ----------------------------------------------------------
function buildTower(mats, side) {
  const tower = new THREE.Group();
  const H = 35;
  const radius = 2.6;

  const bodyGeo = new THREE.CylinderGeometry(radius, radius * 1.15, H, 8, 4, false);
  const body = new THREE.Mesh(bodyGeo, mats.towerWhite);
  body.position.y = H / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  tower.add(body);

  // Fluting: thin vertical ridges around the octagon.
  const fluteGeo = new THREE.BoxGeometry(0.25, H * 0.94, 0.6);
  const fluteCount = 8;
  for (let i = 0; i < fluteCount; i++) {
    const a = (i / fluteCount) * Math.PI * 2;
    const flute = new THREE.Mesh(fluteGeo, mats.towerWhite);
    flute.position.set(Math.cos(a) * radius, H / 2, Math.sin(a) * radius);
    flute.rotation.y = -a;
    tower.add(flute);
  }

  // Gold dome + finial.
  const domeGeo = new THREE.SphereGeometry(radius * 1.05, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const dome = new THREE.Mesh(domeGeo, mats.gold);
  dome.position.y = H;
  dome.castShadow = true;
  tower.add(dome);

  const finialGeo = new THREE.ConeGeometry(0.35, 2.2, 6);
  const finial = new THREE.Mesh(finialGeo, mats.gold);
  finial.position.y = H + radius * 1.05 + 1.1;
  finial.castShadow = true;
  tower.add(finial);

  tower.position.set(side * 11, 0, -1.5);

  // Outline light strand positions collected for night festoons.
  tower.userData.lightPoints = [];
  const rings = 10;
  for (let r = 0; r < rings; r++) {
    const y = (r / (rings - 1)) * H;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + r * 0.3;
      tower.userData.lightPoints.push(
        new THREE.Vector3(
          tower.position.x + Math.cos(a) * (radius + 0.15),
          y,
          tower.position.z + Math.sin(a) * (radius + 0.15)
        )
      );
    }
  }
  return tower;
}

// --- Arched entry tunnel -------------------------------------------------------
function buildTunnel(mats) {
  const group = new THREE.Group();
  const archGeo = new THREE.CylinderGeometry(6, 6, 6, 12, 1, false, 0, Math.PI);
  const arch = new THREE.Mesh(archGeo, mats.tunnelDark);
  arch.rotation.z = Math.PI / 2;
  arch.rotation.y = Math.PI / 2;
  arch.position.set(0, 6, 0);
  arch.receiveShadow = true;
  group.add(arch);

  const backWallGeo = new THREE.BoxGeometry(13, 12, 1);
  const backWall = new THREE.Mesh(backWallGeo, mats.towerWhite);
  backWall.position.set(0, 6, 3.2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  const openingGeo = new THREE.CylinderGeometry(5.4, 5.4, 3, 12, 1, false, 0, Math.PI);
  const opening = new THREE.Mesh(openingGeo, mats.tunnelDark);
  opening.rotation.z = Math.PI / 2;
  opening.rotation.y = Math.PI / 2;
  opening.position.set(0, 5.4, 3.0);
  group.add(opening);

  return group;
}

// --- Coney Island pavilion ------------------------------------------------------
function buildConeyIsland(mats) {
  const group = new THREE.Group();
  const W = 40, D = 20, H = 8;

  const wallGeo = new THREE.BoxGeometry(W, H, D);
  const wall = new THREE.Mesh(wallGeo, mats.creamWall);
  wall.position.y = H / 2;
  wall.castShadow = true;
  wall.receiveShadow = true;
  group.add(wall);

  // Barrel roof made of a half-cylinder with alternating cream/red stripe bands.
  const segs = 16;
  const roofRadius = D / 2 + 1;
  const roofGeo = new THREE.CylinderGeometry(roofRadius, roofRadius, W, segs, 1, true, 0, Math.PI);
  const stripeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const posAttr = roofGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cCream = new THREE.Color(0xf3e6c8);
  const cRed = new THREE.Color(0xc23b3b);
  for (let i = 0; i < posAttr.count; i++) {
    // colour by segment along the cylinder's circumference (angle), giving
    // longitudinal stripes down the barrel.
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const angle = Math.atan2(z, x);
    const band = Math.floor(((angle + Math.PI) / Math.PI) * segs * 0.5);
    const col = band % 2 === 0 ? cCream : cRed;
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  roofGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const roof = new THREE.Mesh(roofGeo, stripeMat);
  roof.rotation.z = Math.PI / 2;
  roof.position.y = H;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // Little flag-topped turrets at each end.
  for (const side of [-1, 1]) {
    const turret = new THREE.Group();
    const turretBody = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.8, 3, 8),
      mats.creamWall
    );
    turretBody.position.y = H + 1.5;
    turretBody.castShadow = true;
    turret.add(turretBody);

    const turretRoof = new THREE.Mesh(new THREE.ConeGeometry(1.9, 2.2, 8), mats.redStripe);
    turretRoof.position.y = H + 3 + 1.1;
    turretRoof.castShadow = true;
    turret.add(turretRoof);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 5), mats.steel);
    pole.position.y = H + 3 + 2.2 + 0.8;
    turret.add(pole);

    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.55, 0.03),
      side < 0 ? mats.flagBlue : mats.flagRed
    );
    flag.position.set(0.45, H + 3 + 2.2 + 1.4, 0);
    turret.add(flag);

    turret.position.set(side * (W / 2 - 2), 0, 0);
    group.add(turret);
  }

  // Simple entry canopy with "CONEY ISLAND" suggested by a signage slab.
  const signGeo = new THREE.BoxGeometry(14, 2.2, 0.4);
  const sign = new THREE.Mesh(signGeo, mats.redStripe);
  sign.position.set(0, H - 1, -D / 2 - 0.3);
  sign.castShadow = true;
  group.add(sign);

  return group;
}

// --- Simple sideshow building -------------------------------------------------
function buildSideshow(mats, mat, w, d, h) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.72, h * 0.5, 4), mats.redStripe);
  roof.position.y = h + h * 0.22;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  group.add(roof);

  return group;
}

// --- Ferris wheel --------------------------------------------------------------
function buildFerrisWheel(mats) {
  const group = new THREE.Group();
  const R = 16.5; // ~33m diameter
  const hubHeight = R + 3;

  // A-frame supports (two pairs of angled legs either side of the wheel).
  const legGeo = new THREE.BoxGeometry(0.9, R * 1.35, 0.9);
  for (const side of [-1, 1]) {
    for (const lean of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, mats.steel);
      leg.position.set(lean * 4.5, hubHeight * 0.5, side * 5.5);
      leg.rotation.z = lean * 0.28;
      leg.castShadow = true;
      leg.receiveShadow = true;
      group.add(leg);
    }
  }
  // Cross braces.
  const braceGeo = new THREE.BoxGeometry(10.5, 0.5, 0.5);
  for (const side of [-1, 1]) {
    const brace = new THREE.Mesh(braceGeo, mats.steel);
    brace.position.set(0, hubHeight * 0.75, side * 5.5);
    group.add(brace);
  }

  // Rim: torus.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.45, 6, 24), mats.steel);
  rim.position.y = hubHeight;
  rim.castShadow = true;
  group.add(rim);

  // Hub.
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 6.2, 8), mats.steel);
  hub.rotation.x = Math.PI / 2;
  hub.position.y = hubHeight;
  group.add(hub);

  // Spokes.
  const spokeCount = 16;
  const spokeGeo = new THREE.BoxGeometry(R * 0.98, 0.18, 0.18);
  const wheelAssembly = new THREE.Group();
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, mats.steel);
    spoke.position.set(Math.cos(a) * R * 0.5, hubHeight + Math.sin(a) * R * 0.5, 0);
    spoke.rotation.z = a;
    wheelAssembly.add(spoke);
  }
  group.add(wheelAssembly);

  // Gondolas: InstancedMesh, positioned each frame in userData.update.
  const gondolaGeo = new THREE.BoxGeometry(1.6, 1.8, 1.6);
  const gondolaCount = 16;
  const gondolaMesh = new THREE.InstancedMesh(gondolaGeo, mats.gondola, gondolaCount);
  gondolaMesh.castShadow = true;
  gondolaMesh.receiveShadow = true;
  group.add(gondolaMesh);

  const m = new THREE.Matrix4();
  let wheelAngle = 0;
  const updateGondolas = () => {
    for (let i = 0; i < gondolaCount; i++) {
      const a = wheelAngle + (i / gondolaCount) * Math.PI * 2;
      const x = Math.cos(a) * R;
      const y = hubHeight + Math.sin(a) * R;
      m.makeTranslation(x, y, 0);
      gondolaMesh.setMatrixAt(i, m);
    }
    gondolaMesh.instanceMatrix.needsUpdate = true;
  };
  updateGondolas();

  group.userData.update = (dt) => {
    const revPerSec = 1 / 45; // 1 revolution / 45s
    wheelAngle += dt * revPerSec * Math.PI * 2;
    wheelAssembly.rotation.z = wheelAngle;
    rim.rotation.z = wheelAngle;
    updateGondolas();
  };

  group.userData.lightPoints = [];
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    group.userData.lightPoints.push(
      new THREE.Vector3(Math.cos(a) * R, hubHeight + Math.sin(a) * R, 0)
    );
  }
  group.userData.hubHeight = hubHeight;
  group.userData.radius = R;
  group.userData.getWheelAngle = () => wheelAngle;

  return group;
}

// --- Festoon/outline lights (InstancedMesh of small emissive bulbs) -----------
function buildFestoon(mats, points) {
  const bulbGeo = new THREE.SphereGeometry(0.18, 5, 4);
  const mesh = new THREE.InstancedMesh(bulbGeo, mats.bulbWarm, points.length);
  const m = new THREE.Matrix4();
  points.forEach((p, i) => {
    m.makeTranslation(p.x, p.y, p.z);
    mesh.setMatrixAt(i, m);
  });
  return mesh;
}

export function createLunaPark() {
  const group = new THREE.Group();
  group.name = 'lunaPark';
  const mats = makeMaterials();

  // --- Entrance complex (faces -z, towards the harbour) ---------------------
  const entrance = new THREE.Group();
  entrance.position.set(0, 0, -6);

  const tunnel = buildTunnel(mats);
  entrance.add(tunnel);

  const face = buildFace(mats);
  entrance.add(face);

  const towerL = buildTower(mats, -1);
  const towerR = buildTower(mats, 1);
  entrance.add(towerL, towerR);

  group.add(entrance);

  // --- Boardwalk strip (+z, behind the entrance) -----------------------------
  const boardwalkGeo = new THREE.BoxGeometry(70, 0.4, 60);
  const boardwalk = new THREE.Mesh(boardwalkGeo, mats.boardwalk);
  boardwalk.position.set(0, 0.05, 34);
  boardwalk.receiveShadow = true;
  group.add(boardwalk);

  const coney = buildConeyIsland(mats);
  coney.position.set(-6, 0.2, 40);
  coney.rotation.y = Math.PI; // long pavilion facing back toward the entrance path
  group.add(coney);

  const sideshow1 = buildSideshow(mats, mats.sideshowA, 10, 9, 5.5);
  sideshow1.position.set(24, 0.2, 24);
  sideshow1.rotation.y = -0.3;
  group.add(sideshow1);

  const sideshow2 = buildSideshow(mats, mats.sideshowB, 8, 8, 4.5);
  sideshow2.position.set(-26, 0.2, 20);
  sideshow2.rotation.y = 0.4;
  group.add(sideshow2);

  // --- Ferris wheel -----------------------------------------------------------
  const wheel = buildFerrisWheel(mats);
  wheel.position.set(22, 0, 58);
  group.add(wheel);

  // --- Night festoon lighting ---------------------------------------------------
  const litPoints = [
    ...towerL.userData.lightPoints,
    ...towerR.userData.lightPoints,
    ...wheel.userData.lightPoints.map((p) => p.clone().add(wheel.position)),
  ];
  // Crown outline points (approximate ring around the face rays).
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI - Math.PI;
    litPoints.push(
      new THREE.Vector3(
        Math.cos(a) * 4.4 + entrance.position.x,
        face.position.y + Math.sin(a) * 4.0 * 0.9 + 1.0,
        entrance.position.z - 0.3 + face.position.z
      )
    );
  }
  const festoon = buildFestoon(mats, litPoints);
  group.add(festoon);

  group.userData.update = (dt) => {
    wheel.userData.update(dt);
  };

  group.userData.setNight = (f) => {
    const t = THREE.MathUtils.clamp(f, 0, 1);
    mats.bulbWarm.emissiveIntensity = t * 2.2;
  };
  group.userData.setNight(0);

  return group;
}
