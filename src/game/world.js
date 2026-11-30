// GameWorld — shared runtime for any combat space (lab, dungeon). Owner: A.
// Holds entities, hitboxes, projectiles and pickups; integrates movement against the static CollisionWorld;
// resolves hits through the pure rules in combat/damage.js and emits semantic events for FX/audio/UI.
import * as THREE from 'three';
import { CollisionWorld } from '../core/collision.js';
import { RNG } from '../core/rng.js';
import { Hitbox, shapeHitsCircle } from './combat/hitboxes.js';
import { initCombatant, tickCombatant, statusStacks, STATUS_DEFS, shockChainDamage, hasTag } from './combat/damage.js';
import { HitboxDebugDraw } from './combat/debugDraw.js';
import { shapeContains, HIT_PAD_FACTOR } from './enemies/shapes.js';

const KNOCK_DECAY = 9;          // 1/s — exponential decay of knockback velocity (travel ≈ v / 9)
const HIT_FLASH = 0.12;         // s
const HIT_REACT = 0.28;         // s
const EPS = 1e-6;
const ELEMENT_COLORS = { physical: 0xdfe8f0, ember: 0xff7a1a, arc: 0x3fe3ff, void: 0xa46bff };

export class GameWorld {
  /**
   * @param {object} ctx shared runtime context
   * @param {{scene?:THREE.Scene, collision?:CollisionWorld, rng?:RNG, seed?:any, cameraRig?:any, debugHitboxes?:boolean}} o
   */
  constructor(ctx, o = {}) {
    this.ctx = ctx; this.events = ctx?.events || null;
    this.scene = o.scene || new THREE.Scene();
    this.collision = o.collision || new CollisionWorld();
    this.rng = o.rng || new RNG(o.seed ?? 1);
    this.cameraRig = o.cameraRig || null;
    this.player = null; this.entities = []; this.enemies = [];
    this.projectiles = []; this.hitboxes = []; this.pickups = [];
    this.time = 0; this.frame = 0; this.dt = 1 / 60;
    this.hitstopScale = 1; // lab tuning
    this._tmpHit = []; this._queryOut = [];
    this._projGeo = null; this._projMats = new Map();
    this.debug = o.debugHitboxes ? new HitboxDebugDraw(this.scene) : null;
    this.slowmo = null; this._evaded = new WeakSet();
  }
  /** Brief global slow motion (real-time duration). Restores the engine time scale afterwards. */
  requestSlowmo(scale, duration) {
    const eng = this.ctx?.engine; if (!eng) return;
    if (!this.slowmo) this.slowmo = { base: eng.timeScale, t: 0 };
    this.slowmo.t = Math.max(this.slowmo.t, duration); eng.timeScale = this.slowmo.base * scale;
    this.events?.emit('slowmo', { scale, duration });
  }

  // ---------------------------------------------------------------- entities
  /**
   * Entities with `worldManaged === true` (player, lab dummies, createEntity()) are fully simulated here:
   * movement/knockback integration, statuses/DoT, flash, corpse cleanup. Other entities (e.g. the EnemySystem's
   * enemies) integrate themselves; the world only calls their hooks, separates them from managed entities and
   * routes hits.
   */
  addEntity(e) {
    if (this.entities.includes(e)) return e;
    if (e.worldManaged) initCombatant(e);
    e.vel ??= new THREE.Vector3(); e.knock ??= new THREE.Vector3(); e.flashT ??= 0; e.deadT ??= 0; e.radius ??= 0.45;
    this.entities.push(e);
    if (e.kind === 'player') this.player = e; else if (e.team === 'enemy') this.enemies.push(e);
    if (e.root && !e.root.parent) this.scene.add(e.root);
    if (e.root) { e.root.position.set(e.pos.x, 0, e.pos.z); e.root.rotation.y = e.facing; }
    e.world = this; e.onAdded?.(this);
    return e;
  }
  removeEntity(e) {
    const i = this.entities.indexOf(e); if (i < 0) return;
    this.entities.splice(i, 1);
    const j = this.enemies.indexOf(e); if (j >= 0) this.enemies.splice(j, 1);
    if (this.player === e) this.player = null;
    e.root?.parent?.remove(e.root);
    for (const hb of this.hitboxes) if (hb.owner === e) hb.dead = true;
    e.onRemoved?.(this); e.dispose?.();
  }

  /** Alive entities overlapping circle; team filter (string) or null for all. Returns a reused array unless `out` given. */
  queryCircle(x, z, r, team = null, out = null) {
    const res = out || (this._queryOut.length = 0, this._queryOut);
    for (const e of this.entities) {
      if (!e.alive || (team && e.team !== team)) continue;
      const dx = e.pos.x - x, dz = e.pos.z - z, rr = r + (e.radius || 0);
      if (dx * dx + dz * dz <= rr * rr) res.push(e);
    }
    return res;
  }
  nearest(x, z, maxR, team = null, exclude = null) {
    let best = null, bd = maxR * maxR;
    for (const e of this.entities) {
      if (!e.alive || e === exclude || (team && e.team !== team)) continue;
      const dx = e.pos.x - x, dz = e.pos.z - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  _nearestExcluding(x, z, maxR, team, excl) {
    let best = null, bd = maxR * maxR;
    for (const e of this.entities) { if (!e.alive || excl.has(e) || e.team !== team) continue; const dx = e.pos.x - x, dz = e.pos.z - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  /** Characters that are hostile to `team`. */
  hostilesOf(team) { return team === 'player' ? this.enemies : (this.player ? [this.player] : []); }

  // ---------------------------------------------------------------- hitboxes
  /** opts: Hitbox options; `start` defaults to now, `duration` (s) or `end`. */
  spawnHitbox(opts) {
    const start = opts.start ?? this.time;
    const hb = new Hitbox({ ...opts, start, end: opts.end ?? start + (opts.duration ?? this.dt) });
    this.hitboxes.push(hb);
    this.events?.emit('attack:active', { entity: hb.owner, attackId: hb.attackId, hitbox: hb });
    return hb;
  }

  /**
   * Resolve a hit on a target: damage rules, knockback, flash, hit-react, statuses, events, hit-stop.
   * @returns result from target.takeHit (augmented) or null if not applicable
   */
  dealHit(target, hit, point = null, opts = null) {
    if (!target?.alive) return null;
    const managed = !!target.worldManaged;
    const wasStacks = target.statuses ? statusStacks(target, 'shock') : 0;
    target._inDealHit = true;
    let result; try { result = target.takeHit ? target.takeHit(hit) : null; } finally { target._inDealHit = false; }
    if (!result) return null;
    if (result.evaded || result.immune) { result.evaded = true; this.events?.emit('evade', { target, attacker: hit.attacker, hit }); return result; }
    const dir = hit.dir || { x: 0, z: 1 };
    // knockback impulse (world integrates it through collision → never through walls). Unmanaged entities apply their own.
    if (managed && result.knockback !== 0 && target.pushable !== false) {
      target.knock.x += dir.x * result.knockback; target.knock.z += dir.z * result.knockback;
      const s = Math.hypot(target.knock.x, target.knock.z); if (s > 18) { target.knock.x *= 18 / s; target.knock.z *= 18 / s; }
    }
    if (hit.microFreeze > 0) { target.freezeT = Math.max(target.freezeT || 0, hit.microFreeze); target.hitFreezeT = target.freezeT; target.freezeUntil = this.time + target.freezeT; this.events?.emit('hit:freeze', { target, duration: hit.microFreeze }); }
    if (managed) {
      target.flashT = HIT_FLASH;
      if (target.rig?.setTint && !target.rig.isFallback) { target.rig.setTint(0xffffff, 0); target.rig.setTint(0xffffff, 0.9); } // edge-triggered rigs: once per hit
      // directional additive flinch in character space
      const f = target.facing || 0, sf = Math.sin(f), cf = Math.cos(f);
      const lx = dir.x * cf - dir.z * sf, lz = dir.x * sf + dir.z * cf;
      target.hitReact = { dirLocal: { x: lx, z: lz }, strength: Math.min(1, 0.35 + result.damage / 40 + (hit.poiseDamage || 0) / 60), t: 0 };
      target.hitReactT = 0;
    }
    target.onHurt?.(hit, result, this);
    const p = point || { x: target.pos.x - dir.x * (target.radius || 0.4) * 0.6, y: (target.height || 1.8) * 0.55, z: target.pos.z - dir.z * (target.radius || 0.4) * 0.6 };
    if (!opts?.silent) this.events?.emit('hit', { target, attacker: hit.attacker, hit, result, point: p });
    const stId = result.status ?? (hit.status && !result.blocked && result.damage > 0 ? hit.status.id : null);
    if (stId && !opts?.silent) this.events?.emit('status:apply', { target, id: stId, stacks: target.statuses ? statusStacks(target, stId) : 1 });
    if (target.kind === 'player') { this.events?.emit('player:damaged', { hit, result }); }
    // hit-stop (only for hits involving the player — enemy-on-enemy friendly fire stays snappy)
    const involvesPlayer = hit.attacker?.kind === 'player' || target.kind === 'player';
    if (involvesPlayer && hit.hitstop > 0 && !hasTag(hit, 'dot')) {
      let hs = hit.hitstop * (result.crit ? 1.2 : 1) * (result.killed ? 1.35 : 1) * (result.staggered ? 1.15 : 1) * this.hitstopScale;
      if (target.kind === 'player') hs = Math.max(hs, 0.06);
      this.ctx?.engine?.addHitstop?.(hs);
    }
    if (hit.attacker?.kind === 'player' && result.damage > 0) {
      if (hit.cameraKick) this.events?.emit('camera:kick', { dir, strength: hit.gun ? hit.cameraKick * 0.5 : hit.cameraKick });
      // G1-12: every connecting melee hit adds a little trauma (guns: a touch, they fire fast)
      this.events?.emit('camera:shake', { strength: hit.gun ? 0.03 : Math.min(0.28, 0.1 + result.damage / 180), duration: 0.12 });
    }
    if (result.killed && managed) this._onKilled(target, hit);
    // Shock chains: an arc hit on an already-shocked target jumps to the nearest other hostile.
    if (hit.element === 'arc' && wasStacks >= 2 && !hasTag(hit, 'chain') && result.damage > 0) {
      const jumps = 1 + (hit.attacker?.procs?.sum?.('status_apply', 'chain_extra') || 0);
      const used = this._chainUsed || (this._chainUsed = new Set()); used.clear(); used.add(target);
      for (let j = 0; j < jumps; j++) {
      const other = this._nearestExcluding(target.pos.x, target.pos.z, STATUS_DEFS.shock.chainRange, target.team, used);
      if (!other) break; used.add(other);
      {
        const dx = other.pos.x - target.pos.x, dz = other.pos.z - target.pos.z, l = Math.hypot(dx, dz) || 1;
        this.events?.emit('shock:chain', { from: target, to: other });
        this.dealHit(other, { attacker: hit.attacker, damage: shockChainDamage(result.damage), element: 'arc', poiseDamage: 4, knockback: 1, dir: { x: dx / l, z: dz / l }, hitstop: 0, status: { id: 'shock', stacks: 1 }, tags: ['chain'] });
      }
      }
    }
    return result;
  }
  _onKilled(e, hit) {
    e.alive = false; e.deadT = 0; e.vel.set(0, 0, 0);
    this.events?.emit('death', { entity: e, hit });
    if (e.kind === 'player') this.events?.emit('player:death', { entity: e });
    e.onDeath?.(hit, this);
  }

  // ---------------------------------------------------------------- projectiles
  /**
   * def: { owner, team, x, z, dirX, dirZ, speed, radius, range, hit, pierce=0, kind='bolt', element, mesh?, wallRadius?, y? , onImpact? }
   */
  spawnProjectile(def) {
    const owner = def.owner || null;
    const p = {
      id: 'p' + (++this._pid || (this._pid = 1)), owner, team: def.team ?? owner?.team ?? 'neutral', kind: def.kind || 'bolt',
      x: def.x ?? owner?.pos.x ?? 0, z: def.z ?? owner?.pos.z ?? 0, y: def.y ?? 1.1,
      dirX: def.dirX ?? Math.sin(owner?.facing || 0), dirZ: def.dirZ ?? Math.cos(owner?.facing || 0),
      speed: def.speed ?? 20, radius: def.radius ?? 0.2, range: def.range ?? 15, traveled: 0, hit: def.hit,
      pierce: def.pierce ?? 0, hitSet: new Set(), alive: true, element: def.element || def.hit?.element || 'physical',
      wallRadius: def.wallRadius ?? Math.min(0.15, def.radius ?? 0.2), onImpact: def.onImpact || null, mesh: null, age: 0, width: def.width ?? 0,
      falloff: def.falloff || null, arc: def.arc || 0, baseY: def.y ?? 1.1, explodeAtEnd: !!def.explodeAtEnd, visual: def.visual, pos: new THREE.Vector3(),
    };
    const l = Math.hypot(p.dirX, p.dirZ) || 1; p.dirX /= l; p.dirZ /= l;
    p.mesh = def.mesh || this.ctx?.fx?.createProjectileVisual?.(p) || this._defaultProjectileMesh(p);
    if (p.mesh) { p.mesh.position.set(p.x, p.y, p.z); p.mesh.rotation.y = Math.atan2(p.dirX, p.dirZ); if (!p.mesh.parent) this.scene.add(p.mesh); }
    this.projectiles.push(p);
    this.events?.emit('projectile:spawn', { proj: p });
    return p;
  }
  _defaultProjectileMesh(p) {
    // Minimal readable stand-in until FX provides ctx.fx.createProjectileVisual(proj).
    const col = ELEMENT_COLORS[p.element] || 0xffffff;
    let mat = this._projMats.get(col);
    if (!mat) { mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }); this._projMats.set(col, mat); }
    if (p.kind === 'wave') {
      this._waveGeo ??= new THREE.TorusGeometry(1, 0.08, 4, 24, Math.PI * 0.75).rotateX(Math.PI / 2).rotateY(Math.PI * 0.125 + Math.PI / 2);
      const m = new THREE.Mesh(this._waveGeo, mat); m.scale.setScalar(p.radius); return m;
    }
    this._projGeo ??= new THREE.SphereGeometry(1, 10, 8);
    const m = new THREE.Mesh(this._projGeo, mat); m.scale.set(p.radius * 0.7, p.radius * 0.7, p.radius * 2.2); return m;
  }
  _killProjectile(p, impact) {
    if (!p.alive) return; p.alive = false;
    if (impact) { this.events?.emit('projectile:impact', { proj: p, x: p.x, z: p.z }); p.onImpact?.(p, this); }
    if (p.mesh) { p.mesh.parent?.remove(p.mesh); p.mesh.userData.disposeOnRemove && p.mesh.geometry?.dispose(); }
  }
  _updateProjectiles(dt) {
    const col = this.collision;
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.age += dt;
      const dist = p.speed * dt; const steps = Math.max(1, Math.ceil(dist / Math.max(0.15, p.radius)));
      for (let s = 0; s < steps && p.alive; s++) {
        const d = dist / steps; p.x += p.dirX * d; p.z += p.dirZ * d; p.traveled += d;
        if (col.overlaps(p.x, p.z, p.wallRadius)) { this._killProjectile(p, true); break; }
        for (const e of this.hostilesOf(p.team)) {
          if (!e.alive || p.hitSet.has(e.id)) continue;
          const dx = e.pos.x - p.x, dz = e.pos.z - p.z, rr = p.radius + (e.radius || 0.4);
          if (dx * dx + dz * dz > rr * rr) continue;
          p.hitSet.add(e.id);
          const hit = { ...p.hit, attacker: p.owner, dir: { x: p.dirX, z: p.dirZ } };
          if (p.falloff && p.traveled > p.falloff.start) { const F = p.falloff, u = Math.min(1, (p.traveled - F.start) / Math.max(0.01, F.end - F.start)); hit.damage = Math.max(1, Math.round(hit.damage * (1 + (F.min - 1) * u))); }
          if (hit.critChance && !hit.crit) hit.crit = this.rng.next() < hit.critChance;
          const res = this.dealHit(e, hit, { x: p.x, y: p.y, z: p.z });
          p.onHitEntity?.(e, res, p);
          if (p.pierce-- <= 0) { this._killProjectile(p, true); break; }
        }
        if (p.alive && p.traveled >= p.range) this._killProjectile(p, p.explodeAtEnd);
      }
      if (p.alive && p.arc) { const u = Math.min(1, p.traveled / p.range); p.y = p.baseY * (1 - u) + 0.3 * u + p.arc * 4 * u * (1 - u); }
      p.pos.set(p.x, p.y, p.z);
      if (p.alive && p.mesh) p.mesh.position.set(p.x, p.y, p.z);
    }
    let w = 0; for (const p of this.projectiles) if (p.alive) this.projectiles[w++] = p; this.projectiles.length = w;
  }

  // ---------------------------------------------------------------- simulation
  fixedUpdate(dt) {
    this.dt = dt; this.time += dt; this.frame++;
    const ents = this.entities;
    // 1) statuses / poise / DoT
    for (const e of ents) {
      if (!e.worldManaged) continue;
      if (!e.alive) { e.deadT += dt; continue; }
      const dot = tickCombatant(e, dt);
      if (dot > 0) {
        e.flashT = Math.max(e.flashT, 0.05);
        this.events?.emit('hit', { target: e, attacker: e.statuses.get('burn')?.source || null, hit: { damage: dot, element: 'ember', tags: ['dot'], dir: { x: 0, z: 0 } }, result: { damage: dot, killed: !e.alive, staggered: false, blocked: false, dot: true }, point: { x: e.pos.x, y: 1.2, z: e.pos.z } });
        if (!e.alive) this._onKilled(e, { attacker: null, element: 'ember', tags: ['dot'] });
      }
      if (e.hitReact) { e.hitReactT += dt; e.hitReact.t = Math.min(1, e.hitReactT / HIT_REACT); if (e.hitReactT >= HIT_REACT) e.hitReact = null; }
    }
    // 2) controllers / AI (set e.vel, spawn hitboxes/projectiles)
    for (let i = 0; i < ents.length; i++) { const e = ents[i]; e.fixedUpdate?.(dt, this); }
    // 3) integrate movement + knockback through static collision
    const col = this.collision, kd = Math.exp(-KNOCK_DECAY * dt);
    for (const e of ents) {
      if (!e.worldManaged) continue;
      if (e.freezeT > 0) { e.freezeT -= dt; if (e.kind !== 'player') continue; }
      const mx = (e.vel.x + e.knock.x) * dt, mz = (e.vel.z + e.knock.z) * dt;
      if (mx !== 0 || mz !== 0) {
        const r = col.move(e.pos.x, e.pos.z, e.radius, mx, mz); e.pos.x = r.x; e.pos.z = r.z; e.hitWall = r.hitWall;
        if (r.hitWall) { e.knock.multiplyScalar(0.5); }
      } else e.hitWall = false;
      e.knock.x *= kd; e.knock.z *= kd; if (Math.abs(e.knock.x) + Math.abs(e.knock.z) < 0.02) e.knock.set(0, 0, 0);
    }
    // 4) character separation (ghosted dashes pass through; never pushed into walls)
    this._separate();
    // 5) hitboxes
    this._updateHitboxes(dt);
    this._probeEvades();
    // 6) projectiles
    this._updateProjectiles(dt);
    // 7) corpse cleanup
    for (let i = ents.length - 1; i >= 0; i--) { const e = ents[i]; if (e.worldManaged && !e.alive && e.kind !== 'player' && !e.keepCorpse && e.deadT > (e.corpseTime ?? 3)) this.removeEntity(e); }
  }
  _separate() {
    const ents = this.entities, n = ents.length, col = this.collision;
    for (let i = 0; i < n; i++) {
      const a = ents[i]; if (!a.alive || a.ghost || a.solidToChars === false) continue;
      for (let j = i + 1; j < n; j++) {
        const b = ents[j]; if (!b.alive || b.ghost || b.solidToChars === false) continue;
        if (!a.worldManaged && !b.worldManaged) continue; // unmanaged groups (enemy system) separate themselves
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, rr = a.radius + b.radius, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        let d = Math.sqrt(d2), nx, nz; if (d < 1e-5) { nx = 1; nz = 0; d = 0; } else { nx = dx / d; nz = dz / d; }
        const pen = rr - d;
        const ma = a.pushable === false ? Infinity : (a.mass || 1), mb = b.pushable === false ? Infinity : (b.mass || 1);
        if (ma === Infinity && mb === Infinity) continue;
        const wa = ma === Infinity ? 0 : mb === Infinity ? 1 : mb / (ma + mb), wb = 1 - wa;
        if (wa > 0) { const r = col.resolve(a.pos.x - nx * pen * wa, a.pos.z - nz * pen * wa, a.radius); a.pos.x = r.x; a.pos.z = r.z; }
        if (wb > 0) { const r = col.resolve(b.pos.x + nx * pen * wb, b.pos.z + nz * pen * wb, b.radius); b.pos.x = r.x; b.pos.z = r.z; }
      }
    }
  }
  _updateHitboxes(dt) {
    const tEnd = this.time + dt;
    for (const hb of this.hitboxes) {
      if (!hb.isActive(this.time + dt * 0.5)) continue;
      if (hb.owner && !hb.owner.alive && !hb.persistOnDeath) { hb.dead = true; continue; }
      hb.resolve(tEnd - EPS);
      const targets = this.hostilesOf(hb.team);
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (!hb.tryHit(t)) continue;
        // direction from hitbox origin (owner) to target, falls back to owner facing
        let dx = t.pos.x - hb.x, dz = t.pos.z - hb.z; const l = Math.hypot(dx, dz);
        if (l < 1e-4 || hb.hit.pushAlongFacing) { dx = Math.sin(hb.facing); dz = Math.cos(hb.facing); } else { dx /= l; dz /= l; }
        const hit = { ...hb.hit, attacker: hb.owner, dir: { x: dx, z: dz } };
        if (hb.hit.critChance && !hit.crit) hit.crit = this.rng.next() < hb.hit.critChance;
        if (hb.hit.closePoise && hb.owner && Math.hypot(t.pos.x - hb.owner.pos.x, t.pos.z - hb.owner.pos.z) <= 2.6 + (t.radius || 0.4)) hit.poiseDamage = (hit.poiseDamage || 0) * hb.hit.closePoise;
        const res = this.dealHit(t, hit);
        hb.onHit?.(t, res, hb, this);
      }
    }
    // keep while a future tick can still be active (half-step tolerance against float drift)
    let w = 0; for (const hb of this.hitboxes) if (!hb.dead && this.time + dt * 1.5 < hb.end) this.hitboxes[w++] = hb; this.hitboxes.length = w;
  }

  /**
   * G1-04: an invulnerable (i-frame) player overlapping a live enemy hitbox/projectile emits `evade` once per source.
   * Covers the EnemySystem (which skips invulnerable targets without reporting) and our own enemy-team hitboxes.
   */
  _probeEvades() {
    const p = this.player; if (!p || !p.alive) return;
    const NEAR = 7; // G2-D near-miss window (frames either side of a hitbox's activation)
    // ring buffer of recent player positions + dash i-frame flags (no per-frame allocation)
    const H = this._hist || (this._hist = Array.from({ length: NEAR + 2 }, () => ({ x: 0, z: 0, iframe: false, frame: -99 })));
    const slot = H[this.frame % H.length]; slot.x = p.pos.x; slot.z = p.pos.z; slot.iframe = !!(p.invulnerable && p.state === 'dash'); slot.frame = this.frame;
    const pad = (p.radius || 0.4) * HIT_PAD_FACTOR, ev = this._evaded, seen = this._seen || (this._seen = new WeakMap());
    const check = (src, inside) => {
      if (ev.has(src)) return;
      let first = seen.get(src); if (first === undefined) { first = this.frame; seen.set(src, first); }
      const age = this.frame - first;
      if (age <= NEAR) {
        // near miss: i-framed inside the locked shape at any frame within ±NEAR of activation
        for (const h of H) if (h.iframe && h.frame >= first - NEAR && h.frame <= this.frame && inside(h.x, h.z)) { ev.add(src); this.events?.emit('evade', { target: p, attacker: src.owner || null, source: src, hit: src.hit, perfect: true }); return; }
      } else if (p.invulnerable && inside(p.pos.x, p.pos.z)) { ev.add(src); this.events?.emit('evade', { target: p, attacker: src.owner || null, source: src, hit: src.hit, perfect: false }); }
    };
    const sys = this.enemySystem;
    if (sys) {
      for (const hb of sys.hitboxes) {
        if (hb.live === false || !hb.shape || hb.hitSet?.has?.(p)) continue;
        check(hb, (x, z) => shapeContains(hb.shape, x, z, pad));
      }
      for (const pr of sys.projectiles) {
        if (pr.alive === false || pr.hitSet?.has?.(p)) continue;
        check(pr, (x, z) => { const dx = x - pr.x, dz = z - pr.z, rr = (pr.radius || 0.3) + pad; return dx * dx + dz * dz <= rr * rr; });
      }
    }
    for (const hb of this.hitboxes) {
      if (hb.team === 'player' || !hb.isActive(this.time + this.dt * 0.5) || hb.hitSet.has(p.id)) continue;
      hb.resolve(this.time + this.dt);
      check(hb, (x, z) => shapeHitsCircle(hb.ws, x, z, p.radius || 0.4));
    }
  }
  /** Per rendered frame: sync visuals, hit flash, debug overlay. */
  update(realDt) {
    if (this.slowmo) { this.slowmo.t -= realDt; if (this.slowmo.t <= 0) { if (this.ctx?.engine) this.ctx.engine.timeScale = this.slowmo.base; this.slowmo = null; } }
    for (const e of this.entities) {
      if (!e.worldManaged) { e.update?.(realDt, this); continue; }
      if (e.root) { e.root.position.x = e.pos.x; e.root.position.z = e.pos.z; e.root.rotation.y = e.facing; }
      if (e.flashT > 0 || e._flashOn) {
        e.flashT = Math.max(0, e.flashT - realDt);
        const a = e.flashT / HIT_FLASH; if (!e.rig || e.rig.isFallback) e.rig?.setTint?.(0xffffff, a * 0.85); e._flashOn = a > 0;
      }
      e.update?.(e.freezeT > 0 ? 0 : realDt, this); // per-target hit-pause: hold the pose while micro-frozen
    }
    this.debug?.draw(this);
  }
  /** Called by scenes during hit-stop (sim frozen) so rigs can hold poses and flashes can still read. */
  hitstopUpdate(realDt) {
    for (const e of this.entities) if (e.worldManaged && e.flashT > 0 && e.rig?.isFallback) { e.rig.setTint(0xffffff, 0.85); }
    this.debug?.draw(this);
  }
  setDebug(on) {
    if (on && !this.debug) this.debug = new HitboxDebugDraw(this.scene);
    else if (!on && this.debug) { this.debug.dispose(); this.debug = null; }
  }
  clearEnemies() { for (const e of [...this.entities]) if (e.kind !== 'player') this.removeEntity(e); for (const p of this.projectiles) this._killProjectile(p, false); this.projectiles.length = 0; }
  dispose() {
    for (const e of [...this.entities]) this.removeEntity(e);
    for (const p of this.projectiles) this._killProjectile(p, false);
    this.projectiles.length = 0; this.hitboxes.length = 0;
    this._projGeo?.dispose(); this._waveGeo?.dispose(); for (const m of this._projMats.values()) m.dispose();
    this.debug?.dispose();
  }
}
