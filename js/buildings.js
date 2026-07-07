// Buildings: real OSM footprints (CBD + lower north shore) extruded to
// height, merged into one geometry; procedural low-rise boxes fill out the
// remaining suburbs at plausible density.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';
import { toLocal } from './geo.js';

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

// Facade windows: a 4 m bay x 3.5 m storey pane grid derived from world
// position, on wall-ish faces only (world normal near-horizontal).
// - By day the panes darken the facade toward a cool glass tone, so
//   buildings read as fenestrated instead of flat boxes.
// - At night a random ~40% of panes carry the emissive glow (the pane
//   shape also crisps the lit windows, instead of whole cells glowing).
// Exported for landmark modules that build their own towers (northshore.js).
export function addWindowEmissive(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <beginnormal_vertex>', [
        '#include <beginnormal_vertex>',
        'vec3 wn = objectNormal;',
        '#ifdef USE_INSTANCING',
        'wn = mat3(instanceMatrix) * wn;',
        '#endif',
        'vWNrm = normalize(mat3(modelMatrix) * wn);',
      ].join('\n'))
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
        'varying vec3 vWNrm;',
        'float hash13w(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }',
        // pane: 1 inside the window rectangle of the current grid cell;
        // wall: 1 on near-vertical faces. Horizontal coord follows the
        // facade direction so panes never stretch along a wall's normal.
        'vec3 windowCell(vec3 wpos, vec3 wnrm){',
        '  float hc = abs(wnrm.x) > abs(wnrm.z) ? wpos.z : wpos.x;',
        '  float fx = fract(hc / 4.0);',
        '  float fy = fract(wpos.y / 3.5);',
        '  float pane = step(0.2, fx) * step(fx, 0.8) * step(0.3, fy) * step(fy, 0.82);',
        '  float wall = step(abs(wnrm.y), 0.6);',
        '  return vec3(pane * wall, floor(hc / 4.0), floor(wpos.y / 3.5));',
        '}',
      ].join('\n'))
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '{',
        '  vec3 wc = windowCell(vWPos, vWNrm);',
        '  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.52, 0.57, 0.64), wc.x);',
        '}',
      ].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        '{',
        '  vec3 wc = windowCell(vWPos, vWNrm);',
        '  float bayB = floor((abs(vWNrm.x) > abs(vWNrm.z) ? vWPos.x : vWPos.z) / 4.0);',
        '  float on = step(0.6, hash13w(vec3(wc.y, wc.z, bayB)));',
        '  totalEmissiveRadiance *= on * 3.2 * wc.x;',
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
  const rooftops = []; // [x, yTop, z, size] for tall buildings' plant rooms

  for (const b of data.buildings) {
    const poly = b.p;
    if (poly.length < 3) continue;
    // Normalise winding: the wall/roof index patterns below assume clockwise
    // order in the x/z plane (negative shoelace area). OSM ways arrive in
    // both orders, and the wrong one renders the building inside-out.
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i];
      const [bx, bz] = poly[(i + 1) % poly.length];
      area += ax * bz - bx * az;
    }
    if (area > 0) poly.reverse();

    let cx = 0, cz = 0;
    for (const [x, z] of poly) { cx += x; cz += z; }
    cx /= poly.length;
    cz /= poly.length;
    // Sample terrain over the whole footprint: the roof sits relative to the
    // highest corner so sloped sites never swallow the building, and walls
    // extend below the lowest corner so no gap opens downhill.
    let gMin = hf.heightAt(cx, cz);
    let gMax = gMin;
    for (const [x, z] of poly) {
      const g = hf.heightAt(x, z);
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
    }
    if (gMax <= 0.5) continue; // never build in the water

    const yBase = gMin - 1; // sink slightly into terrain
    const yTop = gMax + b.h;
    // Tall towers get a rooftop plant room so their skyline tops aren't
    // dead-flat (sized to the footprint).
    if (b.h > 55) {
      const side = Math.sqrt(Math.abs(area) / 2);
      rooftops.push([cx, yTop, cz, THREE.MathUtils.clamp(side * 0.3, 5, 13)]);
    }
    c.setHex(FACADES[Math.floor(rng() * FACADES.length)]);
    if (b.h > 90) c.setHex(0x9fb4c4); // towers read as glass
    else if (b.h > 40) c.setHex(0xa9b2b8);
    const shade = 0.88 + rng() * 0.2;

    const n = poly.length;
    // walls: each edge gets its own quad (4 vertices) so vertex normals stay
    // flat per facade instead of averaging around corners
    for (let i = 0; i < n; i++) {
      const [x0, z0] = poly[i];
      const [x1, z1] = poly[(i + 1) % n];
      const base = positions.length / 3;
      positions.push(x0, yBase, z0, x1, yBase, z1, x0, yTop, z0, x1, yTop, z1);
      for (let k = 0; k < 4; k++) {
        // walls slightly darker than roof
        colors.push(c.r * shade * 0.92, c.g * shade * 0.92, c.b * shade * 0.92);
      }
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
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

  // Rooftop plant rooms collected above.
  if (rooftops.length) {
    const plant = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x777c82, roughness: 0.9 }),
      rooftops.length
    );
    const pm = new THREE.Matrix4();
    rooftops.forEach(([x, yTop, z, size], i) => {
      pm.makeScale(size, 3.4, size * 0.8);
      pm.setPosition(x, yTop + 1.7, z);
      plant.setMatrixAt(i, pm);
    });
    plant.castShadow = true;
    group.add(plant);
  }

  // ---- procedural suburbs --------------------------------------------
  // Scatter small houses on land across the modelled extent, densest near
  // the harbour/CBD, thinning to the west; none on steep slopes, in parks
  // areas (approx by bush colouring rule: high ground), or where OSM
  // buildings already exist (approx: inside the CBD data box).
  const CBD_BOX = { minX: -2000, maxX: 1900, minZ: -2200, maxZ: 3800 };
  // Hand-modelled precincts (landmarks/northshore.js + innersuburbs.js):
  // keep the random scatter out so it doesn't poke through the placed
  // towers/terraces/strips.
  const NS_EXCLUDE = [
    // lower north shore
    [-33.7972, 151.1803, 480], // Chatswood CBD cluster
    [-33.8221, 151.1924, 380], // St Leonards towers + RNSH
    [-33.8245, 151.2000, 250], // Crows Nest village strip
    [-33.8259, 151.1972, 100], // Crows Nest metro box
    [-33.8095, 151.1793, 430], // Artarmon industrial estate
    [-33.8088, 151.1856, 70],  // Artarmon station
    [-33.8380, 151.1936, 70],  // Waverton station
    [-33.8330, 151.1912, 70],  // Wollstonecraft station
    // inner suburbs
    [-33.8935, 151.2015, 420], // Redfern/Darlington terraces
    [-33.8890, 151.2120, 310], // south Surry Hills terraces
    [-33.8985, 151.1815, 360], // Newtown/Erskineville terraces
    [-33.8785, 151.1845, 320], // Glebe terraces
    [-33.8940, 151.1845, 200], // King St strip (east)
    [-33.8975, 151.1785, 200], // King St strip (west)
    [-33.9010, 151.1762, 160], // King St strip (St Peters end)
    [-33.8886, 151.2120, 150], // Crown St strip
    [-33.8804, 151.1890, 180], // Glebe Point Rd strip
    [-33.8875, 151.1873, 230], // Sydney Uni quadrangle
    [-33.8950, 151.1920, 220], // Carriageworks/Eveleigh
    [-33.8917, 151.1983, 80],  // Redfern station
    [-33.8967, 151.1747, 80],  // St Stephen's
    [-33.8731, 151.1890, 130], // Fish Market
    [-33.8700, 151.1806, 90],  // Glebe Island silos
  ].map(([lat, lon, r]) => {
    const { x, z } = toLocal(lat, lon);
    return [x, z, r * r];
  });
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
    if (NS_EXCLUDE.some(([ex, ez, r2]) => (x - ex) * (x - ex) + (z - ez) * (z - ez) < r2)) continue;

    // density: falls off with distance from the two CBDs (Sydney and
    // Parramatta); bushland (national parks, steep ground) thins hard
    const dCBD = Math.hypot(x - 300, z - 1500) / 1000; // km-ish
    const dPar = Math.hypot(x + 19200, z - 4200) / 1000;
    const dChat = Math.hypot(x + 2820, z + 6123) / 1000; // Chatswood
    let density = Math.max(1 / (1 + dCBD * 0.16), 0.8 / (1 + dPar * 0.3));
    const hE = hf.heightAt(x + 40, z);
    const hW = hf.heightAt(x - 40, z);
    const hS = hf.heightAt(x, z + 40);
    const hN = hf.heightAt(x, z - 40);
    // keep clear of the waterline: no boxes on beaches or tiny islands
    // (the wider ring catches islands big enough to pass the 40 m test)
    if (hE <= 0 || hW <= 0 || hS <= 0 || hN <= 0) continue;
    if (hf.heightAt(x + 90, z) <= 0 || hf.heightAt(x - 90, z) <= 0 ||
        hf.heightAt(x, z + 90) <= 0 || hf.heightAt(x, z - 90) <= 0) continue;
    const slope = Math.abs(hE - hW) / 80 + Math.abs(hS - hN) / 80;
    if (slope > 0.35) continue;
    if (y > 120) density *= 0.25; // upper ridges: mostly bush
    if (rng2() > density) continue;

    // Parramatta core gets a high-rise cluster (Sydney's second CBD);
    // Chatswood's ring gets mid-rise flats around the hand-modelled towers.
    const parCore = dPar < 0.8;
    const chatRing = dChat < 1.1;
    const isFlat = rng2() < (parCore ? 0.5 : chatRing ? 0.75 : 0.94);
    const hgt = isFlat ? 3.5 + rng2() * 4
      : parCore ? 30 + rng2() * 90
      : chatRing ? 15 + rng2() * 25
      : 12 + rng2() * 18; // houses vs flats
    const wx = 9 + rng2() * 9;
    const wz = 9 + rng2() * 9;
    // lift by local slope so the uphill side isn't buried
    v.set(x, y + slope * 9 + hgt / 2 - 0.8, z);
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
