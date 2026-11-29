// Deterministic RNG (mulberry32) + helpers. All procedural generation MUST use this, never Math.random.
export function hashString(str) { let h = 2166136261 >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export class RNG {
  constructor(seed = 1) { this.s = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 1; }
  next() { let t = (this.s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); } // inclusive
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  weighted(items, wf = (x) => x.weight) { const tot = items.reduce((s, x) => s + wf(x), 0); let r = this.next() * tot; for (const x of items) { r -= wf(x); if (r <= 0) return x; } return items[items.length - 1]; }
  shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  fork(label) { return new RNG((this.s ^ hashString(String(label))) >>> 0); }
}
