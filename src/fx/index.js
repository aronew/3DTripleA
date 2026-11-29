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
import { frand, fseed } from './util.js';

const FIXED_DT = 1 / 60;
const col = (h) => new THREE.Color(h);
export const PALETTE = {
  playerCore: col('#eafcff'), playerEdge: col('#3fe3ff'),
  emberCore: col('#ffe2b8'), emberEdge: col('#ff7a1a'),
  enemyCore: col('#ffb27a'), enemyEdge: col('#c8321f'),
  arcCore: col('#f0ffff'), arcEdge: col('#5fd8ff'),
  voidCore: col('#f2dcff'), voidEdge: col('#9b4dff'),
  gold: col('#ffd36b'), white: col('#ffffff'), crimson: col('#d2243a'), orange: col('#ff7a1a'),
};
// spark RGB per element (linear-ish, multiplied by HDR intensity in shader)
const ELEM = {
  physical: { spark: [1.0, 0.72, 0.42], flash: '#ffe9cc', flash2: '#ffffff', ring: '#ffd0a0', tint: 0xffffff },
  ember: { spark: [1.0, 0.42, 0.1], flash: '#ff8a2a', flash2: '#fff0d0', ring: '#ff7a1a', tint: 0xffa060 },
  arc: { spark: [0.35, 0.85, 1.0], flash: '#7fe8ff', flash2: '#ffffff', ring: '#3fe3ff', tint: 0xb0f4ff },
  void: { spark: [0.62, 0.32, 1.0], flash: '#b07aff', flash2: '#f4e6ff', ring: '#9b4dff', tint: 0xd0a0ff },
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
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
    this.numbers = new DamageNumbers(typeof document !== 'undefined' ? (ctx.canvas?.parentElement || document.body) : null);
    this.lights = [0, 1].map(() => { const l = new THREE.PointLight(0xff8a3a, 0, 7, 2); l.userData.life = 0; l.userData.age = 0; l.userData.peak = 0; this.root.add(l); return l; });
    this.tints = []; for (let i = 0; i < 16; i++) this.tints.push({ rig: null, age: 0, life: 0.12, color: new THREE.Color(), amt: 0 });
    this.statuses = []; for (let i = 0; i < 32; i++) this.statuses.push({ target: null, id: '', until: 0, next: 0, start: 0 });
    this.root.add(this.add.mesh, this.dust.mesh, this.trails.group, this.telegraphs.group, this.projectiles.group);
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
    this.add.clear(); this.dust.clear(); for (const k in this.cards) this.cards[k].clear(); this.trails.clear(); this.telegraphs.clear(); this.projectiles.clear(); this.numbers.clear();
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
      this.add.emit(x + ox, y + frand() * height, z + oz, ox * burst * 2, rise * (0.5 + frand()), oz * burst * 2, rgb[0], rgb[1], rgb[2], intensity * (0.6 + frand() * 0.8), life * (0.6 + frand() * 0.8), size * (0.7 + frand() * 0.7), KIND.EMBER, -0.4, 2.2, 0, frand());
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
    if (element === 'ember') { core = PALETTE.emberCore; edge = PALETTE.emberEdge; }
    else if (element === 'void') { core = PALETTE.voidCore; edge = PALETTE.voidEdge; }
    else if (element === 'arc') { core = PALETTE.arcCore; edge = PALETTE.arcEdge; }
    if (!isPlayer(entity)) { core = PALETTE.enemyCore; edge = PALETTE.enemyEdge; I *= 0.75; }
    const sweep = Math.min(0.3, arc.duration ?? duration ?? (t > 0 && t < 1 ? t : heavy ? 0.16 : 0.1));
    const dir = Math.sign(to - from) || 1;
    this.trails.spawn({ x: p.x, z: p.z, from, to, radius: radius * 0.98, inner: radius * (heavy ? 0.38 : 0.5), y: heavy ? 0.85 : 1.05, sweep,
      hold: heavy ? 0.12 : 0.085, core, edge, intensity: I, tilt: dir * (heavy ? -0.5 : 0.3), tail: Math.abs(to - from) > 4 ? 0.45 : 0.7, follow: entity, seed: frand() * 10 });
  }
  impact({ target, attacker, hit = {}, result = {}, point } = {}) {
    const tp = posOf(target); const px = point?.x ?? tp?.x ?? 0, pz = point?.z ?? tp?.z ?? 0;
    const py = point && point.y > 0.2 ? point.y : heightOf(target) * 0.55;
    const tags = hit.tags; const element = hit.element || 'physical'; const E = ELEM[element] || ELEM.physical;
    const dot = tagHas(tags, 'dot') || tagHas(tags, 'status') || tagHas(tags, 'tick');
    const dmg = result.damage ?? hit.damage ?? 0; const crit = !!hit.crit; const killed = !!result.killed; const blocked = !!result.blocked;
    const heavy = tagHas(tags, 'heavy') || (hit.hitstop ?? 0) >= 0.07 || (hit.poiseDamage ?? 0) >= 40;
    const victimPlayer = isPlayer(target);
    let dx = hit.dir?.x, dz = hit.dir?.z;
    if (dx == null) { const ap = posOf(attacker); dx = ap && tp ? tp.x - ap.x : 0; dz = ap && tp ? tp.z - ap.z : 1; }
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    if (this.settings?.get?.('damageNumbers') !== false && (dmg > 0 || blocked)) this.numbers.spawn(px, py + 0.9, pz, dmg, { crit, element, tick: dot, player: victimPlayer, blocked });
    if (dot) { this.sparks(px, py, pz, 0, 1, 2, E.spark, { speed: 2, spread: 3.1, size: 0.14, life: 0.25, intensity: 1.8 }); return; }
    if (target?.rig) this.tint(target.rig, victimPlayer ? 0xffd0c0 : crit ? 0xfff0b0 : E.tint, victimPlayer ? 0.6 : 0.9, heavy ? 0.16 : 0.11);
    const s = (heavy ? 1.45 : 1) * (crit ? 1.2 : 1);
    if (blocked) { this.sparks(px, py, pz, -dx, -dz, 8, [0.8, 0.85, 0.95], { speed: 7, spread: 1.2, size: 0.17 }); this.flash(px, py, pz, 0.55, 0.07, '#cfd8e6', '#ffffff', 4, 2.5); return; }
    const spk = victimPlayer ? [1.0, 0.35, 0.18] : E.spark;
    this.sparks(px, py, pz, dx, dz, 11 * s, spk, { speed: 10 * s, spread: 0.85, size: 0.2 * s, life: 0.32, intensity: 3.2 });
    this.flash(px, py, pz, 0.62 * s, heavy ? 0.085 : 0.065, victimPlayer ? '#ff6a4a' : E.flash, E.flash2, 4, 1.3);
    const melee = !tagHas(tags, 'projectile') && !tagHas(tags, 'aoe');
    if (melee && !victimPlayer) {
      const sl = this.cards.slash.spawn(px, py, pz, heavy ? 0.2 : 0.15, 0.95 * s, 0.36 * s);
      sl.u.uRot.value = this._screenAngle(px, py, pz, dx, dz) + Math.PI / 2 + (frand() - 0.5) * 0.5;
      sl.u.uColor.value.set(element === 'physical' ? '#bff6ff' : E.flash); sl.u.uColor2.value.set('#ffffff'); sl.u.uIntensity.value = 3; sl.u.uParam.value = (frand() - 0.5) * 0.6;
    }
    const tx = tp?.x ?? px, tz = tp?.z ?? pz;
    this.ring(tx, tz, (heavy ? 1.5 : 0.95) * (target?.radius ? Math.max(1, target.radius / 0.5) : 1), heavy ? 0.28 : 0.2, E.ring, '#fff2e0', 1.0, heavy ? 0.8 : 0.45);
    if (crit) {
      this.flash(px, py, pz, 1.0, 0.12, '#ffd36b', '#fff4d0', 6, 1.6, 0);
      this.sparks(px, py + 0.1, pz, dx, dz, 8, [1.0, 0.82, 0.38], { speed: 6, spread: 3.1, up: 0.8, size: 0.16, life: 0.42, kind: KIND.SHARD, stretch: 0.01, intensity: 2.6, gravity: 6 });
      const r = this.ring(tx, tz, 1.5, 0.3, '#ffc24a', '#fff0c0', 1.5, 0.8);
      r.u.uRot.value = 0;
    }
    if (killed) {
      this.embers(tx, 0.3, tz, 22, [1.0, 0.45, 0.12], { radius: 0.45, height: heightOf(target) * 0.8, rise: 2.2, life: 1.0, burst: 1.2 });
      this.sparks(px, py, pz, dx, dz, 10, [1.0, 0.55, 0.2], { speed: 7, spread: 2.0, up: 0.8, life: 0.45 });
      this.light(tx, 1.2, tz, 0xff7a2a, 9, 0.32);
    }
  }
  telegraph({ entity, shape, duration, color, follow } = {}) {
    if (!shape) return null;
    return this.telegraphs.spawn(entity, shape, duration, { color, follow, highContrast: !!this.settings?.get?.('highContrastTelegraphs') });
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
    if (el === 'ember') return enemy ? 'ember_orb' : 'ember_bolt'; if (el === 'void') return 'void_orb';
    return enemy ? 'ember_orb' : 'arc_bolt';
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
    this.flash(px, y, pz, big ? 1.6 : 0.75, big ? 0.13 : 0.08, vis.color, vis.core, 4, 2);
    this.sparks(px, y, pz, -vx, -vz, big ? 16 : 8, vis.particle, { speed: big ? 9 : 6, spread: big ? 3.1 : 1.2, life: 0.3 });
    if (big) { this.ring(px, pz, proj.aoe || 2, 0.35, vis.color, vis.core, 1.6, 0.85); this.light(px, 1, pz, vis.color, 6, 0.3); this.embers(px, 0.2, pz, 12, vis.particle, { radius: 0.8, height: 0.6, life: 0.7 }); }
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
    this.embers(p.x, 0.15, p.z, boss ? 90 : 34, enemyRGB, { radius: (entity.radius || 0.45) * (boss ? 1.4 : 1), height: h * 0.9, rise: boss ? 2.8 : 1.9, life: boss ? 1.8 : 1.25, burst: 0.6, size: boss ? 0.2 : 0.14 });
    const sc = this.cards.scorch.spawn(p.x, 0.028, p.z, boss ? 2.2 : 1.2, boss ? 3.2 : 1.1, boss ? 3.2 : 1.1);
    sc.u.uColor.value.set('#ff8a2a'); sc.u.uColor2.value.set('#3a0a04'); sc.u.uIntensity.value = 1.6; sc.u.uSeed.value = frand(); sc.u.uAlpha.value = 0.85;
    this.light(p.x, 1.0, p.z, isPlayer(entity) ? 0x3fe3ff : 0xff6a1a, boss ? 10 : 5, boss ? 0.7 : 0.4, boss ? 12 : 7);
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
    on('telegraph:cancel', (p) => this.telegraphs.cancel(p.entity));
    on('dash', (p) => this.dash(p));
    on('footstep', (p) => this.footstep(p));
    on('projectile:spawn', (p) => this.projectileSpawn(p));
    on('projectile:impact', (p) => this.projectileImpact(p));
    on('projectile:expire', (p) => this.projectiles.end(p.proj));
    on('status:apply', (p) => this.statusApply(p));
    on('death', (p) => { this.death(p); this.telegraphs.cancel(p.entity); });
    on('boss:phase', (p) => this.bossPhase(p));
    on('fixedTick', () => { this._ticks++; });
    on('scene:leaving', () => this.clear());
    on('scene:entered', () => { if (typeof window !== 'undefined' && window.__game && !window.__game.fx) window.__game.fx = this; const sc = this.ctx.scenes?.current?.scene; if (sc && this.root.parent !== sc) { this.scene = null; this.attachToScene(sc); } });
  }
  dispose() {
    this._unsub.forEach((f) => f()); this._unsub = []; this.detach();
    this.add.dispose(); this.dust.dispose(); for (const k in this.cards) this.cards[k].dispose(); this.trails.dispose(); this.telegraphs.dispose(); this.projectiles.dispose(); this.numbers.dispose();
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
