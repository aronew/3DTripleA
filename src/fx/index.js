// Combat VFX subsystem (owner: E). Event-driven: gameplay emits semantic events on ctx.events, this module renders
// them. All effects are pooled, procedural (shaders + instanced geometry), and allocation-free per frame.
// See src/fx/README.md for the consumed event contract.
import * as THREE from 'three';
import { ParticleSystem, KIND } from './particles.js';
import { CardPool } from './cards.js';
import { SwingTrails } from './trails.js';
import { Telegraphs } from './telegraphs.js';
import { Projectiles, projPos } from './projectiles.js';
import { DamageNumbers } from './damageNumbers.js';
import { GunLines } from './guns.js';
import { frand, fseed } from './util.js';

const FIXED_DT = 1 / 60;
const col = (h) => new THREE.Color(h);
export const PALETTE = {
  playerCore: col('#eafcff'), playerEdge: col('#3fe3ff'),
  emberCore: col('#ffe2b8'), emberEdge: col('#ff7a1a'),
  enemyCore: col('#ffb27a'), enemyEdge: col('#c8321f'),
  arcCore: col('#f0ffff'), arcEdge: col('#5fd8ff'),
  voidCore: col('#f2dcff'), voidEdge: col('#9b4dff'),
  emberSecondary: col('#ff9a52').lerp(col('#3fe3ff'), 0.35), voidSecondary: col('#9b6dff').lerp(col('#3fe3ff'), 0.4),
  gold: col('#ffd36b'), white: col('#ffffff'), crimson: col('#d2243a'), orange: col('#ff7a1a'),
};
// spark RGB per element (linear-ish, multiplied by HDR intensity in shader)
const ELEM = {
  physical: { spark: [1.0, 0.72, 0.42], flash: '#ffe9cc', flash2: '#ffffff', ring: '#ffd0a0', tint: 0xffffff },
  ember: { spark: [1.0, 0.42, 0.1], flash: '#ff8a2a', flash2: '#fff0d0', ring: '#ff7a1a', tint: 0xffa060 },
  arc: { spark: [0.35, 0.85, 1.0], flash: '#7fe8ff', flash2: '#ffffff', ring: '#3fe3ff', tint: 0xb0f4ff },
  void: { spark: [0.62, 0.32, 1.0], flash: '#b07aff', flash2: '#f4e6ff', ring: '#9b4dff', tint: 0xd0a0ff },
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _gm = new THREE.Vector3(), _gb = new THREE.Vector3();
const tagHas = (tags, t) => !!tags && (tags.has ? tags.has(t) : tags.includes?.(t));
const posOf = (e) => e?.pos || e?.root?.position || null;
const heightOf = (e) => e?.rig?.height || (e?.kind === 'boss' ? 4 : 1.7);
const isPlayer = (e) => e?.team === 'player' || e?.kind === 'player';
// weapon id → element; refreshed from A's weapon defs at install when available (dynamic import, failure tolerated)
export const WEAPON_ELEMENT = { glaive: 'ember', hammer: 'void', arc_pistols: 'arc' };
const elementOfWeapon = (w) => (w && typeof w === 'object' ? w.element || w.def?.element : typeof w === 'string' ? WEAPON_ELEMENT[w] || (/ember|molten|forge/.test(w) ? 'ember' : null) : null) || 'physical';

export class FX {
  constructor(ctx) {
    this.ctx = ctx; this.settings = ctx.settings; this.time = 0; this.root = new THREE.Group(); this.root.name = 'fx.root';
    this.scene = null; this.camera = null; this.autoUpdate = true; this._ticks = 0; this._last = 0; this._unsub = [];
    const lowQ = this.settings?.get?.('quality') === 'low';
    this.density = lowQ ? 0.5 : 1;
    this.add = new ParticleSystem(lowQ ? 1536 : 3072, { additive: true, renderOrder: 26 });
    this.dust = new ParticleSystem(512, { additive: false, renderOrder: 18 });
    this.cards = {
      flash: new CardPool('flash', 'billboard', 16, { renderOrder: 28 }),
      slash: new CardPool('slash', 'billboard', 12, { renderOrder: 27 }),
      ring: new CardPool('ring', 'ground', 12, { renderOrder: 19 }),
      scorch: new CardPool('scorch', 'ground', 8, { renderOrder: 17 }),
      arc: new CardPool('arc', 'billboard', 16, { renderOrder: 27 }),
      ghost: new CardPool('ghost', 'upright', 9, { renderOrder: 21 }),
      streak: new CardPool('streak', 'ground', 6, { renderOrder: 18 }),
      orb: new CardPool('orb', 'billboard', 24, { renderOrder: 23 }),
    };
    this.trails = new SwingTrails(10);
    this.telegraphs = new Telegraphs(24);
    this.projectiles = new Projectiles(this.cards, 24);
    this.guns = new GunLines(20);
    this.numbers = new DamageNumbers(typeof document !== 'undefined' ? (ctx.canvas?.parentElement || document.body) : null);
    this.lights = [0, 1].map(() => { const l = new THREE.PointLight(0xff8a3a, 0, 7, 2); l.userData.life = 0; l.userData.age = 0; l.userData.peak = 0; this.root.add(l); return l; });
    this.tints = []; for (let i = 0; i < 16; i++) this.tints.push({ rig: null, age: 0, life: 0.12, color: new THREE.Color(), amt: 0 });
    this.statuses = []; for (let i = 0; i < 32; i++) this.statuses.push({ target: null, id: '', until: 0, next: 0, start: 0 });
    this.root.add(this.add.mesh, this.dust.mesh, this.trails.group, this.telegraphs.group, this.projectiles.group, this.guns.group);
    for (const k in this.cards) this.root.add(this.cards[k].group);
    // driver: an invisible mesh whose onBeforeRender ticks FX once per scene render with the active camera
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.driver = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    this.driver.frustumCulled = false; this.driver.renderOrder = -1000; this.driver.name = 'fx.driver';
    this.driver.onBeforeRender = (r, s, cam) => { if (this.autoUpdate) this._autoTick(cam); };
    this.root.add(this.driver);
  }

  // ---------------------------------------------------------------- scene lifecycle
  attachToScene(scene) {
    if (!scene || this.scene === scene) return;
    this.clear(); this.root.removeFromParent(); scene.add(this.root); this.scene = scene;
  }
  detach() { this.clear(); this.root.removeFromParent(); this.scene = null; }
  clear() {
    this.add.clear(); this.dust.clear(); for (const k in this.cards) this.cards[k].clear(); this.trails.clear(); this.telegraphs.clear(); this.projectiles.clear(); this.guns.clear(); this.numbers.clear();
    for (const l of this.lights) { l.intensity = 0; l.userData.life = 0; }
    for (const t of this.tints) { if (t.rig) { try { t.rig.setTint?.(t.color, 0); } catch {} } t.rig = null; }
    for (const s of this.statuses) s.target = null;
  }
  _autoTick(camera) {
    const now = performance.now(); const real = this._last ? Math.min(0.1, (now - this._last) / 1000) : 0; this._last = now;
    const eng = this.ctx.engine; let dt;
    if (eng?.manualStep) { dt = this._ticks * FIXED_DT; } else dt = real * (eng && eng.hitstop > 0 ? 1 : (eng?.timeScale ?? 1));
    this._ticks = 0; this.update(dt, camera);
  }

  // ---------------------------------------------------------------- per-frame
  update(dt, camera = this.camera) {
    this.camera = camera; this.time += dt; const t = this.time;
    this.add.update(t); this.dust.update(t);
    for (const k in this.cards) this.cards[k].update(dt);
    this.trails.update(dt);
    this.telegraphs.update(dt, t, !!this.settings?.get?.('highContrastTelegraphs'));
    this.projectiles.update(dt, camera, this.add);
    this.guns.update(dt, camera, t);
    // impact rings dim while an enemy telegraph is live so they never compete with it
    const dim = this.telegraphs.activeCount > 0 ? 0.45 : 1;
    for (const it of this.cards.ring.items) if (it.active) it.u.uAlpha.value = it.mesh.userData.baseAlpha * dim;
    for (const l of this.lights) { const d = l.userData; if (d.life > 0) { d.age += dt; const k = d.age / d.life; l.intensity = k >= 1 ? 0 : d.peak * (1 - k) * (1 - k); if (k >= 1) d.life = 0; } }
    for (const tn of this.tints) {
      if (!tn.rig) continue; tn.age += dt; const k = tn.age / tn.life;
      try { tn.rig.setTint(tn.color, k >= 1 ? 0 : tn.amt * (1 - k)); } catch { tn.rig = null; continue; }
      if (k >= 1) tn.rig = null;
    }
    this._updateStatuses(dt);
    const gfx = this.ctx.gfx; const w = gfx?.width || this.ctx.canvas?.clientWidth || 960, h = gfx?.height || this.ctx.canvas?.clientHeight || 540;
    this.numbers.enabled = this.settings?.get?.('damageNumbers') !== false;
    this.numbers.update(dt, camera, w, h);
  }

  // ---------------------------------------------------------------- primitives
  get k() { return this.density * (this.settings?.get?.('reducedMotion') ? 0.6 : 1); }
  sparks(x, y, z, dx, dz, n, rgb, { speed = 9, spread = 0.9, up = 0.35, life = 0.32, size = 0.2, gravity = 11, intensity = 2.4, stretch = 0.028, kind = KIND.SPARK } = {}) {
    n = Math.max(1, Math.round(n * this.k));
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    for (let i = 0; i < n; i++) {
      const a = (frand() - 0.5) * 2 * spread; const c = Math.cos(a), s = Math.sin(a);
      const ex = dx * c - dz * s, ez = dx * s + dz * c; const sp = speed * (0.45 + frand() * 0.75);
      const vy = (frand() * 1.4 - 0.25 + up) * sp * 0.55;
      this.add.emit(x, y, z, ex * sp, vy, ez * sp, rgb[0], rgb[1], rgb[2], intensity * (0.7 + frand() * 0.6), life * (0.6 + frand() * 0.7), size * (0.7 + frand() * 0.6), kind, gravity, 2.5, stretch, frand());
    }
  }
  embers(x, y, z, n, rgb, { radius = 0.4, height = 1.2, rise = 1.6, life = 1.0, size = 0.13, intensity = 2.6, burst = 1.5 } = {}) {
    n = Math.max(1, Math.round(n * this.k));
    for (let i = 0; i < n; i++) {
      const a = frand() * Math.PI * 2, r = Math.sqrt(frand()) * radius; const ox = Math.sin(a) * r, oz = Math.cos(a) * r;
      this.add.emit(x + ox, y + frand() * height, z + oz, ox * burst * 2, rise * (0.5 + frand()), oz * burst * 2, rgb[0], rgb[1], rgb[2], intensity * (0.6 + frand() * 0.8), life * (0.75 + frand() * 0.45), size * (0.7 + frand() * 0.7), KIND.EMBER, -0.4, 2.2, 0, frand());
    }
  }
  dustPuff(x, z, n, { r = 0.35, g = 0.32, b = 0.3, alpha = 0.3, size = 0.22, speed = 0.8, life = 0.6, dirx = 0, dirz = 0 } = {}) {
    n = Math.max(1, Math.round(n * this.k));
    for (let i = 0; i < n; i++) {
      const a = frand() * Math.PI * 2; const sp = speed * (0.4 + frand() * 0.8);
      this.dust.emit(x + Math.sin(a) * 0.1, 0.08 + frand() * 0.1, z + Math.cos(a) * 0.1, Math.sin(a) * sp + dirx, 0.25 + frand() * 0.3, Math.cos(a) * sp + dirz, r, g, b, alpha, life * (0.7 + frand() * 0.6), size * (0.7 + frand() * 0.6), KIND.DUST, -0.15, 3.5, 0, frand());
    }
  }
  flash(x, y, z, size, life, c1, c2, spikes = 4, intensity = 3, rot = frand() * Math.PI) {
    const it = this.cards.flash.spawn(x, y, z, life, size, size); it.u.uColor.value.set(c1); it.u.uColor2.value.set(c2); it.u.uParam.value = spikes; it.u.uIntensity.value = intensity; it.u.uRot.value = rot; return it;
  }
  ring(x, z, size, life, c1, c2, intensity = 2, alpha = 1) {
    const it = this.cards.ring.spawn(x, 0.03, z, life, size, size); it.u.uColor.value.set(c1); it.u.uColor2.value.set(c2); it.u.uIntensity.value = intensity; it.mesh.userData.baseAlpha = alpha; it.u.uAlpha.value = alpha; return it;
  }
  light(x, y, z, color, peak, life, dist = 7) {
    const l = this.lights[0].userData.life <= 0 ? this.lights[0] : this.lights[1].userData.life <= 0 ? this.lights[1] : (this.lights[0].userData.age > this.lights[1].userData.age ? this.lights[0] : this.lights[1]);
    l.position.set(x, y, z); l.color.set(color); l.distance = dist; l.userData.peak = peak; l.userData.life = life; l.userData.age = 0; l.intensity = peak;
  }
  tint(rig, color, amt = 0.85, life = 0.12) {
    if (!rig?.setTint) return;
    let slot = this.tints.find((t) => t.rig === rig) || this.tints.find((t) => !t.rig) || this.tints[0];
    slot.rig = rig; slot.age = 0; slot.life = life; slot.amt = amt; slot.color.set(color);
    try { rig.setTint(slot.color, amt); } catch { slot.rig = null; }
  }
  _screenAngle(x, y, z, dx, dz) {
    const cam = this.camera; if (!cam) return Math.atan2(-dz, dx);
    _v.set(x, y, z).project(cam); _w.set(x + dx, y, z + dz).project(cam);
    return Math.atan2((_w.y - _v.y), (_w.x - _v.x) * (this.ctx.gfx?.width || 16) / (this.ctx.gfx?.height || 9));
  }

  // ---------------------------------------------------------------- effects (also callable directly for tools)
  swing({ entity, weapon, attackId = '', arc = {}, duration, t, facing: evFacing, kind } = {}) {
    const p = posOf(entity); if (!p) return;
    const facing = evFacing ?? entity.facing ?? 0; const angle = arc.angle ?? 2.2; const radius = arc.radius ?? 2.2;
    let from = arc.from ?? -angle / 2, to = arc.to ?? angle / 2;
    if (!arc.absolute) { from += facing; to += facing; }
    const heavy = kind === 'heavy' || kind === 'special' || /heavy|_h\d|special|charge|slam/i.test(attackId) || arc.heavy;
    const element = arc.element || elementOfWeapon(weapon);
    let core = PALETTE.playerCore, edge = PALETTE.playerEdge, I = heavy ? 2.1 : 1.6;
    // V1-04: player trails read cyan/white; the weapon element only tints the soft outer body as a secondary layer
    if (element === 'ember') edge = PALETTE.emberSecondary;
    else if (element === 'void') edge = PALETTE.voidSecondary;
    if (!isPlayer(entity)) { core = PALETTE.enemyCore; edge = PALETTE.enemyEdge; I *= 0.75; }
    const sweep = Math.min(0.3, arc.duration ?? duration ?? (t > 0 && t < 1 ? t : heavy ? 0.16 : 0.1));
    const dir = Math.sign(to - from) || 1;
    this.trails.spawn({ x: p.x, z: p.z, from, to, radius: radius * 0.98, inner: radius * (heavy ? 0.38 : 0.5), y: heavy ? 0.85 : 1.05, sweep,
      hold: heavy ? 0.12 : 0.085, core, edge, intensity: I, tilt: dir * (heavy ? -0.5 : 0.3), tail: Math.abs(to - from) > 4 ? 0.45 : 0.7, follow: entity, seed: frand() * 10 });
  }
  impact({ target, attacker, hit = {}, result = {}, point } = {}) {
    const tp = posOf(target); let px = point?.x ?? tp?.x ?? 0, pz = point?.z ?? tp?.z ?? 0;
    const py = point && point.y > 0.2 ? point.y : heightOf(target) * 0.55;
    const tags = hit.tags; const element = hit.element || 'physical'; const E = ELEM[element] || ELEM.physical;
    const dot = tagHas(tags, 'dot') || tagHas(tags, 'status') || tagHas(tags, 'tick');
    const dmg = result.damage ?? hit.damage ?? 0; const crit = !!hit.crit; const killed = !!result.killed; const blocked = !!result.blocked;
    const heavy = tagHas(tags, 'heavy') || (hit.hitstop ?? 0) >= 0.07 || (hit.poiseDamage ?? 0) >= 40;
    const victimPlayer = isPlayer(target); const byPlayer = !victimPlayer && (isPlayer(attacker) || isPlayer(hit.attacker) || attacker?.team === 'player');
    let dx = hit.dir?.x, dz = hit.dir?.z;
    if (dx == null || (dx === 0 && dz === 0)) { const ap = posOf(attacker); dx = ap && tp ? tp.x - ap.x : 0; dz = ap && tp ? tp.z - ap.z : 1; }
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    if (this.settings?.get?.('damageNumbers') !== false && (dmg > 0 || blocked)) this.numbers.spawn(px, py + 0.9, pz, dmg, { crit, element, tick: dot, player: victimPlayer, blocked, key: target });
    if (dot) { this.sparks(px, py, pz, 0, 1, 2, E.spark, { speed: 2, spread: 3.1, size: 0.12, life: 0.22, intensity: 1.5 }); return; }
    if (target?.rig) this.tint(target.rig, victimPlayer ? 0xffd0c0 : crit ? 0xfff0d0 : byPlayer ? 0xd8fbff : E.tint, victimPlayer ? 0.45 : 0.5, heavy ? 0.12 : 0.09);
    const s = (heavy ? 1.3 : 1) * (crit ? 1.15 : 1);
    // V1-10: flash sits on the attacker-facing surface of the target, smaller than its silhouette, ≤ ~2 frames at full
    const tr = Math.min(0.5, (target?.radius || 0.45) * 0.9); px -= dx * tr; pz -= dz * tr;
    if (blocked) { this.sparks(px, py, pz, -dx, -dz, 8, [0.8, 0.9, 1.0], { speed: 7, spread: 1.2, size: 0.16 }); this.flash(px, py, pz, 0.32, 0.045, '#cfe8ff', '#ffffff', 4, 1.6); return; }
    // V1-04: player-dealt hits are cyan/white; element adds a minority secondary layer; enemy-dealt hits stay warm-red
    const PC = [0.55, 0.92, 1.0];
    const spk = victimPlayer ? [1.0, 0.32, 0.2] : byPlayer ? PC : E.spark;
    this.sparks(px, py, pz, dx, dz, 7 * s, spk, { speed: 10 * s, spread: 0.8, size: 0.18 * s, life: 0.26, intensity: 2.1 });
    if (byPlayer && element !== 'physical') this.sparks(px, py, pz, dx, dz, 4 * s, E.spark, { speed: 6 * s, spread: 1.2, size: 0.15, life: 0.3, intensity: 2.2 });
    const fsz = Math.min(0.38 * s, (target?.radius || 0.45) * 0.95);
    this.flash(px, py, pz, fsz, heavy ? 0.06 : 0.045, victimPlayer ? '#ff6a4a' : byPlayer ? '#7fe9ff' : E.flash, '#e8fdff', 4, 0.85);
    const melee = !tagHas(tags, 'projectile') && !tagHas(tags, 'aoe');
    if (melee && !victimPlayer) {
      const sl = this.cards.slash.spawn(px, py, pz, heavy ? 0.16 : 0.12, 0.72 * s, 0.26 * s);
      sl.u.uRot.value = this._screenAngle(px, py, pz, dx, dz) + Math.PI / 2 + (frand() - 0.5) * 0.5;
      sl.u.uColor.value.set(byPlayer ? '#7fe9ff' : E.flash); sl.u.uColor2.value.set('#f2feff'); sl.u.uIntensity.value = 1.7; sl.u.uParam.value = (frand() - 0.5) * 0.6;
    }
    const tx = tp?.x ?? px, tz = tp?.z ?? pz;
    this.ring(tx, tz, (heavy ? 1.3 : 0.85) * (target?.radius ? Math.max(1, target.radius / 0.5) : 1), heavy ? 0.24 : 0.17, byPlayer ? '#3fe3ff' : victimPlayer ? '#ff5a3a' : E.ring, '#eafcff', 0.9, heavy ? 0.7 : 0.35);
    if (crit) {
      this.flash(px, py, pz, Math.min(0.7, fsz * 1.6), 0.07, '#ffe9b0', '#fffaf0', 6, 1.05, 0);
      this.sparks(px, py + 0.1, pz, dx, dz, 6, [1.0, 0.86, 0.5], { speed: 6, spread: 3.1, up: 0.8, size: 0.14, life: 0.36, kind: KIND.SHARD, stretch: 0.01, intensity: 2.4, gravity: 6 });
      this.ring(tx, tz, 1.3, 0.26, '#ffe08a', '#ffffff', 1.2, 0.7);
    }
    if (killed) {
      // short ember burst (≤0.4 s, V1-12): harvested Ember is the lore read; a cyan kill-spark marks the player's blow
      this.embers(tx, 0.3, tz, 14, [1.0, 0.45, 0.12], { radius: 0.4, height: heightOf(target) * 0.7, rise: 2.6, life: 0.36, burst: 1.4 });
      this.sparks(px, py, pz, dx, dz, 8, byPlayer ? PC : [1.0, 0.55, 0.2], { speed: 8, spread: 1.6, up: 0.6, life: 0.3 });
      this.light(tx, 1.2, tz, byPlayer ? 0x9ff0ff : 0xff7a2a, 5, 0.25);
    }
  }
  telegraph({ entity, shape, duration, color, follow, id } = {}) {
    if (!shape) return null;
    return this.telegraphs.spawn(entity, shape, duration, { id, color, follow, highContrast: !!this.settings?.get?.('highContrastTelegraphs') });
  }
  dash({ entity, from, to } = {}) {
    const a = from || posOf(entity), b = to || posOf(entity); if (!a || !b) return;
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 0.001; const enemy = entity && !isPlayer(entity);
    const c1 = enemy ? '#ff7a3a' : '#3fe3ff', c2 = enemy ? '#ffd0a0' : '#e8fdff';
    const st = this.cards.streak.spawn((a.x + b.x) / 2, 0.035, (a.z + b.z) / 2, 0.3, 0.45, L / 2 + 0.3);
    st.u.uRot.value = Math.atan2(dx, dz); st.u.uColor.value.set(c1); st.u.uColor2.value.set(c2); st.u.uIntensity.value = 2.2; st.u.uAlpha.value = 0.8;
    for (let i = 0; i < 3; i++) {
      const f = i / 3; const g = this.cards.ghost.spawn(a.x + dx * f, 0, a.z + dz * f, 0.16 + i * 0.05, 0.55, 0.9);
      g.u.uColor.value.set(c1); g.u.uColor2.value.set(c2); g.u.uIntensity.value = 1.6; g.u.uAlpha.value = 0.35 + 0.25 * f;
    }
    this.dustPuff(a.x, a.z, 4, { dirx: -dx / L * 0.8, dirz: -dz / L * 0.8, alpha: 0.32, size: 0.28 });
    this.sparks(a.x, 0.6, a.z, -dx, -dz, 5, enemy ? [1, 0.5, 0.2] : [0.3, 0.85, 1.0], { speed: 3, spread: 1.4, size: 0.13, life: 0.25, intensity: 1.8, gravity: 2 });
  }
  footstep({ entity, pos } = {}) {
    const p = pos || posOf(entity); if (!p) return; const big = entity?.kind === 'boss';
    this.dustPuff(p.x, p.z, big ? 5 : 2, { alpha: big ? 0.3 : 0.16, size: big ? 0.5 : 0.16, speed: big ? 1.2 : 0.45, life: big ? 0.8 : 0.45 });
  }
  /** Called by GameWorld.spawnProjectile: return an (empty) holder so the world skips its stand-in mesh; we draw the
   *  projectile ourselves from the `projectile:spawn` event. Wave/beam kinds fall back to the world's own mesh. */
  createProjectileVisual(p) { if (p?.kind === 'wave' || p?.width > 0) return null; const g = new THREE.Group(); g.name = 'fx.projectileHolder'; return g; }
  _visualFor(proj) {
    if (proj.visual) return proj.visual;
    if (proj.kind === 'wave' || proj.width > 0) return null;
    const el = proj.element || proj.hit?.element || 'physical'; const enemy = proj.team === 'enemy';
    if (enemy) return el === 'void' ? 'void_orb' : 'ember_orb';
    if (el === 'ember') return 'player_ember_bolt'; if (el === 'void') return 'void_orb';
    return el === 'arc' ? 'arc_bolt' : proj.kind === 'slug' ? 'player_slug' : 'player_bolt';
  }
  projectileSpawn({ proj } = {}) {
    if (!proj) return; const visual = this._visualFor(proj); if (!visual) return;
    const it = this.projectiles.spawn(proj, visual); const p = projPos(proj);
    const v = it.vis; this.flash(p.x, p.y + it.y, p.z, v.size * 1.6, 0.07, v.color, v.core, 4, 1.8);
  }
  projectileImpact({ proj, point, x, z } = {}) {
    if (!proj) return;
    const it = this.projectiles.items.find((q) => q.proj === proj); const vis = it?.vis;
    this.projectiles.end(proj);
    const pp = point || projPos(proj); if (!pp || !vis) return; const px = x ?? pp.x, pz = z ?? pp.z; const y = pp.y > 0.2 ? pp.y : 1.0;
    const big = (proj.aoe || 0) > 1 || proj.explode || (proj.radius || 0) > 0.7;
    const vx = proj.vel?.x ?? proj.dirX ?? 0, vz = proj.vel?.z ?? proj.dirZ ?? 1;
    const enemyP = proj.team === 'enemy'; this.flash(px, y, pz, (big ? 0.9 : 0.5) * (enemyP ? 0.8 : 1), big ? 0.08 : 0.05, vis.color, vis.core, 4, enemyP ? 1.1 : 1.6);
    this.sparks(px, y, pz, -vx, -vz, big ? 16 : 8, vis.particle, { speed: big ? 9 : 6, spread: big ? 3.1 : 1.2, life: 0.3 });
    if (big) { this.ring(px, pz, proj.aoe || 2, 0.25, vis.color, vis.core, 1.0, 0.5); this.light(px, 1, pz, vis.color, 2.5, 0.18); this.embers(px, 0.2, pz, 12, vis.particle, { radius: 0.8, height: 0.6, life: 0.7 }); }
  }
  // ---------------------------------------------------------------- guns (hybrid combat)
  /**
   * gun:fire {entity, weapon, muzzle:{x,y,z}, dir:{x,y?,z}, kind:'rifle'|'pistol'|'scatter'|'beam'|'cannon', element?,
   *           range?, to?:{x,y,z} (hitscan end / beam end), pellets?, spread?, hit?:bool}
   * Player = cyan/white (ember: cyan halo, molten core); enemy guns = orange-red.
   */
  gunFire({ entity, weapon, muzzle, dir, kind = 'rifle', element, range, to, pellets, spread, hit } = {}) {
    const ep = posOf(entity); let dx = dir?.x ?? Math.sin(entity?.facing || 0), dz = dir?.z ?? Math.cos(entity?.facing || 0); const dy = dir?.y ?? 0;
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const m = _gm.set(muzzle?.x ?? (ep?.x ?? 0) + dx * 0.6, muzzle?.y ?? 1.25, muzzle?.z ?? (ep?.z ?? 0) + dz * 0.6);
    const el = element || elementOfWeapon(weapon); const enemy = entity && !isPlayer(entity);
    const glow = enemy ? '#ff5a2a' : '#3fe3ff', core = enemy ? '#ffd0a0' : el === 'ember' ? '#ffc890' : '#f0ffff';
    const sp = enemy ? [1, 0.45, 0.2] : el === 'ember' ? [1, 0.62, 0.3] : [0.55, 0.92, 1];
    const rot = this._screenAngle(m.x, m.y, m.z, dx, dz);
    const muzzleFlash = (size, life) => {
      this.flash(m.x, m.y, m.z, size, life, glow, core, 4, 1.6, rot);
      const c = this.cards.slash.spawn(m.x + dx * size * 0.8, m.y, m.z + dz * size * 0.8, life * 1.2, size * 1.6, size * 0.5);
      c.u.uRot.value = rot; c.u.uColor.value.set(glow); c.u.uColor2.value.set(core); c.u.uIntensity.value = 2.2; c.u.uParam.value = 0;
    };
    const shell = (n = 1) => { for (let i = 0; i < n; i++) { const sx = dz, sz = -dx; this.add.emit(m.x - dx * 0.3, m.y - 0.05, m.z - dz * 0.3, sx * (2 + frand()) - dx * 0.5, 2 + frand(), sz * (2 + frand()) - dz * 0.5, 0.9, 0.7, 0.4, 0.9, 0.45, 0.07, KIND.SHARD, 12, 0.5, 0.01, frand()); } };
    if (kind === 'beam') {
      const len = range ?? 12; const end = to ? _gb.set(to.x, to.y ?? m.y, to.z) : _gb.set(m.x + dx * len, m.y + dy * len, m.z + dz * len);
      this.guns.beam(entity, m, end, { color: glow, core, width: enemy ? 0.2 : 0.15 });
      if (this.time - (entity?._fxBeamT ?? -1) > 0.05) { if (entity) entity._fxBeamT = this.time; this.flash(m.x, m.y, m.z, 0.3, 0.06, glow, core, 6, 1.4, frand() * 3); this.sparks(end.x, end.y, end.z, -dx, -dz, 3, sp, { speed: 5, spread: 1.4, life: 0.2, size: 0.13 }); }
      return;
    }
    if (kind === 'scatter') {
      const n = pellets ?? 7, spr = spread ?? 0.22, len = range ?? 9;
      for (let i = 0; i < n; i++) { const a = (i / (n - 1) - 0.5) * 2 * spr + (frand() - 0.5) * spr * 0.3; const c = Math.cos(a), s2 = Math.sin(a); const ex = dx * c + dz * s2, ez = -dx * s2 + dz * c; const l = len * (0.8 + frand() * 0.25);
        this.guns.tracer(m, _gb.set(m.x + ex * l, m.y, m.z + ez * l), { color: glow, core, width: 0.035, life: 0.08, travel: 0.04, intensity: 1.3 }); }
      muzzleFlash(0.36, 0.05); shell(2); this.sparks(m.x, m.y, m.z, dx, dz, 4, sp, { speed: 9, spread: 0.5, life: 0.16, size: 0.12, intensity: 1.8 });
      this.dustPuff(m.x + dx * 0.4, m.z + dz * 0.4, 2, { r: 0.6, g: 0.7, b: 0.75, alpha: 0.18, size: 0.3, dirx: dx * 1.5, dirz: dz * 1.5 });
      return;
    }
    if (kind === 'cannon' || kind === 'launcher') { muzzleFlash(0.6, 0.08); this.ventPuff(entity, 3); this.light(m.x, m.y, m.z, glow, 4, 0.12); return; }
    // hitscan rifle / pistol
    const len = range ?? 18; const end = to ? _gb.set(to.x, to.y ?? m.y, to.z) : _gb.set(m.x + dx * len, m.y + dy * len, m.z + dz * len);
    const pistol = kind === 'pistol';
    this.guns.tracer(m, end, { color: glow, core, width: pistol ? 0.06 : 0.1, life: pistol ? 0.09 : 0.13, travel: Math.min(0.06, end.distanceTo(m) / 400), intensity: 3.0 });
    muzzleFlash(pistol ? 0.36 : 0.52, 0.06); if (!pistol) this.light(m.x, m.y, m.z, glow, 2.5, 0.06, 4); if (!pistol || frand() < 0.5) shell(1);
    if (to || hit) this.sparks(end.x, end.y, end.z, -dx, -dz, 4, sp, { speed: 6, spread: 1.2, life: 0.18, size: 0.13 });
  }
  /** Heat vent: light steam + motes from the shoulders/back (overheat, reload, cannon shots). */
  ventPuff(entity, n = 4, hot = false) {
    const p = posOf(entity); if (!p) return; const f = entity.facing || 0; const bx = p.x - Math.sin(f) * 0.3, bz = p.z - Math.cos(f) * 0.3;
    for (let i = 0; i < Math.round(n * this.k); i++) this.dust.emit(bx + (frand() - 0.5) * 0.5, 1.4 + frand() * 0.2, bz + (frand() - 0.5) * 0.5, (frand() - 0.5) * 0.6, 1.2 + frand(), (frand() - 0.5) * 0.6, 0.72, 0.86, 0.95, hot ? 0.3 : 0.22, 0.7, 0.28, KIND.DUST, -0.3, 2.0, 0, frand());
    this.sparks(bx, 1.5, bz, -Math.sin(f), -Math.cos(f), hot ? 6 : 3, hot ? [1, 0.6, 0.3] : [0.55, 0.92, 1], { speed: 2.5, spread: 1.2, up: 1.2, life: 0.3, size: 0.1, gravity: 2 });
  }
  statusApply({ target, id, duration } = {}) {
    if (!target || !id) return; const key = String(id).toLowerCase();
    let s = this.statuses.find((x) => x.target === target && x.id === key) || this.statuses.find((x) => !x.target) || this.statuses[0];
    const dur = duration ?? target.statuses?.get?.(id)?.duration ?? target.statuses?.get?.(key)?.duration ?? 3;
    s.target = target; s.id = key; s.until = this.time + Math.min(dur, 30); s.next = 0; s.start = this.time;
    const p = posOf(target); if (p) { const E = ELEM[key === 'burn' ? 'ember' : key === 'shock' ? 'arc' : key === 'corrode' ? 'void' : 'physical']; this.flash(p.x, heightOf(target) * 0.6, p.z, 0.7, 0.1, E.flash, E.flash2, 6, 2); }
  }
  _updateStatuses(dt) {
    for (const s of this.statuses) {
      const tg = s.target; if (!tg) continue;
      const map = tg.statuses; const has = map?.has ? (map.has(s.id) || map.has(s.id[0].toUpperCase() + s.id.slice(1))) : true;
      if (tg.alive === false || this.time > s.until || (!has && this.time - s.start > 0.25)) { s.target = null; continue; }
      s.next -= dt; if (s.next > 0) continue;
      const p = posOf(tg); if (!p) continue; const h = heightOf(tg), r = (tg.radius || 0.45) * 1.1;
      const a = frand() * Math.PI * 2, ox = Math.sin(a) * r, oz = Math.cos(a) * r, y = 0.25 + frand() * h * 0.8;
      if (s.id === 'burn') {
        s.next = 0.03 / this.k;
        this.add.emit(p.x + ox, y, p.z + oz, ox * 0.4, 1.2 + frand() * 0.9, oz * 0.4, 1.0, 0.42, 0.1, 3.0, 0.55 + frand() * 0.35, 0.16, KIND.EMBER, -0.6, 1.2, 0, frand());
        if (frand() < 0.35) this.add.emit(p.x + ox * 0.5, y, p.z + oz * 0.5, ox, 2.6, oz, 1.0, 0.6, 0.2, 2.6, 0.35, 0.16, KIND.SPARK, -1, 1, 0.06, frand());
      } else if (s.id === 'shock') {
        s.next = 0.07 / this.k;
        const c = this.cards.arc.spawn(p.x + ox * 0.7, y, p.z + oz * 0.7, 0.12, 0.6 + frand() * 0.35, 0.3);
        c.u.uRot.value = frand() * Math.PI; c.u.uColor.value.set('#ffffff'); c.u.uColor2.value.set('#3fe3ff'); c.u.uIntensity.value = 3.4; c.u.uSeed.value = frand(); if (frand() < 0.5) this.add.emit(p.x + ox, y, p.z + oz, ox * 3, 1.5, oz * 3, 0.4, 0.9, 1.0, 3, 0.18, 0.14, KIND.SPARK, 6, 2, 0.03, frand());
      } else if (s.id === 'corrode') {
        s.next = 0.05 / this.k;
        this.add.emit(p.x + ox, y, p.z + oz, 0, -0.2, 0, 0.6, 0.28, 1.0, 2.8, 0.55, 0.17, KIND.DRIP, 5.5, 0.5, 0.025, frand());
        if (frand() < 0.35) this.add.emit(p.x + ox, y, p.z + oz, ox * 0.3, 0.4, oz * 0.3, 0.55, 0.22, 1.0, 2.0, 0.9, 0.18, KIND.MOTE, -0.2, 1.0, 0, frand());
      } else { s.next = 0.2; }
    }
  }
  death({ entity } = {}) {
    const p = posOf(entity); if (!p) return; const boss = entity?.kind === 'boss'; const h = heightOf(entity);
    const enemyRGB = isPlayer(entity) ? [0.3, 0.85, 1.0] : [1.0, 0.45, 0.12];
    this.embers(p.x, 0.15, p.z, boss ? 90 : 26, enemyRGB, { radius: (entity.radius || 0.45) * (boss ? 1.4 : 1), height: h * 0.9, rise: boss ? 2.8 : 3.0, life: boss ? 1.4 : 0.34, burst: 0.6, size: boss ? 0.2 : 0.13 });
    const sc = this.cards.scorch.spawn(p.x, 0.028, p.z, boss ? 2.2 : 0.6, boss ? 3.2 : 1.0, boss ? 3.2 : 1.0);
    sc.u.uColor.value.set('#ff8a2a'); sc.u.uColor2.value.set('#3a0a04'); sc.u.uIntensity.value = 1.6; sc.u.uSeed.value = frand(); sc.u.uAlpha.value = 0.85;
    this.light(p.x, 1.0, p.z, isPlayer(entity) ? 0x3fe3ff : 0xff6a1a, boss ? 10 : 4, boss ? 0.7 : 0.3, boss ? 12 : 7);
    if (boss) { this.ring(p.x, p.z, 6, 0.6, '#ff7a1a', '#ffd9a8', 1.4, 0.9); if (this.settings?.get?.('flashes') !== false) this.ctx.gfx?.screenFlash?.('#ffd9a8', 0.2); }
  }
  bossPhase({ boss } = {}) {
    const p = posOf(boss); if (p) { this.ring(p.x, p.z, 6, 0.55, '#d2243a', '#ff7a1a', 2.6, 1); this.embers(p.x, 0.2, p.z, 40, [1, 0.4, 0.1], { radius: 1.5, height: 3, rise: 2.5, life: 1.4 }); }
    if (this.settings?.get?.('flashes') !== false) this.ctx.gfx?.screenFlash?.('#ff6a3a', 0.15);
  }
  hitPlayer({ hit } = {}) { /* player:damaged — hit already rendered by `hit`; reserved for vignette (UI owns) */ }

  // ---------------------------------------------------------------- events
  subscribe(events) {
    const on = (n, f) => this._unsub.push(events.on(n, (p) => { try { f(p || {}); } catch (e) { console.error('[fx]', n, e); } }));
    on('swing', (p) => this.swing(p));
    on('hit', (p) => this.impact(p));
    on('telegraph', (p) => this.telegraph(p));
    on('telegraph:cancel', (p) => this.telegraphs.cancel(p.entity, p.id ?? null));
    on('dash', (p) => this.dash(p));
    on('footstep', (p) => this.footstep(p));
    on('projectile:spawn', (p) => this.projectileSpawn(p));
    on('projectile:impact', (p) => this.projectileImpact(p));
    on('projectile:expire', (p) => this.projectiles.end(p.proj));
    on('status:apply', (p) => this.statusApply(p));
    on('death', (p) => { this.death(p); this.telegraphs.cancel(p.entity); });
    on('boss:phase', (p) => this.bossPhase(p));
    on('gun:fire', (p) => this.gunFire(p));
    // small feedback cues (A/C hooks)
    const at = (e) => posOf(e);
    on('enemy:blink', (p) => { const a = p.from || at(p.entity), b = p.to || at(p.entity); if (!a) return; for (const q of [a, b]) if (q) { const g = this.cards.ghost.spawn(q.x, 0, q.z, 0.22, 0.5, 0.85); g.u.uColor.value.set('#ff5a3a'); g.u.uColor2.value.set('#ffc0a0'); g.u.uIntensity.value = 1.4; g.u.uAlpha.value = 0.5; this.sparks(q.x, 1, q.z, 0, 1, 5, [1, 0.35, 0.2], { speed: 3, spread: 3.1, life: 0.22, size: 0.12, intensity: 1.8 }); } });
    on('boss:punish', (p) => { const q = at(p.boss); if (q) this.ring(q.x, q.z, (p.boss.radius || 1.5) * 1.8, 0.4, '#e8fdff', '#3fe3ff', 1.2, 0.8); });
    on('gun:lastRound', (p) => { const q = at(p.entity); if (q) this.flash(q.x, 1.3, q.z, 0.45, 0.08, '#3fe3ff', '#ffffff', 6, 1.4); });
    on('reload:perfect', (p) => { const q = at(p.entity); if (q) { this.ring(q.x, q.z, 1.2, 0.25, '#3fe3ff', '#ffffff', 1.4, 0.8); this.sparks(q.x, 1.2, q.z, 0, 1, 8, [0.55, 0.92, 1], { speed: 4, spread: 3.1, up: 1, life: 0.3, size: 0.13, intensity: 2 }); } });
    on('reload:jam', (p) => { const q = at(p.entity); if (q) { this.sparks(q.x, 1.2, q.z, 0, 1, 6, [1, 0.5, 0.2], { speed: 3, spread: 3.1, up: 1, life: 0.25, size: 0.12, intensity: 1.8 }); this.ventPuff(p.entity, 3); } });
    on('player:perfectDash', (p) => { const q = at(p.entity); if (q) { this.ring(q.x, q.z, 1.6, 0.3, '#e8fdff', '#3fe3ff', 1.5, 0.9); const g = this.cards.ghost.spawn(q.x, 0, q.z, 0.3, 0.55, 0.9); g.u.uColor.value.set('#3fe3ff'); g.u.uColor2.value.set('#ffffff'); g.u.uIntensity.value = 2; g.u.uAlpha.value = 0.8; } });
    on('dash:refund', (p) => { const q = at(p.entity); if (q) this.embers(q.x, 0.4, q.z, 6, [0.45, 0.9, 1], { radius: 0.4, height: 1, rise: 1.5, life: 0.35, size: 0.11, intensity: 2 }); });
    on('gun:beam:stop', (p) => this.guns.stopBeam(p.entity));
    on('gun:overheat', (p) => this.ventPuff(p.entity, 8, true));
    on('gun:reload', (p) => this.ventPuff(p.entity, 3));
    on('fixedTick', () => { this._ticks++; });
    on('scene:leaving', () => this.clear());
    on('scene:entered', () => { if (typeof window !== 'undefined' && window.__game && !window.__game.fx) window.__game.fx = this; const sc = this.ctx.scenes?.current?.scene; if (sc && this.root.parent !== sc) { this.scene = null; this.attachToScene(sc); } });
  }
  dispose() {
    this._unsub.forEach((f) => f()); this._unsub = []; this.detach();
    this.add.dispose(); this.dust.dispose(); for (const k in this.cards) this.cards[k].dispose(); this.trails.dispose(); this.telegraphs.dispose(); this.projectiles.dispose(); this.guns.dispose(); this.numbers.dispose();
    this.driver.geometry.dispose(); this.driver.material.dispose();
  }
  /** Repeatable visuals for captures/tests. */
  seed(v) { fseed(v); }
}

export default function install(ctx) {
  const fx = new FX(ctx); ctx.fx = fx;
  if (ctx.events) fx.subscribe(ctx.events);
  const sc = ctx.scenes?.current?.scene; if (sc) fx.attachToScene(sc);
  if (typeof window !== 'undefined' && window.__game) window.__game.fx = fx;
  import('../game/weapons/defs.js').then((m) => { for (const [id, w] of Object.entries(m.WEAPONS || {})) if (w?.element) WEAPON_ELEMENT[id] = w.element; if (m.SIDEARM?.id) WEAPON_ELEMENT[m.SIDEARM.id] = m.SIDEARM.element; }).catch(() => {});
  return fx;
}
