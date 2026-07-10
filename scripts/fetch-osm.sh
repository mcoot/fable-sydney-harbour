#!/usr/bin/env bash
# Download the raw OpenStreetMap extracts the data bake consumes.
#
# Writes into the persistent, gitignored cache dir ($OSM_CACHE, default
# <repo>/.osm-cache). Terrarium elevation tiles are fetched by bake-data.mjs
# itself and cached in the same dir, so once populated nothing re-downloads.
#
# Base extracts (coastline, water, islands, arterials, parks) cover the whole
# modelled extent. Detail areas (full street/path/building coverage) come
# from js/geo.js DETAIL_AREAS — one combined query per area, so adding a
# suburb there is picked up here automatically.
#
# The public Overpass servers rate-limit and get busy. Two hard-won notes:
#   - overpass-api.de returns "406 Not Acceptable" unless the request carries
#     a real User-Agent, so we always send one.
#   - mirrors go down for days at a time; we rotate through them on retry.
# Files are only (re)downloaded if missing or invalid — safe to re-run.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="${OSM_CACHE:-$REPO/.osm-cache}"
mkdir -p "$CACHE"

UA="fable-sydney-harbour-bake/1.0 (personal project; joe.spearritt+osm@live.com)"
EPS=()
[ -n "${OVERPASS_EP:-}" ] && EPS+=("$OVERPASS_EP")
EPS+=(
  https://overpass-api.de/api/interpreter
  https://overpass.kumi.systems/api/interpreter
  https://overpass.private.coffee/api/interpreter
)

# Modelled extent (S,W,N,E), the green-space focus box, and the union of the
# detail areas (for the no-build reserve overlay).
EXTENT="-34.12,150.95,-33.55,151.35"
GREEN="-33.90,151.17,-33.82,151.245"
RESERVE="-33.92,151.15,-33.78,151.31"
RAIL="-33.92,151.15,-33.78,151.31"

valid() { # file — parseable Overpass JSON with elements and no runtime error
  jq -e '(.elements | type == "array") and ((.remark // "") | test("error") | not)' \
    "$1" >/dev/null 2>&1
}

FAILED=()

fetch() { # name  query
  local name="$1" query="$2" out="$CACHE/$1" tmp="$CACHE/$1.part"
  if [ -s "$out" ] && valid "$out"; then
    echo "have $name"
    return
  fi
  echo "fetch $name ..."
  local n=${#EPS[@]}
  for attempt in $(seq 0 11); do
    # Favour the primary mirror: its failures are rate-limit cooldowns worth
    # waiting out, while a dead fallback mirror can hang for the full
    # max-time. Fallbacks get a shorter leash for the same reason.
    local ep mt
    if [ $((attempt % 3)) -ne 2 ]; then
      ep="${EPS[0]}" mt=500
    else
      ep="${EPS[$(((attempt / 3 + 1) % n))]}" mt=180
    fi
    curl -sS --max-time "$mt" -A "$UA" --data-urlencode "data=$query" "$ep" -o "$tmp" || true
    if [ -s "$tmp" ] && valid "$tmp"; then
      mv "$tmp" "$out"
      echo "  ok: $(du -h "$out" | cut -f1) from $ep"
      return
    fi
    echo "  attempt $((attempt + 1)) failed ($ep); retrying"
    sleep $((10 + attempt * 10))
  done
  rm -f "$tmp"
  echo "  FAILED to fetch $name" >&2
  FAILED+=("$name")
}

fetch coastline.json \
  "[out:json][timeout:380];way[\"natural\"=\"coastline\"]($EXTENT);(._;>;);out;"

fetch water.json \
  "[out:json][timeout:380];(way[\"natural\"=\"water\"][\"water\"~\"^(river|estuary|bay|harbour|lagoon|canal|lake|reservoir)\$\"]($EXTENT);relation[\"natural\"=\"water\"][\"water\"~\"^(river|estuary|bay|harbour|lagoon|canal|lake|reservoir)\$\"]($EXTENT););(._;>;);out;"

fetch islands.json \
  "[out:json][timeout:380];(way[\"place\"~\"^(island|islet)\$\"]($EXTENT);relation[\"place\"~\"^(island|islet)\$\"]($EXTENT););(._;>;);out;"

fetch arterials.json \
  "[out:json][timeout:380];way[\"highway\"~\"^(motorway|trunk|primary)(_link)?\$\"]($EXTENT);(._;>;);out;"

# Relations matter here: the Royal Botanic Garden, the Domain and
# Centennial Park are multipolygon relations, not plain ways.
fetch parks.json \
  "[out:json][timeout:380];(way[\"leisure\"~\"^(park|garden|pitch|golf_course)\$\"]($GREEN);relation[\"leisure\"~\"^(park|garden|pitch|golf_course)\$\"]($GREEN);way[\"landuse\"~\"^(grass|recreation_ground)\$\"]($GREEN););(._;>;);out;"

# No-build overlay for the gap-fill scatter: bush reserves/national park,
# cemeteries and rail corridors are barely mapped as buildings but must not
# sprout houses.
fetch reserves.json \
  "[out:json][timeout:380];(way[\"leisure\"=\"nature_reserve\"]($RESERVE);relation[\"leisure\"=\"nature_reserve\"]($RESERVE);way[\"boundary\"~\"^(national_park|protected_area)\$\"]($RESERVE);relation[\"boundary\"~\"^(national_park|protected_area)\$\"]($RESERVE);way[\"landuse\"~\"^(cemetery|railway)\$\"]($RESERVE);relation[\"landuse\"~\"^(cemetery|railway)\$\"]($RESERVE););(._;>;);out;"

# Railways (heavy + light rail, tunnels included — the bake needs them for
# train routing and portal detection) over the detail-area union.
fetch rail.json \
  "[out:json][timeout:380];way[\"railway\"~\"^(rail|light_rail)\$\"]($RAIL);(._;>;);out;"

# Detail areas: streets + walking paths/steps (sidewalk/crossing ways are
# noise at this scale) + building footprints + green space, one file per box.
detail_query() { # box(S,W,N,E)
  local b="$1"
  cat <<EOF
[out:json][timeout:480][maxsize:1073741824];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|pedestrian|living_street)(_link)?\$"]($b);
  way["highway"~"^(footway|path|steps|cycleway|track)\$"]["footway"!~"^(sidewalk|crossing)\$"]($b);
  way["building"]($b);
  way["leisure"~"^(park|garden|pitch|golf_course)\$"]($b);
  way["landuse"~"^(grass|recreation_ground)\$"]($b);
);
(._;>;);out;
EOF
}

while read -r name box; do
  fetch "detail_${name}.json" "$(detail_query "$box")"
done < <(node -e "
import('$REPO/js/geo.js').then(({ DETAIL_AREAS }) => {
  for (const [k, v] of Object.entries(DETAIL_AREAS))
    console.log(k, [v.minLat, v.minLon, v.maxLat, v.maxLon].join(','));
});
")

if [ ${#FAILED[@]} -gt 0 ]; then
  echo "INCOMPLETE — failed: ${FAILED[*]}" >&2
  exit 1
fi
echo "raw OSM extracts ready in $CACHE"
