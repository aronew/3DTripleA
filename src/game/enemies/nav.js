// Navigation over CollisionWorld: a shared Dijkstra flow field toward the target (rebuilt only when the target changes
// cell), plus string-pulled steering and clearance checks. No per-frame allocation after construction.
const SQ2 = Math.SQRT2;
const NX = [1, -1, 0, 0, 1, 1, -1, -1], NZ = [0, 0, 1, -1, 1, -1, 1, -1], NC = [1, 1, 1, 1, SQ2, SQ2, SQ2, SQ2];

/** Is a circle of radius r free along the straight segment? */
export function clearPath(col, x0, z0, x1, z1, r) {
  const d = Math.hypot(x1 - x0, z1 - z0); const step = Math.max(0.2, r * 0.75); const n = Math.ceil(d / step);
  for (let i = 1; i <= n; i++) { const t = i / n; if (col.overlaps(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r * 0.92)) return false; }
  return true;
}

export class FlowField {
  constructor(col) {
    this.col = col; const n = col.width * col.height; this.n = n;
    this.walk = new Uint8Array(n); this.dist = new Float32Array(n).fill(Infinity);
    this.heap = new Int32Array(n * 8 + 16); this.heapKey = new Float32Array(n * 8 + 16); this.hn = 0;
    this.targetCell = -1; this.age = 1e9; this.version = 0;
    this.rebuildWalkable();
  }
  /** Re-derive walkable cells (call if the level changes). A cell is walkable if its centre region is free. */
  rebuildWalkable() {
    const c = this.col; const probe = Math.min(0.35, c.cellSize * 0.2);
    for (let cz = 0; cz < c.height; cz++) for (let cx = 0; cx < c.width; cx++) {
      const i = cz * c.width + cx; if (c.solid[i]) { this.walk[i] = 0; continue; }
      const [x, z] = c.cellCenter(cx, cz); this.walk[i] = c.overlaps(x, z, probe) ? 0 : 1;
    }
    this.targetCell = -1;
  }
  _push(i, k) { // binary min-heap
    let p = this.hn++; const h = this.heap, hk = this.heapKey;
    while (p > 0) { const q = (p - 1) >> 1; if (hk[q] <= k) break; h[p] = h[q]; hk[p] = hk[q]; p = q; }
    h[p] = i; hk[p] = k;
  }
  _pop() {
    const h = this.heap, hk = this.heapKey; const top = h[0]; const last = h[--this.hn], lk = hk[this.hn]; let p = 0;
    for (;;) { let c = p * 2 + 1; if (c >= this.hn) break; if (c + 1 < this.hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= lk) break; h[p] = h[c]; hk[p] = hk[c]; p = c; }
    h[p] = last; hk[p] = lk; return top;
  }
  /** Update toward world point. Cheap when the target stays in the same cell. */
  update(tx, tz, dt = 0) {
    this.age += dt; const c = this.col; const [cx, cz] = c.cellOf(tx, tz);
    let ti = c.inBounds(cx, cz) ? cz * c.width + cx : -1;
    if (ti < 0) return;
    if (ti === this.targetCell && this.age < 2) return;
    if (!this.walk[ti]) { // target in a blocked cell (hugging a wall): seed from walkable neighbours
      let best = -1; for (let k = 0; k < 8; k++) { const nx = cx + NX[k], nz = cz + NZ[k]; if (c.inBounds(nx, nz) && this.walk[nz * c.width + nx]) { best = nz * c.width + nx; break; } }
      if (best < 0) return; ti = best;
    }
    this.targetCell = ti; this.age = 0; this.version++;
    const dist = this.dist; dist.fill(Infinity); dist[ti] = 0; this.hn = 0; this._push(ti, 0);
    const W = c.width, H = c.height, walk = this.walk;
    while (this.hn > 0) {
      const i = this._pop(); const d = dist[i]; const x = i % W, z = (i / W) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = x + NX[k], nz = z + NZ[k]; if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const j = nz * W + nx; if (!walk[j]) continue;
        if (k >= 4 && (!walk[z * W + nx] || !walk[nz * W + x])) continue; // no corner cutting
        const nd = d + NC[k]; if (nd < dist[j]) { dist[j] = nd; this._push(j, nd); }
      }
    }
  }
  distAt(x, z) { const c = this.col; const [cx, cz] = c.cellOf(x, z); return c.inBounds(cx, cz) ? this.dist[cz * c.width + cx] : Infinity; }
  /**
   * Steering waypoint for an agent at (x,z) with radius r. Writes into out {x,z,ok}. Walks downhill a few cells and
   * returns the farthest one reachable in a straight clear line (string pulling).
   */
  waypoint(x, z, r, out) {
    const c = this.col, W = c.width, H = c.height; let [cx, cz] = c.cellOf(x, z); out.ok = false;
    if (!c.inBounds(cx, cz)) return out;
    let i = cz * W + cx;
    if (!isFinite(this.dist[i])) { // standing in an unreached cell (edge of an obstacle): step to best neighbour
      let best = -1, bd = Infinity; for (let k = 0; k < 8; k++) { const nx = cx + NX[k], nz = cz + NZ[k]; if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue; const j = nz * W + nx; if (this.dist[j] < bd) { bd = this.dist[j]; best = j; } }
      if (best < 0) return out; i = best; cx = i % W; cz = (i / W) | 0;
      const [wx, wz] = c.cellCenter(cx, cz); out.x = wx; out.z = wz; out.ok = true; return out;
    }
    let bestX = 0, bestZ = 0, found = false;
    for (let step = 0; step < 5; step++) {
      let next = -1, nd = this.dist[i];
      for (let k = 0; k < 8; k++) {
        const nx = cx + NX[k], nz = cz + NZ[k]; if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const j = nz * W + nx; if (k >= 4 && (!this.walk[cz * W + nx] || !this.walk[nz * W + cx])) continue;
        if (this.dist[j] < nd) { nd = this.dist[j]; next = j; }
      }
      if (next < 0) break;
      i = next; cx = i % W; cz = (i / W) | 0; const [wx, wz] = c.cellCenter(cx, cz);
      if (!found || clearPath(c, x, z, wx, wz, r)) { bestX = wx; bestZ = wz; found = true; } else break;
    }
    if (found) { out.x = bestX; out.z = bestZ; out.ok = true; }
    return out;
  }
}
