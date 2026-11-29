// Generative score + ambience beds, built from WebAudio nodes (works on AudioContext and OfflineAudioContext).
// Music = 3 layers on a shared harmonic clock: explore (pads, sub drone, sparse bells), combat (pulse bass, toms, hats,
// staccato ostinato) and boss (formant choir, war drums, brass stabs). Layer gains are cross-faded by intensity.
import { rng } from './dsp.js';

export const THEMES = {
  ember: { root: 45, scale: [0, 2, 3, 5, 7, 8, 10], prog: [0, 5, 3, 4], bpm: 72, bright: 1.0 }, // A aeolian — The Last Ember
  kharon: { root: 38, scale: [0, 1, 3, 5, 7, 8, 10], prog: [0, 1, 5, 6], bpm: 84, bright: 0.85 }, // D phrygian — forge
  ilyth: { root: 42, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 3, 6, 4], bpm: 76, bright: 1.25 }, // F# dorian — glass tide
  varn: { root: 35, scale: [0, 1, 3, 5, 6, 8, 10], prog: [0, 1, 5, 3], bpm: 68, bright: 0.75 }, // B locrian — eclipse
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function makeNoiseBuffer(ac, seconds = 2, seed = 99) {
  const r = rng(seed); const b = ac.createBuffer(1, Math.round(ac.sampleRate * seconds), ac.sampleRate); const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; return b;
}
/** Procedural stereo reverb impulse (decaying filtered noise). */
export function makeImpulse(ac, seconds = 2.6, decay = 2.4, seed = 7) {
  const r = rng(seed); const n = Math.round(ac.sampleRate * seconds); const b = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += 0.35 * ((r() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - t, decay) * (i < 40 ? i / 40 : 1); } }
  return b;
}

export class Music {
  constructor(ac, out, { reverb = null, noise = null, seed = 1 } = {}) {
    this.ac = ac; this.out = out; this.noise = noise || makeNoiseBuffer(ac); this.r = rng(seed);
    this.theme = THEMES.ember; this.themeName = 'ember';
    this.layers = {};
    for (const k of ['explore', 'combat', 'boss']) { const g = ac.createGain(); g.gain.value = k === 'explore' ? 1 : 0; g.connect(out); this.layers[k] = g; }
    this.verbSend = ac.createGain(); this.verbSend.gain.value = 0.35; if (reverb) this.verbSend.connect(reverb);
    // tempo-synced feedback delay for bells
    this.delay = ac.createDelay(2); this.fb = ac.createGain(); this.fb.gain.value = 0.38; this.dlp = ac.createBiquadFilter(); this.dlp.frequency.value = 2400;
    this.delay.connect(this.dlp); this.dlp.connect(this.fb); this.fb.connect(this.delay); this.dlp.connect(this.layers.explore); this.dlp.connect(this.verbSend);
    this.intensity = 0; this.target = 0; this.boss = false; this.enabled = true;
    this.step = 0; this.nextT = 0; this.chord = [0, 2, 4]; this.chordIdx = 0; this.running = false;
  }
  setTheme(name) { if (!THEMES[name] || name === this.themeName) return; this.themeName = name; this.theme = THEMES[name]; }
  start(t = this.ac.currentTime + 0.05) { this.running = true; this.nextT = t; this.step = 0; }
  stop() { this.running = false; }
  get dt16() { return 60 / this.theme.bpm / 4; }
  setLayers(intensity, boss, t = this.ac.currentTime, tc = 1.2) {
    this.intensity = intensity; this.boss = boss;
    const i = Math.max(0, Math.min(1, intensity));
    this.layers.explore.gain.setTargetAtTime(boss ? 0.25 : 1 - 0.65 * i, t, tc);
    this.layers.combat.gain.setTargetAtTime(boss ? 0.55 : Math.pow(i, 0.8), t, tc);
    this.layers.boss.gain.setTargetAtTime(boss ? 1 : 0, t, tc * 1.5);
  }
  /** Schedule all notes up to time `until` (call regularly with currentTime + lookahead). */
  schedule(until) {
    if (!this.running) return;
    this.delay.delayTime.setValueAtTime(this.dt16 * 3, this.ac.currentTime);
    while (this.nextT < until) { this._step(this.step, this.nextT); this.nextT += this.dt16; this.step++; }
  }
  _deg(d, oct = 0) { const s = this.theme.scale; const o = Math.floor(d / s.length); return this.theme.root + s[((d % s.length) + s.length) % s.length] + 12 * (o + oct); }
  _step(step, t) {
    const T = this.theme, r = this.r, bar16 = 16, chordLen = 32;
    if (step % chordLen === 0) {
      const d = T.prog[(step / chordLen) % T.prog.length]; this.chord = [d, d + 2, d + 4, d + 6]; const dur = chordLen * this.dt16;
      // explore: pad + sub drone
      this._pad(t, dur, this.chord.slice(0, 3).map((x) => this._deg(x, 1)), this.layers.explore, 0.05);
      this._sub(t, dur, hz(this._deg(d, 0)), this.layers.explore, 0.11);
      if (this.boss) { this._choir(t, dur, this.chord.slice(0, 3).map((x) => this._deg(x, 1)), 0.05); this._brass(t, this.chord.map((x) => this._deg(x, 0)).slice(0, 3)); }
    }
    const combatOn = this.intensity > 0.03 || this.boss;
    const s16 = step % bar16;
    // sparse bells (explore)
    if (step % 2 === 0 && r() < 0.11) this._bell(t, hz(this._deg(this.chord[Math.floor(r() * 4)] + (r() < 0.3 ? 7 : 0), 2)), 0.06);
    if (combatOn) {
      const L = this.layers.combat;
      const bassPat = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1];
      if (step % 2 === 0 && bassPat[(step / 2) % 16]) this._bass(t, hz(this._deg(this.chord[0], -1)), L, s16 === 0 ? 0.2 : 0.14);
      if (s16 === 0 || s16 === 8) this._tom(t, 62, L, 0.5); if (s16 === 6 || s16 === 14) this._tom(t, 92, L, 0.28); if (s16 === 11) this._tom(t, 120, L, 0.2);
      this._hat(t, L, s16 % 4 === 2 ? 0.07 : 0.03);
      const arp = [0, 1, 2, 1, 3, 2, 1, 2]; if (step % 2 === 0) this._stacc(t, hz(this._deg(this.chord[arp[(step / 2) % 8]], 1)), L, 0.035);
    }
    if (this.boss) {
      const L = this.layers.boss;
      if (s16 % 4 === 0) this._tom(t, 48, L, 0.7, 0.5);
      if (s16 === 14 || s16 === 15) this._tom(t, 70, L, 0.35);
    }
  }
  // ---- voices (each note = short-lived nodes, auto-collected)
  _env(g, t, a, peak, hold, rel) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel); }
  _pad(t, dur, notes, out, vol) {
    const ac = this.ac; const lp = ac.createBiquadFilter(); lp.frequency.setValueAtTime(380 * this.theme.bright, t); lp.frequency.linearRampToValueAtTime(900 * this.theme.bright, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(420 * this.theme.bright, t + dur + 2); lp.Q.value = 0.8;
    const g = ac.createGain(); this._env(g, t, 1.6, vol, dur - 1.6, 2.6); lp.connect(g); g.connect(out); g.connect(this.verbSend);
    const end = t + dur + 2.8;
    for (const n of notes) for (const det of [-7, 6]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = det; o.connect(lp); o.start(t); o.stop(end); }
  }
  _sub(t, dur, f, out, vol) { const ac = this.ac, o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; this._env(g, t, 1.0, vol, dur - 1, 1.5); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 1.6); }
  _bell(t, f, vol) {
    const ac = this.ac, o = ac.createOscillator(), m = ac.createOscillator(), mg = ac.createGain(), g = ac.createGain();
    o.frequency.value = f; m.frequency.value = f * 2.76; mg.gain.setValueAtTime(f * 1.2, t); mg.gain.exponentialRampToValueAtTime(1, t + 1.2);
    m.connect(mg); mg.connect(o.frequency); this._env(g, t, 0.004, vol, 0, 2.2); o.connect(g); g.connect(this.layers.explore); g.connect(this.delay); g.connect(this.verbSend);
    o.start(t); m.start(t); o.stop(t + 2.4); m.stop(t + 2.4);
  }
  _bass(t, f, out, vol) {
    const ac = this.ac, o = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = f;
    lp.Q.value = 4; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(140, t + 0.18);
    this._env(g, t, 0.005, vol, 0.05, 0.18); o.connect(lp); lp.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
  }
  _tom(t, f, out, vol, boom = 0) {
    const ac = this.ac, o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(f * 2.2, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    this._env(g, t, 0.002, vol, 0, 0.35 + boom); o.connect(g); g.connect(out); if (boom) g.connect(this.verbSend); o.start(t); o.stop(t + 0.5 + boom);
    const n = ac.createBufferSource(); n.buffer = this.noise; n.playbackRate.value = 0.7; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 6; bp.Q.value = 1; const ng = ac.createGain();
    this._env(ng, t, 0.001, vol * 0.35, 0, 0.06); n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t, this.r() * 1.5); n.stop(t + 0.15);
  }
  _hat(t, out, vol) {
    const ac = this.ac, n = ac.createBufferSource(); n.buffer = this.noise; const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000; const g = ac.createGain();
    this._env(g, t, 0.001, vol, 0, 0.035); n.connect(hp); hp.connect(g); g.connect(out); n.start(t, this.r() * 1.5); n.stop(t + 0.08);
  }
  _stacc(t, f, out, vol) {
    const ac = this.ac, lp = ac.createBiquadFilter(), g = ac.createGain(); lp.type = 'bandpass'; lp.frequency.value = f * 3; lp.Q.value = 1.2;
    this._env(g, t, 0.006, vol, 0.03, 0.1); lp.connect(g); g.connect(out); g.connect(this.verbSend);
    for (const det of [-8, 8]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; o.connect(lp); o.start(t); o.stop(t + 0.2); }
  }
  _choir(t, dur, notes, vol) {
    const ac = this.ac, g = ac.createGain(); this._env(g, t, 2.0, vol, dur - 2, 2.5); g.connect(this.layers.boss); g.connect(this.verbSend);
    const forms = [[700, 8, 1], [1150, 10, 0.5], [2800, 12, 0.2]]; const fs = forms.map(([f, q, a]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const fg = ac.createGain(); fg.gain.value = a * 3; b.connect(fg); fg.connect(g); return b; });
    for (const n of notes) for (const det of [-10, 0, 11]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = det; for (const b of fs) o.connect(b); o.start(t); o.stop(t + dur + 2.6); }
  }
  _brass(t, notes) {
    const ac = this.ac, lp = ac.createBiquadFilter(), g = ac.createGain(); lp.Q.value = 2; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(2200, t + 0.12); lp.frequency.exponentialRampToValueAtTime(500, t + 1.2);
    this._env(g, t, 0.04, 0.06, 0.4, 0.9); lp.connect(g); g.connect(this.layers.boss); g.connect(this.verbSend);
    for (const n of notes) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.connect(lp); o.start(t); o.stop(t + 1.5); }
  }
}

/** Ambience beds per theme: continuous filtered-noise / drone layers + randomly scheduled one-shots. */
export class Ambience {
  constructor(ac, out, { noise = null, getBuffer = () => null, seed = 3 } = {}) { this.ac = ac; this.out = out; this.noise = noise || makeNoiseBuffer(ac); this.getBuffer = getBuffer; this.r = rng(seed); this.nodes = []; this.bed = null; this.theme = null; this.nextShot = 0; }
  setTheme(name, t = this.ac.currentTime) {
    if (name === this.theme) return; this.theme = name;
    if (this.bed) { const old = this.bed; old.gain.setTargetAtTime(0.0001, t, 0.6); const ns = this.nodes; setTimeoutSafe(() => { for (const n of ns) { try { n.stop?.(); n.disconnect(); } catch {} } }, 3000); }
    this.nodes = []; if (!name) { this.bed = null; return; }
    const ac = this.ac, bed = ac.createGain(); bed.gain.setValueAtTime(0.0001, t); bed.gain.setTargetAtTime(1, t, 1.0); bed.connect(this.out); this.bed = bed;
    const noise = (type, f, q, vol, lfoRate = 0, lfoDepth = 0, rate = 1) => {
      const n = ac.createBufferSource(); n.buffer = this.noise; n.loop = true; n.playbackRate.value = rate; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = vol;
      n.connect(fl); fl.connect(g); g.connect(bed); n.start(t, this.r()); this.nodes.push(n, fl, g);
      if (lfoRate) { const l = ac.createOscillator(); l.frequency.value = lfoRate; const lg = ac.createGain(); lg.gain.value = lfoDepth; l.connect(lg); lg.connect(fl.frequency); l.start(t); this.nodes.push(l, lg); }
      return g;
    };
    const tone = (f, vol, type = 'sine', trem = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; const g = ac.createGain(); g.gain.value = vol; o.connect(g); g.connect(bed); o.start(t); this.nodes.push(o, g); if (trem) { const l = ac.createOscillator(); l.frequency.value = trem; const lg = ac.createGain(); lg.gain.value = vol * 0.6; l.connect(lg); lg.connect(g.gain); l.start(t); this.nodes.push(l, lg); } };
    if (name === 'kharon') { noise('lowpass', 110, 0.7, 0.9, 0.07, 30, 0.5); noise('bandpass', 700, 0.8, 0.05, 0.13, 250); tone(41, 0.05, 'sine', 0.11); }
    else if (name === 'ilyth') { noise('highpass', 3200, 0.5, 0.025, 0.05, 900); noise('lowpass', 260, 0.7, 0.18, 0.09, 80); tone(hz(66), 0.012, 'sine', 0.2); tone(hz(73), 0.008, 'sine', 0.13); }
    else if (name === 'varn') { noise('bandpass', 500, 1.4, 0.22, 0.05, 320); noise('bandpass', 1400, 2, 0.05, 0.08, 600); tone(55, 0.07, 'sine', 0.07); tone(82.6, 0.035, 'sine', 0.05); }
    else { noise('lowpass', 420, 0.8, 0.14, 0.04, 90); tone(50, 0.05); tone(100, 0.025); tone(150, 0.012, 'sine', 0.3); }
    this.nextShot = t + 1;
  }
  /** Schedule ambience one-shots up to `until`. */
  schedule(until) {
    if (!this.bed) return;
    const SHOTS = { kharon: [['amb_crackle', 0.35, 1.2, 0.9], ['amb_clank', 4, 9, 0.6]], ilyth: [['amb_drip', 0.6, 2.2, 0.8], ['amb_tone', 4, 10, 0.7]], varn: [['amb_gust', 3, 7, 0.9], ['amb_tone', 7, 14, 0.4]], ember: [['amb_clank', 3, 8, 0.5], ['amb_crackle', 2, 6, 0.3]] }[this.theme] || [];
    while (this.nextShot < until && SHOTS.length) {
      const [name, a, b, vol] = SHOTS[Math.floor(this.r() * SHOTS.length)];
      const buf = this.getBuffer(name, Math.floor(this.r() * 4));
      if (buf) { const ac = this.ac, s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = 0.9 + this.r() * 0.2; const g = ac.createGain(); g.gain.value = vol * (0.6 + this.r() * 0.4); const p = ac.createStereoPanner(); p.pan.value = this.r() * 1.6 - 0.8; s.connect(g); g.connect(p); p.connect(this.bed); s.start(this.nextShot); }
      this.nextShot += a + this.r() * (b - a) / SHOTS.length;
    }
  }
}
function setTimeoutSafe(fn, ms) { try { setTimeout(fn, ms); } catch {} }
