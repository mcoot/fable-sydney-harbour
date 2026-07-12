// Terrain: chunked mesh built from the baked heightmap, vertex-coloured.
// Water cells sit below y=0 (the water plane), so the coastline is simply
// where the terrain dips under the sea.
import * as THREE from 'three';
import { loadHeightfield } from './heightfield.js';

const COL = {
  bush: new THREE.Color(0x46603a),      // eucalyptus scrub on ridges
  bushDark: new THREE.Color(0x35502e),
  suburb: new THREE.Color(0x99926f),    // built-up: warm grey-green
  suburbLight: new THREE.Color(0xb0a887),
  sand: new THREE.Color(0xd8c69a),
  seabed: new THREE.Color(0x2a4a52),
  park: new THREE.Color(0x4e7a3d),
  cliff: new THREE.Color(0x8a7f6a),
};

// Cheap deterministic value noise for colour variation.
function noise2(x, z) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export async function build(ctx) {
  const hf = await loadHeightfield();
  const parks = await fetch('data/parks.json').then((r) => r.json()).catch(() => ({ parks: [] }));

  // Park lookup: coarse grid bucket of park polygons for vertex colouring.
  const parkBuckets = new Map();
  const BUCKET = 500; // metres
  const key = (bx, bz) => bx + ':' + bz;
  parks.parks.forEach((poly, i) => {
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const [x, z] of poly) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    for (let bx = Math.floor(minX / BUCKET); bx <= Math.floor(maxX / BUCKET); bx++) {
      for (let bz = Math.floor(minZ / BUCKET); bz <= Math.floor(maxZ / BUCKET); bz++) {
        const k = key(bx, bz);
        if (!parkBuckets.has(k)) parkBuckets.set(k, []);
        parkBuckets.get(k).push(poly);
      }
    }
  });
  function inPark(x, z) {
    const polys = parkBuckets.get(key(Math.floor(x / BUCKET), Math.floor(z / BUCKET)));
    if (!polys) return false;
    for (const poly of polys) {
      let c = 0;
      for (let i = 0; i < poly.length; i++) {
        const [ax, az] = poly[i];
        const [bx, bz] = poly[(i + 1) % poly.length];
        if ((az <= z && bz > z) || (bz <= z && az > z)) {
          if (ax + ((z - az) / (bz - az)) * (bx - ax) > x) c++;
        }
      }
      if (c % 2 === 1) return true;
    }
    return false;
  }

  const { grid, w, h, minX, minZ, dx, dz } = hf;
  const group = new THREE.Group();
  group.name = 'terrain';

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    flatShading: false,
  });

  // Ground texture: the 48 m grid only carries one colour per vertex, so
  // close up the ground reads as flat plastic. Layer world-space value
  // noise in the fragment shader — broad 220 m mottling down to a 9 m
  // grain — plus a slow hue drift on vegetation (greens wander between
  // olive and deep green), so paddocks/bush/sand get tonal texture at
  // every zoom level without any extra geometry or texture fetches.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', [
        '#include <project_vertex>',
        'vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      ].join('\n'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'varying vec3 vWPos;',
        'float thash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float tnoise(vec2 p){',
        '  vec2 i = floor(p); vec2 f = fract(p);',
        '  vec2 u = f * f * (3.0 - 2.0 * f);',
        '  return mix(mix(thash(i), thash(i + vec2(1.0, 0.0)), u.x),',
        '             mix(thash(i + vec2(0.0, 1.0)), thash(i + vec2(1.0, 1.0)), u.x), u.y);',
        '}',
      ].join('\n'))
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '{',
        '  vec2 p = vWPos.xz;',
        '  float m = (tnoise(p / 220.0) - 0.5) * 0.22',
        '          + (tnoise(p / 47.0 + 13.7) - 0.5) * 0.18',
        '          + (tnoise(p / 9.0 + 41.2) - 0.5) * 0.13',
        '          + (tnoise(p / 2.3 + 87.9) - 0.5) * 0.09;',
        '  diffuseColor.rgb *= 1.0 + m;',
        '  float veg = clamp((diffuseColor.g - diffuseColor.r) * 6.0, 0.0, 1.0);',
        '  float hue = tnoise(p / 130.0 + 7.3) - 0.5;',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 1.0, 0.8), veg * hue * 0.9);',
        '}',
      ].join('\n'));
  };

  // Chunked for frustum culling: 6 x 10 chunks over the 768x1280 grid.
  const CX = 6, CZ = 10;
  const cw = Math.floor(w / CX);
  const ch = Math.floor(h / CZ);
  const tmp = new THREE.Color();

  for (let cz = 0; cz < CZ; cz++) {
    for (let cx = 0; cx < CX; cx++) {
      const c0 = cx * cw;
      const r0 = cz * ch;
      const c1 = cx === CX - 1 ? w - 1 : c0 + cw; // inclusive, overlap seam
      const r1 = cz === CZ - 1 ? h - 1 : r0 + ch;
      const nx = c1 - c0 + 1;
      const nz = r1 - r0 + 1;

      const pos = new Float32Array(nx * nz * 3);
      const col = new Float32Array(nx * nz * 3);
      let p = 0;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = minX + c * dx;
          const z = minZ + r * dz;
          const y = grid[r * w + c];
          pos[p] = x;
          // Deepen shallow seabed so it never grazes the y=0 water plane
          // (near-coplanar shallows z-fight badly at distance, especially
          // around islands). Land heights are untouched, so the coastline
          // stays put; the drop-off just gets steeper underwater.
          pos[p + 1] = y <= 0 ? y * 1.5 - 2 : y;
          pos[p + 2] = z;

          // --- colour ---
          const n = noise2(c * 0.7, r * 0.7);
          if (y <= 0) {
            tmp.copy(COL.seabed);
          } else {
            // beach: low land adjacent to water
            let nearWater = false;
            if (y < 5) {
              for (const [oc, or] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                const cc = c + oc, rr = r + or;
                if (cc >= 0 && cc < w && rr >= 0 && rr < h && grid[rr * w + cc] <= 0) {
                  nearWater = true;
                  break;
                }
              }
            }
            if (nearWater) {
              tmp.copy(COL.sand);
            } else if (inPark(x, z)) {
              tmp.copy(COL.park).lerp(COL.bush, n * 0.3);
            } else {
              // slope → cliff face colouring
              const gx = (grid[r * w + Math.min(c + 1, w - 1)] - grid[r * w + Math.max(c - 1, 0)]) / (2 * dx);
              const gz = (grid[Math.min(r + 1, h - 1) * w + c] - grid[Math.max(r - 1, 0) * w + c]) / (2 * dz);
              const slope = Math.sqrt(gx * gx + gz * gz);
              if (slope > 0.45) {
                tmp.copy(COL.cliff);
              } else if (y > 75) {
                tmp.copy(COL.bush).lerp(COL.bushDark, n);
              } else {
                // urban plains → suburb tones with noise; steeper or
                // higher ground blends toward bush (gullies, headlands)
                const t = Math.min(1, y / 95) * 0.5 + Math.min(1, slope / 0.25) * 0.5;
                tmp.copy(COL.suburb).lerp(COL.suburbLight, n * 0.7).lerp(COL.bush, t * 0.8);
              }
            }
          }
          col[p] = tmp.r;
          col[p + 1] = tmp.g;
          col[p + 2] = tmp.b;
          p += 3;
        }
      }

      // Quad split (diagonal (c+1,r)-(c,r+1)) must match heightsample.js,
      // which interpolates over these exact triangles.
      const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
      let q = 0;
      for (let r = 0; r < nz - 1; r++) {
        for (let c = 0; c < nx - 1; c++) {
          const a = r * nx + c;
          idx[q++] = a;
          idx[q++] = a + nx;
          idx[q++] = a + 1;
          idx[q++] = a + 1;
          idx[q++] = a + nx;
          idx[q++] = a + nx + 1;
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  return group;
}
