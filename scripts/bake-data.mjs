// Dev-time data bake for the Sydney Harbour scene.
//
// Reads raw OSM extracts (fetched separately via Overpass into $OSM_CACHE),
// downloads AWS terrarium elevation tiles (cached), and writes the compact
// runtime files under data/:
//   coastline.json  — closed land polygons, local metres
//   heightmap.bin/.json — Int16 height grid, land/water masked by coastline
//   roads_detail.json, arterials.json — polylines with road class
//   buildings.json  — footprint polygons + heights
//   parks.json      — green-space polygons
//
// Usage: node scripts/bake-data.mjs   (run from repo root)
//
// The raw Overpass extracts and cached terrarium elevation tiles live in a
// persistent, gitignored cache dir (default: <repo>/.osm-cache, overridable
// with OSM_CACHE). Populate it with scripts/fetch-osm.sh before baking.

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { toLocal, EXTENT, extentLocal, DETAIL_AREAS, LANDMARK_CLEARANCES } from '../js/geo.js';

const CACHE = process.env.OSM_CACHE || path.join(import.meta.dirname, '..', '.osm-cache');
fs.mkdirSync(CACHE, { recursive: true });
const OUT = path.join(import.meta.dirname, '..', 'data');
fs.mkdirSync(OUT, { recursive: true });

const ext = extentLocal();

// ---------------------------------------------------------------- helpers

function loadOsm(name) {
  const raw = JSON.parse(fs.readFileSync(path.join(CACHE, name), 'utf8'));
  const nodes = new Map();
  const ways = [];
  for (const el of raw.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') ways.push(el);
  }
  return { nodes, ways };
}

// Merge the per-area detail extracts (see DETAIL_AREAS in js/geo.js) into a
// single node map + way list. Areas overlap, so ways are deduped by id.
function loadDetails() {
  const files = Object.keys(DETAIL_AREAS).map((k) => `detail_${k}.json`);
  const missing = files.filter((f) => !fs.existsSync(path.join(CACHE, f)));
  if (missing.length) {
    throw new Error(`missing detail extracts: ${missing.join(', ')} — run scripts/fetch-osm.sh`);
  }
  const nodes = new Map();
  const ways = [];
  const seen = new Set();
  for (const f of files) {
    const part = loadOsm(f);
    for (const [id, n] of part.nodes) nodes.set(id, n);
    for (const w of part.ways) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      ways.push(w);
    }
  }
  return { nodes, ways };
}

function wayToLocal(way, nodes) {
  const pts = [];
  for (const id of way.nodes) {
    const n = nodes.get(id);
    if (!n) continue;
    const { x, z } = toLocal(n.lat, n.lon);
    pts.push([x, z]);
  }
  return pts;
}

// Douglas-Peucker in metres.
function simplify(pts, tol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0;
    let idx = -1;
    const [ax, az] = pts[a];
    const [bx, bz] = pts[b];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - az) * dz) / len2));
      const px = ax + t * dx - pts[i][0];
      const pz = az + t * dz - pts[i][1];
      const d = px * px + pz * pz;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tol * tol) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function signedArea(poly) {
  // In (x, y=-z) space: positive = CCW.
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    s += x1 * -z2 - x2 * -z1;
  }
  return s / 2;
}

// ------------------------------------------------------------- coastline

function bakeCoastline() {
  const { nodes, ways } = loadOsm('coastline.json');

  // Stitch ways into chains of node ids (coastline ways: water on the right,
  // land on the left, chained by shared endpoint node ids).
  const byFirst = new Map();
  for (const w of ways) {
    const arr = byFirst.get(w.nodes[0]) || [];
    arr.push(w);
    byFirst.set(w.nodes[0], arr);
  }
  const used = new Set();
  const chains = [];
  const lastNodeIds = new Set(ways.map((w) => w.nodes[w.nodes.length - 1]));

  const starts = ways.filter((w) => !lastNodeIds.has(w.nodes[0]));
  const seeds = [...starts, ...ways]; // starts first, then anything (rings)
  for (const seed of seeds) {
    if (used.has(seed.id)) continue;
    let ids = [...seed.nodes];
    used.add(seed.id);
    for (;;) {
      const nexts = (byFirst.get(ids[ids.length - 1]) || []).filter((w) => !used.has(w.id));
      if (!nexts.length) break;
      used.add(nexts[0].id);
      ids = ids.concat(nexts[0].nodes.slice(1));
      if (ids[0] === ids[ids.length - 1]) break; // closed ring
    }
    chains.push(ids);
  }

  // To local metres + simplify.
  const localChains = chains.map((ids) => {
    const pts = [];
    for (const id of ids) {
      const n = nodes.get(id);
      if (n) {
        const { x, z } = toLocal(n.lat, n.lon);
        pts.push([x, z]);
      }
    }
    return simplify(pts, 6);
  }).filter((c) => c.length >= 2);

  // Clip chains to the extent rectangle. Produces sub-chains fully inside,
  // with exact intersection points on the border.
  const inside = ([x, z]) => x >= ext.minX && x <= ext.maxX && z >= ext.minZ && z <= ext.maxZ;

  function borderCross(p, q) {
    // Return intersection of segment p->q with rect border, nearest to p.
    let bestT = Infinity;
    let best = null;
    const [px, pz] = p;
    const dx = q[0] - px;
    const dz = q[1] - pz;
    const edges = [
      [ext.minX, 'x'], [ext.maxX, 'x'], [ext.minZ, 'z'], [ext.maxZ, 'z'],
    ];
    for (const [v, axis] of edges) {
      const d = axis === 'x' ? dx : dz;
      if (Math.abs(d) < 1e-12) continue;
      const t = (v - (axis === 'x' ? px : pz)) / d;
      if (t <= 1e-9 || t >= 1 - 1e-9) continue;
      const ox = px + t * dx;
      const oz = pz + t * dz;
      if (ox < ext.minX - 0.01 || ox > ext.maxX + 0.01 || oz < ext.minZ - 0.01 || oz > ext.maxZ + 0.01) continue;
      if (t < bestT) {
        bestT = t;
        best = [Math.min(Math.max(ox, ext.minX), ext.maxX), Math.min(Math.max(oz, ext.minZ), ext.maxZ)];
      }
    }
    return best;
  }

  const openChains = []; // { pts, closed:false } crossing the border
  const rings = []; // fully-inside closed rings
  for (const chain of localChains) {
    const isRing = chain.length > 3 &&
      Math.hypot(chain[0][0] - chain[chain.length - 1][0], chain[0][1] - chain[chain.length - 1][1]) < 1;
    if (isRing && chain.every(inside)) {
      rings.push(chain.slice(0, -1));
      continue;
    }
    let cur = null;
    for (let i = 0; i < chain.length; i++) {
      const p = chain[i];
      const prev = chain[i - 1];
      if (inside(p)) {
        if (!cur) {
          cur = [];
          if (prev && !inside(prev)) {
            const c = borderCross(p, prev);
            if (c) cur.push(c);
          }
        }
        cur.push(p);
      } else if (cur) {
        const c = borderCross(chain[i - 1], p);
        if (c) cur.push(c);
        if (cur.length >= 2) openChains.push(cur);
        cur = null;
      } else if (prev && !inside(prev)) {
        // Segment may cross the whole box; handle rare pass-through.
        const c1 = borderCross(prev, p);
        if (c1) {
          const c2 = borderCross(p, prev);
          if (c2) openChains.push([c1, c2]);
        }
      }
    }
    if (cur && cur.length >= 2) openChains.push(cur);
  }

  // Close land polygons: walk the border CCW (in lon/lat orientation) from
  // each chain exit to the next chain entry. Perimeter coordinate uses
  // (x, y=-z) so CCW is the usual maths orientation.
  const W = ext.maxX - ext.minX;
  const H = ext.maxZ - ext.minZ;
  const per = 2 * (W + H);
  // CCW loop, y=-z up: (minX,maxZ) → (maxX,maxZ) → (maxX,minZ) → (minX,minZ)
  const corners = [
    [ext.minX, ext.maxZ], // start, p=0 (SW in geographic terms)
    [ext.maxX, ext.maxZ], // p=W  (SE)
    [ext.maxX, ext.minZ], // p=W+H (NE)
    [ext.minX, ext.minZ], // p=W+H+W (NW)
  ];
  function perimPos([x, z]) {
    const eps = 0.02;
    if (Math.abs(z - ext.maxZ) < eps) return x - ext.minX; // south edge →
    if (Math.abs(x - ext.maxX) < eps) return W + (ext.maxZ - z); // east edge ↑
    if (Math.abs(z - ext.minZ) < eps) return W + H + (ext.maxX - x); // north ←
    if (Math.abs(x - ext.minX) < eps) return W + H + W + (z - ext.minZ); // west ↓
    throw new Error(`point not on border: ${x},${z}`);
  }

  const entries = openChains.map((c, i) => ({ i, p: perimPos(c[0]) })).sort((a, b) => a.p - b.p);
  const usedChain = new Set();
  const polygons = [];

  for (const start of entries) {
    if (usedChain.has(start.i)) continue;
    const poly = [];
    let ci = start.i;
    for (let guard = 0; guard < openChains.length + 2; guard++) {
      usedChain.add(ci);
      const c = openChains[ci];
      poly.push(...c);
      const exitP = perimPos(c[c.length - 1]);
      // Next entry CCW after exitP (wrap around).
      let next = null;
      let bestDelta = Infinity;
      for (const e of entries) {
        let d = e.p - exitP;
        if (d <= 1e-6) d += per;
        if (d < bestDelta) {
          bestDelta = d;
          next = e;
        }
      }
      // Insert corners passed between exit and next entry.
      let acc = exitP;
      const target = exitP + bestDelta;
      for (let k = 1; k <= 4; k++) {
        const cornerP = Math.ceil((acc - 0) / per) * per; // not used; compute below
      }
      // corner perimeter positions: W, W+H, W+H+W, per(0)
      const cornerPs = [
        { p: W, pt: corners[1] },
        { p: W + H, pt: corners[2] },
        { p: W + H + W, pt: corners[3] },
        { p: per, pt: corners[0] },
        { p: per + W, pt: corners[1] },
        { p: per + W + H, pt: corners[2] },
        { p: per + W + H + W, pt: corners[3] },
      ];
      for (const c2 of cornerPs) {
        if (c2.p > exitP + 1e-6 && c2.p < target - 1e-6) poly.push(c2.pt);
      }
      if (next.i === start.i || usedChain.has(next.i)) break;
      ci = next.i;
    }
    if (poly.length >= 3) polygons.push(poly);
  }

  // Fully-inside rings are islands (CCW = land on left); they're kept
  // separate so they can be re-filled AFTER water polygons are punched out
  // (harbour islands like Goat Island are coastline rings sitting inside
  // the Port Jackson water polygon).
  const islandRings = [];
  for (const r of rings) {
    if (r.length < 3) continue;
    if (signedArea(r) > 0) islandRings.push(r);
    else console.log(`  skipping CW ring (${r.length} pts, water enclosure?)`);
  }

  console.log(`coastline: ${ways.length} ways → ${polygons.length} land polygons + ${islandRings.length} island rings`);
  return { mainland: polygons, coastIslands: islandRings };
}

// ----------------------------------------------------------------- water
//
// Sydney Harbour (and the other estuaries) are mapped in OSM as
// natural=water polygons/multipolygons, NOT as coastline — the coastline
// closes across the heads. So: punch water polygons out of the land mask,
// and re-add multipolygon inner rings (harbour islands).

function clipPolyToExtent(poly) {
  // Sutherland–Hodgman against the extent rectangle.
  const planes = [
    (p) => p[0] - ext.minX, (p) => ext.maxX - p[0],
    (p) => p[1] - ext.minZ, (p) => ext.maxZ - p[1],
  ];
  let pts = poly;
  for (const side of planes) {
    if (!pts.length) return [];
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const da = side(a);
      const db = side(b);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
    pts = out;
  }
  return pts;
}

function assembleRings(memberWays, nodes) {
  // Stitch unordered (possibly reversed) ways into closed rings of node ids.
  const pool = memberWays.map((w) => [...w.nodes]);
  const rings = [];
  while (pool.length) {
    let ring = pool.pop();
    let stuck = false;
    while (ring[0] !== ring[ring.length - 1] && !stuck) {
      const tail = ring[ring.length - 1];
      stuck = true;
      for (let i = 0; i < pool.length; i++) {
        if (pool[i][0] === tail) {
          ring = ring.concat(pool[i].slice(1));
        } else if (pool[i][pool[i].length - 1] === tail) {
          ring = ring.concat(pool[i].slice(0, -1).reverse());
        } else continue;
        pool.splice(i, 1);
        stuck = false;
        break;
      }
    }
    if (ring[0] !== ring[ring.length - 1]) {
      // Tolerate small data gaps by closing anyway if endpoints are near.
      const a = nodes.get(ring[0]);
      const b = nodes.get(ring[ring.length - 1]);
      if (a && b) {
        const pa = toLocal(a.lat, a.lon);
        const pb = toLocal(b.lat, b.lon);
        if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > 60) {
          console.log(`  dropping unclosed ring (${ring.length} ids)`);
          continue;
        }
      }
    }
    rings.push(ring);
  }
  return rings;
}

function bakeWater() {
  const raw = JSON.parse(fs.readFileSync(path.join(CACHE, 'water.json'), 'utf8'));
  const nodes = new Map();
  const waysById = new Map();
  const rels = [];
  for (const el of raw.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') waysById.set(el.id, el);
    else if (el.type === 'relation') rels.push(el);
  }

  const ringToLocal = (ids) => {
    const pts = [];
    for (const id of ids) {
      const n = nodes.get(id);
      if (n) {
        const { x, z } = toLocal(n.lat, n.lon);
        pts.push([x, z]);
      }
    }
    return pts;
  };

  const MIN_AREA = 15000; // m² — drops ponds/pools
  const water = [];
  const islands = [];

  function addRing(ids, bucket) {
    let pts = ringToLocal(ids);
    if (pts.length < 4) return;
    if (pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1);
    pts = clipPolyToExtent(pts);
    pts = simplify([...pts, pts[0]], 5).slice(0, -1);
    if (pts.length < 3) return;
    if (Math.abs(signedArea(pts)) < MIN_AREA) return;
    bucket.push(pts);
  }

  const inRelation = new Set();
  for (const rel of rels) {
    const outers = [];
    const inners = [];
    for (const m of rel.members || []) {
      if (m.type !== 'way') continue;
      const w = waysById.get(m.ref);
      if (!w) continue;
      inRelation.add(w.id);
      (m.role === 'inner' ? inners : outers).push(w);
    }
    for (const ring of assembleRings(outers, nodes)) addRing(ring, water);
    for (const ring of assembleRings(inners, nodes)) addRing(ring, islands);
  }
  for (const w of waysById.values()) {
    if (inRelation.has(w.id)) continue;
    if (!w.tags?.natural && !w.tags?.waterway) continue;
    addRing([...w.nodes], water);
  }

  console.log(`water: ${water.length} water polygons, ${islands.length} island rings`);
  return { water, islands };
}

// Harbour islands are mapped as place=island/islet polygons (not coastline,
// not water-relation inners) — Goat Island, Fort Denison, Shark Island etc.
function bakeIslands() {
  const raw = JSON.parse(fs.readFileSync(path.join(CACHE, 'islands.json'), 'utf8'));
  const nodes = new Map();
  const waysById = new Map();
  const rels = [];
  for (const el of raw.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') waysById.set(el.id, el);
    else if (el.type === 'relation') rels.push(el);
  }
  const out = [];
  function add(pts) {
    if (pts.length < 3) return;
    pts = clipPolyToExtent(pts);
    if (pts.length < 3) return;
    pts = simplify([...pts, pts[0]], 3).slice(0, -1);
    if (pts.length >= 3 && Math.abs(signedArea(pts)) > 500) out.push(pts);
  }
  const inRel = new Set();
  for (const rel of rels) {
    const outers = (rel.members || [])
      .filter((m) => m.type === 'way' && m.role !== 'inner')
      .map((m) => waysById.get(m.ref))
      .filter(Boolean);
    for (const w of outers) inRel.add(w.id);
    for (const ring of assembleRings(outers, nodes)) {
      const pts = ring.map((id) => nodes.get(id)).filter(Boolean).map((n) => {
        const { x, z } = toLocal(n.lat, n.lon);
        return [x, z];
      });
      add(pts);
    }
  }
  for (const w of waysById.values()) {
    if (inRel.has(w.id) || !w.tags?.place) continue;
    if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    add(wayToLocal(w, nodes).slice(0, -1));
  }
  console.log(`islands (place=island/islet): ${out.length} polygons`);
  return out;
}

// ------------------------------------------------------------- heightmap

const TILE_Z = 12;
function lon2tx(lon) { return ((lon + 180) / 360) * 2 ** TILE_Z; }
function lat2ty(lat) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** TILE_Z;
}

async function fetchTile(tx, ty) {
  const f = path.join(CACHE, `terrarium_${TILE_Z}_${tx}_${ty}.png`);
  if (!fs.existsSync(f)) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TILE_Z}/${tx}/${ty}.png`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`tile ${tx}/${ty}: ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
  return PNG.sync.read(fs.readFileSync(f));
}

function fillPolys(mask, polys, W, H, x0, z0, dx, dz, value) {
  // Even-odd per polygon (polygons may overlap — e.g. the Sydney Harbour
  // super-relation overlaps Port Jackson — so they must not cancel out).
  for (const poly of polys) {
    let zMin = Infinity;
    let zMax = -Infinity;
    for (const [, z] of poly) {
      if (z < zMin) zMin = z;
      if (z > zMax) zMax = z;
    }
    const r0 = Math.max(0, Math.ceil((zMin - z0) / dz));
    const r1 = Math.min(H - 1, Math.floor((zMax - z0) / dz));
    for (let row = r0; row <= r1; row++) {
      const z = z0 + row * dz;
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
        let c0 = Math.max(0, Math.ceil((xs[k] - x0) / dx));
        let c1 = Math.min(W - 1, Math.floor((xs[k + 1] - x0) / dx));
        if (c0 > c1) {
          // Sub-cell sliver (tiny island): keep at least one cell.
          const c = Math.round((xs[k] + xs[k + 1]) / 2 / dx - x0 / dx);
          if (c >= 0 && c < W) c0 = c1 = c;
          else continue;
        }
        for (let c = c0; c <= c1; c++) mask[row * W + c] = value;
      }
    }
  }
}

async function bakeHeightmap(landPolys, waterPolys, islandPolys) {
  const txMin = Math.floor(lon2tx(EXTENT.minLon));
  const txMax = Math.floor(lon2tx(EXTENT.maxLon));
  const tyMin = Math.floor(lat2ty(EXTENT.maxLat)); // north → smaller ty
  const tyMax = Math.floor(lat2ty(EXTENT.minLat));
  const tiles = new Map();
  for (let tx = txMin; tx <= txMax; tx++) {
    for (let ty = tyMin; ty <= tyMax; ty++) {
      tiles.set(`${tx}/${ty}`, await fetchTile(tx, ty));
    }
  }
  console.log(`heightmap: ${tiles.size} terrarium tiles`);

  function elevAt(lat, lon) {
    const fx = lon2tx(lon);
    const fy = lat2ty(lat);
    const tx = Math.floor(fx);
    const ty = Math.floor(fy);
    const png = tiles.get(`${tx}/${ty}`);
    if (!png) return 0;
    const px = Math.min(255, Math.max(0, Math.floor((fx - tx) * 256)));
    const py = Math.min(255, Math.max(0, Math.floor((fy - ty) * 256)));
    const i = (py * 256 + px) * 4;
    return png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
  }

  const W = 768;
  const H = 1280;
  const heights = new Int16Array(W * H);

  // Land mask: coastline land fill, minus water polygons, plus islands.
  const mask = new Uint8Array(W * H);
  const x0 = ext.minX;
  const z0 = ext.minZ;
  const dx = (ext.maxX - ext.minX) / (W - 1);
  const dz = (ext.maxZ - ext.minZ) / (H - 1);
  fillPolys(mask, landPolys, W, H, x0, z0, dx, dz, 1);
  fillPolys(mask, waterPolys, W, H, x0, z0, dx, dz, 0);
  fillPolys(mask, islandPolys, W, H, x0, z0, dx, dz, 1);

  for (let row = 0; row < H; row++) {
    const z = z0 + row * dz;
    for (let col = 0; col < W; col++) {
      const x = x0 + col * dx;
      const lat = EXTENT.minLat + (1 - (z - z0) / (ext.maxZ - ext.minZ)) * (EXTENT.maxLat - EXTENT.minLat);
      const lon = EXTENT.minLon + ((x - x0) / (ext.maxX - ext.minX)) * (EXTENT.maxLon - EXTENT.minLon);
      let h = elevAt(lat, lon);
      if (mask[row * W + col]) h = Math.max(h, 1.5);
      else h = Math.min(h, -4);
      heights[row * W + col] = Math.round(Math.min(32000, Math.max(-100, h)));
    }
  }

  // Despike: the source DEM has isolated glitch pixels (up to ~+370 m).
  // Replace any cell that towers over its 4-neighbour median.
  for (let pass = 0; pass < 2; pass++) {
    let fixed = 0;
    for (let r = 1; r < H - 1; r++) {
      for (let c = 1; c < W - 1; c++) {
        const i = r * W + c;
        const v = heights[i];
        const nb = [heights[i - 1], heights[i + 1], heights[i - W], heights[i + W]].sort((a, b) => a - b);
        const med = (nb[1] + nb[2]) / 2;
        if (Math.abs(v - med) > 40) {
          heights[i] = Math.round(med);
          fixed++;
        }
      }
    }
    console.log(`despike pass ${pass}: ${fixed} cells`);
  }

  fs.writeFileSync(path.join(OUT, 'heightmap.bin'), Buffer.from(heights.buffer));
  fs.writeFileSync(
    path.join(OUT, 'heightmap.json'),
    JSON.stringify({ w: W, h: H, minX: ext.minX, minZ: ext.minZ, maxX: ext.maxX, maxZ: ext.maxZ })
  );
  console.log(`heightmap: ${W}x${H} baked`);
}

// ----------------------------------------------------------------- roads

// Road classes 0-4 match roads.js WIDTH: motorway..minor street. Class 5 is
// pedestrian streets/malls (the Corso), class 6 walking paths/steps/trails.
// Explicit allowlist: building/park ways in the detail extracts can carry
// stray highway values (elevator, corridor) that must not become streets.
const ROAD_CLASS = {
  motorway: 0, motorway_link: 0, trunk: 1, trunk_link: 1,
  primary: 1, primary_link: 1, secondary: 2, secondary_link: 2,
  tertiary: 3, tertiary_link: 3,
  residential: 4, unclassified: 4, living_street: 4,
  pedestrian: 5, footway: 6, path: 6, steps: 6, cycleway: 6, track: 6,
};

function bakeWays(ways, nodes, outName, tol) {
  const out = [];
  for (const w of ways) {
    // Tunnels (Harbour Tunnel, Lane Cove Tunnel, ...) are underground —
    // rendering them as surface ribbons drapes them across the water.
    const t = w.tags?.tunnel;
    if (t && t !== 'no') continue;
    const cls = ROAD_CLASS[w.tags?.highway];
    if (cls === undefined) continue;
    let pts = wayToLocal(w, nodes);
    pts = simplify(pts, tol);
    if (pts.length < 2) continue;
    out.push({ c: cls, p: pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]) });
  }
  fs.writeFileSync(path.join(OUT, outName), JSON.stringify({ roads: out }));
  console.log(`${outName}: ${out.length} ways`);
}

function bakeArterials() {
  const { nodes, ways } = loadOsm('arterials.json');
  bakeWays(ways, nodes, 'arterials.json', 12);
}

function bakeStreets(details) {
  const ways = details.ways.filter((w) => w.tags?.highway);
  bakeWays(ways, details.nodes, 'roads_detail.json', 2.5);
}

// ------------------------------------------------------------------ rail

// Train routes as station via-points (lat, lon). The bake snaps each via to
// the nearest node of the heavy-rail graph and stitches the shortest path,
// so routes follow the real track geometry (tunnels included — each baked
// point carries a tunnel flag so the runtime can hide trains underground).
const RAIL_ROUTES = [
  {
    name: 'northshore', // T1: Chatswood -> Harbour Bridge -> Wynyard
    vias: [
      [-33.7969, 151.1803], // Chatswood
      [-33.8088, 151.1856], // Artarmon
      [-33.8224, 151.1943], // St Leonards
      [-33.8331, 151.1912], // Wollstonecraft
      [-33.8379, 151.1934], // Waverton
      [-33.8399, 151.2071], // North Sydney
      [-33.8462, 151.2117], // Milsons Point
      [-33.8659, 151.2056], // Wynyard (underground)
    ],
  },
  {
    name: 'innerwest', // T2/T3 corridor: Central -> Newtown -> Stanmore
    vias: [
      [-33.8841, 151.2065], // Central
      [-33.8917, 151.1988], // Redfern
      [-33.8970, 151.1864], // Macdonaldtown
      [-33.8965, 151.1795], // Newtown
      [-33.8938, 151.1642], // Stanmore
    ],
  },
];

function bakeRail() {
  const { nodes, ways } = loadOsm('rail.json');
  const isTunnel = (w) => w.tags?.tunnel && w.tags.tunnel !== 'no';
  // Running lines only — yards/sidings/spurs stay out of both tracks and
  // the routing graph; crossovers join the graph for connectivity but are
  // not rendered.
  const heavy = ways.filter((w) => w.tags?.railway === 'rail' &&
    (!w.tags.service || w.tags.service === 'crossover'));
  const light = ways.filter((w) => w.tags?.railway === 'light_rail' && !w.tags?.service);

  // Visible tracks (class 0 heavy, 1 light rail); tunnels don't render.
  const tracks = [];
  for (const [set, cls] of [[heavy, 0], [light, 1]]) {
    for (const w of set) {
      if (isTunnel(w) || w.tags.service === 'crossover') continue;
      let pts = wayToLocal(w, nodes);
      pts = simplify(pts, 2);
      if (pts.length < 2) continue;
      tracks.push({ c: cls, p: pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]) });
    }
  }

  // Node graph over the heavy-rail running lines (tunnels included).
  const adj = new Map(); // nodeId -> [{ to, len, tunnel }]
  function link(a, b, len, tunnel) {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, len, tunnel });
  }
  for (const w of heavy) {
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const a = nodes.get(w.nodes[i]);
      const b = nodes.get(w.nodes[i + 1]);
      if (!a || !b) continue;
      const pa = toLocal(a.lat, a.lon);
      const pb = toLocal(b.lat, b.lon);
      const len = Math.hypot(pa.x - pb.x, pa.z - pb.z);
      link(w.nodes[i], w.nodes[i + 1], len, isTunnel(w));
      link(w.nodes[i + 1], w.nodes[i], len, isTunnel(w));
    }
  }

  // Parallel running tracks are separate ways that only meet at real-world
  // crossovers (possibly kilometres away), which makes shortest paths zigzag
  // wildly to change tracks. Add penalised transfer edges between nodes of
  // different ways within ~8 m so a route can hop to the adjacent track.
  {
    const CELL = 16;
    const cells = new Map();
    const local = new Map();
    for (const id of adj.keys()) {
      const n = nodes.get(id);
      const p = toLocal(n.lat, n.lon);
      local.set(id, p);
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(id);
    }
    let transfers = 0;
    for (const [id, p] of local) {
      const cx = Math.floor(p.x / CELL);
      const cz = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          for (const other of cells.get(`${cx + ox},${cz + oz}`) || []) {
            if (other <= id) continue;
            const q = local.get(other);
            const d = Math.hypot(p.x - q.x, p.z - q.z);
            if (d > 8 || d < 0.01) continue;
            link(id, other, d * 4 + 20, false);
            link(other, id, d * 4 + 20, false);
            transfers++;
          }
        }
      }
    }
    console.log(`rail graph: ${adj.size} nodes, ${transfers} transfer links`);
  }

  function nearestNode(lat, lon) {
    const p = toLocal(lat, lon);
    let best = null;
    let bestD = Infinity;
    for (const id of adj.keys()) {
      const n = nodes.get(id);
      const q = toLocal(n.lat, n.lon);
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  function shortestPath(from, to) {
    // Plain Dijkstra (graph is a few thousand nodes; bake-time only).
    const dist = new Map([[from, 0]]);
    const prev = new Map();
    const done = new Set();
    for (;;) {
      let u = null;
      let uD = Infinity;
      for (const [id, d] of dist) {
        if (!done.has(id) && d < uD) { uD = d; u = id; }
      }
      if (u === null) return null;
      if (u === to) break;
      done.add(u);
      for (const e of adj.get(u) || []) {
        const nd = uD + e.len;
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          prev.set(e.to, { id: u, tunnel: e.tunnel });
        }
      }
    }
    const path = [];
    for (let id = to; id !== undefined;) {
      const p = prev.get(id);
      path.unshift({ id, tunnel: p ? p.tunnel : false });
      id = p?.id;
    }
    return path;
  }

  const routes = [];
  for (const route of RAIL_ROUTES) {
    const snapped = route.vias.map(([lat, lon]) => nearestNode(lat, lon));
    let chain = [];
    let ok = true;
    for (let i = 0; i + 1 < snapped.length; i++) {
      const leg = shortestPath(snapped[i], snapped[i + 1]);
      if (!leg) { ok = false; break; }
      chain = chain.length ? chain.concat(leg.slice(1)) : leg;
    }
    if (!ok) {
      console.log(`rail route ${route.name}: no path — skipped`);
      continue;
    }
    // To local points with tunnel flags; light simplification that keeps
    // tunnel-flag transitions (portal positions) exact.
    const raw = chain.map(({ id, tunnel }) => {
      const n = nodes.get(id);
      const { x, z } = toLocal(n.lat, n.lon);
      return { x, z, t: tunnel ? 1 : 0 };
    });
    const pts = [];
    for (let i = 0; i < raw.length;) {
      let j = i;
      while (j + 1 < raw.length && raw[j + 1].t === raw[i].t) j++;
      const run = simplify(raw.slice(i, j + 1).map((p) => [p.x, p.z]), 1.5);
      for (const [x, z] of run) {
        pts.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, raw[i].t]);
      }
      i = j + 1;
    }
    routes.push({ name: route.name, p: pts });
    const km = chain.length ? (pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0) / 1000).toFixed(1) : 0;
    console.log(`rail route ${route.name}: ${pts.length} pts, ${km} km`);
  }

  fs.writeFileSync(path.join(OUT, 'rail.json'), JSON.stringify({ tracks, routes }));
  console.log(`rail.json: ${tracks.length} track ways, ${routes.length} routes`);
}

// ------------------------------------------------------------- buildings

// Landmarks get hand-built models; drop OSM footprints near their anchors
// (list shared with the runtime gap-fill scatter via geo.js).
const EXCLUDE = LANDMARK_CLEARANCES.map(({ lat, lon, r }) => ({ ...toLocal(lat, lon), r }));

function bakeBuildings(details) {
  const { nodes } = details;
  const ways = details.ways.filter((w) => w.tags?.building);
  const out = [];
  for (const w of ways) {
    let pts = wayToLocal(w, nodes);
    if (pts.length < 4) continue;
    pts = pts.slice(0, -1); // drop closing dup
    pts = simplify([...pts, pts[0]], 1.2).slice(0, -1);
    if (pts.length < 3) continue;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of pts) { cx += x; cz += z; }
    cx /= pts.length;
    cz /= pts.length;
    if (EXCLUDE.some((e) => Math.hypot(cx - e.x, cz - e.z) < e.r)) continue;

    const t = w.tags;
    let h = parseFloat(t.height) || (parseFloat(t['building:levels']) || 0) * 3.3;
    if (!h) {
      const kind = t.building;
      if (kind === 'house' || kind === 'residential' || kind === 'terrace') h = 5 + (w.id % 3);
      else if (kind === 'apartments') h = 15 + (w.id % 5) * 4;
      else h = 10 + (w.id % 7) * 3;
    }
    out.push({
      h: Math.round(h * 10) / 10,
      p: pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
    });
  }
  fs.writeFileSync(path.join(OUT, 'buildings.json'), JSON.stringify({ buildings: out }));
  console.log(`buildings.json: ${out.length} footprints`);
}

// ----------------------------------------------------------------- parks

// No-build overlay: bush reserves/national park, cemeteries, rail corridors
// (reserves.json holds plain ways and multipolygon relations). The runtime
// gap-fill scatter treats these as occupied; terrain colouring ignores them.
function bakeReserves() {
  const raw = JSON.parse(fs.readFileSync(path.join(CACHE, 'reserves.json'), 'utf8'));
  const nodes = new Map();
  const waysById = new Map();
  const rels = [];
  for (const el of raw.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') waysById.set(el.id, el);
    else if (el.type === 'relation') rels.push(el);
  }
  const out = [];
  function add(ids) {
    let pts = [];
    for (const id of ids) {
      const n = nodes.get(id);
      if (n) {
        const { x, z } = toLocal(n.lat, n.lon);
        pts.push([x, z]);
      }
    }
    if (pts.length < 4) return;
    pts = clipPolyToExtent(pts.slice(0, -1));
    if (pts.length < 3) return;
    pts = simplify([...pts, pts[0]], 6).slice(0, -1);
    if (pts.length >= 3 && Math.abs(signedArea(pts)) > 3000) {
      out.push(pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]));
    }
  }
  const inRel = new Set();
  for (const rel of rels) {
    const outers = (rel.members || [])
      .filter((m) => m.type === 'way' && m.role !== 'inner')
      .map((m) => waysById.get(m.ref))
      .filter(Boolean);
    for (const w of outers) inRel.add(w.id);
    for (const ring of assembleRings(outers, nodes)) add(ring);
  }
  for (const w of waysById.values()) {
    if (inRel.has(w.id) || !w.tags) continue;
    if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
    add([...w.nodes]);
  }
  console.log(`reserves: ${out.length} no-build polygons`);
  return out;
}

function bakeParks(details) {
  const raw = JSON.parse(fs.readFileSync(path.join(CACHE, 'parks.json'), 'utf8'));
  const baseNodes = new Map();
  const baseWays = [];
  const baseWaysById = new Map();
  const rels = [];
  for (const el of raw.elements) {
    if (el.type === 'node') baseNodes.set(el.id, el);
    else if (el.type === 'way') { baseWays.push(el); baseWaysById.set(el.id, el); }
    else if (el.type === 'relation') rels.push(el);
  }

  const isPark = (w) => /^(park|garden|pitch|golf_course)$/.test(w.tags?.leisure) ||
    /^(grass|recreation_ground)$/.test(w.tags?.landuse);
  const detailParks = details.ways.filter(isPark);
  const seen = new Set(detailParks.map((w) => w.id));
  const nodes = new Map([...baseNodes, ...details.nodes]);
  const out = [];

  function add(pts) {
    if (pts.length < 4) return;
    pts = simplify(pts, 4);
    pts = pts.slice(0, -1);
    if (pts.length >= 3) out.push(pts.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]));
  }

  // Multipolygon relations (Botanic Garden, the Domain, Centennial Park...):
  // assemble outer rings; their member ways are untagged, so mark them seen.
  for (const rel of rels) {
    const outers = (rel.members || [])
      .filter((m) => m.type === 'way' && m.role !== 'inner')
      .map((m) => baseWaysById.get(m.ref))
      .filter(Boolean);
    for (const w of outers) seen.add(w.id);
    for (const ring of assembleRings(outers, nodes)) {
      const pts = ring.map((id) => nodes.get(id)).filter(Boolean).map((n) => {
        const { x, z } = toLocal(n.lat, n.lon);
        return [x, z];
      });
      add(pts);
    }
  }

  const ways = [...detailParks, ...baseWays.filter((w) => isPark(w) && !seen.has(w.id))];
  for (const w of ways) add(wayToLocal(w, nodes));

  fs.writeFileSync(
    path.join(OUT, 'parks.json'),
    JSON.stringify({ parks: out, reserves: bakeReserves() })
  );
  console.log(`parks.json: ${out.length} polygons (${rels.length} relations)`);
}

// ------------------------------------------------------------------ main

const { mainland, coastIslands } = bakeCoastline();
const { water, islands } = bakeWater();
const allIslands = [...islands, ...coastIslands, ...bakeIslands()];
const round10 = (p) => p.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
fs.writeFileSync(
  path.join(OUT, 'coastline.json'),
  JSON.stringify({
    land: mainland.map(round10),
    water: water.map(round10),
    islands: allIslands.map(round10),
  })
);
await bakeHeightmap(mainland, water, allIslands);
const details = loadDetails();
bakeArterials();
bakeStreets(details);
bakeRail();
bakeBuildings(details);
bakeParks(details);
console.log('bake complete');
