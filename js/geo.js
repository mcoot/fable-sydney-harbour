// Geographic coordinate system for the whole scene.
//
// Local coordinates are metres, +x = east, +z = south, +y = up (Three.js
// right-handed, y-up). Origin is the south-east pylon of the Harbour Bridge,
// so the focus area sits near the origin for float precision.

export const ORIGIN = { lat: -33.8523, lon: 151.2108 };

// Metres per degree at the origin latitude.
const M_PER_DEG_LAT = 111132;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

export function toLocal(lat, lon) {
  return {
    x: (lon - ORIGIN.lon) * M_PER_DEG_LON,
    z: -(lat - ORIGIN.lat) * M_PER_DEG_LAT,
  };
}

export function toLatLon(x, z) {
  return {
    lat: ORIGIN.lat - z / M_PER_DEG_LAT,
    lon: ORIGIN.lon + x / M_PER_DEG_LON,
  };
}

// Overall modelled extent (roughly Parramatta to the Heads, Palm Beach in
// the north down to Port Hacking / Cronulla in the south).
export const EXTENT = {
  minLat: -34.12,
  maxLat: -33.55,
  minLon: 150.95,
  maxLon: 151.35,
};

export function extentLocal() {
  const a = toLocal(EXTENT.maxLat, EXTENT.minLon); // NW corner
  const b = toLocal(EXTENT.minLat, EXTENT.maxLon); // SE corner
  return { minX: a.x, minZ: a.z, maxX: b.x, maxZ: b.z };
}

// Detail areas: suburbs with full OSM coverage (streets, paths, building
// footprints, parks). scripts/fetch-osm.sh downloads one combined extract
// per area (detail_<name>.json), bake-data.mjs merges them into the runtime
// data files, and buildings.js swaps its blind house scatter for gap-fill
// (OSM mapping of the residential fabric is patchy — 0.3-14 houses/ha
// against a real ~15-30/ha — so unmapped blocks still get houses, placed
// only where no footprint/road/park sits). Boxes may overlap; the bake
// dedupes by OSM way id.
export const DETAIL_AREAS = {
  // CBD + inner harbour (the original modelled core)
  cbd: { minLat: -33.886, minLon: 151.19, maxLat: -33.833, maxLon: 151.23 },
  // Chatswood, Artarmon, St Leonards, Crows Nest, Willoughby, Lane Cove,
  // Waverton/Wollstonecraft
  northshore: { minLat: -33.847, minLon: 151.15, maxLat: -33.785, maxLon: 151.225 },
  // Neutral Bay east, Cremorne, Mosman, Balmoral, the Spit, Clontarf
  mosman: { minLat: -33.853, minLon: 151.225, maxLat: -33.79, maxLon: 151.272 },
  // Manly, Fairlight, North Head, Shelly Beach, Quarantine Station
  manly: { minLat: -33.832, minLon: 151.272, maxLat: -33.783, maxLon: 151.31 },
  // Rose Bay, Vaucluse, Watsons Bay, South Head
  watsons: { minLat: -33.875, minLon: 151.25, maxLat: -33.825, maxLon: 151.29 },
  // Balmain/Rozelle, Glebe, Newtown/Erskineville, Redfern, Surry Hills,
  // Paddington west
  inner: { minLat: -33.912, minLon: 151.155, maxLat: -33.848, maxLon: 151.235 },
};

// Hand-built landmark models own these circles: the bake drops OSM
// footprints inside them, and the buildings.js gap-fill scatter stays out.
export const LANDMARK_CLEARANCES = [
  { lat: -33.85680, lon: 151.21530, r: 190 }, // Opera House
  { lat: -33.87045, lon: 151.20885, r: 70 },  // Sydney Tower podium
  { lat: -33.84755, lon: 151.20990, r: 130 }, // Luna Park
  { lat: -33.84605, lon: 151.20355, r: 55 },  // Blues Point Tower
  { lat: -33.86230, lon: 151.20130, r: 90 },  // Crown Sydney
  { lat: -33.86370, lon: 151.20130, r: 80 },  // Int'l Tower 1 (approx row)
  { lat: -33.86470, lon: 151.20170, r: 80 },
  { lat: -33.86570, lon: 151.20210, r: 80 },
  // lower north shore (landmarks/northshore.js)
  { lat: -33.79600, lon: 151.18370, r: 45 },  // The Concourse
  { lat: -33.84480, lon: 151.19500, r: 70 },  // Coal Loader
  { lat: -33.84120, lon: 151.19500, r: 50 },  // HMAS Waterhen
  { lat: -33.83800, lon: 151.19360, r: 25 },  // Waverton station
  { lat: -33.83300, lon: 151.19120, r: 25 },  // Wollstonecraft station
  { lat: -33.80880, lon: 151.18560, r: 25 },  // Artarmon station
  // city extras (landmarks/city.js)
  { lat: -33.87120, lon: 151.21330, r: 70 },  // St Mary's Cathedral
  { lat: -33.89165, lon: 151.22465, r: 130 }, // SCG (oval + stand ring)
  // inner suburbs (landmarks/innersuburbs.js)
  { lat: -33.88750, lon: 151.18730, r: 95 },  // Sydney Uni quadrangle
  { lat: -33.89670, lon: 151.17470, r: 35 },  // St Stephen's Newtown
  { lat: -33.89170, lon: 151.19830, r: 30 },  // Redfern station
  { lat: -33.89660, lon: 151.17970, r: 30 },  // Newtown station
  { lat: -33.87310, lon: 151.18960, r: 120 }, // Sydney Fish Market
  { lat: -33.87000, lon: 151.18060, r: 55 },  // Glebe Island silos
  // Manly & harbour (landmarks/manly.js + harbour.js)
  { lat: -33.79950, lon: 151.28370, r: 90 },  // Manly Wharf (mid-jetty; the
  // footprint touches the shore so the water check alone won't drop it)
  { lat: -33.80250, lon: 151.29350, r: 85 },  // St Patrick's Seminary
  { lat: -33.80070, lon: 151.28720, r: 28 },  // South Steyne surf club
  { lat: -33.79460, lon: 151.28980, r: 28 },  // North Steyne surf club
  { lat: -33.80065, lon: 151.29655, r: 30 },  // Shelly Beach kiosk
  { lat: -33.82000, lon: 151.28620, r: 240 }, // Quarantine Station
  { lat: -33.85670, lon: 151.28500, r: 40 },  // Macquarie Lighthouse
  { lat: -33.84114, lon: 151.23754, r: 100 }, // Taronga wharf precinct
  // Sydney Airport (landmarks/airport.js): keeps the blind house scatter off
  // the runway/terminal precinct (it sits outside every detail box).
  { lat: -33.94000, lon: 151.17000, r: 1250 },
  { lat: -33.96200, lon: 151.17900, r: 1100 },
];
