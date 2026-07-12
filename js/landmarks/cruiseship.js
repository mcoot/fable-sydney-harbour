// A white cruise liner working Sydney Cove: long dwell alongside the
// Overseas Passenger Terminal, then out past the Opera House, Bradleys Head
// and through the Heads to open water, and back. Same patrol pattern as the
// ferries, one ship, much bigger — decks glow at night. Absolute module:
// waypoints are toLocal() coordinates, the group sits at the scene origin.
import * as THREE from 'three';
import { toLocal } from '../geo.js';

const SPEED = 9; // m/s
const DWELL_DOCK = 75; // s alongside the OPT
const DWELL_SEA = 18; // s holding station outside the Heads
const LENGTH = 210;
const BEAM = 27;

// All points checked against the baked heightmap (water < 0 for the whole
// hull length at the dock).
const ROUTE = [
  [-33.8580, 151.2112], // OPT berth, Sydney Cove (bow north)
  [-33.8560, 151.2110], // pulling out of the cove
  [-33.8540, 151.2175], // rounding the Opera House
  [-33.8520, 151.2300], // mid harbour east
  [-33.8535, 151.2425], // off Bradleys Head (ferry channel)
  [-33.8390, 151.2620], // mid harbour
  [-33.8310, 151.2790], // the channel off Watsons Bay
  [-33.8230, 151.2960], // between the Heads
  [-33.8150, 151.3100], // open ocean
];

const COLORS = {
  hull: 0x1b2d40, // navy topsides
  upper: 0xf6f4ec, // white superstructure
  window: 0x232a30,
  windowLit: 0xffd9a0,
  funnel: 0xd8452a,
  lifeboat: 0xd97b2e,
};

function buildHullShape() {
  // Pointed bow (+z), near-square stern, drawn in the shape's XY plane.
  const hl = LENGTH / 2;
  const hb = BEAM / 2;
  const s = new THREE.Shape();
  s.moveTo(-hb, -hl * 0.96);
  s.quadraticCurveTo(-hb, -hl, -hb * 0.6, -hl); // stern corner
  s.lineTo(hb * 0.6, -hl);
  s.quadraticCurveTo(hb, -hl, hb, -hl * 0.96);
  s.lineTo(hb, hl * 0.35);
  s.quadraticCurveTo(hb, hl * 0.75, 0, hl); // bow point
  s.quadraticCurveTo(-hb, hl * 0.75, -hb, hl * 0.35);
  s.closePath();
  return s;
}

function buildShip() {
  const ship = new THREE.Group();
  const windowMeshes = [];

  // Hull: one extrusion from below the waterline up to the main deck.
  const hullGeo = new THREE.ExtrudeGeometry(buildHullShape(), {
    depth: 11.5, bevelEnabled: false, steps: 1,
  });
  hullGeo.rotateX(-Math.PI / 2); // shape XY -> world XZ, extrude up +y
  const hull = new THREE.Mesh(
    hullGeo,
    new THREE.MeshStandardMaterial({ color: COLORS.hull, roughness: 0.6, metalness: 0.1 })
  );
  hull.position.y = -2.5; // draught
  hull.castShadow = true;
  ship.add(hull);

  // Tiered white superstructure.
  const upperMat = new THREE.MeshStandardMaterial({ color: COLORS.upper, roughness: 0.6 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: COLORS.window, roughness: 0.35,
    emissive: 0x000000, emissiveIntensity: 0,
  });
  const tiers = [
    // [width, height, length, y-centre]
    [BEAM * 0.9, 7.5, LENGTH * 0.74, 12.75],
    [BEAM * 0.8, 7.0, LENGTH * 0.62, 20.0],
    [BEAM * 0.68, 6.0, LENGTH * 0.46, 26.5],
  ];
  for (const [w, h, l, y] of tiers) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), upperMat);
    deck.position.set(0, y, -LENGTH * 0.06); // stack sits slightly aft
    deck.castShadow = true;
    ship.add(deck);
    // Window band per tier, both sides.
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.2, h * 0.42, l * 0.92), windowMat);
      strip.position.set(side * (w / 2 + 0.05), y, -LENGTH * 0.06);
      ship.add(strip);
      windowMeshes.push(strip);
    }
  }
  // Hull porthole band.
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.6, LENGTH * 0.7), windowMat);
    strip.position.set(side * (BEAM / 2 + 0.02), 6.5, -LENGTH * 0.03);
    ship.add(strip);
    windowMeshes.push(strip);
  }

  // Bridge across the forward end of the middle tier.
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(BEAM * 0.98, 3.6, 10), upperMat);
  bridge.position.set(0, 18.3, LENGTH * 0.27);
  bridge.castShadow = true;
  ship.add(bridge);
  const bridgeWin = new THREE.Mesh(new THREE.BoxGeometry(BEAM * 0.98 + 0.1, 1.4, 10.1), windowMat);
  bridgeWin.position.set(0, 18.8, LENGTH * 0.27);
  ship.add(bridgeWin);
  windowMeshes.push(bridgeWin);

  // Raked funnel aft.
  const funnel = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 11, 9),
    new THREE.MeshStandardMaterial({ color: COLORS.funnel, roughness: 0.55 })
  );
  funnel.position.set(0, 33, -LENGTH * 0.22);
  funnel.rotation.x = 0.22;
  funnel.castShadow = true;
  ship.add(funnel);

  // Lifeboat rows along the lowest tier.
  const boatGeo = new THREE.BoxGeometry(1.8, 1.4, 7);
  const boatMat = new THREE.MeshStandardMaterial({ color: COLORS.lifeboat, roughness: 0.7 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(boatGeo, boatMat);
      b.position.set(side * (BEAM * 0.45 + 1.1), 16.8, LENGTH * 0.24 - i * 15);
      ship.add(b);
    }
  }

  // Foremast.
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.25, 9, 6),
    new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.8 })
  );
  mast.position.set(0, 24, LENGTH * 0.34);
  ship.add(mast);

  // Wake (fades with speed like the ferries').
  const wake = new THREE.Mesh(
    new THREE.PlaneGeometry(BEAM * 1.8, LENGTH * 1.5),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
    })
  );
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(0, 0.02, -LENGTH * 0.75);
  ship.add(wake);

  ship.userData.windowMeshes = windowMeshes;
  ship.userData.wake = wake;
  return ship;
}

export function createCruiseShip() {
  const group = new THREE.Group();
  group.name = 'cruiseShip';

  const points = ROUTE.map(([lat, lon]) => {
    const { x, z } = toLocal(lat, lon);
    return new THREE.Vector3(x, 0, z);
  });
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.2);
  const length = curve.getLength();
  const duration = length / SPEED;
  const cycle = 2 * duration + DWELL_DOCK + DWELL_SEA;

  const ship = buildShip();
  group.add(ship);

  let t = duration * 0.4; // start mid-harbour, outbound
  const pos = new THREE.Vector3();
  const ahead = new THREE.Vector3();

  const ease = (p) => p * p * (3 - 2 * p);
  const dEase = (p) => 6 * p * (1 - p); // speed fraction (peak 1.5x avg)

  group.userData.update = (dt) => {
    t = (t + dt) % cycle;
    let frac; // 0..1 along the curve
    let fwd = true;
    let speedFrac = 0;
    if (t < duration) {
      const p = t / duration;
      frac = ease(p);
      speedFrac = dEase(p);
    } else if (t < duration + DWELL_SEA) {
      frac = 1;
    } else if (t < 2 * duration + DWELL_SEA) {
      const p = (t - duration - DWELL_SEA) / duration;
      frac = 1 - ease(p);
      speedFrac = dEase(p);
      fwd = false;
    } else {
      frac = 0;
      fwd = false;
    }

    curve.getPointAt(THREE.MathUtils.clamp(frac, 0, 1), pos);
    curve.getPointAt(THREE.MathUtils.clamp(frac + (fwd ? 0.001 : -0.001), 0, 1), ahead);
    const bob = Math.sin(performance.now() * 0.0004) * 0.25;
    ship.position.set(pos.x, bob, pos.z);
    if (ahead.distanceToSquared(pos) > 1e-6) {
      ship.rotation.y = Math.atan2(ahead.x - pos.x, ahead.z - pos.z);
    }
    ship.userData.wake.material.opacity = 0.14 * speedFrac;
  };

  group.userData.setNight = (f) => {
    for (const w of ship.userData.windowMeshes) {
      w.material.emissive.setHex(f > 0.02 ? COLORS.windowLit : 0x000000);
      w.material.emissiveIntensity = f * 1.3;
    }
  };

  return group;
}
