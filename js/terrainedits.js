// Hand-authored terrain corrections applied to the baked heightmap at load
// (see loadHeightfield()). The 48 m DEM cells carry SRTM building artefacts
// and smear headlands, so a few landmark sites need explicit earthworks:
// each edit flattens a rotated rectangle to a target height with a smooth
// blend apron.
//
// Semantics per edit:
//   - inside the core rect: terrain is lowered to `y` where it is higher;
//     with `fill: true` it is also raised to `y` (turns mis-baked water
//     cells into land — e.g. Bennelong Point's tip, Shelly Beach's sand).
//   - in the blend apron: terrain is only ever pulled DOWN toward `y`,
//     never raised, so coastlines around the site stay put.
//
// rot follows the landmark heading convention (degrees clockwise from
// north); hw is the half-extent along the rect's local x (east at rot 0),
// hd along local z (north-south at rot 0).
import { toLocal } from './geo.js';

export const TERRAIN_EDITS = [
  // Bennelong Point: DEM bakes the Opera House itself into a ~23 m hill and
  // drowns the tip. Flatten to quay level under the whole podium.
  { name: 'bennelongPoint', lat: -33.85680, lon: 151.21530, rot: 0, hw: 78, hd: 108, y: 1.5, blend: 80, fill: true },
  // St Patrick's Seminary terrace: the model sat on a 27-47 m hillside and
  // its uphill wings were buried. One level pad at the anchor height.
  { name: 'stPatricksPad', lat: -33.80250, lon: 151.29350, rot: 300, hw: 62, hd: 48, y: 34, blend: 60 },
  // The Corso: near-flat pedestrian spine from Manly Wharf to the beach
  // (the raw DEM humps to 13 m mid-way).
  { name: 'manlyCorso', lat: -33.79825, lon: 151.28645, rot: 42, hw: 200, hd: 32, y: 4.5, blend: 50 },
  // Shelly Beach: the cove's sand is water cells in the bake. Small filled
  // pad so the beach, kiosk and picnic lawn have ground to sit on (kept
  // tight so the Fairy Bower cove itself stays water).
  { name: 'shellyBeach', lat: -33.80040, lon: 151.29710, rot: 40, hw: 44, hd: 32, y: 1.8, blend: 32, fill: true },
  // Pond beds for the hand-placed park water features (js/nature.js): the
  // 48 m DEM slopes several metres across each pond, which would bury or
  // float the water disc. One shallow level pad per pond.
  { name: 'botanicPond', lat: -33.86420, lon: 151.21660, rot: 0, hw: 50, hd: 34, y: 11.5, blend: 40 },
  { name: 'victoriaParkLake', lat: -33.88690, lon: 151.19130, rot: 0, hw: 42, hd: 30, y: 32, blend: 35 },
  { name: 'busbysPond', lat: -33.89950, lon: 151.23200, rot: 0, hw: 36, hd: 56, y: 36.5, blend: 40 },
  // Sydney Airport main runway (landmarks/airport.js): the real 16R/34L is
  // reclaimed land jutting into Botany Bay, which the bake leaves as water.
  // Fill one level strip along the true alignment so the runway, taxiway
  // and jets have ground; the bay around it stays water (blend only lowers).
  { name: 'airportRunway', lat: -33.9518, lon: 151.1722, rot: 163, hw: 130, hd: 1980, y: 3, blend: 140, fill: true },
];

// Flatten the Int16 height grid in place. Shared by the runtime heightfield
// and scripts/validate-terrain.mjs so both see the same ground truth.
export function applyTerrainEdits(grid, { w, h, minX, minZ, dx, dz }) {
  for (const e of TERRAIN_EDITS) {
    const c = toLocal(e.lat, e.lon);
    const rot = (e.rot * Math.PI) / 180;
    // Landmark heading: the model is rotated by R_y(-rot); a world offset W
    // maps back to edit-local axes via the inverse, m = R_y(+rot)·W, i.e.
    // lx = wx·cos + wz·sin, lz = -wx·sin + wz·cos (three.js R_y convention).
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const reach = Math.hypot(e.hw, e.hd) + e.blend;
    const c0 = Math.max(0, Math.floor((c.x - reach - minX) / dx));
    const c1 = Math.min(w - 1, Math.ceil((c.x + reach - minX) / dx));
    const r0 = Math.max(0, Math.floor((c.z - reach - minZ) / dz));
    const r1 = Math.min(h - 1, Math.ceil((c.z + reach - minZ) / dz));
    for (let r = r0; r <= r1; r++) {
      for (let cc = c0; cc <= c1; cc++) {
        const wx = minX + cc * dx - c.x;
        const wz = minZ + r * dz - c.z;
        const lx = wx * cos + wz * sin;
        const lz = -wx * sin + wz * cos;
        const ox = Math.max(Math.abs(lx) - e.hw, 0);
        const oz = Math.max(Math.abs(lz) - e.hd, 0);
        const d = Math.hypot(ox, oz);
        if (d >= e.blend) continue;
        const i = r * w + cc;
        const cur = grid[i];
        if (d === 0) {
          if (cur > e.y || e.fill) grid[i] = e.y;
        } else if (cur > e.y) {
          // smoothstep falloff, lowering only
          const t = d / e.blend;
          const s = 1 - t * t * (3 - 2 * t);
          grid[i] = Math.round(cur + (e.y - cur) * s);
        }
      }
    }
  }
}
