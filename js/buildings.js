// Buildings: real OSM footprints (CBD + lower north shore) extruded to
// height, merged into one geometry; procedural low-rise boxes fill out the
// remaining suburbs at plausible density.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';

function rand(seed) {
  // Mulberry32
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const FACADES = [0xb9b2a4, 0xa8a49c, 0xc4bfb0, 0x9aa0a8, 0x8f959e, 0xcfc9b8, 0x7d838c];

// Night windows: modulate the emissive term per 3.5 m storey / 4 m bay so a
// random ~40% of "windows" light up instead of whole facades glowing.
function addWindowEmissive(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', [
        'vec4 wp4 = vec4(transformed, 1.0);',
        '#ifdef USE_INSTANCING',
        'wp4 = instanceMatrix * wp4;',
        '#endif',
        'vWPos = (modelMatrix * wp4).xyz;',
        '#include <project_vertex>',
      ].join('\n'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'varying vec3 vWPos;',
        'float hash13w(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }',
      ].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        '{',
        '  float storey = floor(vWPos.y / 3.5);',
        '  float bayA = floor(vWPos.x / 4.0);',
        '  float bayB = floor(vWPos.z / 4.0);',
        '  float on = step(0.6, hash13w(vec3(bayA, storey, bayB)));',
        '  totalEmissiveRadiance *= on * 3.2;',
        '}',
      ].join('\n'));
  };
}

export async function build(ctx) {
  const hf = await loadHeightfield();
  const group = new THREE.Group();
  group.name = 'buildings';

  // ---- OSM footprint extrusions --------------------------------------
  const data = await fetch('data/buildings.json').then((r) => r.json());
  const positions = [];
  const colors = [];
  const indices = [];
  const c = new THREE.Color();
  const rng = rand(42);

  for (const b of data.buildings) {
    const poly = b.p;
    if (poly.length < 3) continue;
    let cx = 0, cz = 0;
    for (const [x, z] of poly) { cx += x; cz += z; }
    cx /= poly.length;
    cz /= poly.length;
    const ground = hf.heightAt(cx, cz);
    if (ground <= 0.5) continue; // never build in the water

    const yBase = ground - 1.5; // sink slightly into terrain
    const yTop = ground + b.h;
    c.setHex(FACADES[Math.floor(rng() * FACADES.length)]);
    if (b.h > 90) c.setHex(0x9fb4c4); // towers read as glass
    else if (b.h > 40) c.setHex(0xa9b2b8);
    const shade = 0.88 + rng() * 0.2;

    const base = positions.length / 3;
    const n = poly.length;
    // wall vertices: two rings
    for (const [x, z] of poly) positions.push(x, yBase, z);
    for (const [x, z] of poly) positions.push(x, yTop, z);
    for (let i = 0; i < n * 2; i++) {
      // walls slightly darker than roof
      colors.push(c.r * shade * 0.92, c.g * shade * 0.92, c.b * shade * 0.92);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(base + i, base + j, base + n + i, base + j, base + n + j, base + n + i);
    }
    // roof fan (works for convex-ish; slight artefacts on concave roofs are
    // invisible at city scale)
    const roofBase = positions.length / 3;
    positions.push(cx, yTop, cz);
    colors.push(c.r * shade, c.g * shade, c.b * shade);
    for (const [x, z] of poly) {
      positions.push(x, yTop, z);
      colors.push(c.r * shade, c.g * shade, c.b * shade);
    }
    for (let i = 0; i < n; i++) {
      indices.push(roofBase, roofBase + 1 + i, roofBase + 1 + ((i + 1) % n));
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.05,
    emissive: 0xff9a3c,
    emissiveIntensity: 0,
  });
  addWindowEmissive(mat);
  const cityMesh = new THREE.Mesh(geo, mat);
  cityMesh.castShadow = true;
  cityMesh.receiveShadow = true;
  group.add(cityMesh);

  // ---- procedural suburbs --------------------------------------------
  // Scatter small houses on land across the modelled extent, densest near
  // the harbour/CBD, thinning to the west; none on steep slopes, in parks
  // areas (approx by bush colouring rule: high ground), or where OSM
  // buildings already exist (approx: inside the CBD data box).
  const CBD_BOX = { minX: -2000, maxX: 1900, minZ: -2200, maxZ: 3800 };
  const rng2 = rand(1234);
  const houseGeo = new THREE.BoxGeometry(1, 1, 1);
  const houseMat = new THREE.MeshStandardMaterial({
    color: 0xb5af9f,
    roughness: 0.9,
    emissive: 0xffb066,
    emissiveIntensity: 0,
  });
  addWindowEmissive(houseMat);
  const COUNT = 60000;
  const inst = new THREE.InstancedMesh(houseGeo, houseMat, COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const cCol = new THREE.Color();
  let placed = 0;
  let tries = 0;

  while (placed < COUNT && tries < COUNT * 8) {
    tries++;
    const x = hf.minX + rng2() * (hf.maxX - hf.minX);
    const z = hf.minZ + rng2() * (hf.maxZ - hf.minZ);
    const y = hf.heightAt(x, z);
    if (y <= 1 || y > 170) continue; // water or high bushland
    if (x > CBD_BOX.minX && x < CBD_BOX.maxX && z > CBD_BOX.minZ && z < CBD_BOX.maxZ) continue;

    // density: falls off with distance from the two CBDs (Sydney and
    // Parramatta); bushland (national parks, steep ground) thins hard
    const dCBD = Math.hypot(x - 300, z - 1500) / 1000; // km-ish
    const dPar = Math.hypot(x + 19200, z - 4200) / 1000;
    let density = Math.max(1 / (1 + dCBD * 0.16), 0.8 / (1 + dPar * 0.3));
    const slope = Math.abs(hf.heightAt(x + 40, z) - hf.heightAt(x - 40, z)) / 80 +
                  Math.abs(hf.heightAt(x, z + 40) - hf.heightAt(x, z - 40)) / 80;
    if (slope > 0.35) continue;
    if (y > 120) density *= 0.25; // upper ridges: mostly bush
    if (rng2() > density) continue;

    // Parramatta core gets a high-rise cluster (Sydney's second CBD).
    const parCore = dPar < 0.8;
    const isFlat = rng2() < (parCore ? 0.5 : 0.94);
    const hgt = isFlat ? 3.5 + rng2() * 4
      : parCore ? 30 + rng2() * 90
      : 12 + rng2() * 18; // houses vs flats
    const wx = 9 + rng2() * 9;
    const wz = 9 + rng2() * 9;
    v.set(x, y + hgt / 2 - 0.8, z);
    q.setFromAxisAngle(up, rng2() * Math.PI);
    s.set(wx, hgt, wz);
    m.compose(v, q, s);
    inst.setMatrixAt(placed, m);
    cCol.setHex(FACADES[Math.floor(rng2() * FACADES.length)]).multiplyScalar(0.9 + rng2() * 0.2);
    inst.setColorAt(placed, cCol);
    placed++;
  }
  inst.count = placed;
  inst.castShadow = true;
  inst.receiveShadow = true;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  group.add(inst);

  // Night windows: gentle emissive glow on all building meshes.
  group.userData.update = (dt, dayCycle) => {
    const f = dayCycle.nightFactor;
    mat.emissiveIntensity = f * 0.5;
    houseMat.emissiveIntensity = f * 0.35;
  };

  return group;
}
