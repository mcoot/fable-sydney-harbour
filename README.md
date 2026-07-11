# Fable Sydney Harbour

An interactive, stylised 3D recreation of Sydney Harbour — from Parramatta
east to the Heads, Palm Beach down to Cronulla — as a fully static
HTML/JS site (Three.js, no build step).

![Sydney Harbour 3D](docs/screenshot.png)

## Running it

Any static file server works:

```sh
python3 scripts/serve.py 8873   # dev server (disables caching)
# then open http://localhost:8873
```

## What's in the scene

- **Geographically accurate coastline and terrain** — baked from
  OpenStreetMap coastline/water polygons and AWS terrarium elevation
  tiles into a 768×1280 heightmap. The harbour, Middle Harbour, Lane
  Cove and Parramatta rivers, Botany Bay, Port Hacking, Pittwater and
  the harbour islands are all real geometry.
- **Real street network** — full street grid for the CBD and lower
  north shore, arterial roads across the whole metro area (tunnels
  excluded), draped over the terrain with bridge spans interpolated.
- **Real building footprints** — ~11,600 OSM footprints with heights
  for the CBD/inner harbour, procedurally scattered suburbia elsewhere
  (never in the water).
- **Landmark models** — Harbour Bridge, Opera House, Sydney Tower,
  Luna Park (animated ferris wheel), Blues Point Tower, Crown Sydney +
  International Towers at Barangaroo, the Circular Quay ferry wharves,
  Central Station's clock tower, St Mary's Cathedral, the Pyrmont
  Bridge swing span, the SCG light towers, the White Bay Power Station
  chimneys, the Cockatoo Island cranes — and animated harbour ferries
  on the Manly and Parramatta River runs.
- **Day/night cycle** — draggable time-of-day, animated sun, gradient
  sky dome, dusk/dawn colour ramps, and per-window night lighting.
- **A few easter eggs** — keep an eye on the water near Manly, scan the
  ocean off North Head in whale season, and try dragging the clock to
  midnight over the bridge. 🎆

## Controls

| Input | Action |
|---|---|
| drag | pan |
| right-drag | rotate/tilt |
| scroll | zoom (to cursor) |
| time slider | set time of day |
| ▶ cycle | animate the day/night cycle |
| Fly to… | jump to landmarks/areas |

## Regenerating the data

`data/` ships pre-baked. To rebuild from source data:

```sh
cd scripts && npm install && cd ..
scripts/fetch-osm.sh          # raw OSM extracts → .osm-cache/ (gitignored)
node scripts/bake-data.mjs    # + elevation tiles → data/
```

Both the raw Overpass extracts and the AWS elevation tiles are cached in
`.osm-cache/` (uncommitted), so subsequent bakes don't re-download.

See [docs/architecture.md](docs/architecture.md) for the full pipeline.
