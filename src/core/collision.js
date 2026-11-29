// Gameplay collision: a 2D world on the XZ plane. Static geometry = solid grid cells + optional
// extra AABB / circle obstacles. Characters are circles that slide along walls.
// This is deliberately deterministic and independent of rendering.
export class CollisionWorld {
  /** @param {{cellSize:number, width:number, height:number, originX?:number, originZ?:number}} o */
  constructor({ cellSize = 2, width = 64, height = 64, originX = 0, originZ = 0 } = {}) {
    this.cellSize = cellSize; this.width = width; this.height = height; this.originX = originX; this.originZ = originZ;
    this.solid = new Uint8Array(width * height).fill(1); // 1 = blocked, 0 = walkable
    this.hazard = new Uint8Array(width * height); // 0 none, >0 hazard id (pits etc.)
    this.boxes = []; // {minX,minZ,maxX,maxZ}
    this.circles = []; // {x,z,r}
  }
  cellOf(x, z) { return [Math.floor((x - this.originX) / this.cellSize), Math.floor((z - this.originZ) / this.cellSize)]; }
  inBounds(cx, cz) { return cx >= 0 && cz >= 0 && cx < this.width && cz < this.height; }
  isSolidCell(cx, cz) { return !this.inBounds(cx, cz) || this.solid[cz * this.width + cx] === 1; }
  setCell(cx, cz, solid) { if (this.inBounds(cx, cz)) this.solid[cz * this.width + cx] = solid ? 1 : 0; }
  cellCenter(cx, cz) { return [this.originX + (cx + 0.5) * this.cellSize, this.originZ + (cz + 0.5) * this.cellSize]; }
  isWalkable(x, z, r = 0) { return !this.overlaps(x, z, r); }
  /** true if circle (x,z,r) intersects any static solid */
  overlaps(x, z, r) {
    const cs = this.cellSize; const [c0, r0] = this.cellOf(x - r, z - r); const [c1, r1] = this.cellOf(x + r, z + r);
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
      if (!this.isSolidCell(cx, cz)) continue;
      const minX = this.originX + cx * cs, minZ = this.originZ + cz * cs;
      if (circleAabb(x, z, r, minX, minZ, minX + cs, minZ + cs)) return true;
    }
    for (const b of this.boxes) if (circleAabb(x, z, r, b.minX, b.minZ, b.maxX, b.maxZ)) return true;
    for (const c of this.circles) { const dx = x - c.x, dz = z - c.z, rr = r + c.r; if (dx * dx + dz * dz < rr * rr) return true; }
    return false;
  }
  /** Push circle out of static geometry. Returns corrected {x,z}. */
  resolve(x, z, r, iterations = 4) {
    const cs = this.cellSize;
    for (let it = 0; it < iterations; it++) {
      let moved = false;
      const [c0, r0] = this.cellOf(x - r, z - r); const [c1, r1] = this.cellOf(x + r, z + r);
      const push = (minX, minZ, maxX, maxZ) => {
        const px = Math.max(minX, Math.min(x, maxX)), pz = Math.max(minZ, Math.min(z, maxZ));
        let dx = x - px, dz = z - pz; const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) return;
        if (d2 > 1e-10) { const d = Math.sqrt(d2); x += (dx / d) * (r - d); z += (dz / d) * (r - d); }
        else { // center inside box: push out along min axis
          const l = x - minX, rr = maxX - x, t = z - minZ, b = maxZ - z; const m = Math.min(l, rr, t, b);
          if (m === l) x = minX - r; else if (m === rr) x = maxX + r; else if (m === t) z = minZ - r; else z = maxZ + r;
        }
        moved = true;
      };
      for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) if (this.isSolidCell(cx, cz)) { const mx = this.originX + cx * cs, mz = this.originZ + cz * cs; push(mx, mz, mx + cs, mz + cs); }
      for (const b of this.boxes) push(b.minX, b.minZ, b.maxX, b.maxZ);
      for (const c of this.circles) { const dx = x - c.x, dz = z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz; if (d2 < rr * rr && d2 > 1e-10) { const d = Math.sqrt(d2); x = c.x + (dx / d) * rr; z = c.z + (dz / d) * rr; moved = true; } }
      if (!moved) break;
    }
    return { x, z };
  }
  /** Move a circle by (dx,dz) with sub-stepping and wall sliding. Returns {x,z,hitWall}. */
  move(x, z, r, dx, dz) {
    const len = Math.hypot(dx, dz); const steps = Math.max(1, Math.ceil(len / (r * 0.5)));
    let hitWall = false;
    for (let i = 0; i < steps; i++) {
      const nx = x + dx / steps, nz = z + dz / steps; const res = this.resolve(nx, nz, r);
      if (Math.abs(res.x - nx) > 1e-6 || Math.abs(res.z - nz) > 1e-6) hitWall = true;
      x = res.x; z = res.z;
    }
    return { x, z, hitWall };
  }
  /** Line of sight on the grid (DDA-ish sampling). */
  lineOfSight(x0, z0, x1, z1, step = 0.4) {
    const d = Math.hypot(x1 - x0, z1 - z0); const n = Math.ceil(d / step);
    for (let i = 1; i < n; i++) { const t = i / n; const [cx, cz] = this.cellOf(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); if (this.isSolidCell(cx, cz)) return false; }
    return true;
  }
  /** Raycast against grid; returns distance to first solid (<= maxDist). */
  raycast(x0, z0, dirX, dirZ, maxDist, step = 0.2) {
    for (let t = step; t <= maxDist; t += step) { const [cx, cz] = this.cellOf(x0 + dirX * t, z0 + dirZ * t); if (this.isSolidCell(cx, cz)) return t - step; }
    return maxDist;
  }
}
export function circleAabb(x, z, r, minX, minZ, maxX, maxZ) { const px = Math.max(minX, Math.min(x, maxX)), pz = Math.max(minZ, Math.min(z, maxZ)); const dx = x - px, dz = z - pz; return dx * dx + dz * dz < r * r; }
