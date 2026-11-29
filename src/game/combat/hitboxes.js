// Gameplay hitboxes on the XZ plane — independent of any VFX mesh. Pure math + a small instance class.
// Shapes (local, relative to owner position/facing; facing vector = (sin f, cos f)):
//   circle : { type:'circle', r, fwd?, side? }
//   sector : { type:'sector', r, innerR?, from, to, sweep?, fwd? }   angles relative to facing (rad, + = toward +side)
//            sweep:true grows the arc from `from` toward `to` over the active window (cumulative).
//   capsule: { type:'capsule', len, radius, fwd?, side? }             segment from fwd..fwd+len along facing
// Side axis = facing rotated -90° → (cos f, -sin f) ... we define side so that a positive relative angle
// rotates toward +side, consistent with world angle = facing + rel.
const TAU = Math.PI * 2;
export function wrapAngle(a) { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }

/** Resolve a local shape to world space. `out` is reused to avoid allocations. */
export function resolveShape(def, ox, oz, facing, progress = 1, out = {}) {
  const sf = Math.sin(facing), cf = Math.cos(facing);
  // right-hand side vector for this convention (angle +90°): (sin(f+π/2), cos(f+π/2)) = (cf, -sf)
  const fwd = def.fwd || 0, side = def.side || 0;
  const x = ox + sf * fwd + cf * side, z = oz + cf * fwd - sf * side;
  out.type = def.type; out.x = x; out.z = z; out.facing = facing;
  if (def.type === 'circle') { out.r = def.r; }
  else if (def.type === 'sector') {
    out.r = def.r; out.innerR = def.innerR || 0;
    let a0 = def.from ?? -(def.angle ?? Math.PI / 2) / 2, a1 = def.to ?? (def.angle ?? Math.PI / 2) / 2;
    if (def.sweep) { const p = Math.max(0, Math.min(1, progress)); a1 = a0 + (a1 - a0) * p; }
    out.a0 = Math.min(a0, a1); out.a1 = Math.max(a0, a1);
  } else if (def.type === 'capsule') {
    out.x2 = x + sf * def.len; out.z2 = z + cf * def.len; out.radius = def.radius;
  }
  return out;
}

/** Does a world-space shape overlap the circle (cx,cz,cr)? */
export function shapeHitsCircle(ws, cx, cz, cr) {
  if (ws.type === 'circle') { const dx = cx - ws.x, dz = cz - ws.z, rr = ws.r + cr; return dx * dx + dz * dz <= rr * rr; }
  if (ws.type === 'capsule') return segPointDist(ws.x, ws.z, ws.x2, ws.z2, cx, cz) <= ws.radius + cr;
  if (ws.type === 'sector') {
    const dx = cx - ws.x, dz = cz - ws.z; const d = Math.hypot(dx, dz);
    if (d - cr > ws.r) return false;
    if (ws.innerR > 0 && d + cr < ws.innerR) return false;
    if (d <= cr) return true; // target overlaps the origin
    if (ws.a1 - ws.a0 >= TAU - 1e-6) return true;
    const pad = Math.asin(Math.min(1, cr / d));
    const rel = wrapAngle(Math.atan2(dx, dz) - ws.facing);
    const mid = (ws.a0 + ws.a1) / 2, half = (ws.a1 - ws.a0) / 2 + pad;
    return Math.abs(wrapAngle(rel - mid)) <= half;
  }
  return false;
}

export function segPointDist(x1, z1, x2, z2, px, pz) {
  const vx = x2 - x1, vz = z2 - z1; const l2 = vx * vx + vz * vz;
  let t = l2 > 1e-12 ? ((px - x1) * vx + (pz - z1) * vz) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + vx * t), pz - (z1 + vz * t));
}

let nextHitboxId = 1;
/**
 * A live hitbox instance. Hits each target at most once (by entity id). Active while start <= time < end.
 * If `follow` it tracks the owner's position/facing every tick (so lunges carry the hitbox).
 */
export class Hitbox {
  constructor(o) {
    this.id = nextHitboxId++;
    this.owner = o.owner || null; this.team = o.team ?? o.owner?.team ?? 'neutral';
    this.shape = o.shape; this.hit = o.hit; this.start = o.start ?? 0; this.end = o.end ?? this.start + 0.1;
    this.follow = o.follow !== false && !!this.owner;
    this.x = o.x ?? this.owner?.pos.x ?? 0; this.z = o.z ?? this.owner?.pos.z ?? 0; this.facing = o.facing ?? this.owner?.facing ?? 0;
    this.attackId = o.attackId || null; this.weapon = o.weapon || null; this.onHit = o.onHit || null;
    this.maxTargets = o.maxTargets ?? Infinity; this.hitSet = new Set(); this.dead = false;
    this.ws = {};
  }
  isActive(time) { return !this.dead && time >= this.start && time < this.end; }
  expired(time) { return this.dead || time >= this.end; }
  progress(time) { return this.end > this.start ? (time - this.start) / (this.end - this.start) : 1; }
  /** Update world-space shape for the given time. */
  resolve(time) {
    if (this.follow && this.owner) { this.x = this.owner.pos.x; this.z = this.owner.pos.z; this.facing = this.owner.facing; }
    // callers pass end-of-tick time so a sweep covers its full arc on the last active frame
    return resolveShape(this.shape, this.x, this.z, this.facing, this.progress(time), this.ws);
  }
  canHit(target) {
    if (this.hitSet.has(target.id) || this.hitSet.size >= this.maxTargets) return false;
    if (target === this.owner || !target.alive) return false;
    return target.team !== this.team || this.team === 'neutral';
  }
  /** Test (and on success mark) a target. Call resolve() first. */
  tryHit(target) {
    if (!this.canHit(target)) return false;
    if (!shapeHitsCircle(this.ws, target.pos.x, target.pos.z, target.radius || 0.4)) return false;
    this.hitSet.add(target.id); return true;
  }
}
