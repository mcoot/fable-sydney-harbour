// Terrain validation: cross-check every placed landmark's declared ground
// height against the baked heightmap, and probe key footprints for terrain
// intrusion (terrain rising above the declared ground inside the footprint).
//
//   node scripts/validate-terrain.mjs
//
// Reads the LANDMARKS table out of js/landmarks/index.js so the two never
// drift apart. Placed landmarks with a non-zero footprint get a disc probe;
// absolute modules (registered at the origin) are skipped — they terrain-
// follow themselves.
import { readFileSync } from 'node:fs';
import { toLocal } from '../js/geo.js';
import { applyTerrainEdits } from '../js/terrainedits.js';
import { makeSurfaceSampler } from '../js/heightsample.js';

const meta = JSON.parse(readFileSync('data/heightmap.json', 'utf8'));
const grid = new Int16Array(readFileSync('data/heightmap.bin').buffer.slice(0));
const { w, h, minX, minZ, maxX, maxZ } = meta;
const dx = (maxX - minX) / (w - 1);
const dz = (maxZ - minZ) / (h - 1);
applyTerrainEdits(grid, { w, h, minX, minZ, dx, dz });

// Same triangle-consistent sampler the runtime uses (heightfield.js).
const heightAt = makeSurfaceSampler(grid, { w, h, minX, minZ, dx, dz });

// Approximate footprint radius (m) per landmark factory, for the disc probe.
const FOOTPRINT = {
  createHarbourBridge: 0, // deck over water; pylons handled by the model
  createOperaHouse: 95,
  createSydneyTower: 30,
  createLunaPark: 60,
  createBluesPointTower: 25,
  createBarangaroo: 120,
  createFortDenison: 25,
  createHornbyLighthouse: 12,
  createMacquarieLighthouse: 20,
  createWatsonsBayWharf: 0, // wharf: over water by design
  createBradleysHead: 10,
  createTaronga: 60,
  createGardenIsland: 0,
  createRoseBay: 0,
  createSharkIsland: 30,
  createManlyWharf: 0,
  createStPatricks: 46, // main range ±43.5 x, lawn/chapel -33..+27 z
  createManlyExtras: -1, // absolute
  createNorthShore: -1,
  createInnerSuburbs: -1,
  createFerries: -1,
  createCruiseShip: -1, // water route; waypoints checked at authoring time
  createAirport: -1, // terrain-follows; runway pad via terrainedits.js
  createBats: -1, // airborne
};

// Models that deliberately hug a slope or tuck under a cliff: the disc probe
// reporting terrain above ground-y is expected, so demote it to a note.
const SLOPE_OK = new Set([
  'createLunaPark',        // sits under the Milsons Point cliff
  'createTaronga',         // zoo terraces climb the hill by design
  'createBarangaroo',      // towers step up from the shore to Observatory Hill
  'createMacquarieLighthouse', // clifftop; disc catches the cliff face
  // These two are tuned against the SRTM-inflated CBD/ridge terrain (the
  // DEM bakes building heights into the ground): their ground-y is set so
  // the visible height above the surrounding rooftops is right, which
  // buries the (unseen) base. Checked visually 2026-07.
  'createSydneyTower',
  'createBluesPointTower',
  // Headland-tip mast: the ring sits on the shore, the 48 m-cell hill rises
  // right behind it — the disc probe catches that hill. Checked visually
  // 2026-07 (triangle-consistent sampler).
  'createBradleysHead',
]);

// Parse the LANDMARKS table from index.js (rows of the form
// ['./mod.js', 'factory', lat, lon, y, heading]).
const src = readFileSync('js/landmarks/index.js', 'utf8');
const rows = [...src.matchAll(
  /\['\.\/[\w]+\.js',\s*'(\w+)',\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+)\]/g
)].map((m) => ({ factory: m[1], lat: +m[2], lon: +m[3], y: +m[4], heading: +m[5] }));

console.log(`${rows.length} landmarks\n`);
let issues = 0;
for (const lm of rows) {
  const r = FOOTPRINT[lm.factory];
  if (r === -1) continue; // absolute module
  const { x, z } = toLocal(lm.lat, lm.lon);
  const hC = heightAt(x, z);
  let hMin = hC, hMax = hC;
  if (r > 0) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      for (const rr of [r * 0.5, r]) {
        const hh = heightAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
        hMin = Math.min(hMin, hh);
        hMax = Math.max(hMax, hh);
      }
    }
  }
  const flags = [];
  if (hMax > lm.y + 3 && !SLOPE_OK.has(lm.factory)) flags.push(`terrain INTRUDES ${(hMax - lm.y).toFixed(1)}m above ground-y`);
  if (hC < -1 && lm.y >= 0 && r > 0) flags.push('anchor centre is in WATER');
  if (lm.y - hC > 6 && r >= 0) flags.push(`FLOATS ${(lm.y - hC).toFixed(1)}m above terrain at anchor`);
  const line = `${lm.factory.padEnd(26)} y=${String(lm.y).padStart(5)}  terrain c/min/max=${hC.toFixed(1)}/${hMin.toFixed(1)}/${hMax.toFixed(1)}`;
  if (flags.length) {
    issues++;
    console.log(`✗ ${line}\n   ${flags.join('; ')}`);
  } else {
    console.log(`✓ ${line}`);
  }
}
console.log(`\n${issues} issue(s)`);
