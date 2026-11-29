// Ground-shape geometry shared by telegraphs AND hitboxes, so what the player sees is exactly what can hit them.
// Shape = { type:'circle'|'sector'|'line'|'ring', x, z, r, angle (full arc, rad), facing (rad), len, width, inner }
//   circle: centre (x,z), radius r
//   sector: apex (x,z), radius r, full opening `angle`, centred on `facing`
//   line:   capsule — segment from (x,z) running `len` along `facing`, radius width/2 (rounded ends; matches fx decals)
//   ring:   annulus centred (x,z) between `inner` and `r`
// `pad` = target radius allowance. We use ~0.6× target radius: standing with your centre just outside the decal edge is safe.
export const HIT_PAD_FACTOR = 0.6;

export function makeShape(type, x, z, o = {}) {
  return { type, x, z, r: o.r ?? 0, angle: o.angle ?? 0, facing: o.facing ?? 0, len: o.len ?? 0, width: o.width ?? 0, inner: o.inner ?? 0 };
}

/** Normalise angle into (-PI, PI]. */
export function wrapAngle(a) { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; }

/** Does a circle of radius `pad` at (px,pz) touch the shape? */
export function shapeContains(s, px, pz, pad = 0) {
  const dx = px - s.x, dz = pz - s.z;
  switch (s.type) {
    case 'circle': { const rr = s.r + pad; return dx * dx + dz * dz <= rr * rr; }
    case 'ring': { const d = Math.hypot(dx, dz); return d <= s.r + pad && d >= Math.max(0, s.inner - pad); }
    case 'sector': {
      const d = Math.hypot(dx, dz); if (d > s.r + pad) return false; if (d <= pad + 0.05) return true;
      const a = Math.atan2(dx, dz); const diff = Math.abs(wrapAngle(a - s.facing));
      // angular allowance from pad at that distance
      const allow = s.angle / 2 + Math.asin(Math.min(1, pad / Math.max(d, 1e-4)));
      return diff <= allow;
    }
    case 'line': {
      const fx = Math.sin(s.facing), fz = Math.cos(s.facing);
      const along = Math.max(0, Math.min(s.len, dx * fx + dz * fz));
      const ex = dx - fx * along, ez = dz - fz * along; const rr = s.width / 2 + pad;
      return ex * ex + ez * ez <= rr * rr;
    }
    default: return false;
  }
}

/** Rough bounding radius from shape origin (for culling / debug). */
export function shapeExtent(s) {
  switch (s.type) { case 'line': return s.len + s.width; default: return s.r; }
}

/** Copy a shape into a plain object (for event payloads that must not be mutated later). */
export function cloneShape(s) { return { type: s.type, x: s.x, z: s.z, r: s.r, angle: s.angle, facing: s.facing, len: s.len, width: s.width, inner: s.inner }; }
