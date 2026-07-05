// Blues Point Tower, McMahons Point — Harry Seidler's lone brutalist-era
// apartment slab standing on the point. Stylised low-poly, no textures.
import * as THREE from 'three';

const TOWER_H = 83; // ~25 storeys
const TOWER_W = 42; // x (east-west)
const TOWER_D = 20; // z (north-south)
const FLOORS = 25;

// Facade materials shared across window/balcony instances.
function makeMaterials() {
  const concrete = new THREE.MeshStandardMaterial({
    color: 0xcbb99a, roughness: 0.95, metalness: 0.02,
  });
  const concreteDark = new THREE.MeshStandardMaterial({
    color: 0xb3a184, roughness: 0.95, metalness: 0.02,
  });
  const glassDay = new THREE.MeshStandardMaterial({
    color: 0x9fb6bd, roughness: 0.4, metalness: 0.1,
  });
  const windowLit = new THREE.MeshStandardMaterial({
    color: 0x2a2018, roughness: 0.5, metalness: 0.0,
    emissive: new THREE.Color(0xffb060), emissiveIntensity: 0,
  });
  const windowUnlit = new THREE.MeshStandardMaterial({
    color: 0x27343a, roughness: 0.6, metalness: 0.05,
  });
  const plaza = new THREE.MeshStandardMaterial({ color: 0x8a9a6f, roughness: 1 });
  const path = new THREE.MeshStandardMaterial({ color: 0xa89c86, roughness: 1 });
  return { concrete, concreteDark, glassDay, windowLit, windowUnlit, plaza, path };
}

export function createBluesPointTower() {
  const group = new THREE.Group();
  group.name = 'bluesPointTower';
  const mats = makeMaterials();

  // --- Plaza / lawn base slab ---------------------------------------------
  const plazaGeo = new THREE.BoxGeometry(70, 0.6, 46);
  const plazaMesh = new THREE.Mesh(plazaGeo, mats.plaza);
  plazaMesh.position.set(0, 0.3, 0);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  const pathGeo = new THREE.BoxGeometry(6, 0.15, 30);
  const pathMesh = new THREE.Mesh(pathGeo, mats.path);
  pathMesh.position.set(0, 0.65, 18);
  pathMesh.receiveShadow = true;
  group.add(pathMesh);

  // --- Main slab body ------------------------------------------------------
  const bodyGeo = new THREE.BoxGeometry(TOWER_W, TOWER_H, TOWER_D);
  const bodyMesh = new THREE.Mesh(bodyGeo, mats.concrete);
  bodyMesh.position.set(0, 1 + TOWER_H / 2, 0);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const baseY = 1; // ground level of the slab (matches plaza top roughly)

  // --- Vertical blade walls (structural fins) ------------------------------
  // Strong vertical piers breaking up the east/west faces, Seidler-style.
  const bladeCount = 8;
  const bladeGeo = new THREE.BoxGeometry(0.9, TOWER_H + 1.2, 1.6);
  const bladeMesh = new THREE.InstancedMesh(bladeGeo, mats.concreteDark, bladeCount * 2);
  bladeMesh.castShadow = true;
  bladeMesh.receiveShadow = true;
  {
    const m = new THREE.Matrix4();
    let idx = 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < bladeCount; i++) {
        const t = i / (bladeCount - 1) - 0.5;
        const x = t * (TOWER_W - 2);
        m.makeTranslation(x, baseY + TOWER_H / 2, side * (TOWER_D / 2 + 0.2));
        bladeMesh.setMatrixAt(idx++, m);
      }
    }
  }
  group.add(bladeMesh);

  // --- Checkerboard grid of inset balcony/window cells ---------------------
  // Cheap: one InstancedMesh of shallow inset boxes per long face (north/south),
  // alternating in/out to read as a checkerboard of balconies and windows.
  const cols = 9;
  const cellW = (TOWER_W - 4) / cols;
  const cellH = TOWER_H / FLOORS;
  const cellGeo = new THREE.BoxGeometry(cellW * 0.8, cellH * 0.72, 0.6);

  const windowCells = [];
  const balconyCells = [];

  for (let side = -1; side <= 1; side += 2) {
    for (let floor = 0; floor < FLOORS; floor++) {
      for (let c = 0; c < cols; c++) {
        const isBalcony = (floor + c) % 2 === 0;
        const x = (c - (cols - 1) / 2) * cellW;
        const y = baseY + cellH * 0.5 + floor * cellH;
        const z = side * (TOWER_D / 2 + 0.05);
        (isBalcony ? balconyCells : windowCells).push({ x, y, z, side });
      }
    }
  }

  // Balconies: recessed concrete-edged boxes (unlit, static colour).
  const balconyMesh = new THREE.InstancedMesh(cellGeo, mats.concreteDark, balconyCells.length);
  balconyMesh.castShadow = true;
  balconyMesh.receiveShadow = true;
  {
    const m = new THREE.Matrix4();
    balconyCells.forEach((cell, i) => {
      m.makeTranslation(cell.x, cell.y, cell.z - cell.side * 0.3);
      balconyMesh.setMatrixAt(i, m);
    });
  }
  group.add(balconyMesh);

  // Windows: two instanced meshes (unlit base + lit overlay) so we can fade
  // a random ~40% subset warm at night via emissiveIntensity on the group.
  // Plane geometry (2 tris) is cheap and reads fine as a flush window pane.
  const winGeo = new THREE.PlaneGeometry(cellW * 0.72, cellH * 0.6);

  const unlitMesh = new THREE.InstancedMesh(winGeo, mats.windowUnlit, windowCells.length);
  unlitMesh.receiveShadow = true;
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    windowCells.forEach((cell, i) => {
      // Face outward: +z normal on the south side, -z normal on the north side.
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), cell.side > 0 ? 0 : Math.PI);
      m.compose(new THREE.Vector3(cell.x, cell.y, cell.z), q, scale);
      unlitMesh.setMatrixAt(i, m);
    });
  }
  group.add(unlitMesh);

  // Pick ~40% of windows to be "lit" at night.
  const litIndices = [];
  windowCells.forEach((cell, i) => {
    if (Math.random() < 0.4) litIndices.push(i);
  });
  const litMat = mats.windowLit.clone();
  const litMesh = new THREE.InstancedMesh(winGeo, litMat, Math.max(litIndices.length, 1));
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    let count = 0;
    litIndices.forEach((idx) => {
      const cell = windowCells[idx];
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), cell.side > 0 ? 0 : Math.PI);
      m.compose(
        new THREE.Vector3(cell.x, cell.y, cell.z + (cell.side > 0 ? 0.02 : -0.02)),
        q,
        scale
      );
      litMesh.setMatrixAt(count++, m);
    });
    // Fill any unused slots (when litIndices is empty) so the buffer is valid.
    for (let i = count; i < litMesh.count; i++) litMesh.setMatrixAt(i, hidden);
  }
  group.add(litMesh);

  // --- Flat roof + small plant room ----------------------------------------
  const roofGeo = new THREE.BoxGeometry(TOWER_W + 0.6, 1, TOWER_D + 0.6);
  const roofMesh = new THREE.Mesh(roofGeo, mats.concreteDark);
  roofMesh.position.set(0, baseY + TOWER_H + 0.5, 0);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  group.add(roofMesh);

  const plantGeo = new THREE.BoxGeometry(10, 4, 7);
  const plantMesh = new THREE.Mesh(plantGeo, mats.concrete);
  plantMesh.position.set(8, baseY + TOWER_H + 1 + 2, 3);
  plantMesh.castShadow = true;
  plantMesh.receiveShadow = true;
  group.add(plantMesh);

  // --- Night lighting hook ---------------------------------------------------
  group.userData.setNight = (f) => {
    litMat.emissiveIntensity = THREE.MathUtils.clamp(f, 0, 1) * 1.4;
  };
  group.userData.setNight(0);

  return group;
}
