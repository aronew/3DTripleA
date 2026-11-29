// Pose layout + keyframe clips sampled by normalized time (owner: B).
// A pose is a flat Float32Array:
//   [bone eulers (rad) * nBones*3] [pelvis offset xyz] [foot L target xyz] [foot R target xyz]
//   [weapon grip: angle(rad), radius, height, yawRel(rad), pitch(rad), roll(rad)] [lh] [ww] [feetW] [aux0..aux3]
// Authoring format (degrees / metres), any channel optional (inherits from previous key, first from clip base):
//   { t, e:'io'|'lin'|'in'|'out'|'out3'|'back'|'snap'|'hold', <boneName>:[x,y,z], pelvis:[x,y,z],
//     fl:[x,y,z], fr:[x,y,z], w:[ang,rad,h,yaw,pitch,roll], lh, ww, aux:[a,b,c,d] }
// Foot targets are in root space; y = lift above ground (0 = planted).
// Weapon grip: cylindrical position around the root axis (ang 0 = front +Z, +90 = left side +X, -90 = right),
// weapon orientation = yaw(ang+yawRel) * pitch(pitch, 0 = haft up, 90 = haft forward) * roll(around haft).
const D2R = Math.PI / 180;

export class PoseLayout {
  constructor(boneNames) {
    this.bones = boneNames; this.bi = {}; boneNames.forEach((n, i) => (this.bi[n] = i * 3));
    const o = boneNames.length * 3;
    this.PELVIS = o; this.FL = o + 3; this.FR = o + 6; this.W = o + 9; this.LH = o + 15; this.WW = o + 16; this.FEETW = o + 17; this.AUX = o + 18;
    this.size = o + 22;
  }
  create() { return new Float32Array(this.size); }
  /** Write an authoring object into pose data (in place). Angles in degrees. */
  write(data, obj) {
    for (const k in obj) {
      const v = obj[k];
      if (this.bi[k] !== undefined) { const o = this.bi[k]; data[o] = v[0] * D2R; data[o + 1] = v[1] * D2R; data[o + 2] = v[2] * D2R; }
      else if (k === 'pelvis') data.set(v, this.PELVIS);
      else if (k === 'fl') data.set(v, this.FL);
      else if (k === 'fr') data.set(v, this.FR);
      else if (k === 'w') { const W = this.W; data[W] = v[0] * D2R; data[W + 1] = v[1]; data[W + 2] = v[2]; data[W + 3] = v[3] * D2R; data[W + 4] = v[4] * D2R; data[W + 5] = v[5] * D2R; }
      else if (k === 'lh') data[this.LH] = v;
      else if (k === 'ww') data[this.WW] = v;
      else if (k === 'aux') data.set(v, this.AUX);
    }
    return data;
  }
}

export const EASE = {
  lin: (x) => x,
  in: (x) => x * x,
  in3: (x) => x * x * x,
  out: (x) => 1 - (1 - x) * (1 - x),
  out3: (x) => 1 - (1 - x) ** 3,
  io: (x) => x * x * (3 - 2 * x),
  back: (x) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; },
  snap: (x) => (x >= 1 ? 1 : (1 - Math.pow(2, -9 * x)) / (1 - Math.pow(2, -9))),
  hold: (x) => (x >= 1 ? 1 : 0),
};

/**
 * Compile a clip. def = { keys:[...], base?:obj, upper?:bool (legs/pelvis come from locomotion),
 *   loop?:bool, dur?:seconds (for clips driven by real time, e.g. stagger) , feet?:bool }
 */
export function compileClip(layout, name, def, defaultBase) {
  const base = layout.create();
  if (defaultBase) layout.write(base, defaultBase);
  if (def.base) layout.write(base, def.base);
  let prev = base; let hasFeet = false, hasW = false;
  const keys = def.keys.map((k) => {
    const d = Float32Array.from(prev); layout.write(d, k);
    if (k.fl || k.fr) hasFeet = true; if (k.w) hasW = true;
    prev = d; return { t: k.t, ease: EASE[k.e || 'io'], data: d };
  });
  const feet = def.feet ?? (hasFeet || !def.upper);
  for (const k of keys) { if (feet && !def.upper) k.data[layout.FEETW] = 1; }
  return { name, keys, upper: !!def.upper, loop: !!def.loop, dur: def.dur ?? 1, feet: feet && !def.upper, hasW, phases: def.phases || null, fadeIn: def.fadeIn };
}

/** Sample clip at normalized t into out (Float32Array). */
export function sampleClip(clip, t, out) {
  const ks = clip.keys; const n = ks.length;
  if (clip.loop) t = t - Math.floor(t);
  if (t <= ks[0].t) { out.set(ks[0].data); return out; }
  if (t >= ks[n - 1].t) {
    if (!clip.loop) { out.set(ks[n - 1].data); return out; }
    // wrap from last key to first
    const a = ks[n - 1], b = ks[0]; const span = 1 - a.t + b.t; const x = (t - a.t) / span; return lerpInto(out, a.data, b.data, b.ease(x));
  }
  let i = 1; while (ks[i].t < t) i++;
  const a = ks[i - 1], b = ks[i]; const x = (t - a.t) / (b.t - a.t || 1);
  return lerpInto(out, a.data, b.data, b.ease(x));
}

export function lerpInto(out, a, b, w) { for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * w; return out; }

/** Blend b into a (in place), channels limited by mask ('all' | 'upper'). */
export function blendInto(a, b, w, layout, upperOnly, upperBones) {
  if (w <= 0) return a;
  if (!upperOnly) { for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * w; return a; }
  for (const name of upperBones) { const o = layout.bi[name]; if (o === undefined) continue; a[o] += (b[o] - a[o]) * w; a[o + 1] += (b[o + 1] - a[o + 1]) * w; a[o + 2] += (b[o + 2] - a[o + 2]) * w; }
  for (let i = layout.W; i < layout.FEETW; i++) a[i] += (b[i] - a[i]) * w;
  for (let i = layout.AUX; i < layout.size; i++) a[i] += (b[i] - a[i]) * w;
  return a;
}
