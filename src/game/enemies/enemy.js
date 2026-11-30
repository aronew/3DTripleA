// Enemy entity (Entity contract) + generic state machine:
//   spawn → idle/patrol → alert → approach ⇄ reposition → attack[aim → telegraph → active → recover] ; flinch / stagger / stunned ; dead
// Type-specific decisions live in behaviors.js (brains). Attack execution is data-driven from defs (kinds: melee,
// projectile, charge, pound, explode). Telegraph shapes are the hitbox shapes (see shapes.js).
import * as THREE from 'three';
import { makeShape, cloneShape, wrapAngle } from './shapes.js';
import { clearPath } from './nav.js';
import { TELEGRAPH_MIN, PROJECTILE_DEFS, COLORS, scaling, attackById } from './defs.js';
import { createRig } from './rig.js';
import { BRAINS } from './behaviors.js';
import { computeDamage, applyStatus, tickCombatant, statusStacks, moveMult } from '../combat/damage.js';

const FLASH = 0.12;
const SPAWN_TIME = 0.55, ALERT_TIME = 0.2, DESPAWN_AFTER = 1.6;

export class Enemy {
  /** @param {import('./system.js').EnemySystem} sys */
  constructor(sys, def, x, z, opts = {}) {
    this.sys = sys; this.world = sys.world; this.def = def; this.type = def.type;
    this.id = opts.id ?? sys.nextId(this.type); this.tier = opts.tier || def.tier || 'standard'; this.name = def.name;
    this.kind = opts.kind || 'enemy'; this.team = 'enemy';
    this.pos = new THREE.Vector3(x, 0, z); this.vel = new THREE.Vector3(); this.knock = new THREE.Vector3();
    this.worldManaged = false; // GameWorld: this entity integrates, separates and ticks statuses itself (EnemySystem)
    this.poiseTimer = 0; this.staggerT = 0; this.staggerTime = def.staggerTime; this.godMode = false; this.flashT = 0; this.hitReact = null; this.corpseTime = 1.6;
    this.radius = def.radius; this.mass = def.mass; this.height = def.height;
    const sc = scaling(opts.depth ?? sys.depth, opts.intensity ?? sys.intensity);
    this.maxHp = Math.round(def.hp * sc.hp * (opts.hpMult ?? 1)); this.hp = this.maxHp; this.dmgMult = sc.damage * (opts.damageMult ?? 1);
    this.maxPoise = def.poise; this.poise = def.poise; this.armor = def.armor || 0;
    this.resist = { physical: 0, ember: 0, arc: 0, void: 0, ...(def.resist || {}) };
    this.statuses = new Map(); this.alive = true; this.invulnerable = false; this.superArmor = false; this.rooted = false;
    const p = sys.world.player; this.facing = opts.facing ?? (p ? Math.atan2(p.pos.x - x, p.pos.z - z) : 0);
    this.home = { x, z }; this.aggroOnSpawn = opts.aggro !== false;
    // state machine
    this.state = 'spawn'; this.stateT = 0; this.prevState = null;
    this.atk = null; // runtime attack
    this.cooldowns = {}; for (const a of def.attacks) this.cooldowns[a.id] = (opts.initialCooldown ?? 0.35) * (0.5 + sys.rng.next());
    this.wish = { x: 0, z: 0, speed: 0 }; this.wantFacing = null; this.turnMult = 1;
    this.flank = p ? Math.atan2(x - p.pos.x, z - p.pos.z) : 0; this.strafeSign = sys.rng.next() < 0.5 ? -1 : 1; this.strafeT = 0;
    this.losT = 0; this.los = true; this.directT = 0; this.direct = true; this.wp = { x: 0, z: 0, ok: false };
    this.stuckT = 0; this.nudgeT = 0; this.nudgeSign = 1; this.lastX = x; this.lastZ = z; this.progT = 0;
    this.flinchT = 0; this.flinchImmuneT = 0; this.hyper = false; this.hoverY = 0; this.mirrorCharge = 0; this.sinceHit = 99; this.flashColor = 0xffffff; this.deathT = 0; this.removed = false; this.cause = null;
    this.stepAcc = 0; this.lastToken = null; this.wallStunned = false;
    this.brain = BRAINS[def.brain || def.role] || BRAINS.melee;
    // rig
    this.rig = createRig(this.type, { boss: this.kind === 'boss', def }); this.root = this.rig.root;
    this.rigState = { speed: 0, maxSpeed: def.speed, moveLocal: { x: 0, z: 0 }, turnRate: def.turnRate, grounded: true, action: null, hitReact: null, stagger: false, dead: false, deathT: 0, dash: null, aimLocal: { x: 0, z: 1 } };
    this._action = { name: '', t: 0, phase: 'windup' }; this._hitReact = { dirLocal: { x: 0, z: 0 }, strength: 0, t: 0 };
    this.syncRoot();
  }

  // ---------------------------------------------------------------- per-tick
  /** Entity hook: GameWorld may call this; the EnemySystem dedupes so AI runs exactly once per fixed step. */
  fixedUpdate(dt) { this.sys.entityTick(this, dt); }
  /** Render-rate visual sync. */
  update(realDt) { this.sys.entityVisual(this, realDt); }

  think(dt) {
    this.stateT += dt; this.sinceHit += dt;
    if (!this.alive) { this.deathT += dt; this.integrate(dt, true); if (this.deathT > DESPAWN_AFTER && !this.removed) this.sys.despawn(this); return; }
    this.tickStatuses(dt); if (!this.alive) return;
    if (this.tickFreeze(dt)) { this.integrate(dt, false); return; }
    for (const k in this.cooldowns) if (this.cooldowns[k] > 0) this.cooldowns[k] -= dt;
    if (this.flinchImmuneT > 0) this.flinchImmuneT -= dt; this.hyper = false;
    this.wish.speed = 0; this.wantFacing = null; this.turnMult = 1;
    const tgt = this.sys.target();
    switch (this.state) {
      case 'spawn': this.invulnerable = true; if (this.stateT >= SPAWN_TIME) { this.invulnerable = false; this.setState(this.aggroOnSpawn && tgt ? 'alert' : 'idle'); } break;
      case 'idle': case 'patrol': this.patrol(dt, tgt); break;
      case 'alert': if (tgt) this.faceToward(tgt.pos.x, tgt.pos.z); if (this.stateT >= ALERT_TIME) this.setState('approach'); break;
      case 'approach': if (!tgt || !tgt.alive) { this.setState('idle'); break; } this.brain.approach(this, dt, tgt); break;
      case 'reposition': if (!tgt) { this.setState('idle'); break; } this.brain.reposition(this, dt, tgt); break;
      case 'attack': this.runAttack(dt, tgt); break;
      case 'flinch': if (this.stateT >= (this.def.flinchTime || 0.3)) this.setState('approach'); break;
      case 'blink': this.invulnerable = true; this.wish.speed = 0;
        if (this.stateT >= 0.45) { const b = this.blinkTo; if (b) { const r = this.sys.col ? this.sys.col.resolve(b.x, b.z, this.radius) : b; this.pos.x = r.x; this.pos.z = r.z; } this.invulnerable = false; this.cooldowns.blink = 4; this.sys.emit('enemy:blink', { entity: this }); this.setState('approach'); }
        break;
      case 'stagger': if (this.stateT >= this.def.staggerTime) { this.poise = this.maxPoise; this.setState('approach'); } break;
      default: break;
    }
    this.integrate(dt, false);
  }

  /**
   * Gun micro-freeze (G2-C): GameWorld sets freezeT/hitFreezeT on hit. We hold AI + rig for those frames, at most one
   * freeze per 0.15 s (rapid fire can't lock an enemy) and never during telegraph/active (decal timers must stay in sync).
   */
  tickFreeze(dt) {
    const f = this.freezeT || 0; if (f <= 0) { this._frozen = false; return false; }
    const committed = this.atk && (this.atk.phase === 'telegraph' || this.atk.phase === 'active');
    if (!this._frozen) {
      if (committed || this.sys.time - (this._lastFreeze ?? -9) < 0.15) { this.freezeT = 0; this.hitFreezeT = 0; return false; }
      this._frozen = true; this._lastFreeze = this.sys.time; this.freezeT = Math.min(f, 0.08);
    }
    this.freezeT -= dt; this.hitFreezeT = Math.max(0, this.freezeT); this.wish.speed = 0; this.vel.multiplyScalar(0.5);
    if (this.freezeT <= 0) { this.freezeT = 0; this._frozen = false; }
    return true;
  }
  setState(s) { this.prevState = this.state; this.state = s; this.stateT = 0; if (s !== 'attack') this.superArmor = false; }

  patrol(dt, tgt) {
    if (tgt && tgt.alive) {
      const dx = tgt.pos.x - this.pos.x, dz = tgt.pos.z - this.pos.z; const d = Math.hypot(dx, dz);
      if (d < this.def.aggroRange && this.hasLOS(tgt)) { this.aggro(); return; }
    }
    // gentle wander around home
    if (this.state === 'idle' && this.stateT > 1.5 + this.sys.rng.next() * 2) { this.setState('patrol'); const a = this.sys.rng.next() * Math.PI * 2; this.patrolX = this.home.x + Math.sin(a) * 2.5; this.patrolZ = this.home.z + Math.cos(a) * 2.5; }
    if (this.state === 'patrol') {
      const dx = this.patrolX - this.pos.x, dz = this.patrolZ - this.pos.z; const d = Math.hypot(dx, dz);
      if (d < 0.3 || this.stateT > 4) this.setState('idle'); else this.steer(dx / d, dz / d, this.def.speed * 0.35);
    }
  }

  aggro(propagate = true) {
    if (!this.alive) return;
    if (this.state === 'idle' || this.state === 'patrol') this.setState('alert');
    if (propagate) for (const o of this.sys.list) if (o !== this && o.alive && (o.state === 'idle' || o.state === 'patrol')) { const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z; if (dx * dx + dz * dz < 49) o.aggro(false); }
  }

  // ---------------------------------------------------------------- sensing & steering helpers
  dist2(t) { const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z; return dx * dx + dz * dz; }
  hasLOS(t) {
    if (this.losT > 0) return this.los;
    this.losT = 0.2; this.los = this.sys.col ? this.sys.col.lineOfSight(this.pos.x, this.pos.z, t.pos.x, t.pos.z) : true; return this.los;
  }
  facingDiff(x, z) { return Math.abs(wrapAngle(Math.atan2(x - this.pos.x, z - this.pos.z) - this.facing)); }
  faceToward(x, z) { this.wantFacing = Math.atan2(x - this.pos.x, z - this.pos.z); }
  steer(dx, dz, speed) { this.wish.x = dx; this.wish.z = dz; this.wish.speed = speed; }
  /** Path toward a goal near the target: straight if clear, else follow the shared flow field (which leads to the target). */
  navTo(gx, gz, speed, dt) {
    const col = this.sys.col; let dx = gx - this.pos.x, dz = gz - this.pos.z; const d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    if (!col) { this.steer(dx / d, dz / d, speed); return; }
    this.directT -= dt;
    if (this.directT <= 0) { this.directT = 0.15 + (this.id % 5) * 0.01; this.direct = clearPath(col, this.pos.x, this.pos.z, gx, gz, this.radius); if (!this.direct) this.sys.flow.waypoint(this.pos.x, this.pos.z, this.radius, this.wp); }
    if (!this.direct && this.wp.ok) { dx = this.wp.x - this.pos.x; dz = this.wp.z - this.pos.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    else { dx /= d; dz /= d; }
    if (this.nudgeT > 0) { const nx = -dz * this.nudgeSign, nz = dx * this.nudgeSign; dx = dx * 0.4 + nx; dz = dz * 0.4 + nz; const l = Math.hypot(dx, dz); dx /= l; dz /= l; }
    this.steer(dx, dz, speed);
  }
  /** Move away from a point, choosing the most open of 8 directions (no backing into walls). */
  navAway(fx, fz, speed) {
    const col = this.sys.col; let bx = this.pos.x - fx, bz = this.pos.z - fz; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
    if (!col) { this.steer(bx, bz, speed); return; }
    let best = -1e9, sx = bx, sz = bz;
    for (let k = 0; k < 8; k++) {
      const a = Math.atan2(bx, bz) + (k - 3.5) * (Math.PI / 4) * 0.5; const dx = Math.sin(a), dz = Math.cos(a);
      let free = 0; for (let s = 0.5; s <= 3; s += 0.5) { if (col.overlaps(this.pos.x + dx * s, this.pos.z + dz * s, this.radius)) break; free = s; }
      const nx = this.pos.x + dx * free, nz = this.pos.z + dz * free; const gain = Math.hypot(nx - fx, nz - fz);
      const score = gain + free * 0.6 + (dx * bx + dz * bz) * 0.5; if (score > best) { best = score; sx = dx; sz = dz; }
    }
    this.steer(sx, sz, speed);
  }

  /** Integrate wish + knockback through collision (never ends inside solids). */
  integrate(dt, dead) {
    const def = this.def; const slow = moveMult(this); const col = this.sys.col;
    let tvx = 0, tvz = 0;
    if (!dead && this.wish.speed > 0 && !this.rooted) { tvx = this.wish.x * this.wish.speed * slow; tvz = this.wish.z * this.wish.speed * slow; }
    const a = Math.min(1, (def.accel || 15) * dt);
    this.vel.x += (tvx - this.vel.x) * a; this.vel.z += (tvz - this.vel.z) * a;
    if (this.state === 'stagger' || this.state === 'flinch') { this.vel.x *= 0.8; this.vel.z *= 0.8; }
    const kd = Math.exp(-9 * dt); this.knock.x *= kd; this.knock.z *= kd; if (Math.abs(this.knock.x) + Math.abs(this.knock.z) < 0.05) { this.knock.x = 0; this.knock.z = 0; }
    const mx = (this.vel.x + this.knock.x) * dt, mz = (this.vel.z + this.knock.z) * dt;
    const ox = this.pos.x, oz = this.pos.z;
    if (mx !== 0 || mz !== 0) {
      if (col) { const r = col.move(ox, oz, this.radius, mx, mz); this.pos.x = r.x; this.pos.z = r.z; if (r.hitWall) { this.knock.x = 0; this.knock.z = 0; this.vel.x = (r.x - ox) / dt; this.vel.z = (r.z - oz) / dt; this.lastHitWall = true; } else this.lastHitWall = false; }
      else { this.pos.x += mx; this.pos.z += mz; }
    } else this.lastHitWall = false;
    // facing
    let want = this.wantFacing;
    if (want == null && !dead && this.state !== 'attack' && (Math.abs(this.vel.x) + Math.abs(this.vel.z)) > 0.3) want = Math.atan2(this.vel.x, this.vel.z);
    if (want != null && !(this.state === 'attack' && this.atk && this.atk.phase !== 'aim')) {
      const diff = wrapAngle(want - this.facing); const maxT = (def.turnRate || 6) * (0.5 + 0.5 * slow) * this.turnMult * dt;
      this.facing = wrapAngle(this.facing + Math.max(-maxT, Math.min(maxT, diff)));
    }
    // stuck detection (wants to move but makes no progress) → sidestep nudge
    if (this.nudgeT > 0) this.nudgeT -= dt;
    this.progT += dt;
    if (this.progT >= 0.6) {
      const moved = Math.hypot(this.pos.x - this.lastX, this.pos.z - this.lastZ);
      if (this.wish.speed > 0.8 && moved < 0.1 * this.wish.speed * this.progT) { this.nudgeT = 0.6; this.nudgeSign = -this.nudgeSign; this.directT = 0; }
      this.lastX = this.pos.x; this.lastZ = this.pos.z; this.progT = 0;
    }
    if (this.losT > 0) this.losT -= dt;
    // footsteps (cheap cadence by distance)
    const sp = Math.hypot(this.vel.x, this.vel.z); this.stepAcc += sp * dt;
    const stride = 0.9 * (this.radius / 0.45); if (this.stepAcc > stride) { this.stepAcc = 0; this.sys.emit('footstep', { entity: this, pos: this.pos }); }
  }

  // ---------------------------------------------------------------- attacks
  /** First usable attack for distance d (cooldown ready, in range, not combo-only). */
  pickAttack(d, filter) {
    for (const a of this.def.attacks) {
      if (a.comboOnly || this.cooldowns[a.id] > 0) continue; if (a.needsCharge && this.mirrorCharge < a.needsCharge) continue; if (d < a.range[0] || d > a.range[1]) continue;
      if (filter && !filter(a)) continue; return a;
    }
    return null;
  }
  /** Ask for a token and start the attack. Returns true when started. */
  tryAttack(a, tgt) {
    if (!a) return false;
    if (a.needsLOS && !this.hasLOS(tgt)) return false;
    if (!this.sys.onScreen(this)) return false;
    const punish = this.sys.playerVulnerable(tgt);
    if (!this.sys.tokens.request(a.token, this, punish)) return false;
    this.startAttack(a, punish); return true;
  }
  startAttack(a, punish = false) {
    if (this.atk && this.atk.def !== a) this.sys.cancelTelegraphs(this);
    const A = this.atk || (this.atk = { def: null, phase: 'aim', t: 0, shapes: [], teleIds: [], dirX: 0, dirZ: 1, travelled: 0, len: 0, startX: 0, startZ: 0, hb: null });
    A.def = a; A.phase = 'aim'; A.t = 0; A.tele = a.telegraph; A.aim = punish ? a.aim * 0.5 : a.aim; A.laneId = 0; A.shapes.length = 0; A.teleIds.length = 0; A.travelled = 0; A.hb = null;
    this.lastToken = a.token; this.wallStunned = false;
    this.setState('attack'); this.superArmor = !!a.superArmor; this.rooted = a.kind === 'explode';
    this.sys.emit('attack:start', { entity: this, attackId: a.id, weapon: this.type });
  }
  runAttack(dt, tgt) {
    const A = this.atk; if (!A) { this.setState('approach'); return; }
    const a = A.def; A.t += dt;
    if (A.phase === 'aim') {
      if (tgt) { this.faceToward(tgt.pos.x, tgt.pos.z); this.turnMult = a.kind === 'charge' ? 1.6 : 1.3; }
      if (A.t >= (A.aim ?? a.aim)) { A.phase = 'telegraph'; A.t = 0; this.lockAttack(a, A); }
    } else if (A.phase === 'telegraph') {
      const left = A.tele - A.t; if (left <= (a.commit ?? 0.25)) this.hyper = true; // commit window: no flinch, little knockback
      if (a.kind === 'leap') this.leapMove(a, A);
      if (A.t >= A.tele) { A.phase = 'active'; A.t = 0; this.activateAttack(a, A); }
    } else if (A.phase === 'active') {
      this.hyper = true;
      const done = this.activeAttack(a, A, dt);
      if (done || (a.kind !== 'charge' && A.t >= a.active)) this.endActive(a, A);
    } else if (A.phase === 'recover') {
      this.superArmor = false;
      const rec = this.wallStunned ? (a.wallStun ?? this.def.wallStun) : a.recover;
      if (A.t >= rec * (statusStacks(this, 'shock') > 0 ? 1.25 : 1)) {
        this.wallStunned = false;
        const nextId = a.combo; const next = nextId ? attackById(this.def, nextId) : null;
        if (next && tgt && tgt.alive && Math.sqrt(this.dist2(tgt)) <= next.range[1] + 0.5 && this.sys.tokens.holds(a.token, this)) { this.startAttack(next); return; }
        this.sys.tokens.release(a.token, this);
        this.cooldowns[a.id] = Math.max(this.cooldowns[a.id], a.cooldown);
        if (next) this.cooldowns[a.id] = Math.max(this.cooldowns[a.id], next.cooldown);
        this.atk = null; this.rooted = false; this.setState(this.brain.reposition ? 'reposition' : 'approach');
      }
    }
  }
  fwd() { return { x: Math.sin(this.facing), z: Math.cos(this.facing) }; }
  /** Freeze the attack's ground shape(s) and emit telegraph events. */
  lockAttack(a, A) {
    const f = this.fwd(); const s = a.shape || {}; const ox = this.pos.x + f.x * (s.offset || 0), oz = this.pos.z + f.z * (s.offset || 0);
    A.dirX = f.x; A.dirZ = f.z; A.startX = this.pos.x; A.startZ = this.pos.z;
    const min = TELEGRAPH_MIN[this.def.weight] ?? 0.45; const dur = Math.max(a.telegraph, min); A.tele = dur;
    if (a.kind === 'leap' || a.kind === 'mortar') {
      const t = this.sys.target(); let tx = t ? t.pos.x : this.pos.x + f.x * 4, tz = t ? t.pos.z : this.pos.z + f.z * 4;
      if (a.kind === 'leap') { // land where the target stands now, limited by a clear flight lane
        let dx = tx - this.pos.x, dz = tz - this.pos.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
        const reach = Math.min(d - (t ? (t.radius || 0.4) + this.radius * 0.5 : 0), a.maxLeap);
        const free = this.sys.clearance(this.pos.x, this.pos.z, dx, dz, Math.max(0, reach), this.radius);
        tx = this.pos.x + dx * free; tz = this.pos.z + dz * free; A.dirX = dx; A.dirZ = dz; this.facing = Math.atan2(dx, dz);
        A.startX = this.pos.x; A.startZ = this.pos.z; A.endX = tx; A.endZ = tz;
        A.shapes.push(makeShape('circle', tx, tz, { r: s.r }));
      } else {
        if (!this.sys.onScreen(this)) { this.cancelAttack(); this.setState('approach'); return; } // G2-L: never lob from off-screen
        const sh = s.type === 'ring' ? makeShape('ring', tx, tz, { r: s.r, inner: s.inner }) : makeShape('circle', tx, tz, { r: s.r });
        this.sys.hazard(this, sh, dur, a.active, this.makeHit(a), a.id, COLORS.telegraph); // lobbed: committed once thrown
        this.sys.emit('enemy:lob', { entity: this, x: tx, z: tz, time: dur });
        return;
      }
    } else if (a.kind === 'projectile') {
      const pd = PROJECTILE_DEFS[a.projectile]; const n = Math.min(5, (a.count || 1) + (a.needsCharge ? Math.floor(this.mirrorCharge / 2) : 0));
      if (a.needsCharge) this.mirrorCharge = 0;
      for (let i = 0; i < n; i++) {
        const ang = this.facing + (i - (n - 1) / 2) * (a.spread || 0); const dx = Math.sin(ang), dz = Math.cos(ang);
        const reach = pd.speed * pd.life; const len = this.sys.col ? Math.max(1, this.sys.clearance(ox, oz, dx, dz, reach, pd.radius * 0.5)) : reach;
        A.shapes.push(makeShape('line', ox, oz, { facing: ang, len, width: s.width ?? pd.radius * 2.2 }));
      }
    } else if (a.kind === 'charge') {
      const ml = A.maxLenOverride || a.maxLen; A.maxLenOverride = 0; const len = this.sys.col ? this.sys.clearance(this.pos.x, this.pos.z, f.x, f.z, ml, this.radius) : ml;
      A.len = Math.max(0.5, len);
      A.shapes.push(makeShape('line', this.pos.x, this.pos.z, { facing: this.facing, len: A.len + s.width / 2, width: s.width }));
    } else if (a.kind === 'pound') {
      A.shapes.push(makeShape('circle', ox, oz, { r: s.r }));
      if (a.wave) A.shapes.push(makeShape('ring', ox, oz, { r: a.wave.outer, inner: a.wave.inner }));
    } else {
      A.shapes.push(makeShape(s.type, ox, oz, { r: s.r, angle: s.angle, facing: this.facing, len: s.len, width: s.width }));
    }
    for (const sh of A.shapes) A.teleIds.push(this.sys.telegraph(this, sh, dur, a.id, a.kind === 'explode' ? COLORS.telegraph : COLORS.telegraph));
  }
  makeHit(src, dirX = 0, dirZ = 0) {
    return { attacker: this, damage: Math.round((src.damage || 0) * this.dmgMult), element: src.element || 'physical', poiseDamage: src.poiseDamage || 0,
      knockback: src.knockback || 0, dir: { x: dirX, z: dirZ }, hitstop: src.hitstop || 0.05, status: src.status ? { ...src.status } : undefined, crit: false,
      tags: ['enemy', this.type, src.id || ''] };
  }
  activateAttack(a, A) {
    A.teleIds.length = 0;
    if (a.kind === 'projectile') {
      const pd = PROJECTILE_DEFS[a.projectile];
      for (const sh of A.shapes) this.sys.spawnProjectile(a.projectile, this, sh.x, sh.z, Math.sin(sh.facing), Math.cos(sh.facing), { life: sh.len / pd.speed, damageMult: this.dmgMult });
    } else if (a.kind === 'mortar') {
      /* hazard already scheduled at lock */
    } else if (a.kind === 'leap') {
      this.pos.x = A.endX; this.pos.z = A.endZ; this.hoverY = 0;
      this.sys.addHitbox(this, A.shapes[0], this.makeHit(a), 0.1, a.id);
      this.sys.emit('camera:shake', { strength: 0.15, duration: 0.15 });
    } else if (a.kind === 'charge') {
      // keep the lane visible while travelling (G1-06)
      const lane = A.shapes[0]; A.laneId = this.sys.telegraph(this, lane, Math.max(0.1, A.len / a.chargeSpeed), a.id + '_lane');
      A.hb = this.sys.addHitbox(this, makeShape('circle', this.pos.x, this.pos.z, { r: a.shape.width / 2 }), this.makeHit(a, A.dirX, A.dirZ), 99, a.id, { follow: true });
    } else if (a.kind === 'pound') {
      this.sys.addHitbox(this, A.shapes[0], this.makeHit(a), a.active, a.id);
      if (a.wave) this.sys.addHitbox(this, cloneShape(A.shapes[1]), this.makeHit({ ...a, ...a.wave, id: a.id + '_wave' }), a.wave.time, a.id + '_wave', { wave: a.wave });
      this.sys.emit('camera:shake', { strength: 0.35, duration: 0.3 });
    } else {
      this.sys.addHitbox(this, A.shapes[0], this.makeHit(a, A.dirX, A.dirZ), a.active, a.id, { pull: !!a.pull });
      if (a.kind === 'explode') this.sys.emit('camera:shake', { strength: 0.2, duration: 0.2 });
    }
  }
  /** Per-tick during active. Returns true when the active phase should end early (charge). */
  activeAttack(a, A, dt) {
    if (a.lunge && A.t < a.active) this.steer(A.dirX, A.dirZ, a.lunge);
    if (a.kind === 'charge') {
      const step = a.chargeSpeed * dt; const col = this.sys.col; const ox = this.pos.x, oz = this.pos.z;
      let nx = ox + A.dirX * step, nz = oz + A.dirZ * step; let hit = false;
      if (col) { const r = col.move(ox, oz, this.radius, A.dirX * step, A.dirZ * step); nx = r.x; nz = r.z; const prog = (nx - ox) * A.dirX + (nz - oz) * A.dirZ; if (r.hitWall && prog < step * 0.6) hit = true; }
      // stay inside the telegraphed lane (no sliding sideways out of it)
      const along = (nx - A.startX) * A.dirX + (nz - A.startZ) * A.dirZ; const lim = Math.min(along, A.len);
      this.pos.x = A.startX + A.dirX * lim; this.pos.z = A.startZ + A.dirZ * lim;
      if (col && col.overlaps(this.pos.x, this.pos.z, this.radius)) { const r = col.resolve(this.pos.x, this.pos.z, this.radius); this.pos.x = r.x; this.pos.z = r.z; hit = true; }
      this.vel.set(A.dirX * a.chargeSpeed, 0, A.dirZ * a.chargeSpeed); A.travelled = lim;
      if (A.hb) { A.hb.shape.x = this.pos.x; A.hb.shape.z = this.pos.z; }
      if (hit || A.travelled >= A.len - 1e-3 || A.t > a.active) {
        if (hit) { this.wallStunned = hit; if (hit) { this.sys.emit('camera:shake', { strength: 0.45, duration: 0.35 }); this.sys.emit('enemy:wallImpact', { entity: this, pos: this.pos }); } }
        this.vel.set(0, 0, 0); return true;
      }
      return false;
    }
    if (a.kind === 'explode' && A.t >= a.active) { this.die(null, 'self'); return true; }
    return false;
  }
  endActive(a, A) {
    if (A.hb) { this.sys.removeHitbox(A.hb); A.hb = null; }
    if (A.laneId) { this.sys.cancelTelegraph(A.laneId); A.laneId = 0; }
    A.phase = 'recover'; A.t = 0; this.superArmor = false;
    if (!a.combo) this.sys.tokens.release(a.token, this);
    if (!this.alive) return;
    if (this.wallStunned) this.setStateKeepAttack();
  }
  /** Leap flight happens inside the telegraph's last `flight` seconds so the decal stays up until touchdown. */
  leapMove(a, A) {
    const flight = 0.35; const k = (A.t - (A.tele - flight)) / flight; if (k <= 0) return;
    const c = Math.min(1, k); this.pos.x = A.startX + (A.endX - A.startX) * c; this.pos.z = A.startZ + (A.endZ - A.startZ) * c; this.hoverY = Math.sin(c * Math.PI) * 1.2;
    this.vel.set(0, 0, 0);
  }
  setStateKeepAttack() { /* stays in 'attack' recover phase; rig reads wallStunned → stagger pose */ }
  cancelAttack() {
    if (!this.atk) return;
    this.sys.cancelTelegraphs(this); if (this.atk.hb) this.sys.removeHitbox(this.atk.hb);
    this.sys.removeHitboxesOf(this);
    this.sys.tokens.releaseAll(this);
    const a = this.atk.def; this.cooldowns[a.id] = Math.max(this.cooldowns[a.id] || 0, a.cooldown * 0.5);
    if (this.atk.laneId) this.sys.cancelTelegraph(this.atk.laneId);
    this.atk = null; this.superArmor = false; this.rooted = false; this.wallStunned = false; this.hoverY = 0;
  }

  // ---------------------------------------------------------------- damage
  /**
   * Entity contract. hit.dir = direction from attacker toward this target. Numbers follow combat/damage.js
   * (computeDamage: crit, resist, armor, Corrode); enemy-specific rules layered on top: Sentinel frontal shield,
   * flinch (small enemies), poise stagger (big ones), super-armor windows, punish bonus while staggered/wall-stunned.
   * Called via GameWorld.dealHit (which emits hit/status:apply/hitstop) — we apply our own knockback (unmanaged entity).
   */
  takeHit(hit) {
    const r = { damage: 0, killed: false, staggered: false, blocked: false, evaded: false, immune: false, crit: !!hit.crit, knockback: 0, status: null, poiseBroken: false };
    if (!this.alive) return r;
    if (this.invulnerable) { r.evaded = true; r.immune = true; return r; }
    let mult = 1, pmult = 1;
    const mir = this.def.mirror; const tags = hit.tags instanceof Set ? [...hit.tags] : (hit.tags || []);
    if (mir && tags.includes('projectile') && this.state !== 'stagger' && this.state !== 'flinch' && !this.atk) {
      const dx = -(hit.dir?.x || 0), dz = -(hit.dir?.z || 0);
      if (Math.abs(dx) + Math.abs(dz) > 1e-4 && Math.abs(wrapAngle(Math.atan2(dx, dz) - this.facing)) <= mir.arc / 2) {
        r.blocked = true; r.reflected = true; this.mirrorCharge = Math.min(mir.maxCharge, this.mirrorCharge + 1); this.flashT = FLASH; this.flashColor = COLORS.shield;
        if (this.mirrorCharge >= 2 && this.cooldowns.mirror_burst > 0.4) this.cooldowns.mirror_burst = 0.4;
        this.sys.emit('enemy:reflect', { entity: this, hit, charge: this.mirrorCharge }); return r;
      }
    }
    const sh = this.def.shield;
    if (sh && this.state !== 'stagger' && !this.wallStunned && !(hit.tags && [].concat(hit.tags instanceof Set ? [...hit.tags] : hit.tags).includes('unblockable'))) {
      const dx = -(hit.dir?.x || 0), dz = -(hit.dir?.z || 0); let inc = null;
      if (Math.abs(dx) + Math.abs(dz) > 1e-4) inc = Math.atan2(dx, dz); else if (hit.attacker?.pos) inc = Math.atan2(hit.attacker.pos.x - this.pos.x, hit.attacker.pos.z - this.pos.z);
      if (inc != null && Math.abs(wrapAngle(inc - this.facing)) <= sh.arc / 2) { r.blocked = true; mult = sh.damageMult; pmult = sh.poiseMult; }
    }
    if (this.state === 'stagger' || this.wallStunned) mult *= this.punishMult ?? 1.25;
    let dmg = hit.damage > 0 ? Math.max(1, Math.round(computeDamage(hit, this) * mult)) : 0;
    if (this.godMode) dmg = 0;
    dmg = this.modifyDamage ? this.modifyDamage(dmg, hit) : dmg;
    r.damage = dmg; this.hp = Math.max(0, this.hp - dmg); this.sinceHit = 0;
    if (hit.status && !r.blocked) { const fresh = !this.statuses.has(hit.status.id); applyStatus(this, hit.status, hit.attacker || null); r.status = hit.status.id; if (fresh && !this._inDealHit) this.sys.emit('status:apply', { target: this, id: hit.status.id }); }
    this.flashT = FLASH; this.flashColor = r.blocked ? COLORS.shield : 0xffffff;
    const hr = this._hitReact; const dl = this.toLocal(hit.dir?.x || 0, hit.dir?.z || 0); hr.dirLocal.x = dl.x; hr.dirLocal.z = dl.z; hr.strength = Math.min(1, 0.3 + dmg / Math.max(20, this.maxHp * 0.3)); hr.t = 0;
    if (this.state === 'idle' || this.state === 'patrol' || this.state === 'alert') this.aggro();
    if (this.hp <= 0) { r.killed = true; this.die(hit, 'killed'); return r; }
    // poise
    const pd = (hit.poiseDamage || 0) * pmult;
    if (pd > 0) {
      this.poiseTimer = 2.0;
      if (this.superArmor) this.poise = Math.max(1, this.poise - pd * 0.5); // super armor erodes but can't break
      else this.poise -= pd;
    }
    if (this.def.flinch) {
      // poise-based flinch (G1-02): small enemies flinch when poise breaks, then get a short flinch immunity so
      // rapid-fire weapons can't stunlock; the commit window (hyper) at the end of a windup can't be interrupted.
      if (this.poise <= 0) {
        const heavy = pd >= this.maxPoise * 1.5;
        if (this.hyper || this.flinchImmuneT > 0 || this.state === 'spawn') this.poise = 1;
        else {
          this.poise = this.maxPoise; this.flinchImmuneT = (this.def.flinchImmune ?? 1) + (heavy ? this.def.staggerTime : 0);
          r.staggered = heavy; r.poiseBroken = true; this.cancelAttack(); this.setState(heavy ? 'stagger' : 'flinch');
          if (heavy) this.sys.emit('enemy:stagger', { entity: this });
        }
      }
    } else if (this.poise <= 0 && this.state !== 'stagger') {
      r.staggered = true; r.poiseBroken = true; this.cancelAttack(); this.setState('stagger'); this.poise = 0;
      this.sys.emit('enemy:stagger', { entity: this }); this.onStagger?.();
    }
    let kb = (hit.knockback || 0) / Math.max(0.5, this.mass);
    if (this.superArmor || this.rooted) kb *= this.rooted ? 0 : 0.15; else if (this.hyper) kb *= 0.3; if (r.staggered) kb *= 1.35; if (r.blocked) kb *= 0.5;
    r.knockback = Math.min(18, kb);
    if (r.knockback > 0) { const dx = hit.dir?.x || 0, dz = hit.dir?.z || 0; const l = Math.hypot(dx, dz); if (l > 1e-4) { this.knock.x += (dx / l) * r.knockback; this.knock.z += (dz / l) * r.knockback; } }
    this.afterHit?.(hit, r);
    return r;
  }
  toLocal(x, z) { const c = Math.cos(-this.facing), s = Math.sin(-this.facing); return { x: x * c + z * s, z: -x * s + z * c }; }
  tickStatuses(dt) {
    const dot = tickCombatant(this, dt); // statuses + poise regen (combat/damage.js rules)
    if (dot > 0) {
      this.flashT = Math.max(this.flashT, 0.05); this.flashColor = 0xff7a1a;
      const burn = this.statuses.get('burn');
      this.sys.emit('hit', { target: this, attacker: burn?.source || null, hit: { damage: dot, element: 'ember', tags: ['dot'], dir: { x: 0, z: 0 } }, result: { damage: dot, killed: this.hp <= 0, staggered: false, blocked: false, dot: true }, point: { x: this.pos.x, y: 1.2, z: this.pos.z } });
      if (this.hp <= 0) { this.alive = true; this.die(null, 'burn'); }
    }
  }
  die(hit, cause) {
    if (this._dead) return; this._dead = true;
    this.alive = false; this.cause = cause; this.cancelAttack(); this.superArmor = false; this.invulnerable = false; this.rooted = false;
    this.setState('dead'); this.deathT = 0; this.sys.tokens.releaseAll(this); this.sys.stats.killed++;
    if (hit?.knockback) { const l = Math.hypot(hit.dir?.x || 0, hit.dir?.z || 0) || 1; this.knock.x += ((hit.dir?.x || 0) / l) * hit.knockback * 0.4; this.knock.z += ((hit.dir?.z || 0) / l) * hit.knockback * 0.4; }
    this.sys.emit('death', { entity: this, hit: hit || null, cause, killer: hit?.attacker || null });
    this.onDie?.(hit, cause);
  }
  /** GameWorld hooks */
  onRemoved() { this.sys._forget(this); }
  dispose() { this.rig?.dispose?.(); }

  // ---------------------------------------------------------------- visuals
  syncRoot() { if (this.root) { this.root.position.set(this.pos.x, this.hoverY, this.pos.z); this.root.rotation.y = this.facing; } }
  visual(dt) {
    this.syncRoot(); const st = this.rigState; const sp = Math.hypot(this.vel.x, this.vel.z);
    st.speed = this.alive ? sp : 0; st.maxSpeed = this.def.speed;
    const ml = this.toLocal(this.vel.x, this.vel.z); const l = Math.hypot(ml.x, ml.z) || 1; st.moveLocal.x = ml.x / l; st.moveLocal.z = ml.z / l;
    st.stagger = this.state === 'stagger' || this.wallStunned; st.dead = !this.alive; st.deathT = this.deathT;
    const A = this.atk;
    if (A && this.alive) {
      const a = A.def; const act = this._action; act.name = a.id;
      const tot = a.aim + a.telegraph + (a.kind === 'charge' ? A.len / a.chargeSpeed : a.active) + (this.wallStunned ? this.def.wallStun : a.recover);
      const before = A.phase === 'aim' ? 0 : A.phase === 'telegraph' ? a.aim : A.phase === 'active' ? a.aim + a.telegraph : a.aim + a.telegraph + (a.kind === 'charge' ? A.len / a.chargeSpeed : a.active);
      act.t = Math.min(1, (before + A.t) / Math.max(0.01, tot)); act.phase = A.phase === 'aim' || A.phase === 'telegraph' ? 'windup' : A.phase;
      st.action = act;
    } else if (this.state === 'spawn') { const act = this._action; act.name = 'spawn'; act.t = Math.min(1, this.stateT / SPAWN_TIME); act.phase = 'active'; st.action = act; }
    else st.action = null;
    const hr = this._hitReact; if (hr.strength > 0) { hr.t += dt * 4; if (hr.t >= 1) { hr.strength = 0; st.hitReact = null; } else st.hitReact = hr; } else st.hitReact = null;
    if (this.flashT > 0 || this._flashOn) { this.flashT = Math.max(0, this.flashT - dt); const a = this.flashT / FLASH; try { this.rig.setTint?.(this.flashColor, a * 0.85); } catch { /* optional */ } this._flashOn = a > 0; }
    try { this.rig.update(this._frozen ? 0 : dt, st); } catch (e) { if (!this._rigErr) { this._rigErr = true; console.warn('[enemies] rig.update failed', this.type, e); } }
  }
  /** UI-friendly snapshot. */
  info() { return { id: this.id, type: this.type, hp: this.hp, maxHp: this.maxHp, state: this.state, poise: this.poise, maxPoise: this.maxPoise, attack: this.atk?.def.id ?? null, phase: this.atk?.phase ?? null }; }
}
