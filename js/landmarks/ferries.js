import * as THREE from 'three';
import { toLocal } from '../geo.js';

// Stylised Freshwater-class Sydney ferries, double-ended, patrolling two
// harbour routes. All positions are absolute toLocal() coordinates (the
// returned group is placed at the scene origin).

const SPEED = 8; // m/s cruise speed
const STOP_DURATION = 10; // seconds paused at each end
const HULL_LENGTH = 70;
const HULL_BEAM = 12.5;

const ROUTE_A = [
  [-33.8607, 151.2110], // Circular Quay
  [-33.8545, 151.2180], // Harbour off Opera House
  [-33.8535, 151.2425], // Off Bradleys Head
  [-33.8390, 151.2620], // Mid harbour
  [-33.79972, 151.28328], // Manly Wharf head
];

const ROUTE_B = [
  [-33.8600, 151.2090], // Circular Quay West
  [-33.8520, 151.2105], // Under the Bridge
  [-33.8545, 151.1900], // Off Balmain
  [-33.8470, 151.1740], // Off Cockatoo Island
  [-33.8305, 151.0900], // Off Meadowbank
];

function routeToPoints(route) {
  return route.map(([lat, lon]) => {
    const { x, z } = toLocal(lat, lon);
    return new THREE.Vector3(x, 0, z);
  });
}

function buildCurve(route) {
  const points = routeToPoints(route);
  return new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.2);
}

function curveLength(curve) {
  return curve.getLength();
}

// ---- Ferry hull/superstructure geometry (built once, cloned per ferry) ----

const COLORS = {
  hullDark: 0x0d3b2e, // dark green
  hullBand: 0xf2efe6, // white/cream upper band
  deck: 0xf5f1e6, // white superstructure
  window: 0x1a1f22, // dark windows
  windowLit: 0xffcc66, // warm emissive at night
  trim: 0xe8c468, // cream/yellow trim
  wheelhouse: 0xf5f1e6,
  mast: 0x3a3a3a,
  navRed: 0xff3030,
  navGreen: 0x30ff50,
};

function buildHullShape() {
  // Double-ended hull outline in the XZ plane (length along +z), pointed
  // at both ends, drawn as a 2D shape then extruded vertically.
  const halfLen = HULL_LENGTH / 2;
  const halfBeam = HULL_BEAM / 2;
  const shape = new THREE.Shape();
  shape.moveTo(0, -halfLen); // stern point
  shape.quadraticCurveTo(halfBeam, -halfLen * 0.72, halfBeam, -halfLen * 0.3);
  shape.lineTo(halfBeam, halfLen * 0.3);
  shape.quadraticCurveTo(halfBeam, halfLen * 0.72, 0, halfLen); // bow point
  shape.quadraticCurveTo(-halfBeam, halfLen * 0.72, -halfBeam, halfLen * 0.3);
  shape.lineTo(-halfBeam, -halfLen * 0.3);
  shape.quadraticCurveTo(-halfBeam, -halfLen * 0.72, 0, -halfLen);
  return shape;
}

function buildFerryModel() {
  const ferry = new THREE.Group();

  // Hull: extrude the double-ended outline downward from the waterline.
  const hullShape = buildHullShape();
  const hullDraught = 1.2;
  const hullGeom = new THREE.ExtrudeGeometry(hullShape, {
    depth: hullDraught,
    bevelEnabled: false,
    steps: 1,
  });
  hullGeom.rotateX(Math.PI / 2); // shape XY -> world XZ, extrude along -Y
  hullGeom.translate(0, 0, 0);
  const hullMat = new THREE.MeshStandardMaterial({
    color: COLORS.hullDark,
    roughness: 0.75,
    metalness: 0.05,
  });
  const hull = new THREE.Mesh(hullGeom, hullMat);
  hull.position.y = 0; // extrusion runs from 0 down to -draught
  hull.castShadow = true;
  hull.receiveShadow = true;
  ferry.add(hull);

  // White upper hull band (topsides), a slightly smaller extruded shape
  // sitting just above the waterline.
  const bandShape = buildHullShape();
  const bandGeom = new THREE.ExtrudeGeometry(bandShape, {
    depth: 1.0,
    bevelEnabled: false,
    steps: 1,
  });
  bandGeom.rotateX(-Math.PI / 2);
  const bandMat = new THREE.MeshStandardMaterial({
    color: COLORS.hullBand,
    roughness: 0.7,
  });
  const band = new THREE.Mesh(bandGeom, bandMat);
  band.scale.set(0.98, 1, 0.98);
  band.position.y = 0.05;
  band.castShadow = true;
  ferry.add(band);

  // Lower superstructure deck (main deck box, full length minus a margin
  // from each pointed end).
  const deckLength = HULL_LENGTH * 0.82;
  const deckWidth = HULL_BEAM * 0.86;
  const deck1Height = 3.4;
  const deck1Geom = new THREE.BoxGeometry(deckWidth, deck1Height, deckLength);
  const deckMat = new THREE.MeshStandardMaterial({
    color: COLORS.deck,
    roughness: 0.65,
  });
  const deck1 = new THREE.Mesh(deck1Geom, deckMat);
  deck1.position.y = 1.0 + deck1Height / 2;
  deck1.castShadow = true;
  ferry.add(deck1);

  // Upper superstructure deck, set in from the edges and shorter.
  const deck2Length = HULL_LENGTH * 0.6;
  const deck2Width = HULL_BEAM * 0.62;
  const deck2Height = 3.0;
  const deck2Geom = new THREE.BoxGeometry(deck2Width, deck2Height, deck2Length);
  const deck2 = new THREE.Mesh(deck2Geom, deckMat);
  deck2.position.y = 1.0 + deck1Height + deck2Height / 2;
  deck2.castShadow = true;
  ferry.add(deck2);

  // Window strips (dark bands with small emissive capability at night) on
  // both decks, both sides. Represented as thin boxes just proud of the
  // deck faces so they read as window rows without textures.
  const windowMat = new THREE.MeshStandardMaterial({
    color: COLORS.window,
    roughness: 0.4,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });

  function addWindowStrip(width, height, length, y, parentWidth) {
    const geom = new THREE.BoxGeometry(width, height, length);
    const stripL = new THREE.Mesh(geom, windowMat);
    stripL.position.set(parentWidth / 2 + width / 2 - 0.05, y, 0);
    ferry.add(stripL);
    const stripR = stripL.clone();
    stripR.position.x = -stripL.position.x;
    ferry.add(stripR);
    return [stripL, stripR];
  }

  const windowMeshes = [];
  windowMeshes.push(
    ...addWindowStrip(0.15, 1.4, deckLength * 0.85, 1.0 + deck1Height * 0.55, deckWidth)
  );
  windowMeshes.push(
    ...addWindowStrip(0.15, 1.2, deck2Length * 0.85, 1.0 + deck1Height + deck2Height * 0.5, deck2Width)
  );

  // Cream/yellow trim strip along the top edge of the lower deck.
  const trimGeom = new THREE.BoxGeometry(deckWidth + 0.2, 0.35, deckLength + 0.2);
  const trimMat = new THREE.MeshStandardMaterial({ color: COLORS.trim, roughness: 0.6 });
  const trim = new THREE.Mesh(trimGeom, trimMat);
  trim.position.y = 1.0 + deck1Height + 0.15;
  trim.castShadow = true;
  ferry.add(trim);

  // Squat wheelhouse at each end (double-ended). Place near bow/stern of
  // the upper deck.
  function buildWheelhouse(zSign) {
    const wh = new THREE.Group();
    const whWidth = deck2Width * 0.95;
    const whDepth = 5.5;
    const whHeight = 2.6;
    const boxGeom = new THREE.BoxGeometry(whWidth, whHeight, whDepth);
    const box = new THREE.Mesh(boxGeom, deckMat);
    box.position.y = whHeight / 2;
    box.castShadow = true;
    wh.add(box);

    // Windows around the wheelhouse.
    const whWinGeom = new THREE.BoxGeometry(whWidth + 0.05, 0.9, whDepth + 0.05);
    const whWin = new THREE.Mesh(whWinGeom, windowMat);
    whWin.position.y = whHeight * 0.55;
    wh.add(whWin);
    windowMeshes.push(whWin);

    // Squat funnel-ish roof stack, offset slightly toward centre.
    const funnelGeom = new THREE.CylinderGeometry(1.1, 1.3, 1.8, 12);
    const funnelMat = new THREE.MeshStandardMaterial({ color: COLORS.trim, roughness: 0.6 });
    const funnel = new THREE.Mesh(funnelGeom, funnelMat);
    funnel.position.set(0, whHeight + 0.9, -zSign * whDepth * 0.15);
    funnel.castShadow = true;
    wh.add(funnel);

    wh.position.set(0, 1.0 + deck1Height + deck2Height, zSign * (deck2Length / 2 - whDepth / 2 - 0.3));
    return wh;
  }

  const bowHouse = buildWheelhouse(1);
  const sternHouse = buildWheelhouse(-1);
  ferry.add(bowHouse, sternHouse);

  // Small mast, centred.
  const mastGeom = new THREE.CylinderGeometry(0.12, 0.16, 5, 6);
  const mastMat = new THREE.MeshStandardMaterial({ color: COLORS.mast, roughness: 0.8 });
  const mast = new THREE.Mesh(mastGeom, mastMat);
  mast.position.y = 1.0 + deck1Height + deck2Height + 2.5;
  mast.castShadow = true;
  ferry.add(mast);

  // Navigation lights: green (starboard/right, +x) and red (port/left, -x),
  // one pair per end so orientation reads correctly whichever way is "bow".
  const navGeom = new THREE.SphereGeometry(0.25, 8, 6);
  const navGreenMat = new THREE.MeshStandardMaterial({
    color: COLORS.navGreen,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const navRedMat = new THREE.MeshStandardMaterial({
    color: COLORS.navRed,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const navLights = [];
  for (const zSign of [1, -1]) {
    const green = new THREE.Mesh(navGeom, navGreenMat);
    green.position.set(deckWidth / 2 + 0.2, 1.0 + deck1Height + 0.5, zSign * (deckLength / 2 - 1));
    ferry.add(green);
    navLights.push(green);

    const red = new THREE.Mesh(navGeom, navRedMat);
    red.position.set(-(deckWidth / 2 + 0.2), 1.0 + deck1Height + 0.5, zSign * (deckLength / 2 - 1));
    ferry.add(red);
    navLights.push(red);
  }

  // Faint elongated wake plane trailing the ferry (optional foam hint).
  const wakeGeom = new THREE.PlaneGeometry(HULL_BEAM * 1.4, HULL_LENGTH * 1.6);
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
  });
  const wake = new THREE.Mesh(wakeGeom, wakeMat);
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, 0.02, 0);
  ferry.add(wake);

  ferry.userData.windowMeshes = windowMeshes;
  ferry.userData.navLights = navLights;
  ferry.userData.wake = wake;
  ferry.userData.baseY = 0;

  return ferry;
}

// ---- Motion helper: ease-in/out patrol along a curve ----

class FerryController {
  constructor(model, curve, startFrac, wakeDirSign) {
    this.model = model;
    this.curve = curve;
    this.length = curveLength(curve);
    this.duration = this.length / SPEED; // seconds of travel one-way
    this.cycle = 2 * (this.duration + STOP_DURATION);
    this.t = startFrac * this.cycle;
    this.bobPhase = Math.random() * Math.PI * 2;
    this.wakeDirSign = wakeDirSign;

    // Precompute tangent samples for smooth orientation lookups.
    this._tmpPos = new THREE.Vector3();
    this._tmpPos2 = new THREE.Vector3();
  }

  // Smoothstep ease for ~10s stops at each end.
  _easedProgress(travelT) {
    // travelT in [0, duration]; produce distance-fraction [0,1] with
    // smooth ease at both ends of the travel leg.
    const p = THREE.MathUtils.clamp(travelT / this.duration, 0, 1);
    return p * p * (3 - 2 * p);
  }

  update(dt) {
    this.t = (this.t + dt) % this.cycle;
    let t = this.t;

    let forward = true;
    let distFrac;

    if (t < this.duration) {
      // Outbound leg.
      distFrac = this._easedProgress(t);
      forward = true;
    } else if (t < this.duration + STOP_DURATION) {
      // Paused at far end.
      distFrac = 1;
      forward = true;
    } else if (t < 2 * this.duration + STOP_DURATION) {
      // Return leg.
      const rt = t - this.duration - STOP_DURATION;
      distFrac = 1 - this._easedProgress(rt);
      forward = false;
    } else {
      // Paused at start end.
      distFrac = 0;
      forward = false;
    }

    const pos = this.curve.getPointAt(THREE.MathUtils.clamp(distFrac, 0, 1), this._tmpPos);

    // Determine heading via a nearby sample along the direction of travel.
    const eps = 0.001;
    const aheadFrac = THREE.MathUtils.clamp(
      distFrac + (forward ? eps : -eps),
      0,
      1
    );
    const ahead = this.curve.getPointAt(aheadFrac, this._tmpPos2);

    const bob = Math.sin(performance.now() * 0.0006 + this.bobPhase) * 0.3;

    this.model.position.set(pos.x, bob, pos.z);

    const dx = ahead.x - pos.x;
    const dz = ahead.z - pos.z;
    if (dx * dx + dz * dz > 1e-8) {
      const heading = Math.atan2(dx, dz);
      this.model.rotation.y = heading;
    }

    // Wake fades based on current speed (near zero at the stops).
    const speedFrac = t < this.duration
      ? this._speedFracAt(t)
      : t < this.duration + STOP_DURATION
        ? 0
        : t < 2 * this.duration + STOP_DURATION
          ? this._speedFracAt(t - this.duration - STOP_DURATION)
          : 0;
    if (this.model.userData.wake) {
      this.model.userData.wake.material.opacity = 0.12 * speedFrac;
      this.model.userData.wake.position.z = -this.wakeDirSign * 8;
    }
  }

  _speedFracAt(travelT) {
    // Derivative of smoothstep, normalised to peak ~1.
    const p = THREE.MathUtils.clamp(travelT / this.duration, 0, 1);
    const d = 6 * p * (1 - p);
    return d;
  }
}

export function createFerries() {
  const group = new THREE.Group();

  const curveA = buildCurve(ROUTE_A);
  const curveB = buildCurve(ROUTE_B);

  const controllers = [];

  const configs = [
    { curve: curveA, startFrac: 0.0 },
    { curve: curveA, startFrac: 0.5 },
    { curve: curveB, startFrac: 0.0 },
    { curve: curveB, startFrac: 0.5 },
  ];

  // Stagger route B's start slightly relative to A so all four don't line
  // up in phase across routes either.
  configs[2].startFrac = 0.25;
  configs[3].startFrac = 0.75;

  for (const cfg of configs) {
    const model = buildFerryModel();
    group.add(model);
    const controller = new FerryController(model, cfg.curve, cfg.startFrac, 1);
    controllers.push(controller);
  }

  group.userData.update = (dt) => {
    for (const c of controllers) {
      c.update(dt);
    }
  };

  group.userData.setNight = (f) => {
    const nightIntensity = f ? 1.2 : 0;
    const windowEmissive = f ? COLORS.windowLit : 0x000000;
    const navEmissive = f ? 1.4 : 0;
    for (const c of controllers) {
      for (const win of c.model.userData.windowMeshes) {
        win.material.emissive.set(windowEmissive);
        win.material.emissiveIntensity = nightIntensity;
      }
      for (const nav of c.model.userData.navLights) {
        nav.material.emissiveIntensity = navEmissive;
        nav.material.emissive.set(nav.material.color.getHex());
      }
    }
  };

  return group;
}
