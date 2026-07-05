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
