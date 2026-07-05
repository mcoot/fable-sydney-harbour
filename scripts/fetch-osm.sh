#!/usr/bin/env bash
# Download the raw OpenStreetMap extracts the data bake consumes.
#
# Writes into the persistent, gitignored cache dir ($OSM_CACHE, default
# <repo>/.osm-cache). Terrarium elevation tiles are fetched by bake-data.mjs
# itself and cached in the same dir, so once populated nothing re-downloads.
#
# The public Overpass servers rate-limit and get busy; the kumi mirror was
# the most reliable during development. Files are only (re)downloaded if
# missing or empty — safe to re-run.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="${OSM_CACHE:-$REPO/.osm-cache}"
EP="${OVERPASS_EP:-https://overpass.kumi.systems/api/interpreter}"
mkdir -p "$CACHE"

# Modelled extent (S,W,N,E) and the CBD / inner-harbour focus box.
EXTENT="-34.12,150.95,-33.55,151.35"
CBD="-33.886,151.190,-33.833,151.230"
GREEN="-33.90,151.17,-33.82,151.245"

fetch() { # name  query
  local name="$1" query="$2" out="$CACHE/$1"
  if [ -s "$out" ] && head -c1 "$out" | grep -q '{'; then
    echo "have $name"; return
  fi
  echo "fetch $name ..."
  for attempt in 1 2 3 4; do
    curl -sS --max-time 400 --data-urlencode "data=$query" "$EP" -o "$out" || true
    if head -c1 "$out" | grep -q '{'; then echo "  ok"; return; fi
    echo "  attempt $attempt failed, retrying"; sleep 15
  done
  echo "  FAILED to fetch $name" >&2; return 1
}

fetch coastline.json \
  "[out:json][timeout:280];way[\"natural\"=\"coastline\"]($EXTENT);(._;>;);out;"

fetch water.json \
  "[out:json][timeout:380];(way[\"natural\"=\"water\"][\"water\"~\"^(river|estuary|bay|harbour|lagoon|canal|lake|reservoir)\$\"]($EXTENT);relation[\"natural\"=\"water\"][\"water\"~\"^(river|estuary|bay|harbour|lagoon|canal|lake|reservoir)\$\"]($EXTENT););(._;>;);out;"

fetch islands.json \
  "[out:json][timeout:280];(way[\"place\"~\"^(island|islet)\$\"]($EXTENT);relation[\"place\"~\"^(island|islet)\$\"]($EXTENT););(._;>;);out;"

fetch roads_cbd.json \
  "[out:json][timeout:280];way[\"highway\"~\"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|pedestrian|living_street)(_link)?\$\"]($CBD);(._;>;);out;"

fetch arterials.json \
  "[out:json][timeout:280];way[\"highway\"~\"^(motorway|trunk|primary)(_link)?\$\"]($EXTENT);(._;>;);out;"

fetch buildings.json \
  "[out:json][timeout:280];way[\"building\"]($CBD);(._;>;);out;"

fetch parks.json \
  "[out:json][timeout:280];(way[\"leisure\"~\"^(park|garden|pitch|golf_course)\$\"]($GREEN);way[\"landuse\"~\"^(grass|recreation_ground)\$\"]($GREEN););(._;>;);out;"

echo "raw OSM extracts ready in $CACHE"
