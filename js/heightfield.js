// Shared access to the baked heightmap grid (data/heightmap.bin).
// Singleton promise so terrain, buildings and roads all reuse one fetch.
import { applyTerrainEdits } from './terrainedits.js';
import { makeSurfaceSampler } from './heightsample.js';

let promise = null;

export function loadHeightfield() {
  if (!promise) {
    promise = (async () => {
      const [meta, buf] = await Promise.all([
        fetch('data/heightmap.json').then((r) => r.json()),
        fetch('data/heightmap.bin').then((r) => r.arrayBuffer()),
      ]);
      const grid = new Int16Array(buf);
      const { w, h, minX, minZ, maxX, maxZ } = meta;
      const dx = (maxX - minX) / (w - 1);
      const dz = (maxZ - minZ) / (h - 1);
      applyTerrainEdits(grid, { w, h, minX, minZ, dx, dz });

      // Matches the rendered terrain triangles exactly (see heightsample.js).
      const heightAt = makeSurfaceSampler(grid, { w, h, minX, minZ, dx, dz });

      // Raw (non-interpolated) sample — exact land/water truth per cell.
      function rawAt(x, z) {
        const c = Math.max(0, Math.min(w - 1, Math.round((x - minX) / dx)));
        const r = Math.max(0, Math.min(h - 1, Math.round((z - minZ) / dz)));
        return grid[r * w + c];
      }

      return { grid, w, h, minX, minZ, maxX, maxZ, dx, dz, heightAt, rawAt };
    })();
  }
  return promise;
}
