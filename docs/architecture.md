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
- `arterials.json` — motorway/trunk/primary ways for the whole extent.
- `detail_<area>.json` — one combined extract (streets + walking paths +
  building footprints + green space) per detail area in `js/geo.js`
  `DETAIL_AREAS` (CBD, lower north shore, Mosman, Manly, Watsons Bay,
  inner suburbs). Areas overlap; the bake dedupes by way id. Footprints
  near custom landmark models are excluded (see `EXCLUDE`).
- `parks.json` — parks/green space for the inner focus box (merged with
  the detail areas' green space at bake time). Multipolygon relations are
  assembled too — the Royal Botanic Garden, the Domain and Centennial
  Park are relations, not ways.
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

- `rail.json` (cache) — `railway=rail|light_rail` ways over the detail-area
  union, tunnels included.

Outputs: `coastline.json` (land/water/island polygons), `heightmap.bin`
(+ `.json` meta), `roads_detail.json` (classes 0-4 streets, 5 pedestrian
malls, 6 walking paths), `arterials.json`, `buildings.json`,
`parks.json`, `rail.json` (visible track ways — class 0 heavy / 1 light
rail — plus train routes: bake-time Dijkstra over the heavy-rail node
graph between hand-picked station via-points in `RAIL_ROUTES`, with
penalised transfer edges joining parallel tracks and a per-point tunnel
flag; route geometry follows the real tracks).

## Runtime modules (`js/`)

`main.js` sets up renderer/camera/MapControls/HUD and dynamically
imports world modules. The camera near plane scales with the view
distance each frame (0.015×, clamped 2–400 m): a fixed near=2 against
far=120000 starves the depth buffer at city-wide zooms (seabed banding
through the water plane, road shimmer) — a broken module logs a warning instead of
taking the scene down. Each module exports `build(ctx)` and may attach
`userData.update(dt, dayCycle, scene)` for per-frame work.

- `heightfield.js` — singleton fetch of the heightmap; `heightAt(x,z)`
  shared by terrain/roads/buildings interpolates over the same
  two-triangle quad split terrain.js renders (`heightsample.js`, also
  used by the validator) — bilinear sampling drifts metres from the
  rendered triangles on curved 48 m cells, which read as ribbons/props
  clipping into the ground. On load it applies
  `terrainedits.js`: hand-authored flatten pads (rotated rects + smooth
  blend aprons) fixing DEM artefacts at landmark sites — Bennelong Point
  (the Opera House was baked in as a 23 m hill), the St Patrick's terrace,
  the Corso, Shelly Beach (whose sand is water cells in the bake;
  `fill: true` edits may raise water to land inside their core), and level
  pond beds under the nature.js park water features.
  `scripts/validate-terrain.mjs` applies the same edits and cross-checks
  every placed landmark's ground-y against the (edited) grid — run it after
  touching anchors or edits; slope-hugging models are allow-listed there.
- `terrain.js` — 60 chunked meshes (frustum culling), vertex-coloured:
  bush on high/steep ground, warm suburb tones on the flats, sand at
  the waterline, parks painted green via point-in-polygon. On top of the
  per-vertex colours an `onBeforeCompile` patch layers world-space value
  noise in the fragment shader (four octaves, 220 m down to a 2.3 m
  grain, plus an olive/deep-green hue drift on vegetation) so the ground
  has tonal texture at every zoom despite the 48 m grid.
- `water.js` — one large plane at y=0 with a cheap ripple/specular
  shader; the coastline is wherever terrain dips below it. Ripples and
  sun glitter fade out past ~2.5 km so the ~140 m wave field doesn't
  alias into moiré stripes at map zooms.
- `roads.js` — per-class merged ribbon geometry draped on the terrain
  (subdivided finer than the 48 m heightmap cells; per-class
  polygonOffset stagger so junctions/crossings between classes don't
  z-fight; the detail extracts' class-0/1 ways are *not* drawn — they
  duplicate `arterials.json` exactly);
  water crossings interpolate between shore heights (bridges); long
  crossings (≥150 m, classes 0-2) get a gentle navigation arch, and
  crossings ≥80 m grow instanced piers every ~64 m (middle third left
  open as a shipping channel on spans over 220 m) so Gladesville, Iron
  Cove and the Spit read as bridges rather than causeways. The Harbour
  Bridge, Anzac Bridge and Pyrmont Bridge corridors are excluded (the
  landmark models supply those decks).
- `rail.js` — ballast ribbons for the baked tracks (heavy rail brown,
  light rail paler) and Waratah A-set trains (8 cars, silver double-deck,
  yellow cab faces, lit window bands at night) patrolling the baked routes
  end-to-end with terminus dwells. Route/track elevation drapes the
  terrain, but inside the Harbour Bridge corridor the line is shifted
  ~16 m east onto the model's deck (the model is anchored on the Bradfield
  Hwy midline, so the OSM rail alignment falls just off its western edge)
  and pinned to the deck profile; south of the span it descends at ~4%
  toward Wynyard and is swallowed by the Observatory Hill terrain right
  before the mapped tunnel — cars hide on tunnel-flagged segments.
  Dev hooks: x-debug `trains` (positions) and `train-set` (jump a train
  to a cycle fraction).
- `buildings.js` — one merged extrusion mesh for OSM footprints
  (terrain probed along the whole outline: roof relative to the highest
  sample, walls extended below the lowest) + 60k-instance box mesh for
  procedural suburbs (density falls off with distance from the CBD;
  slope/water/bushland excluded; each box grounded on its four rotated
  corners); towers over 55 m
  get instanced rooftop plant rooms. Facade windows via an
  `onBeforeCompile` shader patch (`addWindowEmissive`): a world-space
  4 m-bay/3.5 m-storey pane grid on wall-ish faces darkens facades toward
  glass by day and carries the hashed ~40% emissive window mix at night.
- `nature.js` — instanced trees (one trunk + one canopy InstancedMesh,
  ~25k instances) scattered deterministically over the park polygons:
  per-polygon hashed PRNG, rejection sampling, one tree per ~650 m²,
  skipping water and the landmark clearances. Plus hand-placed water
  features: the Archibald Fountain and the Botanic Gardens / Lake
  Northam / Busbys Pond discs (irregular n-gons over terrainedits.js
  pond pads).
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
  heightfield for the Corso paving, the two surf clubs (with
  patrol flags), the Norfolk pine rows, Fairy Bower (walkway + rock
  pool probed to the model's waterline), Shelly Beach (kiosk, palms,
  kayaks on its terrain-edit sand pad), the Quarantine Station, the
  North Head lookout — and two animated easter eggs: `shellyShark`,
  doing laps of the Fairy Bower cove with a breach every ~26 s (its lap
  radius self-shrinks until the loop is fully in water), and
  `northHeadWhale`, a humpback cruising a wide loop off the Heads with
  a spout every ~13 s and a full breach every ~61 s (it picks the first
  of three candidate loop centres whose circle is all ocean in the
  model). Anchors are matched to
  the baked heightmap's coastline, which is coarser than reality (e.g.
  South Head's tip). The Opera House shells are gothic-arch (two-arc,
  creased-ridge) vaults swept along a ridge that peaks at the mouth and
  leans forward over near-rim bronze glass; each hall is 3 nested
  north-facing sails + a small south-facing foyer shell.
  `landmarks/northshore.js` is an absolute module for the lower north
  shore pieces OSM footprints can't supply: The Concourse's curved
  shell, the two TV masts (blinking beacons), the little North Shore
  line stations, and the Waverton foreshore (Coal Loader, HMAS
  Waterhen, gum-planted Balls Head/Berry Island); the building stock
  itself (Chatswood/St Leonards towers, Crows Nest strip, Artarmon
  sheds, RNSH) comes from the detail extracts. Waterfront
  pieces probe the heightfield for the model's shoreline (Berrys Bay is
  over-carved at 48 m cells, so real-world anchors can start in water).
  `landmarks/innersuburbs.js` similarly keeps only the curated inner-city
  pieces: the Anzac Bridge (pylons + cable fans; roads.js cuts major
  roads in its corridor like the Harbour Bridge's), Glebe Island silos,
  the Fish Market (shore-probed), the Sydney Uni quadrangle, Redfern and
  Newtown stations and St Stephen's — the terrace rows and high-street
  strips are real OSM footprints now. The Woolloomooloo Finger Wharf
  survives the bake as an OSM extrusion, so the module only moors yachts
  along it.
  The Anzac Bridge abutments are the midline of the two OSM carriageway
  water-crossing segments in `arterials.json` (heading WNW — Glebe Island
  is north of the Pyrmont end); keep them and the roads.js corridor in
  sync with that data, not with eyeballed lat/lons.
  `landmarks/city.js` is an absolute module for the remaining city
  icons: the five Circular Quay ferry wharves (jetty + gabled green
  canopy + pontoon, roots probed to the model's shoreline, lined up with
  the ferries.js dock points) and their promenade apron, the Central
  Station clock tower (clock faces glow via setNight), St Mary's
  Cathedral (nave/transepts/twin south spires; the bake drops its OSM
  footprint via LANDMARK_CLEARANCES), the Pyrmont Bridge swing span
  (roads.js cuts the mapped footbridge in its corridor), the SCG (oval,
  stand ring and six light towers, lit at night; its clearance also
  drops the OSM stand ring and keeps nature.js trees off the field),
  the White Bay Power Station chimneys and the Cockatoo Island cranes
  + slipway.
  `landmarks/cruiseship.js` — a 210 m liner on a ferry-style patrol: long
  dwell at the Overseas Passenger Terminal, out past the Opera House and
  through the Heads, a hold at sea, and back (waypoints water-checked
  against the baked grid; window bands glow at night).
  `landmarks/airport.js` — Sydney Airport: the 16R/34L runway on its real
  reclaimed alignment into Botany Bay (ground from the terrainedits.js
  `airportRunway` fill pad; the blind house scatter now respects
  LANDMARK_CLEARANCES, which gained two airport circles), terminal,
  tower, night edge lights, and three red-tailed jets on a staggered
  landing loop over the bay.
  `landmarks/bats.js` — dusk easter egg: ~750 flying foxes (one Points
  cloud, stylised size like the trains/whale) stream west from the
  Botanic Gardens colony between ~18:15 and ~20:45.
  The Opera House hides a second show: between 21:00 and 23:00 the sails
  run a Vivid-style colour wash (update() records the clock, setNight()
  paints — index.js calls them in that order each frame).
  `landmarks/fireworks.js` is the midnight easter egg: drag the time
  slider into 23:50–00:15 and the Harbour Bridge runs its NYE show —
  shell bursts above the arch and the golden waterfall off the deck,
  two additive THREE.Points clouds (fade baked into vertex colours,
  black = invisible; `frustumCulled = false` since the cloud moves
  every frame). The whole-show fade is driven by `dayCycle.hour`, which
  landmarks/index.js passes to every landmark's `update(dt, dayCycle)`;
  index.js also try/catches each update so one broken landmark can't
  stall the rest.

## Debug bridge

`main.js` listens for `x-debug` CustomEvents (`landmarks`, `scene`,
`cam`, `hour`, `pick`, `fw`) and writes JSON to a hidden `#debug-out`
node — usable from isolated-world tooling (browser extensions/preview
drivers) that can't touch page globals. `fw` reports fireworks/frame
state and accepts `{pump: N}` to fast-forward the landmark animations
N×1/30 s through the real update path — preview drivers' rAF only
fires while a frame is actually painted, so time-driven animation
barely advances between tool calls and can't be verified with
wait-then-screenshot alone. The frame loop drives updates by walking
`scene.children` for `userData.update` hooks each frame (no
registration list to fall out of sync).

## Known simplifications

- Terrain cells are ~48 m — small bays/inlets are chunky close-up.
- Suburb buildings are procedural boxes outside the detail-area boxes.
- Ferry wakes/routes are stylised; routes are hand-picked waypoints.
- Parks carry instanced trees (nature.js), but broad bushland is still a
  terrain colour — no vegetation meshes outside the mapped green space.
