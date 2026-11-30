// EnemySystem: one per GameWorld. Owns shared enemy state (attack tokens, flow field, active enemy hitboxes, enemy
// projectiles, telegraph bookkeeping, queued spawns, directors) and drives every enemy exactly once per fixed step.
// Driving: auto-subscribes to ctx.events 'fixedTick' (emitted by the Engine after scene.fixedUpdate) when available;
// otherwise call sys.fixedUpdate(dt) (harness/tests) — calls are de-duplicated per engine sim time.
import * as THREE from 'three';
import { EventBus } from '../../core/events.js';
import { RNG } from '../../core/rng.js';
import { FlowField, clearPath } from './nav.js';
import { AttackTokens } from './tokens.js';
import { shapeContains, cloneShape, makeShape, HIT_PAD_FACTOR } from './shapes.js';
import { ENEMY_DEFS, PROJECTILE_DEFS, COLORS } from './defs.js';
import { Enemy } from './enemy.js';
import { loadModelFactories, modelFactoriesSync, createRig } from './rig.js';
import { installEnemyDebug } from './debug.js';

const systems = new WeakMap();
export const STATIC_HIT_WINDOW = 0.1;
const _v = new THREE.Vector3();
let bossFactory = null; // set by boss.js (avoids a circular import)
export function registerBossFactory(f) { bossFactory = f; }

/** Get (or lazily create) the EnemySystem for a world. */
export function getEnemySystem(world, opts = {}) {
  let s = systems.get(world); if (!s) { s = new EnemySystem(world, opts); systems.set(world, s); world.enemySystem = s; }
  return s;
}

export class EnemySystem {
  constructor(world, opts = {}) {
    this.world = world;
    this.ctx = world.ctx || opts.ctx || (typeof window !== 'undefined' ? window.__game?.ctx : null) || null;
    this.events = world.events || this.ctx?.events || opts.events || new EventBus();
    this.col = world.collision || null;
    this.flow = this.col ? new FlowField(this.col) : null;
    this.rng = opts.rng || (world.rng?.fork ? world.rng.fork('enemies') : new RNG(opts.seed ?? 1337));
    this.tokens = new AttackTokens(); this.depth = opts.depth ?? 0; this.intensity = opts.intensity ?? 0;
    this.list = []; this.hazards = []; this.hitboxes = []; this.recentHitboxes = []; this.projectiles = []; this.telegraphs = []; this.pending = []; this.directors = [];
    this.time = 0; this.aiEnabled = true; this._id = 0; this._tele = 0; this._ticked = new Set(); this.driven = false; this._stamp = null;
    this.flankT = 0; this.headless = !world.scene || typeof document === 'undefined';
    this.useWorldProjectiles = opts.useWorldProjectiles ?? false;
    this.views = null; this.boss = null; this.stats = { hitsOnPlayer: 0, telegraphs: 0, spawned: 0, killed: 0 };
    if (!this.headless) {
      loadModelFactories().then(() => this.upgradeRigs());
      import('./views.js').then((m) => { if (!this.disposed) this.views = new m.EnemyViews(this); }).catch((e) => console.warn('[enemies] views failed', e));
    }
    const bus = this.ctx?.events;
    if (bus && this.ctx?.engine && opts.autoDrive !== false) {
      this._offTick = bus.on('fixedTick', (dt) => this.fixedUpdate(dt));
      this._offLeave = bus.on('scene:leaving', () => this.dispose());
      this.driven = true;
    }
    this.debugApi = opts.debug !== false && typeof window !== 'undefined'; this._dbgT = 0; this._ensureDebug();
  }
  _ensureDebug() { if (this.debugApi && window.__game && window.__game.enemies?.sys !== this) installEnemyDebug(this); }
  nextId(type) { return `${type}#${++this._id}`; }
  emit(type, payload) { this.events.emit(type, payload); }
  target() { const p = this.world.player; return p && p.alive !== false ? p : null; }
  targets() { const w = this.world; if (typeof w.hostilesOf === 'function') return w.hostilesOf('enemy'); const p = w.player; return p ? [p] : []; }
  /** True when the host world separates managed (player) vs unmanaged (enemy) bodies and routes hits (A's GameWorld). */
  get hostWorld() { return typeof this.world.dealHit === 'function'; }
  _forget(e) { if (e.removed && !this.list.includes(e)) return; e.removed = true; this.tokens.releaseAll(e); const i = this.list.indexOf(e); if (i >= 0) this.list.splice(i, 1); if (this.boss === e) this.boss = null; }

  // ------------------------------------------------------------------ spawning
  spawn(type, x, z, opts = {}) {
    const def = ENEMY_DEFS[type]; if (!def) throw new Error('Unknown enemy type ' + type);
    if (def.role === 'boss') return this.spawnBoss(type, x, z, opts);
    if (this.col) { const r = this.col.resolve(x, z, def.radius); x = r.x; z = r.z; }
    const e = new Enemy(this, def, x, z, opts); this._add(e); return e;
  }
  spawnBoss(type, x, z, opts = {}) {
    if (!bossFactory) throw new Error('boss module not loaded');
    const e = bossFactory(this, type, x, z, opts); this._add(e); this.boss = e; return e;
  }
  _add(e) {
    this.list.push(e); this.stats.spawned++;
    const w = this.world;
    try { if (typeof w.addEntity === 'function') w.addEntity(e); else if (Array.isArray(w.enemies)) w.enemies.push(e); } catch (err) { console.warn('[enemies] addEntity failed', err); }
    if (w.scene && e.root && !e.root.parent) w.scene.add(e.root);
  }
  /** Spawn after a ground telegraph (never on top of the player). */
  queueSpawn(type, x, z, delay = 0.9, opts = {}, boss = false) {
    const def = ENEMY_DEFS[type]; const r = def ? def.radius + 0.6 : 1.5;
    const id = this.telegraph(null, makeShape('circle', x, z, { r }), delay, 'spawn', COLORS.spawn);
    const p = { type, x, z, t: 0, delay, opts, boss, id, cb: opts.onSpawn || null };
    this.pending.push(p); this.emit('enemy:spawning', { type, x, z, delay }); return p;
  }
  despawn(e) {
    if (e.removed) return; this._forget(e);
    const w = this.world;
    try { if (typeof w.removeEntity === 'function') w.removeEntity(e); else if (Array.isArray(w.enemies)) { const j = w.enemies.indexOf(e); if (j >= 0) w.enemies.splice(j, 1); } } catch (err) { console.warn('[enemies] removeEntity failed', err); }
    e.root?.parent?.remove(e.root); e.rig?.dispose?.();
  }
  upgradeRigs() {
    const f = modelFactoriesSync(); if (!f || (!f.createEnemyModel && !f.createBossModel)) return;
    for (const e of this.list) {
      if (!e.rig?.placeholder || !e.alive) continue;
      const rig = createRig(e.type, { boss: e.kind === 'boss', def: e.def }); if (rig.placeholder) continue;
      const parent = e.root.parent; parent?.remove(e.root); e.rig.dispose?.(); e.rig = rig; e.root = rig.root; parent?.add(rig.root); e.syncRoot();
    }
  }

  // ------------------------------------------------------------------ driving
  entityTick(e, dt) {
    if (this.driven) return; // system steps itself
    if (this._ticked.has(e) || this._ticked.size === 0) { if (this._ticked.size) this._post(dt); this._ticked.clear(); this._shared(dt); }
    this._ticked.add(e); if (e.removed) return; this._thinkOne(e, dt);
  }
  entityVisual() { /* visuals are advanced in the fixed step (engine renders without interpolation) */ }
  fixedUpdate(dt) {
    const stamp = this.ctx?.engine?.simTime; if (stamp != null && stamp === this._stamp) return; this._stamp = stamp;
    this.driven = true; this._shared(dt);
    for (let i = 0; i < this.list.length; i++) { const e = this.list[i]; this._thinkOne(e, dt); if (e.removed) i--; }
    this._post(dt);
  }
  /** For harness without auto-drive but with entity hooks: separation + visuals each tick. */
  _thinkOne(e, dt) {
    if (!this.aiEnabled && e.alive) { e.wish.speed = 0; e.integrate(dt, false); return; }
    e.think(dt);
  }
  _shared(dt) {
    this.time += dt; this.tokens.tick(dt); if (this.debugApi && (this._dbgT -= dt) <= 0) { this._dbgT = 1; this._ensureDebug(); }
    const t = this.target(); if (t && this.flow) this.flow.update(t.pos.x, t.pos.z, dt);
    for (const d of this.directors) d.update(dt);
    this._pending(dt); this._hazards(dt); this._flank(dt);
  }
  /** Environmental / boss-scheduled hazard: persistent telegraph now, hitbox after `delay` (not cancelled by stagger). */
  hazard(owner, shape, delay, active, hit, attackId, color = COLORS.hazard, opts = {}) {
    const id = this.telegraph(owner, shape, delay, attackId, color); const tg = this.telegraphs[this.telegraphs.length - 1]; if (tg && tg.id === id) tg.persist = true;
    const h = { owner, shape: cloneShape(shape), delay, active, hit, attackId, t: 0, opts, activeAt: this.time + delay }; this.hazards.push(h); return h;
  }
  _hazards(dt) {
    for (let i = this.hazards.length - 1; i >= 0; i--) { const h = this.hazards[i]; h.t += dt; if (h.t >= h.delay) { this.hazards.splice(i, 1); this.addHitbox(h.owner, h.shape, h.hit, h.active, h.attackId, { persist: true, pull: !!h.opts?.pull }); this.emit('hazard:erupt', { shape: h.shape, attackId: h.attackId }); } }
  }
  _post(dt) {
    this._separate(); this._hitboxes(dt); this._projectiles(dt); this._telegraphTimers(dt);
    for (const e of this.list) e.visual(dt);
    this.views?.update(dt);
  }
  update() { /* render-time hook kept for API symmetry */ }

  _pending(dt) {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]; p.t += dt; if (p.t < p.delay) continue;
      this.pending.splice(i, 1);
      let { x, z } = p; const t = this.target();
      if (t) { const dx = x - t.pos.x, dz = z - t.pos.z; const d = Math.hypot(dx, dz); const need = (t.radius || 0.4) + 1.4; if (d < need) { const k = d > 1e-3 ? need / d : 1; x = t.pos.x + (d > 1e-3 ? dx * k : need); z = t.pos.z + (d > 1e-3 ? dz * k : 0); } }
      const e = p.boss ? this.spawnBoss(p.type, x, z, p.opts) : this.spawn(p.type, x, z, p.opts); p.cb?.(e);
    }
  }
  /** Spread melee/swarm attackers around the target (angular repulsion of flank angles). */
  _flank(dt) {
    this.flankT -= dt; if (this.flankT > 0) return; this.flankT = 0.2;
    const t = this.target(); if (!t) return; const g = [];
    for (const e of this.list) if (e.alive && (e.def.role === 'melee' || e.def.role === 'swarm') && (e.state === 'approach' || e.state === 'reposition')) g.push(e);
    const n = g.length; if (n < 2) { if (n === 1) g[0].flank = Math.atan2(g[0].pos.x - t.pos.x, g[0].pos.z - t.pos.z); return; }
    const minSep = Math.min(1.3, (Math.PI * 2) / n);
    for (const e of g) e._ang = Math.atan2(e.pos.x - t.pos.x, e.pos.z - t.pos.z);
    for (const e of g) {
      let f = 0; for (const o of g) { if (o === e) continue; let d = e._ang - o._ang; d = Math.atan2(Math.sin(d), Math.cos(d)); const ad = Math.abs(d); if (ad < minSep) f += (d >= 0 ? 1 : -1) * (minSep - ad) + (ad < 1e-3 ? (e.id < o.id ? 0.3 : -0.3) : 0); }
      f = Math.max(-0.8, Math.min(0.8, f)); e.flank = e._ang + f;
    }
  }
  _separate() {
    const L = this.list, col = this.col; const t = this.target();
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (!a.alive) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j]; if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z; const rr = a.radius + b.radius; const d2 = dx * dx + dz * dz; if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-3; const ov = rr - d; const nx = d2 > 1e-6 ? dx / d : 1, nz = d2 > 1e-6 ? dz / d : 0;
        const ia = a.rooted || a.kind === 'boss' ? 0 : 1 / a.mass, ib = b.rooted || b.kind === 'boss' ? 0 : 1 / b.mass; const s = ia + ib; if (s <= 0) continue;
        a.pos.x -= nx * ov * (ia / s); a.pos.z -= nz * ov * (ia / s); b.pos.x += nx * ov * (ib / s); b.pos.z += nz * ov * (ib / s);
      }
      if (t && !this.hostWorld && !(a.atk && a.atk.def.kind === 'charge' && a.atk.phase === 'active')) {
        const dx = a.pos.x - t.pos.x, dz = a.pos.z - t.pos.z; const rr = a.radius + (t.radius || 0.4); const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && !a.rooted && a.kind !== 'boss') { const d = Math.sqrt(d2) || 1e-3; const nx = d2 > 1e-6 ? dx / d : Math.sin(a.facing + Math.PI), nz = d2 > 1e-6 ? dz / d : Math.cos(a.facing + Math.PI); a.pos.x = t.pos.x + nx * rr; a.pos.z = t.pos.z + nz * rr; }
      }
    }
    if (col) for (const a of L) { if (col.overlaps(a.pos.x, a.pos.z, a.radius * 0.999)) { const r = col.resolve(a.pos.x, a.pos.z, a.radius, 8); a.pos.x = r.x; a.pos.z = r.z; } }
  }

  // ------------------------------------------------------------------ telegraphs & hitboxes
  telegraph(owner, shape, duration, attackId, color = COLORS.telegraph) {
    const id = ++this._tele; const sh = cloneShape(shape);
    this.telegraphs.push({ id, owner, shape: sh, duration, t: 0, color, attackId, start: this.time, activeAt: this.time + duration });
    this.stats.telegraphs++;
    this.emit('telegraph', { id, entity: owner, shape: sh, duration, color, attackId, weight: owner?.def?.weight ?? 'boss', activeAt: this.time + duration });
    return id;
  }
  cancelTelegraph(id) { const i = this.telegraphs.findIndex((t) => t.id === id); if (i >= 0) { const tg = this.telegraphs[i]; this.telegraphs.splice(i, 1); this.emit('telegraph:cancel', { id, entity: tg.owner }); } }
  cancelTelegraphs(owner) {
    for (let i = this.telegraphs.length - 1; i >= 0; i--) { const tg = this.telegraphs[i]; if (tg.owner === owner && !tg.persist) { this.telegraphs.splice(i, 1); this.emit('telegraph:cancel', { id: tg.id, entity: owner }); } }
  }
  _telegraphTimers(dt) { for (let i = this.telegraphs.length - 1; i >= 0; i--) { const tg = this.telegraphs[i]; tg.t += dt; if (tg.t >= tg.duration) this.telegraphs.splice(i, 1); } }

  addHitbox(owner, shape, hit, duration, attackId, opts = {}) {
    // static (world-locked) shapes: live for ≤ 0.1 s after the decal ends — no invisible lingering danger
    if (!opts.follow && !opts.wave) duration = Math.min(duration, STATIC_HIT_WINDOW);
    // start/end (sim time) + locked shape are exposed for A's near-miss/perfect-dodge probe (G2-D); `recentHitboxes` keeps
    // the last 32 activations after they expire so a probe can look ±8 frames around activation.
    const hb = { owner, shape: cloneShape(shape), lockedShape: cloneShape(shape), hit, duration, t: 0, start: this.time, end: this.time + duration, activeAt: this.time, attackId, hitSet: new Set(), follow: !!opts.follow, wave: opts.wave || null, persist: !!opts.persist, live: true, pull: !!opts.pull };
    this.recentHitboxes.push(hb); if (this.recentHitboxes.length > 32) this.recentHitboxes.shift();
    if (hb.wave) { hb.shape.r = hb.wave.inner; hb.shape.inner = hb.wave.inner; }
    this.hitboxes.push(hb); this.emit('attack:active', { entity: owner, attackId, hitbox: hb });
    this._testHitbox(hb); return hb;
  }
  removeHitbox(hb) { hb.live = false; const i = this.hitboxes.indexOf(hb); if (i >= 0) this.hitboxes.splice(i, 1); }
  removeHitboxesOf(owner) { for (let i = this.hitboxes.length - 1; i >= 0; i--) { const h = this.hitboxes[i]; if (h.owner === owner && !h.persist) { h.live = false; this.hitboxes.splice(i, 1); } } }
  _hitboxes(dt) {
    for (let i = this.hitboxes.length - 1; i >= 0; i--) {
      const hb = this.hitboxes[i]; hb.t += dt;
      if (hb.follow && hb.owner) { hb.shape.x = hb.owner.pos.x; hb.shape.z = hb.owner.pos.z; }
      if (hb.wave) { const w = hb.wave; const k = Math.min(1, hb.t / w.time); hb.shape.r = w.inner + (w.outer - w.inner) * k; hb.shape.inner = Math.max(w.inner, hb.shape.r - w.band); }
      if (hb.t > hb.duration) { hb.live = false; this.hitboxes.splice(i, 1); continue; }
      this._testHitbox(hb);
    }
  }
  _testHitbox(hb) {
    for (const t of this.targets()) {
      if (hb.hitSet.has(t) || t.alive === false) continue;
      if (!shapeContains(hb.shape, t.pos.x, t.pos.z, (t.radius || 0.4) * HIT_PAD_FACTOR)) continue;
      hb.hitSet.add(t); // an evaded hitbox is consumed (a dodge through it stays a dodge)
      if (t.invulnerable) { this.evade(t, hb.hit, hb); continue; }
      let dx, dz; const s = hb.shape;
      if (hb.pull && hb.owner) { dx = hb.owner.pos.x - t.pos.x; dz = hb.owner.pos.z - t.pos.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; } // grasp: drags toward owner
      else if (s.type === 'line' && !hb.follow) { dx = Math.sin(s.facing); dz = Math.cos(s.facing); } else { dx = t.pos.x - s.x; dz = t.pos.z - s.z; const l = Math.hypot(dx, dz); if (l > 1e-4) { dx /= l; dz /= l; } else { dx = Math.sin(hb.owner?.facing || 0); dz = Math.cos(hb.owner?.facing || 0); } }
      hb.hit.dir.x = dx; hb.hit.dir.z = dz;
      this.applyHit(t, { ...hb.hit, dir: { x: dx, z: dz } });
    }
  }
  /** Target was inside a live hitbox/projectile while invulnerable (dash i-frames): emit `evade` once per source (G1-04). */
  evade(target, hit, source) {
    this.stats.evades = (this.stats.evades || 0) + 1;
    if (this.hostWorld) { const r = this.world.dealHit(target, { ...hit }, null); if (r && (r.evaded || r.immune)) return; } // A emits 'evade'
    else this.emit('evade', { target, attacker: hit.attacker, hit, source });
  }
  /** Is the target committed (attack recovery, heal, hurt, charging)? Enemies may start punishes without the token gap. */
  playerVulnerable(t = this.target()) {
    if (!t) return false; const s = t.state;
    return s === 'heal' || s === 'hurt' || s === 'charge' || (s === 'attack' && t._action?.phase === 'recover');
  }
  /** Deliver an enemy hit to a target entity and emit the 'hit' event. */
  applyHit(target, hit) {
    let result = null;
    if (this.hostWorld) result = this.world.dealHit(target, hit, null);
    else {
      try { result = typeof target.takeHit === 'function' ? target.takeHit(hit) : null; } catch (e) { console.warn('[enemies] takeHit threw', e); }
      result = result || { damage: hit.damage, killed: false, staggered: false, blocked: false };
      if (!result.evaded) this.emit('hit', { target, attacker: hit.attacker, hit, result, point: { x: target.pos.x, y: 1, z: target.pos.z } });
    }
    if (result && !result.evaded && (target.kind === 'player' || target === this.world.player)) { this.stats.hitsOnPlayer++; this.hitLog?.push({ t: this.time, attacker: hit.attacker, attackId: hit.tags?.[2], damage: result.damage }); }
    return result;
  }

  // ------------------------------------------------------------------ projectiles
  spawnProjectile(defId, owner, x, z, dx, dz, opts = {}) {
    const pd = PROJECTILE_DEFS[defId]; if (!pd) throw new Error('unknown projectile ' + defId);
    const life = opts.life ?? pd.life; const speed = opts.speed ?? pd.speed;
    const hit = owner?.makeHit ? owner.makeHit({ ...pd, id: defId }, dx, dz) : { attacker: owner, damage: Math.round(pd.damage * (opts.damageMult ?? 1)), element: pd.element, poiseDamage: pd.poiseDamage, knockback: pd.knockback, dir: { x: dx, z: dz }, hitstop: pd.hitstop, status: pd.status ? { ...pd.status } : undefined, crit: false, tags: ['enemy', defId] };
    const proj = { id: ++this._tele, def: pd, kind: defId, team: 'enemy', owner, x, z, vx: dx * speed, vz: dz * speed, radius: pd.radius, life, t: 0, hit, hitSet: new Set(), alive: true,
      pos: new THREE.Vector3(x, 1, z), vel: new THREE.Vector3(dx * speed, 0, dz * speed), color: pd.color, damage: hit.damage, element: hit.element, visual: pd.visual, dirX: dx, dirZ: dz, speed };
    if (this.useWorldProjectiles && typeof this.world.spawnProjectile === 'function') { const r = this.world.spawnProjectile(proj); if (r !== false) return r || proj; }
    this.projectiles.push(proj); this.emit('projectile:spawn', { proj }); return proj;
  }
  _projectiles(dt) {
    const col = this.col;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]; p.t += dt; p.x += p.vx * dt; p.z += p.vz * dt; p.pos.set(p.x, 1, p.z);
      let dead = p.t >= p.life;
      if (!dead && p.def.hitWalls && col && col.overlaps(p.x, p.z, p.radius * 0.5)) dead = true;
      if (!dead) for (const t of this.targets()) {
        if (p.hitSet.has(t) || t.alive === false) continue;
        const dx = t.pos.x - p.x, dz = t.pos.z - p.z; const rr = p.radius + (t.radius || 0.4) * HIT_PAD_FACTOR;
        if (dx * dx + dz * dz > rr * rr) continue;
        p.hitSet.add(t);
        if (t.invulnerable) { this.evade(t, p.hit, p); continue; } // dodged orbs pass through
        const l = Math.hypot(p.vx, p.vz) || 1; this.applyHit(t, { ...p.hit, dir: { x: p.vx / l, z: p.vz / l } });
        if (!p.def.pierce) { dead = true; break; }
      }
      if (dead) { p.alive = false; this.projectiles.splice(i, 1); this.emit('projectile:impact', { proj: p }); }
    }
  }

  // ------------------------------------------------------------------ queries
  /** Free distance along a direction for a circle of radius r (stops before solids). */
  clearance(x, z, dx, dz, max, r) {
    const col = this.col; if (!col) return max; const step = 0.25; let free = 0;
    for (let s = step; s <= max + 1e-6; s += step) { if (col.overlaps(x + dx * s, z + dz * s, r)) break; free = s; }
    return free;
  }
  laneClear(e, t, half) { return !this.col || clearPath(this.col, e.pos.x, e.pos.z, t.pos.x, t.pos.z, Math.min(half, e.radius)); }
  onScreen(e) {
    const w = this.world; const cam = w.camera || w.cameraRig?.camera || this.ctx?.scenes?.current?.camera;
    if (cam && cam.isCamera && typeof document !== 'undefined') { _v.set(e.pos.x, 1, e.pos.z).project(cam); return Math.abs(_v.x) < 1.02 && Math.abs(_v.y) < 1.05 && _v.z < 1; }
    const t = this.target(); if (!t) return true; const dx = e.pos.x - t.pos.x, dz = e.pos.z - t.pos.z;
    return Math.abs(dx) < 15 && dz > -10 && dz < 9; // matches the 3/4 camera framing (looks toward −Z)
  }
  /** Armor/resist/corrode mitigation (fallback for A's damage rules). */
  mitigate(target, dmg, element) {
    const cor = target.statuses?.get('corrode'); const stacks = cor ? cor.stacks : 0;
    const armor = Math.max(0, (target.armor || 0) - stacks * 8);
    if (element === 'physical') dmg *= 100 / (100 + armor);
    dmg *= 1 - (target.resist?.[element] || 0); dmg *= 1 + 0.06 * stacks; return dmg;
  }

  // ------------------------------------------------------------------ control
  alive() { return this.list.filter((e) => e.alive); }
  aliveCount() { let n = 0; for (const e of this.list) if (e.alive) n++; return n + this.pending.length; }
  killAll() { for (const e of [...this.list]) if (e.alive) e.die(null, 'debug'); for (const p of this.pending) this.emit('telegraph:cancel', { id: p.id, entity: null }); this.pending.length = 0; this.hazards.length = 0; }
  setAI(on) { this.aiEnabled = on; if (!on) for (const e of this.list) e.cancelAttack(); }
  setIntensity(i, depth = this.depth) { this.intensity = i; this.depth = depth; this.tokens.setIntensity(i, depth); }
  dispose() {
    if (this.disposed) return; this.disposed = true; this._offTick?.(); this._offLeave?.();
    for (const e of [...this.list]) this.despawn(e); this.hazards.length = 0; this.hitboxes.length = 0; this.projectiles.length = 0; this.views?.dispose(); this.directors.length = 0;
    systems.delete(this.world); if (this.world.enemySystem === this) this.world.enemySystem = null;
    if (typeof window !== 'undefined' && window.__game?.enemies?.sys === this) delete window.__game.enemies;
  }
}
