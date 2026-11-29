// FX-local deterministic random stream (visual only — never used by simulation). Re-seedable for repeatable captures.
let s = 0x9e3779b9 >>> 0;
export function frand() { let t = (s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
export function fseed(v) { s = (v >>> 0) || 1; }
export const frange = (a, b) => a + (b - a) * frand();
