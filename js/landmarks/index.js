// Loads every landmark module and places it geographically.
//
// Landmark module contract (see docs/architecture.md):
//   export function create<Name>() -> THREE.Group
//   - units are metres; y=0 is the landmark's own ground level
//   - built with +x = east, -z = north (rotation applied here)
//   - optional: group.userData.setNight(nightFactor 0..1) for lit windows
//   - optional: group.userData.update(dt) for animation
import * as THREE from 'three';
import { toLocal } from '../geo.js';

// [module path, factory name, lat, lon, ground y (m), heading (deg clockwise
// from north; model's -z face ends up pointing that way)]
const LANDMARKS = [
  // Anchored to the OSM Bradfield Hwy water crossing: midpoint of the span,
  // bearing ~27.5 deg east of north (the bridge is NOT north-south aligned).
  ['./bridge.js', 'createHarbourBridge', -33.85234, 151.21080, 0, 27.5],
  ['./operahouse.js', 'createOperaHouse', -33.85680, 151.21530, 1, 0],
  ['./sydneytower.js', 'createSydneyTower', -33.87045, 151.20885, 22, 0],
  ['./lunapark.js', 'createLunaPark', -33.84755, 151.20990, 1.5, 245],
  ['./bluespoint.js', 'createBluesPointTower', -33.84605, 151.20355, 12, 0],
  ['./barangaroo.js', 'createBarangaroo', -33.86230, 151.20130, 2, 0],
  ['./ferries.js', 'createFerries', -33.8523, 151.2108, 0, 0],
  // Harbour details between the city and the Heads. Positions/grounds are
  // matched to the baked heightmap (its coastline is coarser than reality,
  // e.g. South Head's tip, so some anchors sit at the model's shoreline).
  ['./harbour.js', 'createFortDenison', -33.85479, 151.22592, 1, 0],
  ['./harbour.js', 'createHornbyLighthouse', -33.83286, 151.28014, 1.5, 0],
  ['./harbour.js', 'createMacquarieLighthouse', -33.85670, 151.28500, 72, 0],
  ['./harbour.js', 'createWatsonsBayWharf', -33.84504, 151.28153, 2.5, 270],
  ['./harbour.js', 'createBradleysHead', -33.85333, 151.24654, 3, 0],
  ['./harbour.js', 'createTaronga', -33.84114, 151.23754, 1.4, 307],
  ['./harbour.js', 'createGardenIsland', -33.85900, 151.22550, 0, 10],
  ['./harbour.js', 'createRoseBay', -33.87085, 151.26563, 0.5, 315],
  ['./harbour.js', 'createSharkIsland', -33.85809, 151.25774, 3.5, 0],
  // Manly & North Head.
  ['./manly.js', 'createManlyWharf', -33.79981, 151.28416, 1.7, 240],
  ['./manly.js', 'createStPatricks', -33.80250, 151.29350, 34, 300],
  ['./manly.js', 'createManlyExtras', -33.8523, 151.2108, 0, 0],
  // Lower north shore (absolute module: The Concourse, the TV masts, the
  // Waverton foreshore and the little North Shore line stations).
  ['./northshore.js', 'createNorthShore', -33.8523, 151.2108, 0, 0],
  // Inner suburbs (absolute module: Finger Wharf yachts, Anzac Bridge +
  // silos, Fish Market, Sydney Uni quadrangle, stations, St Stephen's).
  ['./innersuburbs.js', 'createInnerSuburbs', -33.8523, 151.2108, 0, 0],
  // City extras (absolute module: Circular Quay wharves, Central clock
  // tower, St Mary's, Pyrmont Bridge, SCG, White Bay, Cockatoo Island).
  ['./city.js', 'createCityExtras', -33.8523, 151.2108, 0, 0],
  // Cruise liner: dwells at the Overseas Passenger Terminal, sails out
  // through the Heads and back (absolute route module, like ferries.js).
  ['./cruiseship.js', 'createCruiseShip', -33.8523, 151.2108, 0, 0],
  // Sydney Airport: runway on the Botany Bay reclaimed strip + jets on
  // final approach (absolute; ground pad via terrainedits.js).
  ['./airport.js', 'createAirport', -33.8523, 151.2108, 0, 0],
  // Dusk easter egg: flying foxes stream west from the Botanic Gardens
  // between ~18:15 and ~20:45.
  ['./bats.js', 'createBats', -33.8523, 151.2108, 0, 0],
  // Midnight fireworks easter egg (drag the slider to 00:00).
  ['./fireworks.js', 'createFireworks', -33.8523, 151.2108, 0, 0],
];

export async function build(ctx) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const animated = [];
  const lit = [];

  await Promise.all(
    LANDMARKS.map(async ([path, factory, lat, lon, y, headingDeg]) => {
      try {
        const mod = await import(path);
        const obj = mod[factory]();
        const { x, z } = toLocal(lat, lon);
        obj.position.set(x, y, z);
        obj.rotation.y = -THREE.MathUtils.degToRad(headingDeg);
        group.add(obj);
        if (obj.userData.update) animated.push(obj);
        if (obj.userData.setNight) lit.push(obj);
      } catch (err) {
        console.warn(`[landmarks] ${path} skipped:`, err.message);
      }
    })
  );

  // One broken landmark must not stall the rest (same philosophy as module
  // loading above): warn once and drop it from the animation list.
  const dead = new Set();
  group.userData.ticks = 0;
  group.userData.update = (dt, dayCycle) => {
    group.userData.ticks++;
    for (const a of animated) {
      if (dead.has(a)) continue;
      try {
        a.userData.update(dt, dayCycle);
      } catch (err) {
        dead.add(a);
        console.warn(`[landmarks] ${a.name || '?'} update disabled:`, err.message);
      }
    }
    for (const l of lit) l.userData.setNight(dayCycle.nightFactor);
  };
  return group;
}
