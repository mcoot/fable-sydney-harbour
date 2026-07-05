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
  ['./bridge.js', 'createHarbourBridge', -33.85175, 151.21085, 0, 5],
  ['./operahouse.js', 'createOperaHouse', -33.85680, 151.21530, 1, 0],
  ['./sydneytower.js', 'createSydneyTower', -33.87045, 151.20885, 22, 0],
  ['./lunapark.js', 'createLunaPark', -33.84755, 151.20990, 1.5, 245],
  ['./bluespoint.js', 'createBluesPointTower', -33.84605, 151.20355, 12, 0],
  ['./barangaroo.js', 'createBarangaroo', -33.86230, 151.20130, 2, 0],
  ['./ferries.js', 'createFerries', -33.8523, 151.2108, 0, 0],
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

  group.userData.update = (dt, dayCycle) => {
    for (const a of animated) a.userData.update(dt);
    for (const l of lit) l.userData.setNight(dayCycle.nightFactor);
  };
  return group;
}
