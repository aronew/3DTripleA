// Soft aim-assist: pick the best target inside a cone around the aim direction, weighted by angle and
// distance, and bend the aim toward it. Pure (no THREE) and unit-tested.
/**
 * @param {{x:number,z:number}} origin
 * @param {{x:number,z:number}} dir   normalized aim direction
 * @param {Array<{pos:{x,z}, radius?:number, alive?:boolean}>} candidates
 * @param {{strength:number, maxDist?:number, minCone?:number, maxCone?:number}} o  strength 0..1 (0 = off)
 * @returns {{target:object|null, x:number, z:number, score:number}} adjusted normalized direction
 */
export function aimAssist(origin, dir, candidates, o) {
  const s = Math.max(0, Math.min(1, o.strength ?? 0));
  const out = { target: null, x: dir.x, z: dir.z, score: Infinity };
  if (s <= 0 || !candidates?.length) return out;
  const maxDist = o.maxDist ?? 8, cone = (o.minCone ?? 0.12) + ((o.maxCone ?? 0.62) - (o.minCone ?? 0.12)) * s; // half-angle (rad)
  for (const c of candidates) {
    if (c.alive === false) continue;
    const dx = c.pos.x - origin.x, dz = c.pos.z - origin.z, d = Math.hypot(dx, dz);
    if (d < 1e-4 || d - (c.radius || 0) > maxDist) continue;
    const cos = (dx * dir.x + dz * dir.z) / d; const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
    const pad = Math.asin(Math.min(1, (c.radius || 0) / d));
    if (ang - pad > cone) continue;
    const score = (ang / cone) * 0.6 + (d / maxDist) * 0.4;
    if (score < out.score) { out.score = score; out.target = c; }
  }
  if (out.target) {
    const dx = out.target.pos.x - origin.x, dz = out.target.pos.z - origin.z, d = Math.hypot(dx, dz);
    const blend = 0.35 + 0.65 * s; // how far to bend toward the target
    let x = dir.x + (dx / d - dir.x) * blend, z = dir.z + (dz / d - dir.z) * blend; const l = Math.hypot(x, z) || 1;
    out.x = x / l; out.z = z / l;
  }
  return out;
}
