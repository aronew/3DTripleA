// Audio subsystem (owner: E). 100% synthesized: SFX recipes (sfx.js) are rendered to AudioBuffers once, music and
// ambience are generative WebAudio graphs (music.js). Event-driven via ctx.events; see src/audio/README.md.
import { SFX, SFX_NAMES, VARIANTS, renderSfx } from './sfx.js';
import { Music, Ambience, makeNoiseBuffer, makeImpulse } from './music.js';

const WEAPON_ELEMENT = { glaive: 'ember', hammer: 'void', arc_pistols: 'arc' };
const WEAPON_WEIGHT = { glaive: 1.0, hammer: 1.35, arc_pistols: 0.8 };
const BUS_KEYS = { music: 'musicVolume', sfx: 'sfxVolume', amb: 'ambienceVolume', ui: 'uiVolume' };
const perceptual = (v) => Math.pow(Math.max(0, Math.min(1, v ?? 1)), 1.7);
const tagHas = (tags, t) => !!tags && (tags.has ? tags.has(t) : tags.includes?.(t));
const isPlayer = (e) => e?.team === 'player' || e?.kind === 'player';
const posOf = (e) => e?.pos || e?.root?.position || null;
function h32(n) { n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
function strHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Build the mixer graph on any BaseAudioContext: buses → master → glue compressor → limiter → destination. */
export function buildMixer(ac) {
  const m = { ac };
  m.master = ac.createGain();
  m.comp = ac.createDynamicsCompressor(); m.comp.threshold.value = -16; m.comp.knee.value = 8; m.comp.ratio.value = 3; m.comp.attack.value = 0.006; m.comp.release.value = 0.18;
  m.limiter = ac.createDynamicsCompressor(); m.limiter.threshold.value = -2.5; m.limiter.knee.value = 0; m.limiter.ratio.value = 20; m.limiter.attack.value = 0.001; m.limiter.release.value = 0.08;
  m.out = ac.createGain(); m.out.gain.value = 0.92;
  m.master.connect(m.comp); m.comp.connect(m.limiter); m.limiter.connect(m.out); m.out.connect(ac.destination);
  m.buses = {};
  for (const k of ['music', 'sfx', 'amb', 'ui']) { const g = ac.createGain(); g.connect(m.master); m.buses[k] = g; }
  m.reverb = ac.createConvolver(); m.reverb.buffer = makeImpulse(ac); m.reverbReturn = ac.createGain(); m.reverbReturn.gain.value = 0.5;
  m.reverb.connect(m.reverbReturn); m.reverbReturn.connect(m.master);
  m.sfxVerb = ac.createGain(); m.sfxVerb.gain.value = 1; m.sfxVerb.connect(m.reverb);
  m.musicVerb = ac.createGain(); m.musicVerb.gain.value = 1; m.musicVerb.connect(m.reverb);
  m.noise = makeNoiseBuffer(ac);
  return m;
}

export class AudioSystem {
  constructor(ctx) {
    this.ctx = ctx; this.settings = ctx.settings; this.ac = null; this.mix = null; this.buffers = new Map(); this.voices = []; this.counter = 0;
    this.intensityTarget = 0; this.intensity = 0; this.lastCombat = -1e9; this.override = null; this.boss = false; this.theme = 'ember';
    this.hums = new Map(); this.beams = new Map(); this.heartNext = 0; this.queue = []; this._timer = null; this._unsub = []; this.enabled = true; this.muted = false;
    this._gesture = () => this.unlock();
    if (typeof window !== 'undefined') for (const ev of ['pointerdown', 'keydown', 'touchstart', 'mousedown']) window.addEventListener(ev, this._gesture, { capture: true, passive: true });
    this.settings?.onChange?.((k) => { if (k in INV_KEYS || k === 'masterVolume') this._applyVolumes(); });
  }
  get ready() { return !!this.ac && this.ac.state === 'running'; }
  /** Create/resume the AudioContext. Must run inside a user gesture (browsers block autoplay). */
  unlock() {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!this.ac) {
      try { this.ac = new AC({ latencyHint: 'interactive' }); } catch (e) { console.warn('[audio] no AudioContext', e); return; }
      this.mix = buildMixer(this.ac); this._applyVolumes();
      this.music = new Music(this.ac, this.mix.buses.music, { reverb: this.mix.musicVerb, noise: this.mix.noise, seed: 11 });
      this.amb = new Ambience(this.ac, this.mix.buses.amb, { noise: this.mix.noise, getBuffer: (n, v) => this._buffer(n, v, false), seed: 5 });
      // prioritized background render of every SFX buffer (a few per tick, keeps the main thread smooth)
      const first = ['ui_click', 'ui_hover', 'ui_confirm', 'swing_light', 'hit_click', 'hit_body', 'footstep', 'dash'];
      this.queue = [...first, ...SFX_NAMES.filter((n) => !first.includes(n))].flatMap((n) => Array.from({ length: VARIANTS[n] || 1 }, (_, v) => [n, v]));
      this._timer = setInterval(() => this._tick(), 50);
      this.music.setTheme(this.theme); this.music.start(); this.amb.setTheme(this.theme);
    }
    if (this.ac.state === 'suspended') this.ac.resume().catch(() => {});
    if (this.ac.state !== 'suspended' && typeof window !== 'undefined') for (const ev of ['pointerdown', 'keydown', 'touchstart', 'mousedown']) window.removeEventListener(ev, this._gesture, { capture: true });
  }
  _applyVolumes() {
    if (!this.mix) return; const t = this.ac.currentTime; const s = this.settings;
    this.mix.master.gain.setTargetAtTime(this.muted ? 0 : perceptual(s?.get?.('masterVolume') ?? 0.8), t, 0.03);
    for (const k in BUS_KEYS) this.mix.buses[k].gain.setTargetAtTime(perceptual(s?.get?.(BUS_KEYS[k]) ?? 0.8) * (k === 'music' ? 0.8 : 1), t, 0.03);
  }
  _buffer(name, variant = 0, sync = true) {
    const key = name + '#' + variant; let b = this.buffers.get(key);
    if (b || !this.ac) return b || null;
    if (!sync) return null;
    if (!SFX[name]) return null;
    const data = renderSfx(name, this.ac.sampleRate, variant); b = this.ac.createBuffer(1, data.length, this.ac.sampleRate); b.copyToChannel(data, 0);
    this.buffers.set(key, b); return b;
  }
  _tick() {
    if (!this.ac) return;
    // background buffer rendering
    const t0 = performance.now(); while (this.queue.length && performance.now() - t0 < 6) { const [n, v] = this.queue.shift(); this._buffer(n, v); }
    const now = this.ac.currentTime; const tSec = performance.now() / 1000;
    // combat intensity: decays after ~3.5 s without combat events; floor while enemies are alive nearby
    const w = this._world(); let alive = 0; if (w?.enemies) for (const e of w.enemies) if (e.alive !== false && !isPlayer(e)) alive++;
    if (tSec - this.lastCombat > 3.5) this.intensityTarget = Math.max(0, this.intensityTarget - 0.02); // ≈0.4/s
    let target = Math.max(this.intensityTarget, alive > 0 ? Math.min(0.55, 0.25 + alive * 0.05) : 0);
    if (this.override && tSec < this.override.until) target = this.override.value;
    this.intensity += (target - this.intensity) * 0.08;
    this.music?.setLayers(this.intensity, this.boss, now, 1.0);
    this.music?.schedule(now + 0.3); this.amb?.schedule(now + 0.5);
    // projectile hums follow their projectiles
    for (const [proj, v] of this.hums) {
      if (proj.alive === false || proj.dead || !v.alive) { this._stopVoice(v, 0.08); this.hums.delete(proj); continue; }
      const sp = this._spatial(proj.pos); v.gain.gain.setTargetAtTime(sp.gain * v.base, now, 0.05); v.pan.pan.setTargetAtTime(sp.pan, now, 0.05);
    }
    for (const [ent, b] of this.beams) if (!b.voice.alive || tSec - b.last > 0.15 || ent?.alive === false) this._endBeam(ent);
    // low-health heartbeat
    const p = w?.player; if (p && p.maxHp > 0 && p.alive !== false && p.hp / p.maxHp < 0.3 && now >= this.heartNext) {
      const r = p.hp / p.maxHp; this.play('heartbeat', { volume: 0.5 + (0.3 - r) * 1.5, bus: 'sfx' }); this.heartNext = now + 0.65 + r * 1.5;
    }
  }
  _world() { const sc = this.ctx.scenes?.current; return sc?.world || sc || null; }
  _listener() {
    const sc = this.ctx.scenes?.current; const p = sc?.world?.player?.pos || sc?.player?.pos; const cam = sc?.camera;
    let x = 0, z = 0, rx = 1, rz = 0;
    if (cam?.matrixWorld) { const e = cam.matrixWorld.elements; rx = e[0]; rz = e[2]; const L = Math.hypot(rx, rz) || 1; rx /= L; rz /= L; }
    if (p) { x = p.x; z = p.z; } else if (cam) { const e = cam.matrixWorld.elements; const fx = -e[8], fy = -e[9], fz = -e[10]; const k = fy < -0.05 ? -cam.position.y / fy : 15; x = cam.position.x + fx * k; z = cam.position.z + fz * k; }
    return { x, z, rx, rz };
  }
  /** Stereo pan + distance attenuation relative to the player (or camera ground target). */
  _spatial(pos) {
    if (!pos) return { gain: 1, pan: 0 };
    const L = this._listener(); const dx = pos.x - L.x, dz = pos.z - L.z; const d = Math.hypot(dx, dz);
    const pan = Math.max(-0.8, Math.min(0.8, (dx * L.rx + dz * L.rz) / 10));
    const gain = d < 4 ? 1 : 1 / Math.pow(1 + (d - 4) / 9, 1.6);
    return { gain: Math.max(0.04, gain), pan };
  }
  /**
   * Play a sound. opts: {volume=1, pitch=1, pos:{x,z}, bus:'sfx'|'ui'|'amb'|'music', reverb (send 0..1), delay (s),
   * variant, loop, detune (random ± fraction, deterministic per call)}. Returns a voice handle or null.
   */
  play(name, opts = {}) {
    if (!this.ac || this.ac.state !== 'running' || !this.enabled) return null;
    const def = SFX[name]; if (!def) return null;
    this.counter++;
    const nv = VARIANTS[name] || 1; const variant = opts.variant ?? (nv > 1 ? Math.floor(h32(this.counter * 31 + strHash(name)) * nv) : 0);
    const buf = this._buffer(name, variant); if (!buf) return null;
    const sp = opts.pos ? this._spatial(opts.pos) : { gain: 1, pan: opts.pan ?? 0 };
    if (sp.gain < 0.05 && !opts.important) return null;
    // voice limiting: per-sound and global (steal oldest)
    const limit = def.voices || 4; let same = 0; for (const v of this.voices) if (v.name === name) same++;
    if (same >= limit) { const old = this.voices.find((v) => v.name === name); if (old) this._stopVoice(old, 0.02); }
    if (this.voices.length >= 40) this._stopVoice(this.voices[0], 0.02);
    const ac = this.ac, t = ac.currentTime + (opts.delay || 0);
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = !!(opts.loop || def.loop);
    const jitter = opts.detune ?? 0.04; const rnd = h32(this.counter * 7919 + 17) * 2 - 1;
    src.playbackRate.value = Math.max(0.25, (opts.pitch ?? 1) * (1 + rnd * jitter));
    const gain = ac.createGain(); const base = (opts.volume ?? 1); gain.gain.value = base * sp.gain;
    const pan = ac.createStereoPanner(); pan.pan.value = sp.pan;
    src.connect(gain); gain.connect(pan);
    const bus = this.mix.buses[opts.bus || (def.ui ? 'ui' : def.amb ? 'amb' : 'sfx')] || this.mix.buses.sfx; pan.connect(bus);
    const rv = opts.reverb ?? def.reverb ?? 0; let send = null; if (rv > 0) { send = ac.createGain(); send.gain.value = rv; pan.connect(send); send.connect(this.mix.sfxVerb); }
    const v = { name, src, gain, pan, send, base, alive: true, t };
    src.onended = () => { v.alive = false; const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); try { pan.disconnect(); send?.disconnect(); } catch {} };
    src.start(t); this.voices.push(v);
    return { stop: (fade = 0.05) => this._stopVoice(v, fade), voice: v };
  }
  _stopVoice(v, fade = 0.05) { if (!v || !v.alive) return; v.alive = false; const t = this.ac.currentTime; try { v.gain.gain.cancelScheduledValues(t); v.gain.gain.setValueAtTime(v.gain.gain.value, t); v.gain.gain.linearRampToValueAtTime(0, t + fade); v.src.stop(t + fade + 0.01); } catch {} const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); }
  /** Force music intensity 0..1 for `hold` seconds (default: until cleared with setIntensity(null)). */
  setIntensity(x, hold = 1e9) { this.override = x == null ? null : { value: Math.max(0, Math.min(1, x)), until: performance.now() / 1000 + hold }; }
  setBoss(on) { this.boss = !!on; }
  setTheme(name) { this.theme = name; this.music?.setTheme(name); this.amb?.setTheme(name); }
  setMuted(m) { this.muted = !!m; this._applyVolumes(); }
  list() { return SFX_NAMES.slice(); }
  stats() { return { state: this.ac?.state || 'locked', voices: this.voices.length, buffers: this.buffers.size, pending: this.queue.length, intensity: +this.intensity.toFixed(3), boss: this.boss, theme: this.theme }; }
  _endBeam(entity) { const b = this.beams.get(entity); if (!b) return; this.beams.delete(entity); if (b.voice.alive) { this._stopVoice(b.voice, 0.08); this.play('beam_stop', { pos: isPlayer(entity) ? null : posOf(entity), volume: 0.6 }); } }
  _combat(amount) { this.lastCombat = performance.now() / 1000; this.intensityTarget = Math.min(1, this.intensityTarget + amount); }

  // ------------------------------------------------------------------ event → sound design
  subscribe(events) {
    const on = (n, f) => this._unsub.push(events.on(n, (p) => { try { f(p || {}); } catch (e) { console.error('[audio]', n, e); } }));
    on('swing', ({ entity, weapon, attackId = '', arc = {} }) => {
      const heavy = /heavy|_h\d|special|charge|slam/i.test(attackId); const pl = isPlayer(entity); const pos = posOf(entity);
      const wid = typeof weapon === 'string' ? weapon : weapon?.id || ''; const element = (typeof weapon === 'object' && weapon?.element) || WEAPON_ELEMENT[wid] || (/ember|molten|forge/.test(wid) ? 'ember' : 'physical');
      const weight = typeof weapon === 'object' && weapon?.weight != null ? weapon.weight : WEAPON_WEIGHT[wid] ?? 0.85 + (strHash(wid) % 30) / 100;
      const combo = +(attackId.match(/(\d)/)?.[1] || 1); const pitch = (heavy ? 0.95 : 1.12 - combo * 0.05) / Math.max(0.6, weight) * (pl ? 1 : 0.8);
      this.play(heavy || (arc.radius ?? 2) > 3 ? 'swing_heavy' : 'swing_light', { pos: pl ? null : pos, pitch, volume: pl ? 0.8 : 0.55 });
      if (element === 'ember') this.play('swing_ember', { pos: pl ? null : pos, volume: 0.55, pitch });
      else if (element === 'void') this.play('hit_void', { pos: pl ? null : pos, volume: 0.25, pitch: pitch * 1.4 });
      if (!pl) this._combat(0.04);
    });
    on('hit', ({ target, hit = {}, result = {}, point }) => {
      const pos = point || posOf(target); const element = hit.element || 'physical'; const tags = hit.tags;
      const dot = tagHas(tags, 'dot') || tagHas(tags, 'status') || tagHas(tags, 'tick');
      const heavy = tagHas(tags, 'heavy') || (hit.hitstop ?? 0) >= 0.07 || (hit.poiseDamage ?? 0) >= 40; const vp = isPlayer(target);
      this._combat(heavy ? 0.2 : 0.12);
      const layer = { ember: 'hit_sizzle', arc: 'hit_zap', void: 'hit_void' }[element];
      if (dot) { if (layer) this.play(layer, { pos, volume: 0.25, pitch: 1.3 }); return; }
      if (result.blocked) { this.play('hit_metal', { pos, volume: 0.9, pitch: 1.25 }); this.play('hit_click', { pos, volume: 0.8 }); return; }
      const v = heavy ? 1 : 0.75; const p = heavy ? 0.85 : 1;
      this.play('hit_click', { pos, volume: v, pitch: p * 1.05 });
      this.play('hit_body', { pos, volume: v * (vp ? 0.7 : 0.9), pitch: p });
      if (layer) this.play(layer, { pos, volume: 0.7 * v });
      else if (target?.armor > 0 || target?.kind === 'boss') this.play('hit_metal', { pos, volume: 0.35 * v, pitch: 0.9 });
      if (heavy) this.play('heavy_boom', { pos, volume: 0.75 });
      if (hit.crit) this.play('crit_chime', { pos, volume: 0.65, detune: 0.01 });
      if (result.killed && !vp) this.play('kill_burst', { pos, volume: 0.85, delay: 0.02 });
    });
    on('player:damaged', ({ hit = {} } = {}) => { this.play('hurt', { volume: 0.9 }); this._combat(0.15); });
    on('player:death', () => { this.play('boss_phase', { volume: 0.6, pitch: 0.7 }); this.setIntensity(0, 4); });
    on('death', ({ entity }) => {
      const pos = posOf(entity); if (isPlayer(entity)) return;
      if (entity?.kind === 'boss') { this.play('explosion', { pos, volume: 1, important: true }); this.play('boss_phase', { volume: 0.7, pitch: 0.8, delay: 0.25 }); this.setBoss(false); this.setIntensity(0.2, 6); }
      else this.play('death_enemy', { pos, volume: 0.7 });
    });
    on('telegraph', ({ entity, shape = {}, kind, attackClass }) => {
      const cls = attackClass || kind || classify(entity, shape); const boss = entity?.kind === 'boss'; const pos = posOf(entity) || shape;
      const name = boss && cls !== 'cast' && cls !== 'charge' ? 'bark_boss' : { charge: 'bark_charge', cast: 'bark_cast', slam: 'bark_slam', melee: 'bark_melee' }[cls] || 'bark_melee';
      this.play(name, { pos, volume: 0.65, pitch: boss ? 0.8 : 1, important: boss }); this._combat(0.08);
    });
    on('dash', ({ entity }) => { const pl = isPlayer(entity); this.play('dash', { pos: pl ? null : posOf(entity), volume: pl ? 0.8 : 0.5 }); });
    on('footstep', ({ entity, pos }) => { const pl = isPlayer(entity); const big = entity?.kind === 'boss'; this.play('footstep', { pos: pl ? null : pos || posOf(entity), volume: pl ? 0.45 : big ? 0.9 : 0.25, pitch: big ? 0.5 : pl ? 1 : 0.85 }); });
    on('projectile:spawn', ({ proj }) => {
      if (!proj) return; const vis = typeof proj.visual === 'string' ? proj.visual : proj.visual?.kind || ''; const enemy = proj.team === 'enemy' || !isPlayer(proj.owner || proj.attacker);
      const arc = /arc|bolt/.test(vis); this.play(arc ? 'proj_fire_arc' : 'proj_fire', { pos: proj.pos, volume: 0.7 });
      if (enemy && proj.pos && this.hums.size < 4) { const h = this.play('proj_hum', { pos: proj.pos, volume: 0.3, loop: true, pitch: arc ? 1.6 : 1 }); if (h) this.hums.set(proj, h.voice); }
    });
    on('projectile:impact', ({ proj, point }) => {
      const h = this.hums.get(proj); if (h) { this._stopVoice(h, 0.05); this.hums.delete(proj); }
      const pos = point || proj?.pos; const big = (proj?.aoe || proj?.radius || 0) > 1 || proj?.explode;
      this.play(big ? 'explosion' : 'hit_click', { pos, volume: big ? 0.8 : 0.6, pitch: big ? 1.2 : 1 });
    });
    on('projectile:expire', ({ proj }) => { const h = this.hums.get(proj); if (h) { this._stopVoice(h, 0.1); this.hums.delete(proj); } });
    on('status:apply', ({ target, id }) => { const n = { burn: 'status_burn', shock: 'status_shock', corrode: 'status_corrode' }[String(id).toLowerCase()]; if (n) this.play(n, { pos: posOf(target), volume: 0.6 }); });
    on('pickup', () => this.play('pickup', { volume: 0.8 }));
    on('loot:drop', ({ pos }) => this.play('loot_drop', { pos, volume: 0.7 }));
    on('player:heal', () => this.play('heal', { volume: 0.8 })); on('heal', () => this.play('heal', { volume: 0.8 }));
    on('boss:phase', ({ boss }) => { this.play('boss_phase', { pos: posOf(boss), volume: 0.9, important: true }); this.setBoss(true); this._combat(1); });
    on('room:clear', () => { this.play('room_clear', { volume: 0.8 }); this.intensityTarget = 0; this.setIntensity(0, 3); });
    for (const [ev, n] of [['ui:click', 'ui_click'], ['ui:hover', 'ui_hover'], ['ui:confirm', 'ui_confirm'], ['ui:back', 'ui_back'], ['ui:open', 'ui_confirm'], ['ui:close', 'ui_back']]) on(ev, () => this.play(n));
    // ---- guns: distinct archetypes; beams hold a looping hum per entity until fire stops for > 0.15 s
    on('gun:fire', ({ entity, kind = 'rifle', muzzle, weapon }) => {
      const pl = isPlayer(entity); const pos = pl ? null : muzzle || posOf(entity); const v = pl ? 0.85 : 0.6;
      if (kind === 'beam') {
        let b = this.beams.get(entity);
        if (!b || !b.voice.alive) { this.play('beam_start', { pos, volume: v * 0.8 }); const h = this.play('beam_hum', { pos, volume: v * 0.55, loop: true, detune: 0, important: pl }); if (h) { b = { voice: h.voice, last: 0 }; this.beams.set(entity, b); } }
        if (b) b.last = performance.now() / 1000;
      } else this.play({ scatter: 'gun_scatter', pistol: 'gun_pistol', cannon: 'gun_cannon', launcher: 'gun_cannon' }[kind] || 'gun_rifle', { pos, volume: v, detune: 0.05 });
      if (!pl) this._combat(0.03);
    });
    on('gun:beam:stop', ({ entity }) => this._endBeam(entity));
    on('gun:reload', ({ entity }) => this.play('gun_reload', { pos: isPlayer(entity) ? null : posOf(entity), volume: 0.7 }));
    on('gun:overheat', ({ entity }) => this.play('gun_overheat', { pos: isPlayer(entity) ? null : posOf(entity), volume: 0.8 }));
    on('gun:dry', ({ entity }) => this.play('gun_dry', { pos: isPlayer(entity) ? null : posOf(entity), volume: 0.7 }));
    on('gun:lastRound', () => this.play('pickup', { volume: 0.6, pitch: 0.6 }));
    on('reload:perfect', () => this.play('crit_chime', { volume: 0.6, pitch: 1.2 }));
    on('reload:jam', () => { this.play('gun_dry', { volume: 0.8 }); this.play('hit_metal', { volume: 0.4, pitch: 0.8 }); });
    on('player:perfectDash', () => this.play('ui_confirm', { volume: 0.7, pitch: 0.8, bus: 'sfx' }));
    on('dash:refund', () => this.play('ui_hover', { volume: 0.6, pitch: 1.4, bus: 'sfx' }));
    on('enemy:blink', ({ entity }) => this.play('bark_cast', { pos: posOf(entity), volume: 0.4, pitch: 1.5 }));
    on('boss:punish', () => this.play('ui_confirm', { volume: 0.6, pitch: 0.6, bus: 'sfx' }));
    on('audio:play', ({ name, ...opts }) => this.play(name, opts));
    on('scene:entered', ({ name, params = {} }) => {
      if (typeof window !== 'undefined' && window.__game && !window.__game.audio) window.__game.audio = this;
      const planet = String(params.planet || '').toLowerCase();
      const theme = name === 'dungeon' ? (['kharon', 'ilyth', 'varn'].find((p) => planet.includes(p)) || 'kharon') : name === 'lab' ? 'kharon' : 'ember';
      this.setBoss(false); this.intensityTarget = 0; this.setTheme(theme);
      for (const v of [...this.hums.values()]) this._stopVoice(v, 0.1); this.hums.clear(); for (const e of [...this.beams.keys()]) this._endBeam(e);
    });
  }
  dispose() { this._unsub.forEach((f) => f()); clearInterval(this._timer); try { this.ac?.close(); } catch {} }
}
const INV_KEYS = { musicVolume: 1, sfxVolume: 1, ambienceVolume: 1, uiVolume: 1 };

/** Guess a telegraph's attack class from its shape when gameplay doesn't specify one. */
export function classify(entity, shape) {
  const t = shape?.type; const p = entity?.pos;
  const far = p && shape?.x != null ? Math.hypot(shape.x - p.x, shape.z - p.z) > 2.5 : false;
  if (t === 'line' || t === 'rect' || t === 'capsule') return 'charge';
  if (far) return 'cast';
  if (t === 'ring' || (t === 'circle' && (shape.r ?? 0) >= 2.5)) return 'slam';
  return 'melee';
}

export default function install(ctx) {
  const audio = new AudioSystem(ctx); ctx.audio = audio;
  if (ctx.events) audio.subscribe(ctx.events);
  return audio;
}
