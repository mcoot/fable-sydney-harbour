# Architecture

Static site, no build step. Three.js r166 is vendored in `vendor/` and
resolved via an import map in `index.html`.

## Coordinate system

`js/geo.js` defines a local metric frame: origin at the Harbour Bridge
(-33.8523, 151.2108), `+x` east, `+z` south, `+y` up, units metres
(equirectangular approximation — fine at city scale). The modelled
extent is lat -33.55…-34.12, lon 150.95…151.35 (≈37 × 63 km).

## Data pipeline (`scripts/bake-data.mjs`)

Dev-time only; the site consumes the baked artifacts in `data/`.

Inputs are fetched by `scripts/fetch-osm.sh` (exact Overpass queries live
there) into the gitignored `.osm-cache/` dir (override with `$OSM_CACHE`);
the terrarium tiles are cached alongside them by the bake itself:
- `coastline.json` — `natural=coastline` ways. **Note:** OSM maps Sydney
  Harbour itself as `natural=water` polygons; the coastline closes
  across the Heads.
- `water.json` — `natural=water` ways/relations (river/estuary/bay/
  harbour/lagoon/canal/lake/reservoir classes). Multipolygon outers are
  punched out of the land, inners re-added as islands.
- `islands.json` — `place=island|islet` polygons (Goat Island, Fort
  Denison etc. are mapped this way, not as coastline).
- `roads_cbd.json` / `arterials.json` — highway ways; tunnels dropped.
- `buildings.json` — footprints + height/levels tags for the CBD box;
  footprints near custom landmark models are excluded (see `EXCLUDE`).
- `parks.json` — parks/green space for the inner area.
- Terrarium elevation PNGs (AWS `elevation-tiles-prod`, z12), decoded
  with pngjs.

Processing:
1. Stitch coastline ways into chains, simplify (Douglas-Peucker, 6 m),
   clip to the extent, close land polygons along the border walking
   counter-clockwise (OSM convention: land is left of a coastline way).
2. Assemble water multipolygons (endpoint-matching with reversal,
   small gaps tolerated), clip (Sutherland-Hodgman), area-filter.
3. Rasterise a land mask (per-polygon even-odd scanline — water
   relations overlap, e.g. "Sydney Harbour" ⊃ "Port Jackson", so they
   must not cancel), then sample bilinear elevation into a 768×1280
   Int16 grid: land clamped ≥ +1.5 m, water ≤ -4 m. Sub-cell islands
   keep at least one cell. A median despike pass removes DEM glitch
   pixels (up to +370 m spikes in the source data).
4. Roads/buildings/parks → local-metre polylines/polygons, rounded to
   0.1 m.

Outputs: `coastline.json` (land/water/island polygons), `heightmap.bin`
(+ `.json` meta), `roads_cbd.json`, `arterials.json`, `buildings.json`,
`parks.json`.

## Runtime modules (`js/`)

`main.js` sets up renderer/camera/MapControls/HUD and dynamically
imports world modules — a broken module logs a warning instead of
taking the scene down. Each module exports `build(ctx)` and may attach
`userData.update(dt, dayCycle, scene)` for per-frame work.

- `heightfield.js` — singleton fetch of the heightmap; bilinear
  `heightAt(x,z)` shared by terrain/roads/buildings.
- `terrain.js` — 60 chunked meshes (frustum culling), vertex-coloured:
  bush on high/steep ground, warm suburb tones on the flats, sand at
  the waterline, parks painted green via point-in-polygon.
- `water.js` — one large plane at y=0 with a cheap ripple/specular
  shader; the coastline is wherever terrain dips below it.
- `roads.js` — per-class merged ribbon geometry draped on the terrain;
  water crossings interpolate between shore heights (bridges); the
  Harbour Bridge and Anzac Bridge corridors are excluded (the landmark
  models supply those decks).
- `buildings.js` — one merged extrusion mesh for OSM footprints +
  60k-instance box mesh for procedural suburbs (density falls off with
  distance from the CBD; slope/water/bushland excluded). Night windows
  via an `onBeforeCompile` shader patch (per-storey/bay emissive hash).
- `lighting.js` — `DayCycle`: keyframed sky/sun/ambient colour stops,
  gradient sky dome, sun/moon/hemisphere lights, fog; `nightFactor`
  drives all night lighting.
- `landmarks/index.js` — declarative placement table (module, factory,
  lat/lon, ground height, heading). Landmark contract: factory returns
  a THREE.Group in metres, y=0 at ground, built facing -z = north;
  optional `userData.setNight(f)` and `userData.update(dt)`.
  `landmarks/harbour.js` holds the small east-harbour sites (Fort
  Denison, Hornby/Macquarie lighthouses, Watsons Bay wharf, Bradleys
  Head mast, Taronga, Garden Island ships, Rose Bay seaplanes, Shark
  Island); `landmarks/manly.js` holds Manly wharf, St Patrick's, and an
  "absolute" module (like `ferries.js`) that terrain-follows via the
  heightfield for the Norfolk pine rows, the Quarantine Station and the
  North Head lookout. Anchors are matched to the baked heightmap's
  coastline, which is coarser than reality (e.g. South Head's tip).
  `landmarks/northshore.js` is an absolute module for the lower north
  shore (outside the OSM buildings box): the Chatswood tower cluster +
  The Concourse, St Leonards towers + Royal North Shore Hospital, the
  Crows Nest shopfront strip, Artarmon's industrial estate, the two TV
  masts (blinking beacons), and the Waverton foreshore (Coal Loader,
  HMAS Waterhen, gum-planted Balls Head/Berry Island). Its towers/infill
  reuse `buildings.js`'s exported window-emissive shader, and
  `buildings.js` keeps the procedural scatter out of those precincts
  (`NS_EXCLUDE`) while densifying the ring around Chatswood. Waterfront
  pieces probe the heightfield for the model's shoreline (Berrys Bay is
  over-carved at 48 m cells, so real-world anchors can start in water).
  `landmarks/innersuburbs.js` covers the inner city outside/under the OSM
  box: instanced Victorian terrace rows (per-unit terrain stepping) and
  high-street shopfront strips for Redfern, south Surry Hills, Newtown
  and Glebe, the Anzac Bridge (pylons + cable fans; roads.js cuts major
  roads in its corridor like the Harbour Bridge's), Glebe Island silos,
  the Fish Market (shore-probed), Carriageworks sheds, the Sydney Uni
  quadrangle and St Stephen's. The Woolloomooloo Finger Wharf survives
  the bake as an OSM extrusion, so the module only moors yachts along it.

## Debug bridge

`main.js` listens for `x-debug` CustomEvents (`landmarks`, `scene`,
`cam`, `hour`, `pick`) and writes JSON to a hidden `#debug-out` node —
usable from isolated-world tooling (browser extensions/preview drivers)
that can't touch page globals.

## Known simplifications

- Terrain cells are ~48 m — small bays/inlets are chunky close-up.
- Suburb buildings are procedural boxes outside the CBD data box.
- Ferry wakes/routes are stylised; routes are hand-picked waypoints.
- No broad vegetation meshes; bushland is a terrain colour (the only
  modelled trees are landmark accents, e.g. the Manly Norfolk pines).
