// Shared access to the baked heightmap grid (data/heightmap.bin).
// Singleton promise so terrain, buildings and roads all reuse one fetch.
import { applyTerrainEdits } from './terrainedits.js';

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

      function heightAt(x, z) {
        const fx = (x - minX) / dx;
        const fz = (z - minZ) / dz;
        const c = Math.max(0, Math.min(w - 2, Math.floor(fx)));
        const r = Math.max(0, Math.min(h - 2, Math.floor(fz)));
        const tx = Math.max(0, Math.min(1, fx - c));
        const tz = Math.max(0, Math.min(1, fz - r));
        const h00 = grid[r * w + c];
        const h10 = grid[r * w + c + 1];
        const h01 = grid[(r + 1) * w + c];
        const h11 = grid[(r + 1) * w + c + 1];
        return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
      }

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
