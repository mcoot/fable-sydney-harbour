// Sydney Airport (Kingsford Smith): the main 16R/34L runway on its real
// reclaimed alignment into Botany Bay (ground supplied by the
// terrainedits.js 'airportRunway' fill pad), a terminal + control tower,
// and a stream of jets on final approach over the bay — red tails, blinking
// beacons, landing lights. Absolute module: registered at the scene origin.
import * as THREE from 'three';
import { toLocal } from '../geo.js';
import { loadHeightfield } from '../heightfield.js';

const PAD_Y = 3; // terrainedits.js airportRunway pad height

// Real 16R/34L alignment (heading ~163 deg): north threshold near Sydenham,
// south threshold out in the bay on the reclaimed strip.
const RWY_N = toLocal(-33.935, 151.166);
const RWY_S = toLocal(-33.9686, 151.1784);

const M = {
  asphalt: new THREE.MeshStandardMaterial({ color: 0x3c3f43, roughness: 0.95 }),
  apron: new THREE.MeshStandardMaterial({ color: 0x585c61, roughness: 0.95 }),
  terminal: new THREE.MeshStandardMaterial({ color: 0xcac4b6, roughness: 0.8 }),
  glassBand: new THREE.MeshStandardMaterial({
    color: 0x2a3540, roughness: 0.4, emissive: 0xffc070, emissiveIntensity: 0,
  }),
  tower: new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.8 }),
  towerCab: new THREE.MeshStandardMaterial({
    color: 0x20323e, roughness: 0.3, emissive: 0x9adfff, emissiveIntensity: 0,
  }),
  fuselage: new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5, metalness: 0.1 }),
  qantasRed: new THREE.MeshStandardMaterial({ color: 0xc2231d, roughness: 0.55 }),
  engine: new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.5, metalness: 0.4 }),
  beacon: new THREE.MeshStandardMaterial({
    color: 0xff3020, emissive: 0xff3020, emissiveIntensity: 0,
  }),
  landing: new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0,
  }),
  edgeLight: new THREE.MeshStandardMaterial({
    color: 0xfff2c0, emissive: 0xffe9a0, emissiveIntensity: 0,
  }),
};

// ---- Jet model (built once, cloned per aircraft) -------------------------

function buildJet() {
  const jet = new THREE.Group();

  // Fuselage along +z (nose at +z, matching the travel-heading convention).
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 34, 10), M.fuselage);
  fus.rotation.x = Math.PI / 2;
  fus.castShadow = true;
  jet.add(fus);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.0, 10, 8), M.fuselage);
  nose.position.z = 17;
  nose.scale.z = 1.8;
  jet.add(nose);
  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(2.0, 7, 10), M.fuselage);
  tailCone.rotation.x = Math.PI / 2;
  tailCone.position.z = -20.5;
  jet.add(tailCone);

  // Swept wings: thin boxes yawed back ~28 deg from straight-out.
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(15, 0.45, 4.6), M.fuselage);
    wing.position.set(side * 7.6, -0.8, 0.5);
    wing.rotation.y = side * 0.5;
    wing.castShadow = true;
    jet.add(wing);
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 3.8, 8), M.engine);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(side * 6.5, -2.0, 2.8);
    jet.add(eng);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.35, 2.6), M.fuselage);
    stab.position.set(side * 3.6, 0.6, -18.5);
    stab.rotation.y = side * 0.5;
    jet.add(stab);
  }

  // The red kangaroo tail.
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7.5, 6), M.qantasRed);
  fin.position.set(0, 4.2, -18);
  fin.rotation.x = -0.35; // raked back
  fin.castShadow = true;
  jet.add(fin);

  // Blinking beacon on the fin tip; landing lights either side of the nose.
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 5), M.beacon.clone());
  beacon.position.set(0, 8.2, -19.2);
  jet.add(beacon);
  const lights = [];
  for (const side of [-1, 1]) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.4, 6, 5), M.landing.clone());
    l.position.set(side * 2.2, -1.4, 12);
    jet.add(l);
    lights.push(l);
  }

  jet.userData.beacon = beacon;
  jet.userData.lights = lights;
  return jet;
}

// ---- Approach controller -------------------------------------------------

// One repeating landing: long final over the bay, flare, touchdown just past
// the 34L threshold, decelerating rollout, then hide and respawn.
const APPROACH_ALT = 380;
const APPROACH_LEN = 7400; // metres of final shown
const V_APPROACH = 78; // m/s
const V_TAXI = 9;
const ROLLOUT_LEN = 1750;

class Landing {
  constructor(jet, startFrac) {
    this.jet = jet;
    const ax = RWY_N.x - RWY_S.x;
    const az = RWY_N.z - RWY_S.z;
    const len = Math.hypot(ax, az);
    this.dir = { x: ax / len, z: az / len }; // landing direction (toward N)
    // Touchdown 450 m past the southern threshold.
    this.td = { x: RWY_S.x + this.dir.x * 450, z: RWY_S.z + this.dir.z * 450 };
    this.heading = Math.atan2(this.dir.x, this.dir.z);

    this.tApproach = APPROACH_LEN / V_APPROACH;
    // Rollout: linear decel V_APPROACH -> V_TAXI over ROLLOUT_LEN.
    this.tRollout = (2 * ROLLOUT_LEN) / (V_APPROACH + V_TAXI);
    this.tGone = 14; // off-stage between landings
    this.cycle = this.tApproach + this.tRollout + this.tGone;
    this.t = startFrac * this.cycle;
    jet.rotation.y = this.heading;
  }

  update(dt, nightF) {
    this.t = (this.t + dt) % this.cycle;
    const jet = this.jet;
    const t = this.t;
    let along; // metres past touchdown point (negative = still on final)
    let alt = 0;
    let approaching = false;

    if (t < this.tApproach) {
      approaching = true;
      const d = APPROACH_LEN - t * V_APPROACH; // distance to touchdown
      along = -d;
      // Straight 3-degree-ish glide with a flare over the last 250 m.
      alt = APPROACH_ALT * (d / APPROACH_LEN);
      if (d < 250) alt = Math.max(alt, 2.5 * (d / 250) ** 0.6);
      jet.rotation.x = 0.05; // slight nose-up
    } else if (t < this.tApproach + this.tRollout) {
      const rt = t - this.tApproach;
      const v = V_APPROACH + (V_TAXI - V_APPROACH) * (rt / this.tRollout);
      along = ((V_APPROACH + v) / 2) * rt;
      jet.rotation.x = 0;
    } else {
      jet.visible = false;
      return;
    }

    jet.visible = true;
    jet.position.set(
      this.td.x + this.dir.x * along,
      PAD_Y + 3.4 + alt,
      this.td.z + this.dir.z * along
    );

    // Beacon: sharp double-flash; landing lights burn on final and rollout.
    const blink = Math.sin(t * 9) > 0.55 ? 3.5 : 0;
    jet.userData.beacon.material.emissiveIntensity = blink;
    const li = approaching ? 1.5 + 3.5 * nightF : 0.6 * nightF;
    for (const l of jet.userData.lights) l.material.emissiveIntensity = li;
  }
}

// ---- Ground precinct ------------------------------------------------------

function buildGround(group, hf) {
  const cx = (RWY_N.x + RWY_S.x) / 2;
  const cz = (RWY_N.z + RWY_S.z) / 2;
  const len = Math.hypot(RWY_S.x - RWY_N.x, RWY_S.z - RWY_N.z);
  const heading = Math.atan2(RWY_S.x - RWY_N.x, RWY_S.z - RWY_N.z);

  // Runway + parallel taxiway on the terrainedits pad.
  const rwy = new THREE.Mesh(new THREE.BoxGeometry(48, 0.5, len), M.asphalt);
  rwy.position.set(cx, PAD_Y + 0.25, cz);
  rwy.rotation.y = heading;
  rwy.receiveShadow = true;
  group.add(rwy);
  const taxi = new THREE.Mesh(new THREE.BoxGeometry(20, 0.4, len * 0.9), M.apron);
  // Local +x of the runway frame, in world coords.
  const px = Math.cos(heading);
  const pz = -Math.sin(heading);
  taxi.position.set(cx + px * 75, PAD_Y + 0.2, cz + pz * 75);
  taxi.rotation.y = heading;
  taxi.receiveShadow = true;
  group.add(taxi);

  // Runway edge lights: a warm dot every ~120 m down both sides — the
  // classic night signature of an airport seen from above.
  const nRows = Math.floor(len / 120);
  const edges = new THREE.InstancedMesh(
    new THREE.SphereGeometry(2.4, 6, 5), // oversized so they read from map zooms
    M.edgeLight,
    nRows * 2
  );
  const em = new THREE.Matrix4();
  for (let i = 0; i < nRows; i++) {
    const t = i / (nRows - 1) - 0.5;
    for (const side of [-1, 1]) {
      em.setPosition(
        cx - Math.sin(heading) * -t * len + px * side * 27,
        PAD_Y + 0.8,
        cz - Math.cos(heading) * -t * len + pz * side * 27
      );
      edges.setMatrixAt(i * 2 + (side + 1) / 2, em);
    }
  }
  group.add(edges);

  // Piano-key threshold bars at each end.
  for (const sign of [-1, 1]) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(40, 0.1, 12),
      new THREE.MeshStandardMaterial({ color: 0xd9d9d2, roughness: 0.9 })
    );
    bar.position.set(
      cx - Math.sin(heading) * sign * (len / 2 - 90),
      PAD_Y + 0.56,
      cz - Math.cos(heading) * sign * (len / 2 - 90)
    );
    bar.rotation.y = heading;
    group.add(bar);
  }

  // Terminal precinct east of the runway (Mascot side), on real ground.
  const tPos = toLocal(-33.9450, 151.1810);
  const tY = Math.max(hf.heightAt(tPos.x, tPos.z), PAD_Y);
  const apron = new THREE.Mesh(new THREE.BoxGeometry(420, 0.4, 260), M.apron);
  apron.position.set(tPos.x - 60, tY + 0.2, tPos.z);
  apron.rotation.y = heading;
  apron.receiveShadow = true;
  group.add(apron);
  const terminal = new THREE.Mesh(new THREE.BoxGeometry(60, 14, 300), M.terminal);
  terminal.position.set(tPos.x + 120, tY + 7, tPos.z);
  terminal.rotation.y = heading;
  terminal.castShadow = true;
  terminal.receiveShadow = true;
  group.add(terminal);
  const band = new THREE.Mesh(new THREE.BoxGeometry(60.5, 4, 300.5), M.glassBand);
  band.position.set(tPos.x + 120, tY + 8.5, tPos.z);
  band.rotation.y = heading;
  group.add(band);

  // Control tower (the real one is mid-field, west of the terminals).
  const twPos = toLocal(-33.9480, 151.1745);
  const twY = Math.max(hf.heightAt(twPos.x, twPos.z), PAD_Y);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 42, 10), M.tower);
  shaft.position.set(twPos.x, twY + 21, twPos.z);
  shaft.castShadow = true;
  group.add(shaft);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 4.2, 6, 10), M.towerCab);
  cab.position.set(twPos.x, twY + 45, twPos.z);
  cab.castShadow = true;
  group.add(cab);

  // A couple of parked jets on the apron.
  for (const [dz, rot] of [[-90, 0.4], [30, -0.25], [130, 0.15]]) {
    const parked = buildJet();
    parked.position.set(tPos.x + 40 + px * 0, tY + 3.4, tPos.z + dz);
    parked.rotation.y = heading + Math.PI / 2 + rot;
    group.add(parked);
  }
}

// ---- Factory --------------------------------------------------------------

export function createAirport() {
  const group = new THREE.Group();
  group.name = 'airport';

  const landings = [];
  for (const frac of [0, 0.33, 0.66]) {
    const jet = buildJet();
    group.add(jet);
    landings.push(new Landing(jet, frac));
  }

  loadHeightfield().then((hf) => buildGround(group, hf));

  let nightF = 0;
  group.userData.update = (dt) => {
    for (const l of landings) l.update(dt, nightF);
  };
  group.userData.setNight = (f) => {
    nightF = f;
    M.glassBand.emissiveIntensity = f * 1.2;
    M.towerCab.emissiveIntensity = f * 1.0;
    M.edgeLight.emissiveIntensity = f * 2.4;
  };

  return group;
}
