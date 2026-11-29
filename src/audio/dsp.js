// Minimal deterministic DSP toolkit for offline-rendering SFX into Float32Arrays (pure JS: runs in browser and node).
export function rng(seed = 1) { let s = seed >>> 0 || 1; return () => { let t = (s += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const expInterp = (a, b, t) => a * Math.pow(b / a, t);
export const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

/** RBJ biquad with per-sample-callable coefficients (recompute via set()). */
export class Biquad {
  constructor(type = 'lp', f = 1000, q = 0.707, sr = 44100, gainDb = 0) { this.type = type; this.sr = sr; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(f, q, gainDb); }
  set(f, q = this.q, gainDb = this.g || 0) {
    this.q = q; this.g = gainDb; f = clamp(f, 10, this.sr * 0.45);
    const w = TAU * f / this.sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (this.type) {
      case 'hp': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'bp': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; break;
      case 'peak': b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; break;
      default: b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  p(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}
/** One-pole lowpass (smoothing / brown noise). */
export class OnePole { constructor(c = 0.1) { this.c = c; this.y = 0; } p(x) { this.y += this.c * (x - this.y); return this.y; } }

/** Phase-accumulating oscillator with polyBLEP saw/square. */
export class Osc {
  constructor(sr, type = 'sine', phase = 0) { this.sr = sr; this.type = type; this.ph = phase; }
  p(f) {
    const dt = f / this.sr; let ph = this.ph; let y;
    switch (this.type) {
      case 'saw': y = 2 * ph - 1 - blep(ph, dt); break;
      case 'square': y = (ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.5) % 1, dt); break;
      case 'tri': y = 1 - 4 * Math.abs(ph - 0.5); break;
      default: y = Math.sin(TAU * ph);
    }
    ph += dt; if (ph >= 1) ph -= Math.floor(ph); this.ph = ph; return y;
  }
}
function blep(t, dt) { if (dt <= 0) return 0; if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; }

/** Envelope: attack (s) then exponential-ish decay of time constant `dec` (s), hard end at len. */
export function envAD(t, a, dec, curve = 1) { if (t < 0) return 0; if (t < a) return Math.pow(t / a, curve); return Math.exp(-(t - a) / dec); }
export function envAHR(t, a, h, r) { if (t < 0) return 0; if (t < a) return t / a; if (t < a + h) return 1; const k = (t - a - h) / r; return k >= 1 ? 0 : (1 - k) * (1 - k); }
export const softclip = (x) => Math.tanh(x);

/** Tiny feedback-comb/allpass room to add tail to bells etc. (mono). */
export function roomify(buf, sr, mix = 0.2, size = 1) {
  const combs = [1116, 1188, 1277, 1356].map((d) => ({ b: new Float32Array(Math.round(d * size * sr / 44100)), i: 0, f: 0 }));
  const aps = [556, 441].map((d) => ({ b: new Float32Array(Math.round(d * sr / 44100)), i: 0 }));
  const out = new Float32Array(buf.length);
  for (let n = 0; n < buf.length; n++) {
    const x = buf[n]; let y = 0;
    for (const c of combs) { const o = c.b[c.i]; c.f = o * 0.8 + c.f * 0.2; c.b[c.i] = x + c.f * 0.78; c.i = (c.i + 1) % c.b.length; y += o; }
    y *= 0.25;
    for (const a of aps) { const o = a.b[a.i]; const v = -y + o; a.b[a.i] = y + o * 0.5; a.i = (a.i + 1) % a.b.length; y = v; }
    out[n] = x * (1 - mix) + y * mix;
  }
  return out;
}

export function normalize(buf, peak = 0.89) { let m = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > m) m = a; } if (m > 1e-9) { const k = peak / m; for (let i = 0; i < buf.length; i++) buf[i] *= k; } return buf; }
/** Short fades at ends to avoid clicks. */
export function fadeEnds(buf, sr, inMs = 1, outMs = 8) { const a = Math.min(buf.length, Math.round(inMs * sr / 1000)), b = Math.min(buf.length, Math.round(outMs * sr / 1000)); for (let i = 0; i < a; i++) buf[i] *= i / a; for (let i = 0; i < b; i++) buf[buf.length - 1 - i] *= i / b; return buf; }
/** Remove DC offset. */
export function dcBlock(buf) { let x1 = 0, y1 = 0; for (let i = 0; i < buf.length; i++) { const x = buf[i]; const y = x - x1 + 0.995 * y1; x1 = x; y1 = y; buf[i] = y; } return buf; }

export function stats(buf, sr) {
  let peak = 0, sum = 0, nan = 0, clip = 0, first = -1, last = -1;
  for (let i = 0; i < buf.length; i++) { const v = buf[i]; if (!Number.isFinite(v)) { nan++; continue; } const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clip++; sum += v * v; if (a > 1e-3) { if (first < 0) first = i; last = i; } }
  const rms = Math.sqrt(sum / Math.max(1, buf.length));
  const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
  return { duration: buf.length / sr, peak, peakDb: db(peak), rms, rmsDb: db(rms), crestDb: db(peak) - db(rms), nan, clipped: clip, silent: peak < 1e-3, onsetMs: first < 0 ? null : (first / sr) * 1000, audibleMs: first < 0 ? 0 : ((last - first) / sr) * 1000 };
}
