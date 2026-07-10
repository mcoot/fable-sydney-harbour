// Railways: track ribbons draped on the terrain plus animated Waratah
// A-set trains patrolling the baked routes (data/rail.json — tracks are
// OSM running lines, routes are bake-time shortest paths between stations
// with per-point tunnel flags).
//
// The Harbour Bridge needs special handling: the crossing must ride the
// landmark model's deck. The model is anchored on the OSM Bradfield Hwy
// midline, which sits ~10 m east of the true deck centre, so the OSM rail
// alignment falls just off the model's western deck edge. Inside the
// corridor we shift rail eastward onto the deck and pin y to the deck
// profile (main span 49 m; the approaches match NORTH/SOUTH_APPROACH in
// landmarks/bridge.js). South of the span the line descends at ~4% toward
// the Wynyard portal and buries itself in the Observatory Hill terrain a
// little before the mapped tunnel begins — trains hide below terrain, so
// the cutting reads as a portal.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';

const TRACK_LIFT = 0.5;
const MAX_SEG = 60;

// Bridge frame (keep in sync with landmarks/index.js bridge anchor and
// roads.js CORRIDORS).
const HB = (() => {
  const heading = (27.5 * Math.PI) / 180;
  return { cx: 0, cz: 4.4, ax: Math.sin(heading), az: -Math.cos(heading) };
})();
const DECK_Y = 49;
const HALF_SPAN = 251.5;

function bridgeFrame(x, z) {
  const dx = x - HB.cx;
  const dz = z - HB.cz;
  return {
    along: dx * HB.ax + dz * HB.az, // + toward Milsons Point
    across: -dx * HB.az + dz * HB.ax, // + east of the axis
  };
}

// Returns { x, z, y } with the bridge-deck override applied, or y=null when
// the point is outside the bridge's influence (caller drapes on terrain).
function bridgeAdjust(x, z) {
  const { along: a, across: c } = bridgeFrame(x, z);
  if (Math.abs(c) > 60 || a > 560 || a < -850) return null;
  // Lateral shift onto the deck, fading out where the line leaves it.
  let fade = 1;
  if (a > HALF_SPAN) fade = Math.max(0, 1 - (a - HALF_SPAN) / 130);
  else if (a < -HALF_SPAN) fade = Math.max(0, 1 - (-a - HALF_SPAN) / 170);
  const shift = 16 * fade;
  const nx = x + HB.ax * 0 + -HB.az * shift; // across unit = (-az, ax)
  const nz = z + HB.ax * shift;
  let y;
  if (Math.abs(a) <= HALF_SPAN) y = DECK_Y;
  else if (a > HALF_SPAN) {
    // North approach deck profile (49 -> 38.4 over 251.5..548), then done.
    if (a > 548) return null;
    y = DECK_Y - ((a - HALF_SPAN) / (548 - HALF_SPAN)) * (DECK_Y - 38.4);
  } else {
    // South: ~4% descent toward the Wynyard portal.
    y = DECK_Y - ((-a - HALF_SPAN) / (850 - HALF_SPAN)) * (DECK_Y - 25);
  }
  return { x: nx, z: nz, y };
}

// ---------------------------------------------------------------- tracks

function buildTrackRibbons(tracks, hf, color, width) {
  const verts = [];
  const idx = [];
  const dirV = new THREE.Vector2();
  const wHalf = width / 2;

  for (const way of tracks) {
    // Subdivide long segments so the ribbon follows the terrain.
    const pts = [];
    for (let i = 0; i < way.p.length; i++) {
      const [x, z] = way.p[i];
      if (i > 0) {
        const [px, pz] = way.p[i - 1];
        const d = Math.hypot(x - px, z - pz);
        const steps = Math.floor(d / MAX_SEG);
        for (let s = 1; s <= steps; s++) {
          const t = s / (steps + 1);
          pts.push([px + (x - px) * t, pz + (z - pz) * t]);
        }
      }
      pts.push([x, z]);
    }
    if (pts.length < 2) continue;

    // Elevation: bridge override, else terrain; water gaps (light-rail
    // viaducts, bridges) interpolate between shore heights like roads.js.
    const adj = pts.map(([x, z]) => bridgeAdjust(x, z));
    const ys = pts.map(([x, z], i) => adj[i] ? adj[i].y : hf.heightAt(x, z));
    for (let i = 0; i < ys.length; i++) {
      if (ys[i] > 0) continue;
      let a0 = i - 1;
      while (a0 >= 0 && ys[a0] <= 0) a0--;
      let b0 = i;
      while (b0 < ys.length && ys[b0] <= 0) b0++;
      const ya = a0 >= 0 ? ys[a0] : 4;
      const yb = b0 < ys.length ? ys[b0] : 4;
      for (let k = Math.max(a0 + 1, 0); k < Math.min(b0, ys.length); k++) {
        const t = (k - a0) / (b0 - a0);
        ys[k] = Math.max(3, ya + (yb - ya) * t);
      }
      i = b0;
    }

    const fin = pts.map(([x, z], i) => adj[i] ? [adj[i].x, adj[i].z] : [x, z]);
    const base = verts.length / 3;
    for (let i = 0; i < fin.length; i++) {
      const [x, z] = fin[i];
      const [nx, nz] = fin[Math.min(i + 1, fin.length - 1)];
      const [px, pz] = fin[Math.max(i - 1, 0)];
      dirV.set(nx - px, nz - pz).normalize();
      const ox = -dirV.y * wHalf;
      const oz = dirV.x * wHalf;
      // On plain terrain sample each edge vertex (cross-slopes would bury
      // one edge otherwise); bridge/water spans use the profile height.
      const onProfile = adj[i] || hf.heightAt(x, z) <= 0;
      const yl = onProfile ? ys[i] + TRACK_LIFT : hf.heightAt(x + ox, z + oz) + TRACK_LIFT;
      const yr = onProfile ? ys[i] + TRACK_LIFT : hf.heightAt(x - ox, z - oz) + TRACK_LIFT;
      verts.push(x + ox, yl, z + oz, x - ox, yr, z - oz);
    }
    for (let i = 0; i < fin.length - 1; i++) {
      const v = base + i * 2;
      idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.95,
    metalness: 0.05,
    polygonOffset: true,
    // Stronger than roads' -2 so rail wins where the two drape coplanar
    // (main-line rail mostly bridges over roads in the detail areas).
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------- Waratah model

const CAR_LEN = 17.5;
const CAR_GAP = 1.0;
const CARS = 8;
const CAR_W = 3.0;
const BODY_H = 3.3; // double-deck body above the chassis

const silverMat = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, metalness: 0.6, roughness: 0.4 });
const roofMat = new THREE.MeshStandardMaterial({ color: 0x84888d, metalness: 0.4, roughness: 0.6 });
const chassisMat = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.9 });
const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf7c600, roughness: 0.55 });
const screenMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.3, metalness: 0.2 });

function buildCar(isCab, cabSign) {
  const car = new THREE.Group();
  const chassisY = 0.7;

  // Chassis + bogies.
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(CAR_W * 0.9, 0.5, CAR_LEN * 0.97), chassisMat);
  chassis.position.y = chassisY - 0.25;
  car.add(chassis);
  for (const zs of [-1, 1]) {
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(CAR_W * 0.75, 0.55, 2.6), chassisMat);
    bogie.position.set(0, 0.3, zs * (CAR_LEN / 2 - 2.6));
    car.add(bogie);
  }

  // Stainless body with a slightly domed roof.
  const body = new THREE.Mesh(new THREE.BoxGeometry(CAR_W, BODY_H, CAR_LEN), silverMat);
  body.position.y = chassisY + BODY_H / 2;
  body.castShadow = true;
  car.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(CAR_W * 0.82, 0.35, CAR_LEN * 0.96), roofMat);
  roof.position.y = chassisY + BODY_H + 0.17;
  car.add(roof);
  // AC pod.
  const pod = new THREE.Mesh(new THREE.BoxGeometry(CAR_W * 0.5, 0.3, 3.6), roofMat);
  pod.position.y = chassisY + BODY_H + 0.45;
  car.add(pod);

  // Double-deck window bands (upper + lower), both sides; emissive at night.
  const winMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e22,
    roughness: 0.25,
    metalness: 0.3,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const windows = [];
  for (const side of [-1, 1]) {
    for (const wy of [chassisY + BODY_H * 0.32, chassisY + BODY_H * 0.72]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.75, CAR_LEN * (isCab ? 0.7 : 0.86)),
        winMat
      );
      strip.position.set(side * (CAR_W / 2 + 0.01), wy, isCab ? -cabSign * CAR_LEN * 0.08 : 0);
      car.add(strip);
      windows.push(strip);
    }
  }

  if (isCab) {
    // Yellow cab face with a black windscreen band and headlights.
    // cabSign: which end of the car (+1 local +z, -1 local -z) is the nose.
    const noseZ = cabSign * (CAR_LEN / 2);
    const mask = new THREE.Mesh(new THREE.BoxGeometry(CAR_W * 0.98, BODY_H * 0.96, 0.5), yellowMat);
    mask.position.set(0, chassisY + BODY_H / 2, noseZ - cabSign * 0.2);
    car.add(mask);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(CAR_W * 0.8, 0.85, 0.14), screenMat);
    screen.position.set(0, chassisY + BODY_H * 0.72, noseZ + cabSign * 0.08);
    car.add(screen);
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xfff6dd,
      emissive: 0xffefc0,
      emissiveIntensity: 0.7,
    });
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), lightMat);
      lamp.position.set(side * CAR_W * 0.3, chassisY + 0.55, noseZ + cabSign * 0.12);
      car.add(lamp);
    }
  }

  car.userData.winMat = winMat;
  return car;
}

function buildTrain() {
  const train = new THREE.Group();
  const cars = [];
  for (let i = 0; i < CARS; i++) {
    const isCab = i === 0 || i === CARS - 1;
    // Nose points along local +z for the lead car, -z for the tail car.
    const car = buildCar(isCab, i === 0 ? 1 : -1);
    train.add(car);
    cars.push(car);
  }
  train.userData.cars = cars;
  return train;
}

// ------------------------------------------------------------- controller

// Precomputed route: positions with bridge/terrain elevation, cumulative
// arclength, per-segment tunnel flag, per-point ground height.
function prepareRoute(route, hf) {
  // Densify first: the baked polyline collapses straight runs (the whole
  // bridge crossing is one 640 m segment), but elevation must be evaluated
  // continuously along them.
  const dense = [];
  for (let i = 0; i < route.p.length; i++) {
    const [x, z, t] = route.p[i];
    if (i > 0) {
      const [px, pz, pt] = route.p[i - 1];
      const d = Math.hypot(x - px, z - pz);
      const steps = Math.floor(d / 30);
      for (let s = 1; s <= steps; s++) {
        const k = s / (steps + 1);
        dense.push([px + (x - px) * k, pz + (z - pz) * k, pt]);
      }
    }
    dense.push([x, z, t]);
  }
  const pts = [];
  for (const [x, z, t] of dense) {
    const adj = bridgeAdjust(x, z);
    const px = adj ? adj.x : x;
    const pz = adj ? adj.z : z;
    let y = adj ? adj.y : hf.heightAt(px, pz);
    pts.push({ x: px, z: pz, y, t });
  }
  // Water gaps outside the bridge corridor lerp between shores.
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].y > 0) continue;
    let a0 = i - 1;
    while (a0 >= 0 && pts[a0].y <= 0) a0--;
    let b0 = i;
    while (b0 < pts.length && pts[b0].y <= 0) b0++;
    const ya = a0 >= 0 ? pts[a0].y : 4;
    const yb = b0 < pts.length ? pts[b0].y : 4;
    for (let k = Math.max(a0 + 1, 0); k < Math.min(b0, pts.length); k++) {
      pts[k].y = Math.max(3, ya + (yb - ya) * ((k - a0) / (b0 - a0)));
    }
    i = b0;
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }
  return { pts, cum, length: cum[cum.length - 1] };
}

function sampleRoute(prep, d) {
  const { pts, cum } = prep;
  const dd = Math.max(0, Math.min(prep.length, d));
  let lo = 0;
  let hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= dd) lo = mid;
    else hi = mid;
  }
  const segLen = cum[hi] - cum[lo] || 1;
  const t = (dd - cum[lo]) / segLen;
  const a = pts[lo];
  const b = pts[hi];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    tunnel: a.t === 1,
  };
}

const SPEED = 15; // m/s cruise
const DWELL = 12; // s pause at each terminus

class TrainController {
  constructor(model, prep, startFrac) {
    this.model = model;
    this.prep = prep;
    this.duration = prep.length / SPEED;
    this.cycle = 2 * (this.duration + DWELL);
    this.t = startFrac * this.cycle;
  }

  update(dt) {
    this.t = (this.t + dt) % this.cycle;
    let d;
    let forward;
    const t = this.t;
    if (t < this.duration) {
      d = this._dist(t);
      forward = true;
    } else if (t < this.duration + DWELL) {
      d = this.prep.length;
      forward = true;
    } else if (t < 2 * this.duration + DWELL) {
      d = this.prep.length - this._dist(t - this.duration - DWELL);
      forward = false;
    } else {
      d = 0;
      forward = false;
    }

    const { cars } = this.model.userData;
    for (let i = 0; i < cars.length; i++) {
      const offset = (i + 0.5) * (CAR_LEN + CAR_GAP);
      const centre = forward ? d - offset : d + offset;
      const nose = sampleRoute(this.prep, centre + (forward ? CAR_LEN / 2 : -CAR_LEN / 2));
      const tail = sampleRoute(this.prep, centre - (forward ? CAR_LEN / 2 : -CAR_LEN / 2));
      const mid = sampleRoute(this.prep, centre);
      const car = cars[i];
      // Hide cars in mapped tunnels; cutting descents that dip under the
      // coarse terrain grid are occluded by the (opaque) terrain itself.
      car.visible = !mid.tunnel && centre > 0 && centre < this.prep.length;
      if (!car.visible) continue;
      car.position.set(mid.x, mid.y + TRACK_LIFT + 0.15, mid.z);
      const dx = nose.x - tail.x;
      const dy = nose.y - tail.y;
      const dz = nose.z - tail.z;
      car.rotation.order = 'YXZ'; // yaw, then pitch about the car's own axle
      car.rotation.y = Math.atan2(dx, dz);
      car.rotation.x = -Math.atan2(dy, Math.hypot(dx, dz));
    }
  }

  // Distance travelled after travelT seconds: trapezoidal speed profile
  // (20 s ramps at both ends, constant cruise between).
  _dist(travelT) {
    const T = this.duration;
    const r = Math.min(20, T / 3);
    const cruise = this.prep.length / (T - r);
    const tt = THREE.MathUtils.clamp(travelT, 0, T);
    let dist;
    if (tt < r) dist = (cruise * tt * tt) / (2 * r);
    else if (tt < T - r) dist = (cruise * r) / 2 + cruise * (tt - r);
    else {
      const u = T - tt;
      dist = this.prep.length - (cruise * u * u) / (2 * r);
    }
    return THREE.MathUtils.clamp(dist, 0, this.prep.length);
  }
}

// ------------------------------------------------------------------ build

export async function build(ctx) {
  const hf = await loadHeightfield();
  const group = new THREE.Group();
  group.name = 'rail';

  const data = await fetch('data/rail.json').then((r) => r.json());

  // Track ribbons: heavy rail (brown ballast, distinct from road grey) and
  // light rail (paler, narrower).
  group.add(buildTrackRibbons(data.tracks.filter((t) => t.c === 0), hf, 0x5b5044, 4.4));
  group.add(buildTrackRibbons(data.tracks.filter((t) => t.c === 1), hf, 0x6b6257, 3.2));

  const controllers = [];
  const allWinMats = new Set();
  for (const route of data.routes) {
    const prep = prepareRoute(route, hf);
    for (const startFrac of [0.05, 0.55]) {
      const train = buildTrain();
      group.add(train);
      controllers.push(new TrainController(train, prep, startFrac));
      for (const car of train.userData.cars) allWinMats.add(car.userData.winMat);
    }
  }

  group.userData.controllers = controllers; // dev: x-debug 'train-set'

  let lastNight = -1;
  group.userData.update = (dt, dayCycle) => {
    for (const c of controllers) c.update(dt);
    const f = dayCycle?.nightFactor ?? 0;
    if (Math.abs(f - lastNight) > 0.01) {
      lastNight = f;
      for (const m of allWinMats) {
        m.emissive.set(0xffd27f);
        m.emissiveIntensity = f * 1.1;
      }
    }
  };

  return group;
}
