// Buildings: real OSM footprints (CBD + lower north shore) extruded to
// height, merged into one geometry; procedural low-rise boxes fill out the
// remaining suburbs at plausible density.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';
import { toLocal, DETAIL_AREAS, LANDMARK_CLEARANCES } from './geo.js';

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

// Base/top for a procedural box footprint (centre x/z, y-rotation ang,
// size wx/wz, height hgt): probe the terrain under all four rotated corners
// so the base sits under the lowest and the roof rides above the highest.
function groundBox(hf, x, z, yCentre, ang, wx, wz, hgt) {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  let yMin = yCentre;
  let yMax = yCentre;
  for (const [ux, uz] of [[wx, wz], [wx, -wz], [-wx, wz], [-wx, -wz]]) {
    const g = hf.heightAt(x + (ux * ca + uz * sa) / 2, z + (uz * ca - ux * sa) / 2);
    if (g < yMin) yMin = g;
    if (g > yMax) yMax = g;
  }
  return [yMin - 0.4, yMax + hgt];
}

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
  const [data, roadData, parkData] = await Promise.all([
    fetch('data/buildings.json').then((r) => r.json()),
    fetch('data/roads_detail.json').then((r) => r.json()),
    fetch('data/parks.json').then((r) => r.json()).catch(() => ({ parks: [] })),
  ]);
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
    // Sample terrain along the whole footprint outline, subdivided finer
    // than the 48 m heightmap cells (corner-only sampling misses terrain
    // bulges mid-edge): the roof sits relative to the highest sample so
    // sloped sites never swallow the building, and walls extend below the
    // lowest sample so no gap opens downhill.
    let gMin = hf.heightAt(cx, cz);
    let gMax = gMin;
    for (let i = 0; i < poly.length; i++) {
      const [x0, z0] = poly[i];
      const [x1, z1] = poly[(i + 1) % poly.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 24));
      for (let s2 = 0; s2 < steps; s2++) {
        const g = hf.heightAt(x0 + ((x1 - x0) * s2) / steps, z0 + ((z1 - z0) * s2) / steps);
        if (g < gMin) gMin = g;
        if (g > gMax) gMax = g;
      }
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
  // the harbour/CBD, thinning to the west; none on steep slopes or in
  // bushland (approx: high ground). The detail-area boxes carry real OSM
  // footprints, so the blind scatter stays out of them; a separate
  // occupancy-aware gap-fill pass below restores plausible density where
  // OSM's residential mapping is patchy.
  const DETAIL_BOXES = Object.values(DETAIL_AREAS).map((a) => {
    const nw = toLocal(a.maxLat, a.minLon);
    const se = toLocal(a.minLat, a.maxLon);
    return { minX: nw.x, maxX: se.x, minZ: nw.z, maxZ: se.z };
  });
  // Landmark models own their clearance circles even outside the detail
  // boxes (the airport most of all — its precinct would otherwise fill
  // with scattered houses).
  const CLEARANCES = LANDMARK_CLEARANCES.map(({ lat, lon, r }) => {
    const p = toLocal(lat, lon);
    return { x: p.x, z: p.z, r2: r * r };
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
    if (DETAIL_BOXES.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) continue;
    if (CLEARANCES.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r2)) continue;

    // density: falls off with distance from the two CBDs (Sydney and
    // Parramatta); bushland (national parks, steep ground) thins hard
    const dCBD = Math.hypot(x - 300, z - 1500) / 1000; // km-ish
    const dPar = Math.hypot(x + 19200, z - 4200) / 1000;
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

    // Parramatta core gets a high-rise cluster (Sydney's second CBD).
    const parCore = dPar < 0.8;
    const isFlat = rng2() < (parCore ? 0.5 : 0.94);
    const hgt = isFlat ? 3.5 + rng2() * 4
      : parCore ? 30 + rng2() * 90
      : 12 + rng2() * 18; // houses vs flats
    const wx = 9 + rng2() * 9;
    const wz = 9 + rng2() * 9;
    const ang = rng2() * Math.PI;
    // Ground the box on its actual rotated corners: base under the lowest,
    // roof relative to the highest, so neither side buries or floats.
    const [yBase, yTop] = groundBox(hf, x, z, y, ang, wx, wz, hgt);
    v.set(x, (yBase + yTop) / 2, z);
    q.setFromAxisAngle(up, ang);
    s.set(wx, yTop - yBase, wz);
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

  // ---- detail-area gap fill --------------------------------------------
  // OSM's residential mapping inside the detail boxes is patchy (whole
  // blocks of Balmain, Vaucluse or Willoughby have no footprints), so an
  // occupancy grid marks everything real — footprints, road ribbons, parks,
  // bush reserves, landmark clearances — and unclaimed land cells roll for
  // a low-rise house. Streets stay visible because their cells are marked.
  const CELL = 15; // metres; one cell ≈ one inner-suburb lot
  const gMinX = Math.min(...DETAIL_BOXES.map((b) => b.minX));
  const gMinZ = Math.min(...DETAIL_BOXES.map((b) => b.minZ));
  const gw = Math.ceil((Math.max(...DETAIL_BOXES.map((b) => b.maxX)) - gMinX) / CELL);
  const gh = Math.ceil((Math.max(...DETAIL_BOXES.map((b) => b.maxZ)) - gMinZ) / CELL);
  const occ = new Uint8Array(gw * gh);
  const mark = (x, z, pad) => {
    const c0 = Math.max(0, Math.floor((x - pad - gMinX) / CELL));
    const c1 = Math.min(gw - 1, Math.floor((x + pad - gMinX) / CELL));
    const r0 = Math.max(0, Math.floor((z - pad - gMinZ) / CELL));
    const r1 = Math.min(gh - 1, Math.floor((z + pad - gMinZ) / CELL));
    for (let r = r0; r <= r1; r++) {
      for (let cc = c0; cc <= c1; cc++) occ[r * gw + cc] = 1;
    }
  };

  for (const b of data.buildings) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of b.p) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    mark((minX + maxX) / 2, (minZ + maxZ) / 2, Math.max(maxX - minX, maxZ - minZ) / 2 + 3);
  }
  const RW = [19, 13, 10, 7.5, 5.5, 8, 2.2]; // ribbon widths by class (roads.js)
  for (const road of roadData.roads) {
    const pad = RW[road.c] / 2 + 3;
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i];
      const [bx, bz] = road.p[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / CELL));
      for (let s2 = 0; s2 <= steps; s2++) {
        mark(ax + ((bx - ax) * s2) / steps, az + ((bz - az) * s2) / steps, pad);
      }
    }
  }
  // Parks + reserves: scanline-fill their polygons into the grid.
  for (const poly of [...parkData.parks, ...(parkData.reserves || [])]) {
    let zMin = Infinity, zMax = -Infinity;
    for (const [, z] of poly) {
      if (z < zMin) zMin = z;
      if (z > zMax) zMax = z;
    }
    const r0 = Math.max(0, Math.floor((zMin - gMinZ) / CELL));
    const r1 = Math.min(gh - 1, Math.floor((zMax - gMinZ) / CELL));
    for (let r = r0; r <= r1; r++) {
      const z = gMinZ + (r + 0.5) * CELL;
      const xs = [];
      for (let i = 0; i < poly.length; i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[(i + 1) % poly.length];
        if ((az <= z && bz > z) || (bz <= z && az > z)) {
          xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.floor((xs[k] - gMinX) / CELL));
        const c1 = Math.min(gw - 1, Math.floor((xs[k + 1] - gMinX) / CELL));
        for (let cc = c0; cc <= c1; cc++) occ[r * gw + cc] = 1;
      }
    }
  }
  for (const { lat, lon, r } of LANDMARK_CLEARANCES) {
    const p2 = toLocal(lat, lon);
    mark(p2.x, p2.z, r);
  }

  const infill = new THREE.InstancedMesh(houseGeo, houseMat, 80000);
  let placedI = 0;
  for (let r = 0; r < gh && placedI < infill.count; r++) {
    const z = gMinZ + (r + 0.5) * CELL;
    for (let c2 = 0; c2 < gw && placedI < infill.count; c2++) {
      if (occ[r * gw + c2]) continue;
      const x = gMinX + (c2 + 0.5) * CELL;
      if (!DETAIL_BOXES.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) continue;
      // density: inner terrace suburbs pack tighter than the leafy shores
      const dCBD = Math.hypot(x - 300, z - 1500) / 1000;
      if (rng2() > Math.min(0.75, Math.max(0.45, 0.75 - dCBD * 0.035))) continue;
      const jx = x + (rng2() - 0.5) * 7;
      const jz = z + (rng2() - 0.5) * 7;
      const y = hf.heightAt(jx, jz);
      if (y <= 1.2 || y > 170) continue;
      const hE = hf.heightAt(jx + 30, jz);
      const hW = hf.heightAt(jx - 30, jz);
      const hS = hf.heightAt(jx, jz + 30);
      const hN = hf.heightAt(jx, jz - 30);
      if (hE <= 0 || hW <= 0 || hS <= 0 || hN <= 0) continue; // beach/shore
      const slope = Math.abs(hE - hW) / 60 + Math.abs(hS - hN) / 60;
      if (slope > 0.4) continue;
      // walk-up flats belong to the inner ring; the outer shores and
      // headlands stay low-rise
      const isHouse = rng2() < (dCBD < 4.5 ? 0.93 : 0.985);
      const hgt = isHouse ? 3.8 + rng2() * 3.4 : 10 + rng2() * 8;
      const wx = 8 + rng2() * 4.5;
      const wz = 8 + rng2() * 4.5;
      const ang = rng2() * Math.PI;
      const [yBase, yTop] = groundBox(hf, jx, jz, y, ang, wx, wz, hgt);
      v.set(jx, (yBase + yTop) / 2, jz);
      q.setFromAxisAngle(up, ang);
      s.set(wx, yTop - yBase, wz);
      m.compose(v, q, s);
      infill.setMatrixAt(placedI, m);
      cCol.setHex(FACADES[Math.floor(rng2() * FACADES.length)]).multiplyScalar(0.9 + rng2() * 0.2);
      infill.setColorAt(placedI, cCol);
      placedI++;
    }
  }
  infill.count = placedI;
  infill.castShadow = true;
  infill.receiveShadow = true;
  infill.instanceMatrix.needsUpdate = true;
  if (infill.instanceColor) infill.instanceColor.needsUpdate = true;
  group.add(infill);

  // Night windows: gentle emissive glow on all building meshes.
  group.userData.update = (dt, dayCycle) => {
    const f = dayCycle.nightFactor;
    mat.emissiveIntensity = f * 0.5;
    houseMat.emissiveIntensity = f * 0.35;
  };

  return group;
}
