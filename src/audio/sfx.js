// Synthesized SFX recipes (no samples). Each recipe renders a mono Float32Array deterministically from (sampleRate, seed).
// Runtime renders these once into AudioBuffers; tools/audio_analyze.mjs renders the same code to WAV for QA.
import { Biquad, OnePole, Osc, TAU, envAD, envAHR, expInterp, lerp, clamp, softclip, roomify, normalize, fadeEnds, dcBlock, rng, midi } from './dsp.js';

// every layer gets a short tail taper so stacked layers never end with a step (click)
function make(sr, dur, fn, taper = true) { const n = Math.max(1, Math.round(dur * sr)); const b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = fn(i / sr, i); if (taper) { const m = Math.min(Math.round(0.02 * sr), Math.floor(n * 0.15)); for (let i = 0; i < m; i++) b[n - 1 - i] *= (i / m) * (i / m); } return b; }
function add(a, b, g = 1, offset = 0) { for (let i = 0; i < b.length && i + offset < a.length; i++) a[i + offset] += b[i] * g; return a; }

// ---------------------------------------------------------------------------------------------- building blocks
function whoosh(sr, r, { dur = 0.24, f0 = 700, f1 = 2600, f2 = 900, q = 1.4, peakAt = 0.35, tone = 0.12, toneF = 600 }) {
  const bp = new Biquad('bp', f0, q, sr), bp2 = new Biquad('bp', f0 * 1.6, q * 1.5, sr), osc = new Osc(sr, 'sine');
  return make(sr, dur, (t, i) => {
    const k = t / dur; const f = k < peakAt ? expInterp(f0, f1, k / peakAt) : expInterp(f1, f2, (k - peakAt) / (1 - peakAt));
    if ((i & 15) === 0) { bp.set(f, q); bp2.set(f * 1.6, q * 1.5); }
    const env = k < peakAt ? Math.pow(k / peakAt, 1.6) : Math.pow(1 - (k - peakAt) / (1 - peakAt), 2.2);
    const n = r() * 2 - 1; return (bp.p(n) * 1.0 + bp2.p(n) * 0.5) * env + osc.p(toneF * f / f1) * tone * env;
  });
}
function crackle(sr, r, { dur = 0.4, rate = 60, decay = 0.5, hp = 2500, amp = 1 }) {
  const h = new Biquad('hp', hp, 0.7, sr); let burst = 0;
  return make(sr, dur, (t) => { if (r() < rate / sr) burst = 0.5 + r() * 0.5; burst *= 0.93; const n = (r() * 2 - 1) * burst; return h.p(n) * amp * Math.exp(-t / decay); });
}
function thump(sr, r, { dur = 0.2, f0 = 160, f1 = 50, fall = 0.05, decay = 0.08, noise = 0.3, lp = 400, drive = 1.5 }) {
  const o = new Osc(sr, 'sine'); const l = new Biquad('lp', lp, 0.8, sr);
  return make(sr, dur, (t) => { const f = f1 + (f0 - f1) * Math.exp(-t / fall); const e = envAD(t, 0.002, decay); return softclip((o.p(f) + l.p(r() * 2 - 1) * noise) * e * drive) / Math.tanh(drive); });
}
function click(sr, r, { dur = 0.03, hp = 3000, decay = 0.004, tone = 0, toneF = 2500 }) {
  const h = new Biquad('hp', hp, 0.7, sr), o = new Osc(sr, 'sine');
  return make(sr, dur, (t) => (h.p(r() * 2 - 1) + o.p(toneF) * tone) * envAD(t, 0.0003, decay));
}
function bell(sr, r, { dur = 0.8, f = 880, partials = [[1, 1, 1], [2.76, 0.5, 0.6], [5.4, 0.25, 0.4], [8.93, 0.12, 0.25]], decay = 0.35, attack = 0.002, detune = 0.002 }) {
  const os = partials.map(() => new Osc(sr, 'sine', r()));
  return make(sr, dur, (t) => { let y = 0; for (let k = 0; k < partials.length; k++) { const [m, a, d] = partials[k]; y += os[k].p(f * m * (1 + (r() - 0.5) * detune * 0.01)) * a * envAD(t, attack, decay * d); } return y; });
}
function finish(b, sr, peak) { dcBlock(b); fadeEnds(b, sr, 0.5, 10); return normalize(b, peak); }

// ---------------------------------------------------------------------------------------------- recipes
// meta: peak target, bus, reverb send, per-name voice limit, loop
export const SFX = {
  swing_light: { peak: 0.7, reverb: 0.08, voices: 4, r: (sr, r) => whoosh(sr, r, { dur: 0.2, f0: 800, f1: 3000, f2: 1100, q: 1.6, peakAt: 0.32 }) },
  swing_heavy: { peak: 0.8, reverb: 0.12, voices: 3, r: (sr, r) => { const a = whoosh(sr, r, { dur: 0.42, f0: 260, f1: 1300, f2: 380, q: 1.1, peakAt: 0.45, tone: 0.25, toneF: 180 }); return add(a, thump(sr, r, { dur: 0.35, f0: 90, f1: 45, fall: 0.15, decay: 0.12, noise: 0.5, lp: 250 }), 0.25, Math.round(0.12 * sr)); } },
  swing_ember: { peak: 0.6, reverb: 0.08, voices: 3, r: (sr, r) => { const a = whoosh(sr, r, { dur: 0.3, f0: 500, f1: 2000, f2: 700, q: 1.0, peakAt: 0.4 }); return add(a, crackle(sr, r, { dur: 0.3, rate: 140, decay: 0.15, hp: 3000 }), 0.9); } },
  hit_click: { peak: 0.75, voices: 6, r: (sr, r) => add(click(sr, r, { dur: 0.04, hp: 2500, decay: 0.006 }), click(sr, r, { dur: 0.04, hp: 6000, decay: 0.002, tone: 0.4, toneF: 3200 }), 0.6) },
  hit_body: { peak: 0.85, voices: 5, r: (sr, r) => thump(sr, r, { dur: 0.22, f0: 210, f1: 58, fall: 0.03, decay: 0.07, noise: 0.6, lp: 700, drive: 2.2 }) },
  hit_metal: { peak: 0.55, reverb: 0.15, voices: 4, r: (sr, r) => { const b = bell(sr, r, { dur: 0.5, f: 520 + r() * 60, partials: [[1, 0.6, 0.5], [2.59, 0.8, 0.35], [4.24, 0.6, 0.25], [6.79, 0.4, 0.15], [9.1, 0.25, 0.1]], decay: 0.4 }); return add(b, click(sr, r, { dur: 0.02, hp: 4000 }), 0.8); } },
  hit_sizzle: { peak: 0.55, voices: 4, r: (sr, r) => { const lp = new Biquad('bp', 4500, 0.6, sr); const c = crackle(sr, r, { dur: 0.45, rate: 220, decay: 0.16, hp: 2000 }); return add(make(sr, 0.45, (t) => lp.p(r() * 2 - 1) * envAD(t, 0.004, 0.09) * 0.6), c, 1); } },
  hit_zap: { peak: 0.6, voices: 4, r: (sr, r) => { const o = new Osc(sr, 'square'); const bp = new Biquad('bp', 1800, 0.9, sr); let f = 120; return make(sr, 0.26, (t, i) => { if (i % Math.round(sr * 0.012) === 0) f = 70 + r() * 260; return bp.p(o.p(f) * 0.7 + (r() * 2 - 1) * 0.5) * envAD(t, 0.001, 0.07) * (0.6 + 0.4 * (r() > 0.3)); }); } },
  hit_void: { peak: 0.65, reverb: 0.2, voices: 3, r: (sr, r) => { const o = new Osc(sr, 'sine'), m = new Osc(sr, 'sine'); const lp = new Biquad('lp', 900, 1.2, sr); return make(sr, 0.4, (t) => { const f = expInterp(140, 45, Math.min(1, t / 0.3)); return lp.p(softclip(o.p(f + m.p(f * 1.41) * f * 1.8) * 1.6)) * envAD(t, 0.01, 0.12); }); } },
  heavy_boom: { peak: 0.9, reverb: 0.15, voices: 2, r: (sr, r) => { const a = thump(sr, r, { dur: 0.7, f0: 95, f1: 32, fall: 0.12, decay: 0.22, noise: 0.35, lp: 180, drive: 2.5 }); const l = new Biquad('lp', 1200, 0.7, sr); return add(a, make(sr, 0.25, (t) => l.p(r() * 2 - 1) * envAD(t, 0.001, 0.03)), 0.5); } },
  crit_chime: { peak: 0.5, reverb: 0.35, voices: 2, r: (sr, r) => { const a = bell(sr, r, { dur: 0.9, f: 1318.5, partials: [[1, 1, 1], [2.0, 0.35, 0.6], [3.01, 0.2, 0.4], [4.2, 0.1, 0.25]], decay: 0.3 }); add(a, bell(sr, r, { dur: 0.8, f: 1975.5, partials: [[1, 0.7, 1], [2.0, 0.2, 0.5]], decay: 0.25 }), 0.6, Math.round(0.035 * sr)); return roomify(a, sr, 0.25); } },
  kill_burst: { peak: 0.8, reverb: 0.2, voices: 3, r: (sr, r) => { const lp = new Biquad('lp', 5000, 0.8, sr); const a = make(sr, 0.7, (t, i) => { if ((i & 31) === 0) lp.set(expInterp(6000, 250, Math.min(1, t / 0.4))); return lp.p(r() * 2 - 1) * envAD(t, 0.003, 0.12); }); add(a, crackle(sr, r, { dur: 0.7, rate: 90, decay: 0.3, hp: 2500, amp: 0.8 }), 1); return add(a, thump(sr, r, { dur: 0.3, f0: 140, f1: 45, fall: 0.04, decay: 0.09 }), 0.8); } },
  dash: { peak: 0.6, reverb: 0.06, voices: 2, r: (sr, r) => { const a = whoosh(sr, r, { dur: 0.3, f0: 500, f1: 3400, f2: 1400, q: 0.9, peakAt: 0.25, tone: 0.06, toneF: 900 }); const s = new Osc(sr, 'sine'); return add(a, make(sr, 0.3, (t) => s.p(expInterp(600, 1800, Math.min(1, t / 0.2))) * envAD(t, 0.01, 0.06) * 0.15), 1); } },
  footstep: { peak: 0.35, voices: 4, r: (sr, r) => { const l = new Biquad('lp', 900 + r() * 500, 0.9, sr), h = new Biquad('bp', 2500 + r() * 1500, 1.5, sr); return make(sr, 0.09, (t) => { const n = r() * 2 - 1; return l.p(n) * envAD(t, 0.002, 0.015) + h.p(n) * envAD(t - 0.012, 0.001, 0.01) * 0.4; }); } },
  hurt: { peak: 0.8, reverb: 0.1, voices: 2, r: (sr, r) => { const a = thump(sr, r, { dur: 0.3, f0: 180, f1: 70, fall: 0.05, decay: 0.09, noise: 0.8, lp: 1200, drive: 3 }); const o = new Osc(sr, 'saw'), bp = new Biquad('bp', 700, 2, sr); return add(a, make(sr, 0.3, (t) => bp.p(o.p(expInterp(220, 110, t / 0.3))) * envAD(t, 0.005, 0.08)), 0.5); } },
  heartbeat: { peak: 0.75, voices: 1, r: (sr, r) => { const a = thump(sr, r, { dur: 0.55, f0: 70, f1: 38, fall: 0.03, decay: 0.07, noise: 0.15, lp: 150, drive: 1.6 }); return add(a, thump(sr, r, { dur: 0.3, f0: 62, f1: 36, fall: 0.03, decay: 0.06, noise: 0.1, lp: 140, drive: 1.4 }), 0.7, Math.round(0.24 * sr)); } },
  heal: { peak: 0.5, reverb: 0.35, voices: 1, r: (sr, r) => { const a = new Float32Array(Math.round(1.1 * sr)); [69, 72, 76, 79, 83].forEach((n, k) => add(a, bell(sr, r, { dur: 0.7, f: midi(n), partials: [[1, 1, 1], [2, 0.3, 0.5], [3, 0.1, 0.3]], decay: 0.3, attack: 0.01 }), 0.6, Math.round(k * 0.07 * sr))); const h = new Biquad('hp', 5000, 0.7, sr); add(a, make(sr, 1.0, (t) => h.p(r() * 2 - 1) * envAHR(t, 0.3, 0.1, 0.5) * 0.12), 1); return roomify(a, sr, 0.3); } },
  pickup: { peak: 0.45, reverb: 0.25, voices: 2, ui: true, r: (sr, r) => { const a = bell(sr, r, { dur: 0.5, f: midi(88), partials: [[1, 1, 1], [2, 0.25, 0.5]], decay: 0.18 }); return add(a, bell(sr, r, { dur: 0.45, f: midi(95), partials: [[1, 1, 1], [2, 0.2, 0.5]], decay: 0.22 }), 0.8, Math.round(0.06 * sr)); } },
  ui_click: { peak: 0.4, voices: 3, ui: true, r: (sr, r) => add(click(sr, r, { dur: 0.04, hp: 3000, decay: 0.002 }), make(sr, 0.04, (t) => Math.sin(TAU * 1900 * t) * envAD(t, 0.0005, 0.008)), 0.6) },
  ui_hover: { peak: 0.22, voices: 2, ui: true, r: (sr, r) => make(sr, 0.05, (t) => Math.sin(TAU * 1250 * t) * envAD(t, 0.002, 0.01)) },
  ui_confirm: { peak: 0.4, reverb: 0.15, voices: 2, ui: true, r: (sr, r) => { const a = bell(sr, r, { dur: 0.35, f: midi(81), partials: [[1, 1, 1], [3, 0.15, 0.4]], decay: 0.08 }); return add(a, bell(sr, r, { dur: 0.3, f: midi(88), partials: [[1, 1, 1], [3, 0.15, 0.4]], decay: 0.1 }), 0.9, Math.round(0.07 * sr)); } },
  ui_back: { peak: 0.35, voices: 2, ui: true, r: (sr, r) => { const a = bell(sr, r, { dur: 0.3, f: midi(84), partials: [[1, 1, 1]], decay: 0.06 }); return add(a, bell(sr, r, { dur: 0.3, f: midi(77), partials: [[1, 1, 1]], decay: 0.08 }), 0.9, Math.round(0.06 * sr)); } },
  bark_charge: { peak: 0.6, reverb: 0.15, voices: 2, r: (sr, r) => { const o = new Osc(sr, 'saw'), o2 = new Osc(sr, 'saw'), v = new Osc(sr, 'sine'), bp = new Biquad('bp', 900, 3, sr); return make(sr, 0.75, (t, i) => { const k = t / 0.75; const f = expInterp(180, 820, Math.pow(k, 1.4)) * (1 + v.p(7) * 0.02); if ((i & 15) === 0) bp.set(f * 2.2, 3); return bp.p(o.p(f) + o2.p(f * 1.007) * 0.8) * envAHR(t, 0.05, 0.55, 0.15); }); } },
  bark_cast: { peak: 0.55, reverb: 0.25, voices: 2, r: (sr, r) => { const a = crackle(sr, r, { dur: 0.7, rate: 260, decay: 0.6, hp: 3500, amp: 0.7 }); const os = [new Osc(sr, 'sine'), new Osc(sr, 'sine'), new Osc(sr, 'sine')]; add(a, make(sr, 0.7, (t) => (os[0].p(expInterp(600, 1400, t / 0.7)) + os[1].p(expInterp(906, 2100, t / 0.7)) * 0.6 + os[2].p(expInterp(1211, 2800, t / 0.7)) * 0.3) * envAHR(t, 0.25, 0.3, 0.15) * 0.35), 1); return a; } },
  bark_melee: { peak: 0.6, reverb: 0.1, voices: 2, r: (sr, r) => { const o = new Osc(sr, 'saw'), am = new Osc(sr, 'sine'), f1 = new Biquad('bp', 500, 4, sr), f2 = new Biquad('bp', 1100, 5, sr); return make(sr, 0.42, (t) => { const s = o.p(expInterp(95, 70, t / 0.42)) * (0.6 + 0.4 * am.p(31)); return softclip((f1.p(s) + f2.p(s) * 0.6) * 3) * envAHR(t, 0.03, 0.2, 0.18); }); } },
  bark_slam: { peak: 0.7, reverb: 0.2, voices: 2, r: (sr, r) => { const o = new Osc(sr, 'saw'), lp = new Biquad('lp', 300, 2, sr); const a = make(sr, 0.65, (t) => softclip(lp.p(o.p(expInterp(62, 44, t / 0.65)) * (0.8 + 0.2 * Math.sin(TAU * 13 * t))) * 2.5) * envAHR(t, 0.08, 0.35, 0.2)); return add(a, bell(sr, r, { dur: 0.5, f: 310, partials: [[1, 0.3, 1], [2.3, 0.3, 0.6], [3.7, 0.2, 0.4]], decay: 0.25 }), 0.25, Math.round(0.05 * sr)); } },
  bark_boss: { peak: 0.8, reverb: 0.35, voices: 1, r: (sr, r) => { const os = [0, 1, 2].map(() => new Osc(sr, 'saw', r())); const f1 = new Biquad('bp', 400, 3, sr), f2 = new Biquad('bp', 900, 4, sr), n = new Biquad('bp', 1500, 1, sr); return make(sr, 1.3, (t, i) => { const k = t / 1.3; const f = 72 * (1 + 0.08 * Math.sin(k * 3)); if ((i & 31) === 0) { f1.set(lerp(350, 650, k), 3); f2.set(lerp(800, 1200, k), 4); } const s = os[0].p(f) + os[1].p(f * 1.012) + os[2].p(f * 0.497); return softclip((f1.p(s) + f2.p(s) * 0.7 + n.p(r() * 2 - 1) * 0.6) * 2.5) * envAHR(t, 0.15, 0.7, 0.45); }); } },
  proj_hum: { peak: 0.4, voices: 4, loop: true, r: (sr, r) => { const o1 = new Osc(sr, 'sine'), o2 = new Osc(sr, 'sine'), o3 = new Osc(sr, 'tri'); return make(sr, 1.0, (t) => o1.p(110) * 0.6 + o2.p(111) * 0.5 + o3.p(220) * 0.15 * (0.5 + 0.5 * Math.sin(TAU * 6 * t)), false); } },
  proj_fire: { peak: 0.6, reverb: 0.12, voices: 3, r: (sr, r) => { const a = thump(sr, r, { dur: 0.3, f0: 240, f1: 90, fall: 0.06, decay: 0.08, noise: 0.6, lp: 900 }); return add(a, whoosh(sr, r, { dur: 0.3, f0: 1500, f1: 800, f2: 300, q: 0.8, peakAt: 0.1 }), 0.7); } },
  proj_fire_arc: { peak: 0.55, reverb: 0.1, voices: 3, r: (sr, r) => { const o = new Osc(sr, 'sine'), s = new Osc(sr, 'square'), bp = new Biquad('bp', 2000, 1, sr); return make(sr, 0.2, (t) => (o.p(expInterp(2400, 500, t / 0.2)) * 0.8 + bp.p(s.p(expInterp(900, 200, t / 0.2))) * 0.4) * envAD(t, 0.001, 0.05)); } },
  explosion: { peak: 0.9, reverb: 0.3, voices: 2, r: (sr, r) => { const lp = new Biquad('lp', 4000, 0.9, sr); const a = make(sr, 1.3, (t, i) => { if ((i & 31) === 0) lp.set(expInterp(5000, 120, Math.min(1, t / 0.9))); return softclip(lp.p(r() * 2 - 1) * 2) * envAD(t, 0.004, 0.25); }); add(a, thump(sr, r, { dur: 1.25, f0: 110, f1: 30, fall: 0.12, decay: 0.26, noise: 0.3, lp: 200, drive: 3 }), 1); return add(a, crackle(sr, r, { dur: 1.3, rate: 70, decay: 0.6, hp: 2000, amp: 0.5 }), 1, Math.round(0.08 * sr)); } },
  status_burn: { peak: 0.45, voices: 2, r: (sr, r) => { const bp = new Biquad('bp', 800, 0.7, sr); const a = make(sr, 0.5, (t, i) => { if ((i & 31) === 0) bp.set(expInterp(400, 2500, Math.min(1, t / 0.3))); return bp.p(r() * 2 - 1) * envAHR(t, 0.08, 0.1, 0.3); }); return add(a, crackle(sr, r, { dur: 0.5, rate: 120, decay: 0.3, hp: 3000 }), 0.7); } },
  status_shock: { peak: 0.45, voices: 2, r: (sr, r) => SFX.hit_zap.r(sr, r) },
  status_corrode: { peak: 0.45, reverb: 0.15, voices: 2, r: (sr, r) => { const a = new Float32Array(Math.round(0.55 * sr)); for (let k = 0; k < 6; k++) { const f0 = 300 + r() * 500; const o = new Osc(sr, 'sine'); add(a, make(sr, 0.08, (t) => o.p(f0 * (1 + t * 12)) * envAD(t, 0.004, 0.02)), 0.6, Math.round((k * 0.07 + r() * 0.03) * sr)); } const lp = new Biquad('lp', 600, 1, sr); return add(a, make(sr, 0.5, (t) => lp.p(r() * 2 - 1) * envAHR(t, 0.05, 0.2, 0.2) * 0.4), 1); } },
  death_enemy: { peak: 0.65, reverb: 0.25, voices: 3, r: (sr, r) => { const lp = new Biquad('bp', 3000, 0.8, sr); const a = make(sr, 0.9, (t, i) => { if ((i & 31) === 0) lp.set(expInterp(3500, 300, Math.min(1, t / 0.8))); return lp.p(r() * 2 - 1) * envAHR(t, 0.02, 0.15, 0.6); }); return add(a, crackle(sr, r, { dur: 0.9, rate: 150, decay: 0.4, hp: 2500, amp: 0.8 }), 1); } },
  boss_phase: { peak: 0.9, reverb: 0.4, voices: 1, r: (sr, r) => { const a = SFX.explosion.r(sr, r); const b = new Float32Array(Math.round(2.0 * sr)); add(b, a, 0.8); const os = [new Osc(sr, 'saw'), new Osc(sr, 'saw')]; const lp = new Biquad('lp', 200, 1.5, sr); add(b, make(sr, 2.0, (t, i) => { if ((i & 31) === 0) lp.set(expInterp(150, 1600, Math.min(1, t / 1.8)), 1.5); return lp.p(os[0].p(55) + os[1].p(55.6)) * envAHR(t, 1.4, 0.3, 0.3) * 0.7; }), 1); return b; } },
  room_clear: { peak: 0.45, reverb: 0.4, voices: 1, r: (sr, r) => { const a = new Float32Array(Math.round(2.4 * sr)); [50, 57, 62, 66, 69].forEach((n, k) => { const o = new Osc(sr, 'tri'), o2 = new Osc(sr, 'sine'); add(a, make(sr, 2.2, (t) => (o.p(midi(n)) * 0.5 + o2.p(midi(n) * 2.003) * 0.2) * envAHR(t, 0.25 + k * 0.05, 0.6, 1.2)), 0.35, Math.round(k * 0.09 * sr)); }); return roomify(a, sr, 0.3, 1.3); } },
  loot_drop: { peak: 0.5, reverb: 0.3, voices: 2, r: (sr, r) => { const a = bell(sr, r, { dur: 0.6, f: 1046, partials: [[1, 0.8, 0.6], [2.71, 0.6, 0.4], [5.2, 0.4, 0.25]], decay: 0.3 }); const h = new Biquad('hp', 6000, 0.7, sr); return add(a, make(sr, 0.6, (t) => h.p(r() * 2 - 1) * envAHR(t, 0.05, 0.1, 0.4) * 0.3), 1, Math.round(0.04 * sr)); } },
  // ---- guns (hybrid combat)
  gun_rifle: { peak: 0.85, reverb: 0.18, voices: 5, r: (sr, r) => { // supersonic crack + chamber thump + slapback
    const a = add(new Float32Array(Math.round(0.16 * sr)), click(sr, r, { dur: 0.05, hp: 1800, decay: 0.006 }), 1); add(a, thump(sr, r, { dur: 0.16, f0: 260, f1: 80, fall: 0.02, decay: 0.035, noise: 0.9, lp: 2200, drive: 2.5 }), 0.8);
    const bp = new Biquad('bp', 1400, 0.8, sr); const tail = make(sr, 0.4, (t) => bp.p(r() * 2 - 1) * envAD(t, 0.002, 0.07) * 0.5);
    const out = new Float32Array(Math.round(0.42 * sr)); add(out, a, 1); add(out, tail, 0.7); add(out, tail, 0.25, Math.round(0.07 * sr)); return out; } },
  gun_pistol: { peak: 0.7, reverb: 0.12, voices: 5, r: (sr, r) => { const a = click(sr, r, { dur: 0.04, hp: 2500, decay: 0.004, tone: 0.3, toneF: 2800 }); const o = new Osc(sr, 'sine'), bp = new Biquad('bp', 2400, 1.2, sr);
    const out = new Float32Array(Math.round(0.22 * sr)); add(out, a, 1); add(out, thump(sr, r, { dur: 0.12, f0: 340, f1: 120, fall: 0.015, decay: 0.03, noise: 0.7, lp: 3000 }), 0.6);
    return add(out, make(sr, 0.18, (t) => (o.p(expInterp(2600, 700, t / 0.18)) * 0.5 + bp.p(r() * 2 - 1)) * envAD(t, 0.001, 0.035)), 0.5); } },
  gun_scatter: { peak: 0.9, reverb: 0.25, voices: 3, r: (sr, r) => { // wide boom: sub thump + broadband blast + rattling tail
    const lp = new Biquad('lp', 6000, 0.7, sr); const a = make(sr, 0.6, (t, i) => { if ((i & 31) === 0) lp.set(expInterp(7000, 400, Math.min(1, t / 0.3))); return softclip(lp.p(r() * 2 - 1) * 2.2) * envAD(t, 0.001, 0.08); });
    add(a, thump(sr, r, { dur: 0.5, f0: 140, f1: 42, fall: 0.05, decay: 0.12, noise: 0.4, lp: 300, drive: 3 }), 0.9);
    return add(a, crackle(sr, r, { dur: 0.4, rate: 120, decay: 0.12, hp: 3000, amp: 0.5 }), 1, Math.round(0.03 * sr)); } },
  gun_cannon: { peak: 0.9, reverb: 0.3, voices: 2, r: (sr, r) => { const a = add(new Float32Array(Math.round(0.65 * sr)), SFX.proj_fire.r(sr, r), 1); return add(a, thump(sr, r, { dur: 0.6, f0: 110, f1: 36, fall: 0.08, decay: 0.16, noise: 0.5, lp: 260, drive: 3 }), 1); } },
  beam_hum: { peak: 0.45, voices: 2, loop: true, r: (sr, r) => { // 1 s seamless loop: integer-Hz partials + 8 Hz flutter
    const os = [new Osc(sr, 'saw'), new Osc(sr, 'saw'), new Osc(sr, 'sine'), new Osc(sr, 'sine')]; const bp = new Biquad('bp', 900, 0.9, sr);
    const n = Math.round(sr); const b = new Float32Array(n); for (let i = 0; i < 2 * n; i++) { const t = i / sr; const fl = 0.7 + 0.3 * Math.sin(TAU * 8 * t); const y = bp.p(os[0].p(220) + os[1].p(221) * 0.8) * 0.6 * fl + os[2].p(110) * 0.35 + os[3].p(1760) * 0.05 * fl; if (i >= n) b[i - n] = y; }
    return b; } }, // first second warms the filter so the kept second loops seamlessly (all partials are whole Hz)
  beam_start: { peak: 0.6, reverb: 0.15, voices: 2, r: (sr, r) => { const o = new Osc(sr, 'saw'), bp = new Biquad('bp', 900, 2, sr); return add(make(sr, 0.3, (t, i) => { if ((i & 15) === 0) bp.set(expInterp(300, 2200, t / 0.3), 2); return bp.p(o.p(expInterp(110, 440, t / 0.3))) * envAHR(t, 0.02, 0.18, 0.1); }), click(sr, r, { dur: 0.03, hp: 3000 }), 0.7); } },
  beam_stop: { peak: 0.5, reverb: 0.2, voices: 2, r: (sr, r) => { const o = new Osc(sr, 'saw'), lp = new Biquad('lp', 2000, 1.5, sr); return make(sr, 0.35, (t, i) => { if ((i & 15) === 0) lp.set(expInterp(2400, 200, t / 0.35), 1.5); return lp.p(o.p(expInterp(330, 70, t / 0.35))) * envAD(t, 0.003, 0.1); }); } },
  gun_reload: { peak: 0.55, reverb: 0.12, voices: 2, r: (sr, r) => { // mag out (clack), slide (noise sweep), mag in + bolt (double clack)
    const clack = (f) => add(add(new Float32Array(Math.round(0.12 * sr)), click(sr, r, { dur: 0.05, hp: 1500, decay: 0.005 }), 1), bell(sr, r, { dur: 0.12, f, partials: [[1, 0.6, 1], [2.3, 0.5, 0.6], [4.1, 0.3, 0.4]], decay: 0.03 }), 0.6);
    const out = new Float32Array(Math.round(0.75 * sr)); add(out, clack(900), 1); const bp = new Biquad('bp', 3000, 1.5, sr);
    add(out, make(sr, 0.18, (t, i) => { if ((i & 15) === 0) bp.set(expInterp(2000, 5000, t / 0.18), 1.5); return bp.p(r() * 2 - 1) * Math.sin(Math.PI * t / 0.18) * 0.4; }), 1, Math.round(0.15 * sr));
    add(out, clack(1200), 1, Math.round(0.42 * sr)); add(out, clack(700), 0.9, Math.round(0.55 * sr)); return out; } },
  gun_overheat: { peak: 0.6, reverb: 0.2, voices: 1, r: (sr, r) => { const hp = new Biquad('hp', 2500, 0.7, sr); const a = make(sr, 1.0, (t) => hp.p(r() * 2 - 1) * envAHR(t, 0.05, 0.35, 0.5) * 0.7);
    for (let k = 0; k < 3; k++) { const o = new Osc(sr, 'square'), lp = new Biquad('lp', 2500, 0.7, sr); add(a, make(sr, 0.07, (t) => lp.p(o.p(1046)) * envAHR(t, 0.004, 0.04, 0.02) * 0.35), 1, Math.round(k * 0.12 * sr)); } return a; } },
  gun_dry: { peak: 0.4, voices: 2, r: (sr, r) => add(click(sr, r, { dur: 0.03, hp: 3500, decay: 0.002 }), click(sr, r, { dur: 0.03, hp: 1200, decay: 0.004 }), 0.6) },
  amb_crackle: { peak: 0.3, voices: 3, amb: true, r: (sr, r) => crackle(sr, r, { dur: 0.35, rate: 90, decay: 0.15, hp: 1800 }) },
  amb_drip: { peak: 0.3, reverb: 0.5, voices: 3, amb: true, r: (sr, r) => { const o = new Osc(sr, 'sine'); const f0 = 900 + r() * 700; return roomify(make(sr, 0.6, (t) => o.p(f0 * (1 + Math.min(t, 0.03) * 25)) * envAD(t, 0.001, 0.025)), sr, 0.45, 1.4); } },
  amb_tone: { peak: 0.2, reverb: 0.5, voices: 2, amb: true, r: (sr, r) => { const f = midi([74, 77, 81, 84, 86][Math.floor(r() * 5)]); return bell(sr, r, { dur: 2.5, f, partials: [[1, 1, 1], [2.01, 0.3, 0.7], [3.98, 0.12, 0.4]], decay: 0.9, attack: 0.15 }); } },
  amb_gust: { peak: 0.25, voices: 2, amb: true, r: (sr, r) => { const bp = new Biquad('bp', 400, 1.2, sr); return make(sr, 3.0, (t, i) => { if ((i & 63) === 0) bp.set(300 + 500 * Math.sin(Math.PI * t / 3), 1.2); return bp.p(r() * 2 - 1) * Math.sin(Math.PI * t / 3) ** 2; }); } },
  amb_clank: { peak: 0.25, reverb: 0.5, voices: 2, amb: true, r: (sr, r) => roomify(add(bell(sr, r, { dur: 0.9, f: 180 + r() * 80, partials: [[1, 0.5, 1], [2.43, 0.7, 0.6], [4.1, 0.5, 0.4], [6.6, 0.3, 0.2]], decay: 0.35 }), click(sr, r, { dur: 0.03, hp: 1500 }), 0.5), sr, 0.5, 1.5) },
};

/** Variants rendered per sound (different seeds) for natural repetition. */
export const VARIANTS = { gun_rifle: 3, gun_pistol: 3, gun_scatter: 2, footstep: 4, hit_click: 3, hit_body: 2, swing_light: 3, hit_metal: 3, amb_drip: 4, amb_tone: 4, amb_crackle: 3, hit_zap: 2, amb_clank: 2 };

export function renderSfx(name, sr = 44100, variant = 0) {
  const def = SFX[name]; if (!def) throw new Error('unknown sfx ' + name);
  const seed = (hash(name) + variant * 7919) >>> 0;
  const b = def.r(sr, rng(seed));
  if (def.loop) { normalize(b, def.peak); return b; } // loops keep their exact cycle; no fades
  return finish(b, sr, def.peak);
}
function hash(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export const SFX_NAMES = Object.keys(SFX);
