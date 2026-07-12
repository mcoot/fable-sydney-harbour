// Terrain-surface sampler shared by the runtime heightfield and
// scripts/validate-terrain.mjs. Interpolates over the same two-triangle
// quad split terrain.js renders (diagonal from (c+1,r) to (c,r+1)), so
// draped ribbons and anchored objects sit exactly on the visible surface.
// Plain bilinear sampling drifts up to several metres from the rendered
// triangles on curved 48 m cells, which read as roads/paths clipping into
// the ground.
export function makeSurfaceSampler(grid, { w, h, minX, minZ, dx, dz }) {
  return function heightAt(x, z) {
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
    return tx + tz <= 1
      ? h00 + (h10 - h00) * tx + (h01 - h00) * tz
      : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  };
}
