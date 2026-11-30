// Player controller (the Warden). Owner: A.
// The Player object IS the player entity (Entity contract) and is driven by GameWorld.fixedUpdate.
// States: move · attack · charge · dash · heal · hurt · dead.
// Timing model: every action advances in whole sim frames (60 Hz). Presses are drained from ctx.input at the
// start of each fixed tick, stamped with sim time and kept in a 150 ms buffer; cancel rules below decide
// when a buffered action may interrupt the current one.
import * as THREE from 'three';
import { createEntity } from '../combat/entity.js';
import { applyHit, moveMult } from '../combat/damage.js';
import { InputBuffer } from './inputBuffer.js';
import { aimAssist } from './aimAssist.js';
import { createFallbackRig } from './fallbackRig.js';
import { WEAPONS, SIDEARM, DEFAULT_LOADOUT, attackFrames, firstLight } from '../weapons/defs.js';
import { createWeaponModel, disposeObject } from '../weapons/models.js';
import { PLAYER_TUNING } from './tuning.js';
import { GUNS, GUN_BASH } from '../weapons/guns.js';
import { magSize, heatMax, gunState, hasAmmo, fireShot, beamFrame, coolGuns, needsReload, startReload, reloadPress, finishReload, muzzle, fxKind } from './gunKit.js';
import { defaultCombatStats, applyMetaStats } from './stats.js';
import { ProcRuntime } from '../combat/procs.js';

export { PLAYER_TUNING };
const CTX_MOVE = Object.freeze({ dash: true, heavy: true, special: true, light: true, ranged: true, heal: true, swap: true, reload: true, consumeFailed: true });
const CTX_DASH_ONLY = Object.freeze({ dash: true });
const CTX_DASH_CANCEL = Object.freeze({ heavy: true, special: true, light: true, ranged: true });
const BUFFERED = new Set(['attack', 'heavy', 'special', 'ranged', 'dash', 'heal', 'swap', 'interact', 'reload']);
const ALL = { ...WEAPONS, ...GUNS };
export const DEFAULT_HYBRID_LOADOUT = ['glaive', 'rifle'];
const TAU = Math.PI * 2;
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const smooth = (u) => u * u * (3 - 2 * u);
const STATUS_DUR = { burn: 3, shock: 2.5, corrode: 5 };

export class Player {
  /** @param {object} ctx @param {import('../world.js').GameWorld} world @param {{x?,z?,rig?,loadout?:string[]}} o */
  constructor(ctx, world, o = {}) {
    const T = PLAYER_TUNING;
    Object.assign(this, createEntity({ kind: 'player', team: 'player', type: 'warden', x: o.x || 0, z: o.z || 0, radius: T.radius, hp: T.hp, maxPoise: T.maxPoise, mass: 1 }));
    this.takeHit = this._takeHit; // override base
    this.ctx = ctx; this.world = world; this.input = ctx.input; this.events = ctx.events; this.height = 1.8;
    this.T = T; this.buffer = new InputBuffer(T.buffer, T.bufferWindows);
    this.state = 'move'; this.stateT = 0;
    this.moveVel = new THREE.Vector3(); this.moveIn = { x: 0, z: 0 };
    this.aimDir = { x: 0, z: 1 }; this.aimSource = 'facing'; this.aimHoldT = 0; this._aimPt = new THREE.Vector3();
    this.loadout = (o.loadout || DEFAULT_HYBRID_LOADOUT).filter((id) => ALL[id]); if (!this.loadout.length) this.loadout = ['glaive']; this.weaponIndex = 0;
    this.explicitLoadout = !!o.loadout; this.gunStates = {}; this.reload = null; this.aimDist = 8; this.cameraAimLead = 0; this._perfectDodgeCd = 0;
    this.atk = null; this.comboNext = null; this.comboLinger = 0;
    this.charge = null; this.dash = null; this.heal = null; this.hurt = null;
    this.dashCharges = T.dash.charges; this.dashRecharge = 0;
    this.flasks = T.flask.charges; this.ammo = SIDEARM.ammo.max; this.ammoT = 0;
    this.specialCd = {}; this.invulnT = 0; this.deathT = 0; this.stride = 0;
    this.latency = []; this._pressFrame = {}; // [{action, pressFrame, startFrame}] for measurement
    this.extraVel = new THREE.Vector3();
    // ---- stats (meta-driven when ctx.meta exists; see src/meta/README.md)
    this.maxSpeed = T.maxSpeed; this.maxDashCharges = T.dash.charges; this.flaskMax = T.flask.charges; this.flaskHealFrac = T.flask.heal / T.hp;
    this.stats = defaultCombatStats(); this.buffs = []; this.shield = 0; this.shieldUntil = 0; this.ward = null; this.empower = null; this._wasLow = false;
    this.procs = new ProcRuntime(this, world, this.events); this._unsub = [];
    if (ctx.meta?.playerStats) {
      const pull = () => { try { applyMetaStats(this, ctx.meta.playerStats()); } catch (e) { console.warn('[player] meta stats failed', e); } };
      pull(); this.hp = this.maxHp; this.flasks = this.flaskMax; this.dashCharges = this.maxDashCharges;
      if (this.events) this._unsub.push(this.events.on('meta:changed', pull));
    }
    if (this.events) this._unsub.push(this.events.on('evade', (p) => { if (p.target === this) this._onEvade(p); }));
    this._prevFacing = this.facing; this.turnRateObserved = 0;
    this._rigState = { speed: 0, maxSpeed: T.maxSpeed, moveLocal: { x: 0, z: 0 }, turnRate: 0, grounded: true, action: null, hitReact: null, stagger: false, dead: false, deathT: 0, dash: null, aimLocal: { x: 0, z: 1 }, weapon: null };
    this._action = { name: '', t: 0, phase: 'windup', swing: null, bounds: [0.25, 0.5], weapon: '', kind: '', charge: 0, id: '' };
    this._dashState = { t: 0 };
    this.rig = o.rig || createFallbackRig({ name: 'hunterFallback' });
    this.weaponFactory = o.weaponFactory || createWeaponModel; // B's art/characters/weapons.js when available
    this.root = this.rig.root;
    this.weaponModel = null; this._equipModel();
  }

  get weaponId() { return this.loadout[this.weaponIndex] || 'glaive'; }
  get weapon() { return ALL[this.weaponId] || WEAPONS.glaive; }
  get isGun() { return !!this.weapon.gun; }
  weaponDef(id) { return ALL[id] || null; }
  /** Replace the loadout (primary, secondary). Keeps per-gun magazines. */
  setLoadout(ids, active = 0) { const l = ids.filter((id) => ALL[id]); if (!l.length) return; this.loadout = l; this.weaponIndex = Math.min(active, l.length - 1); this.atk = null; this.comboNext = null; if (this.state !== 'dead') this._setState('move'); this._equipModel(); this.events?.emit('weapon:swap', { entity: this, weapon: this.weaponId }); }
  /** HUD-friendly snapshot (UI owner may poll this). */
  hud() { const w = this.weapon, g = w.gun ? gunState(this, w) : null; return { gun: !!w.gun, mag: g ? g.mag : null, magMax: w.ammo ? magSize(this, w) : null, heat: g && w.heat ? g.heat / heatMax(this, w) : null, overheated: !!g?.overheated, empowered: !!g?.empowered, reload: this.reload ? { t: this.reload.f / this.reload.frames, perfect: this.reload.perfect.map((f) => f / this.reload.frames), jammed: this.reload.jammed } : null, loadout: this.loadout.slice(), hp: this.hp, maxHp: this.maxHp, flasks: this.flasks, flaskMax: this.flaskMax, dashCharges: this.dashCharges, dashMax: this.maxDashCharges, shield: this.shield, ammo: this.ammo, ammoMax: SIDEARM.ammo.max, weapon: this.weaponId, specialCd: this.specialCd[this.weaponId] || 0, specialMax: this.weapon.special.cooldown, state: this.state }; }

  _equipModel() {
    if (this.weaponModel) { (this.rig.detach ? this.rig.detach(this.weaponModel) : this.weaponModel.parent?.remove(this.weaponModel)); if (!this.weaponModel.userData.sharedGeometry) disposeObject(this.weaponModel); }
    let m; try { m = this.weaponFactory(this.weapon.model); } catch { m = null; }
    if (!m || (this.weapon.gun && m.userData?.weaponKind && m.userData.weaponKind !== 'gun')) m = createWeaponModel(this.weapon.model);
    if (this.rig.setWeapon) this.rig.setWeapon(m, this.weaponId); else this.rig.attach?.(m, 'hand_r');
    this.weaponModel = m;
  }

  // ───────────────────────────────────────────── input
  _drainInput(world) {
    const presses = this.input.consumePresses();
    for (const p of presses) {
      if (!BUFFERED.has(p.action)) { this.events?.emit('input:press', { action: p.action }); continue; }
      this.buffer.push(p.action, world.time); this._pressFrame[p.action] = world.frame;
    }
    this.buffer.prune(world.time);
    // movement (screen → world: x→+X, y→−Z, rotated by camera yaw)
    const mv = this.input.moveVector(); const yaw = world.cameraRig?.yaw || 0;
    const cx = Math.cos(yaw), sx = Math.sin(yaw);
    // rotate (x, -y) by camera yaw about +Y
    this.moveIn.x = mv.x * cx - mv.y * sx; this.moveIn.z = -mv.y * cx - mv.x * sx;
    this._computeAim(world);
  }
  _computeAim(world) {
    const v = this.input.virtual; let x = 0, z = 0, src = null;
    if (v?.aimPoint) { x = v.aimPoint[0] - this.pos.x; z = v.aimPoint[1] - this.pos.z; src = 'virtual'; }
    else if (v?.aim) { x = v.aim[0]; z = -v.aim[1]; src = 'virtual'; }
    else {
      const st = this.input.stickAim?.();
      if (st) { x = st.x; z = -st.y; src = 'stick'; }
      else if (this.input.device === 'kbm' && this.input.mouse?.moved && world.cameraRig?.screenToGround) {
        const p = world.cameraRig.screenToGround(this.input.mouse.ndcX, this.input.mouse.ndcY, this._aimPt);
        if (p) { x = p.x - this.pos.x; z = p.z - this.pos.z; src = 'mouse'; }
      }
    }
    let l = Math.hypot(x, z);
    if (!src || l < 0.05) {
      l = Math.hypot(this.moveIn.x, this.moveIn.z);
      if (l > 0.2) { x = this.moveIn.x; z = this.moveIn.z; src = 'move'; } else { x = Math.sin(this.facing); z = Math.cos(this.facing); l = 1; src = 'facing'; }
    }
    this.aimDir.x = x / l; this.aimDir.z = z / l; this.aimSource = src;
    this.aimDist = src === 'virtual' || src === 'mouse' ? l : (this.weapon.aimRange ?? 8) * 0.6;
  }
  /** Aim direction for starting an action, with soft aim-assist applied. Returns {x,z,target}. */
  _assistedAim(kind) {
    const s0 = this.ctx.settings?.get?.('aimAssist') ?? 0.5;
    if (this.isGun && kind !== 'quick') {
      // guns: stronger assist — stick magnetism, looser mouse cone than melee
      const A = this.weapon.assist || {}, src = this.aimSource;
      const mul = src === 'mouse' ? 0.6 : src === 'stick' ? 1.15 : 1.0;
      return aimAssist(this.pos, this.aimDir, this.world.enemies, { strength: Math.min(1, s0 * mul), maxDist: A.maxDist ?? 14, minCone: 0.06, maxCone: (A.cone ?? 0.2) * 1.6 });
    }
    const srcMul = this.aimSource === 'mouse' ? 0.35 : this.aimSource === 'move' || this.aimSource === 'facing' ? 1.0 : 0.85;
    const ranged = kind === 'ranged' || kind === 'special';
    return aimAssist(this.pos, this.aimDir, this.world.enemies, { strength: s0 * srcMul, maxDist: ranged ? 15 : 5.5, minCone: ranged ? 0.06 : 0.15, maxCone: ranged ? 0.3 : 0.7 });
  }
  _consume(action) { return this.buffer.consume(action, this.world.time); }
  _has(action) { return this.buffer.has(action, this.world.time); }
  _noteStart(action) {
    const pf = this._pressFrame[action];
    if (pf !== undefined) { this.latency.push({ action, pressFrame: pf, startFrame: this.world.frame, frames: this.world.frame - pf }); if (this.latency.length > 64) this.latency.shift(); delete this._pressFrame[action]; }
  }

  // ───────────────────────────────────────────── simulation
  fixedUpdate(dt, world) {
    this.world = world;
    this._drainInput(world);
    this._timers(dt);
    this.extraVel.set(0, 0, 0); this.ghost = false;
    if (!this.alive) { this._setState('dead'); this.deathT += dt; this.moveVel.multiplyScalar(0.8); this.vel.copy(this.moveVel); return; }
    this.stateT += dt;
    switch (this.state) {
      case 'move': this._tickMove(dt); break;
      case 'attack': this._tickAttack(dt); break;
      case 'charge': this._tickCharge(dt); break;
      case 'dash': this._tickDash(dt); break;
      case 'heal': this._tickHeal(dt); break;
      case 'hurt': this._tickHurt(dt); break;
      case 'reload': this._tickReload(dt); break;
      default: this._setState('move');
    }
    const d = this.T.dash;
    this.invulnerable = this.invulnT > 0 || (this.state === 'dash' && this.dash && this.dash.t >= d.iStart - 1e-9 && this.dash.t < d.iEnd);
    this.superArmor = this.state === 'attack' && !!this.atk?.def.superArmor && this.atk.f < this.atk.def.frames.windup + this.atk.def.frames.active;
    this.vel.set(this.moveVel.x + this.extraVel.x, 0, this.moveVel.z + this.extraVel.z);
    // observed turn rate for rig lean
    this.turnRateObserved = wrap(this.facing - this._prevFacing) / dt; this._prevFacing = this.facing;
    this.cameraAimLead = this.isGun ? 3.5 : 0;
  }
  _timers(dt) {
    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.aimHoldT > 0) this.aimHoldT -= dt;
    if (this.comboLinger > 0) { this.comboLinger--; if (this.comboLinger === 0) this.comboNext = null; }
    const d = this.T.dash;
    if (this.dashCharges < this.maxDashCharges && this.state !== 'dash') { this.dashRecharge -= dt; if (this.dashRecharge <= 0) { this.dashCharges++; this.dashRecharge = d.recharge; this.events?.emit('dash:recharge', { entity: this, charges: this.dashCharges }); } }
    const am = SIDEARM.ammo;
    if (this.ammo < am.max) { this.ammoT -= dt; if (this.ammoT <= 0) { this.ammo++; this.ammoT = am.regenInterval; } }
    for (const k in this.specialCd) if (this.specialCd[k] > 0) this.specialCd[k] = Math.max(0, this.specialCd[k] - dt);
    coolGuns(this, dt); if (this._perfectDodgeCd > 0) this._perfectDodgeCd -= dt;
    const now = this.world.time;
    if (this.buffs.length) this.buffs = this.buffs.filter((b) => b.until > now);
    if (this.shield > 0 && now >= this.shieldUntil) this.shield = 0;
    if (this.ward && now >= this.ward.until) this.ward = null;
    if (this.empower && now >= this.empower.until) this.empower = null;
    const low = this.alive && this.hp / this.maxHp < 0.35;
    if (low && this.procs.procs.length) this.procs.trigger('low_hp', { pos: this.pos }); // buff refreshes while low
    this._wasLow = low;
  }
  _setState(s) { if (this.state !== s) { this.state = s; this.stateT = 0; } }

  _locomote(dt, mul = 1) {
    const T = this.T, max = this.maxSpeed * mul * moveMult(this) * (this.weapon.moveSpeedMul ?? 1);
    let tx = this.moveIn.x * max, tz = this.moveIn.z * max;
    const has = tx * tx + tz * tz > 1e-6;
    const rate = (this.maxSpeed / (has ? T.accelTime : T.decelTime)) * dt;
    const dx = tx - this.moveVel.x, dz = tz - this.moveVel.z, dl = Math.hypot(dx, dz);
    if (dl <= rate) { this.moveVel.x = tx; this.moveVel.z = tz; } else { this.moveVel.x += (dx / dl) * rate; this.moveVel.z += (dz / dl) * rate; }
  }
  _turnToward(x, z, rate, dt) {
    if (x * x + z * z < 1e-8) return;
    const target = Math.atan2(x, z), diff = wrap(target - this.facing), maxStep = rate * dt;
    this.facing = wrap(this.facing + Math.max(-maxStep, Math.min(maxStep, diff)));
  }

  /** Try to start any buffered action that is allowed from `from` context. Returns true if something started. */
  _tryActions(from) {
    // priority: dash > heavy > special > light > ranged > heal > swap
    if (from.dash && this._has('dash') && this.dashCharges > 0) { this._consume('dash'); this._startDash(); return true; }
    if (from.heavy && this._has('heavy')) { this._consume('heavy'); this._startCharge(); return true; }
    if (from.special && this._has('special')) {
      const cd = this.specialCd[this.weaponId] || 0;
      if (cd <= 0) { this._consume('special'); this._noteStart('special'); this.specialCd[this.weaponId] = this.weapon.special.cooldown; this._startAttack(this.weapon.special.attack); return true; }
      else if (from.consumeFailed) { this._consume('special'); this.events?.emit('special:cooldown', { entity: this, remaining: cd }); }
    }
    if (from.light && this._has('attack')) {
      const next = from.chainTo || (this.comboNext && this.weapon.attacks[this.comboNext]) || firstLight(this.weapon);
      if (this.isGun && !hasAmmo(this, this.weapon, next.shots?.[0]?.ammo ?? 1)) {
        // empty → the press becomes a reload (never discarded)
        if (from.reload !== false) { this._consume('attack'); this._noteStart('attack'); if (needsReload(this, this.weapon) && !gunState(this, this.weapon).overheated) { startReload(this, this.weapon); return true; } }
      } else { this._consume('attack'); this._noteStart('attack'); this._startAttack(next); return true; }
    }
    if (from.ranged && this._has('ranged')) {
      this._consume('ranged');
      if (this.isGun) { this._noteStart('ranged'); this._startAttack(GUN_BASH); return true; } // secondary band: quick melee bash
      if (this.ammo > 0) { this._noteStart('ranged'); this._fire(); return true; }
      this.events?.emit('ranged:empty', { entity: this });
    }
    if (from.reload && this._has('reload') && this.isGun) {
      this._consume('reload');
      if (needsReload(this, this.weapon) && !gunState(this, this.weapon).overheated) { this._noteStart('reload'); startReload(this, this.weapon); return true; }
    }
    if (from.heal && this._has('heal')) {
      this._consume('heal');
      if (this.flasks > 0 && this.hp < this.maxHp) { this._noteStart('heal'); this._startHeal(); return true; }
      this.events?.emit('heal:denied', { entity: this, reason: this.flasks > 0 ? 'full' : 'empty' });
    }
    if (from.swap && this._has('swap')) { this._consume('swap'); this._swap(); return false; }
    return false;
  }

  // ── move
  _tickMove(dt) {
    if (this.isGun) {
      const g = gunState(this, this.weapon);
      if (g.overheated) { startReload(this, this.weapon, true); this._runCurrent(dt); return; }
      // held trigger keeps auto weapons firing; empty magazine auto-reloads
      if (this.input.held('attack') && firstLight(this.weapon).auto && !this._has('attack')) { this.buffer.push('attack', this.world.time); }
      if (this.weapon.ammo && g.mag <= 0 && !this._has('dash')) { if (this._consume('attack')) this._noteStart('attack'); startReload(this, this.weapon); this._runCurrent(dt); return; }
    }
    if (this._tryActions(CTX_MOVE)) { this._runCurrent(dt); return; }
    this._locomote(dt, 1);
    const sp = Math.hypot(this.moveVel.x, this.moveVel.z);
    // guns: twin-stick — facing locked to aim whenever aim is explicit
    if (this.isGun && this.aimSource !== 'move' && this.aimSource !== 'facing') this._turnToward(this.aimDir.x, this.aimDir.z, 40, dt);
    else if (this.aimSource === 'stick' || this.aimHoldT > 0) this._turnToward(this.aimDir.x, this.aimDir.z, this.T.turnRate, dt);
    else if (sp > 0.3 && Math.hypot(this.moveIn.x, this.moveIn.z) > 0.1) this._turnToward(this.moveIn.x, this.moveIn.z, this.T.turnRate, dt);
    // footsteps
    this.stride += sp * dt;
    if (this.stride >= this.T.footstepStride) { this.stride = 0; this.events?.emit('footstep', { entity: this, pos: this.pos }); }
  }
  /** Run the first tick of a state that was just entered (zero-latency start). */
  _runCurrent(dt) {
    if (this.state === 'attack') this._tickAttack(dt, true);
    else if (this.state === 'dash') this._tickDash(dt);
    else if (this.state === 'charge') this._tickCharge(dt);
    else if (this.state === 'heal') this._tickHeal(dt);
    else if (this.state === 'reload') this._tickReload(dt, true);
  }

  // ── attacks
  _startAttack(def, weaponId = null) {
    const aim = this._assistedAim(def.kind);
    this.facing = Math.atan2(aim.x, aim.z); this._prevFacing = this.facing;
    let lunge = def.lunge ? def.lunge.dist : 0;
    if (aim.target && lunge > 0 && !this.weapon.gun) {
      const d = Math.hypot(aim.target.pos.x - this.pos.x, aim.target.pos.z - this.pos.z);
      lunge = Math.max(0, Math.min(lunge, d - (aim.target.radius || 0.4) - this.radius - 0.35));
    }
    const wid = weaponId || (def.kind === 'ranged' ? SIDEARM.id : this.weaponId);
    if (def.heatCost) { const g = gunState(this, this.weapon); g.heat += def.heatCost; g.coolDelay = 0.4; }
    this.atk = { def, f: 0, acc: 0, weapon: wid, target: aim.target, lunge, aimX: aim.x, aimZ: aim.z, total: attackFrames(def), phase: 'windup', fullCharge: false };
    this.charge = null; this.dash = null; this.heal = null;
    this._setState('attack'); this.aimHoldT = this.T.aimFacingHold;
    if (def.kind === 'light') this.comboNext = null;
    this.events?.emit('attack:start', { entity: this, attackId: def.id, weapon: wid, kind: def.kind, facing: this.facing });
  }
  _fire() { this.ammo--; this.ammoT = SIDEARM.ammo.regenDelay; this._startAttack(SIDEARM.attack, SIDEARM.id); this.events?.emit('ranged:fire', { entity: this, ammo: this.ammo }); }

  _tickAttack(dt, first = false) {
    const a = this.atk; if (!a) { this._setState('move'); return; }
    const def = a.def, W = def.frames.windup, A = def.frames.active, f = a.f, c = def.cancel || {};
    // ---- cancels (evaluated before this frame's actions)
    if (!first) {
      const recover = f >= W + A;
      // Hades-style: dash may cancel anticipation (windup) of any attack, and anything from the commit frame on
      const dashOk = f < W || f >= (c.dash ?? W + A);
      const chainOk = def.next && f >= (c.chain ?? W + A) && f <= (c.chainEnd ?? 999);
      // every press resolves: keep presses alive while they will become legal later in this attack
      if (!dashOk && this._has('dash')) this.buffer.refresh('dash', this.world.time);
      if (def.next && f < (c.chain ?? W + A) && this._has('attack')) this.buffer.refresh('attack', this.world.time);
      if (!recover && (this._has('heavy') || this._has('special'))) { this.buffer.refresh('heavy', this.world.time); this.buffer.refresh('special', this.world.time); }
      // held trigger on auto guns chains automatically
      if (def.auto && chainOk && this.input.held('attack') && !this._has('attack')) this.buffer.push('attack', this.world.time);
      const isRanged = def.kind === 'ranged';
      const fl = this._fl || (this._fl = {}), rangedChain = isRanged && f >= (c.chain ?? 99);
      fl.dash = dashOk; fl.heavy = (recover && !isRanged) || rangedChain; fl.special = recover; fl.light = !!chainOk || rangedChain;
      fl.chainTo = chainOk ? this.weapon.attacks[def.next] : null; fl.ranged = rangedChain || (!isRanged && recover); fl.reload = recover && this.isGun;
      if (this._tryActions(fl)) { this._runCurrent(dt); return; }
      // holding the sidearm trigger re-fires at the auto cadence
      if (isRanged && f >= SIDEARM.autoFireFrames && this.input.held('ranged') && this.ammo > 0) { this._fire(); this._tickAttack(dt, true); return; }
    }
    // ---- attack speed: advance 0..2 timeline frames this tick (frame events fire exactly once each)
    const spd = this._attackSpeed(a);
    a.acc += spd; let n = Math.floor(a.acc + 1e-9); a.acc -= n; if (n > 2) n = 2;
    let ev = 0, ez = 0;
    for (let k = 0; k < n && this.atk === a; k++) { const d = this._attackFrame(a, dt); ev += d.x; ez += d.z; }
    this.extraVel.x = ev; this.extraVel.z = ez;
    const phase = a.phase || 'windup';
    // ---- turning: limited per phase; track assist target if alive, else live aim
    let tx = this.aimDir.x, tz = this.aimDir.z;
    if (this.isGun && def.kind !== 'quick') { const as = this._assistedAim(def.kind); tx = as.x; tz = as.z; } // stick/mouse magnetism while firing
    else if (a.target?.alive) { tx = a.target.pos.x - this.pos.x; tz = a.target.pos.z - this.pos.z; }
    this._turnToward(tx, tz, (def.turn?.[phase] ?? 4) * Math.max(1, spd), dt);
    this._locomote(dt, def.move || 0);
    if (this.atk === a && a.f >= a.total) {
      this.comboNext = def.kind === 'light' ? def.next : null; this.comboLinger = this.comboNext ? this.T.comboLingerFrames : 0;
      this.atk = null; this._setState('move');
    }
  }
  _attackSpeed(a) {
    if (a.def.kind === 'ranged') return 1;
    let s = (this.stats.attackSpeed || 1) * (this.stats.weaponSpeed[a.weapon] || 1);
    for (const b of this.buffs) if (b.attackSpeedPct) s *= 1 + b.attackSpeedPct / 100;
    return Math.max(0.5, Math.min(2, s));
  }
  /** Run one timeline frame of the current attack; returns lunge velocity contribution. */
  _attackFrame(a, dt) {
    const def = a.def, W = def.frames.windup, A = def.frames.active, f = a.f, out = this._lv || (this._lv = { x: 0, z: 0 });
    out.x = 0; out.z = 0;
    a.phase = f < W ? 'windup' : f < W + A ? 'active' : 'recover';
    if (def.sustain && f === W + (def.sustain.at || 0) && !a.beamEnded) {
      if (beamFrame(this, def, a)) return out; // timeline held while the beam is sustained
    }
    if (def.shots) for (const sh of def.shots) if (f === W + (sh.at || 0) && !a.dry) fireShot(this, def, a, sh);
    if (f === W && def.gunFire) {
      const mz = muzzle(this, 0.7, 1.2, {});
      const rng = def.hitboxes?.[0]?.shape.len ?? def.swing?.radius ?? 4, fx = Math.sin(this.facing), fz = Math.cos(this.facing);
      this.events?.emit('gun:fire', { entity: this, weapon: a.weapon, muzzle: mz, dir: { x: fx, y: 0, z: fz }, kind: fxKind(def.gunFire.kind), shot: def.gunFire.kind, element: def.hitboxes?.[0]?.hit.element, attackId: def.id, range: rng, to: { x: this.pos.x + fx * rng, y: mz.y, z: this.pos.z + fz * rng } });
      if (def.recoil) this.events?.emit('camera:kick', { dir: { x: -Math.sin(this.facing), z: -Math.cos(this.facing) }, strength: def.recoil });
    }
    if (f === W) {
      if (def.swing) this.events?.emit('swing', { entity: this, weapon: a.weapon, attackId: def.id, arc: { radius: def.swing.radius, angle: Math.abs(def.swing.to - def.swing.from), from: def.swing.from, to: def.swing.to }, t: A / 60, facing: this.facing, kind: def.kind });
      if (def.cameraKick) this.events?.emit('camera:kick', { dir: { x: Math.sin(this.facing), z: Math.cos(this.facing) }, strength: def.cameraKick * 0.35 });
      if (def.shake) this.events?.emit('camera:shake', { strength: def.shake, duration: 0.22 });
      if (a.fullCharge) this.procs.trigger('heavy_release_full', { pos: { x: this.pos.x + Math.sin(this.facing) * 1.3, z: this.pos.z + Math.cos(this.facing) * 1.3 } });
    }
    if (def.hitboxes) for (const hb of def.hitboxes) if (f === W + (hb.at || 0)) {
      this.world.spawnHitbox({ owner: this, team: 'player', shape: hb.shape, duration: hb.frames / 60, attackId: def.id, weapon: a.weapon,
        hit: this._buildHit(hb.hit, def, a), onHit: this._onHitCb || (this._onHitCb = (t, r, box) => this._onHitConfirm(t, r, box)) });
    }
    if (def.projectiles) for (const p of def.projectiles) if (f === W + (p.at || 0)) {
      const dx = Math.sin(this.facing), dz = Math.cos(this.facing);
      const hit = this._buildHit(p.hit, def, a);
      if (def.kind === 'ranged') this.procs.trigger('ranged_shot', { hit, pos: this.pos });
      const pr = this.world.spawnProjectile({ owner: this, team: 'player', kind: p.kind, x: this.pos.x + dx * (p.fwd || 0.5), z: this.pos.z + dz * (p.fwd || 0.5), y: p.y,
        dirX: dx, dirZ: dz, speed: p.speed, radius: p.radius, range: p.range, pierce: p.pierce, wallRadius: p.wallRadius, hit });
      pr.attackId = def.id; pr.onHitEntity = this._onHitCb || (this._onHitCb = (t, r, box) => this._onHitConfirm(t, r, box));
    }
    const L = def.lunge;
    if (L && a.lunge !== 0 && f >= L.from && f < L.to) {
      const k = L.to - L.from, u0 = (f - L.from) / k, u1 = (f + 1 - L.from) / k;
      const d = a.lunge * (smooth(u1) - smooth(u0));
      out.x = Math.sin(this.facing) * d / dt; out.z = Math.cos(this.facing) * d / dt;
    }
    a.f++;
    return out;
  }
  /** Final outgoing hit from a def template + meta stats, buffs, empower and procs. */
  _buildHit(tpl, def, a) {
    const st = this.stats, ranged = def.kind === 'ranged' || (!!this.weaponDef(a.weapon)?.gun && def.kind !== 'quick'), el = tpl.element || 'physical';
    const sidearm = def.kind === 'ranged';
    let dmg = tpl.damage * (st.damageMult || 1) * (sidearm ? (st.rangedDamageMult || 1) * (st.sidearmDamage || 1) : (st.weaponDamage[a.weapon] || 1));
    if (st.elementBonuses && st.elementBonuses[el]) dmg *= st.elementBonuses[el];
    let burnFromBuff = false;
    for (const b of this.buffs) { if (b.damagePct) dmg *= 1 + b.damagePct / 100; if (b.status === 'burn') burnFromBuff = true; }
    if (this.empower && !sidearm) { dmg *= 1 + this.empower.damagePct / 100; this.empower = null; }
    const hit = { ...tpl, damage: Math.max(1, Math.round(dmg)), poiseDamage: (tpl.poiseDamage || 0) * (st.poiseDamageMult || 1), cameraKick: tpl.cameraKick ?? def.cameraKick,
      tags: [...(tpl.tags || []), def.kind, ...(ranged ? ['projectile'] : [])], attackKind: def.kind, finisher: def.kind === 'light' && !def.next, gun: ranged && !sidearm };
    if (!ranged) hit.closePoise = 1.3; // melee stays worth it: +30% poise damage within close range (see world)
    const cc = sidearm ? st.sidearmCrit : st.critChance; if (cc != null) hit.critChance = cc;
    if (st.critDamage != null) hit.critMult = st.critDamage;
    if (st.vsStatus) hit.vsStatus = st.vsStatus;
    let status = tpl.status ? { ...tpl.status } : null;
    if (!status && burnFromBuff) status = { id: 'burn', stacks: 1 };
    if (status) {
      if (st.statusDurationMult !== 1) status.duration = (status.duration ?? STATUS_DUR[status.id] ?? 3) * st.statusDurationMult;
      const extra = this.procs.sum('status_apply', 'extra_stacks'); if (extra) status.stacks = (status.stacks || 1) + extra;
      hit.status = status;
    }
    return hit;
  }
  _onHitConfirm(target, res, box) {
    if (!res || res.evaded) return;
    const hit = box?.hit || {}, kind = hit.attackKind, info = this._procInfo || (this._procInfo = {});
    info.target = target; info.pos = target.pos; info.hit = null; info.statusId = null; info.result = res;
    if (kind === 'light') { this.procs.trigger('light_hit', info); if (hit.finisher && !box._finisherFired) { box._finisherFired = true; this.procs.trigger('light_finisher', info); } }
    if (kind === 'heavy') this.procs.trigger('heavy_hit', info);
    if (kind === 'ranged' || hit.gun) this.procs.trigger('ranged_hit', info);
    if (res.crit) this.procs.trigger('crit', info);
    if (hit.status && !res.blocked) { info.statusId = hit.status.id; this.procs.trigger('status_apply', info); }
    if (res.killed) {
      this.procs.trigger('kill', info);
      if (this.stats.lifeOnKill > 0) { const b = this.hp; this.hp = Math.min(this.maxHp, this.hp + this.stats.lifeOnKill); if (this.hp > b) this.events?.emit('heal', { entity: this, amount: this.hp - b, flasks: this.flasks, source: 'lifeOnKill' }); }
    }
    this.events?.emit('player:hitConfirm', { target, result: res, attackKind: kind });
  }

  // ── charged heavy
  _startCharge() {
    this._noteStart('heavy');
    const aim = this._assistedAim('heavy'); this.facing = Math.atan2(aim.x, aim.z);
    this.charge = { t: 0, level: 0, weapon: this.weaponId }; this.atk = null;
    this._setState('charge'); this.aimHoldT = this.T.aimFacingHold;
    this.events?.emit('charge:start', { entity: this, weapon: this.weaponId });
  }
  _tickCharge(dt) {
    const ch = this.charge, H = this.weapon.heavy, C = H.charge;
    if (this._tryActions(CTX_DASH_ONLY)) { this.events?.emit('charge:cancel', { entity: this }); this._runCurrent(dt); return; }
    ch.t += dt * (this.stats.heavyChargeSpeed || 1);
    let lvl = 0; for (let i = 0; i < C.levels.length; i++) if (ch.t >= C.levels[i]) lvl = i;
    if (lvl > ch.level) { ch.level = lvl; this.events?.emit('charge:level', { entity: this, level: lvl, weapon: this.weaponId }); this.events?.emit('camera:shake', { strength: 0.08 + 0.06 * lvl, duration: 0.12 }); }
    this._turnToward(this.aimDir.x, this.aimDir.z, 9, dt);
    this._locomote(dt, C.moveMul);
    const released = !this.input.held('heavy');
    if (released || ch.t >= C.maxHold) {
      this.events?.emit('charge:release', { entity: this, level: ch.level, weapon: this.weaponId });
      this._startAttack(H.variants[ch.level]);
      if (ch.level === C.levels.length - 1) this.atk.fullCharge = true;
    }
  }

  // ── dash
  _startDash() {
    this._noteStart('dash');
    const D = this.T.dash; const ml = Math.hypot(this.moveIn.x, this.moveIn.z);
    let dx, dz; if (ml > 0.2) { dx = this.moveIn.x / ml; dz = this.moveIn.z / ml; } else { dx = Math.sin(this.facing); dz = Math.cos(this.facing); }
    if (this.dashCharges === this.maxDashCharges) this.dashRecharge = D.recharge;
    this.dashCharges--;
    this.facing = Math.atan2(dx, dz);
    this.dash = { t: 0, dx, dz, x0: this.pos.x, z0: this.pos.z, perfect: false }; this._dashToken = { perfect: false, endFrame: Infinity }; this.atk = null; this.charge = null; this.heal = null; this.hurt = null; this.reload = null;
    this._setState('dash');
    const dist = this.world.collision.raycast ? Math.min(D.distance, this.world.collision.raycast(this.pos.x, this.pos.z, dx, dz, D.distance) ) : D.distance;
    this.procs.trigger('dash', { pos: { x: this.pos.x, z: this.pos.z } });
    this.events?.emit('dash', { entity: this, from: { x: this.pos.x, z: this.pos.z }, to: { x: this.pos.x + dx * dist, z: this.pos.z + dz * dist }, dir: { x: dx, z: dz } });
  }
  _tickDash(dt) {
    const D = this.T.dash, ds = this.dash, T = D.duration;
    // dash → attack cancel on the last 30%
    if (ds.t / T >= D.attackCancelFrom - 1e-9 && this._tryActions(CTX_DASH_CANCEL)) { this.ghost = false; this._runCurrent(dt); return; }
    const prof = (u) => 1 - Math.pow(1 - Math.min(1, u), D.profile);
    const t0 = ds.t, t1 = Math.min(T, ds.t + dt);
    const d = D.distance * (prof(t1 / T) - prof(t0 / T));
    this.extraVel.x = ds.dx * d / dt; this.extraVel.z = ds.dz * d / dt;
    this.moveVel.set(0, 0, 0); this.ghost = true; ds.t = t1;
    this._dashState.t = ds.t / T;
    if (ds.t >= T - 1e-9) {
      // exit with running momentum in the dash direction if still steering
      const has = Math.hypot(this.moveIn.x, this.moveIn.z) > 0.2;
      this.moveVel.set(ds.dx * this.maxSpeed * (has ? 1 : 0.25), 0, ds.dz * this.maxSpeed * (has ? 1 : 0.25));
      // G1-13: dashing straight into a wall must not waste a charge
      const moved = Math.hypot(this.pos.x - ds.x0, this.pos.z - ds.z0);
      if (moved < 1.2 && this.dashCharges < this.maxDashCharges) { this.dashCharges++; this.events?.emit('dash:refund', { entity: this, moved }); }
      if (this._dashToken) this._dashToken.endFrame = this.world.frame;
      this.events?.emit('dash:end', { entity: this, moved }); this.procs.trigger('dash_end', { pos: this.pos });
      this._setState('move');
    }
  }

  // ── heal (Ember flask)
  _startHeal() { this.heal = { t: 0, applied: false }; this.atk = null; this._setState('heal'); this.events?.emit('heal:start', { entity: this }); }
  _tickHeal(dt) {
    const F = this.T.flask, h = this.heal;
    if (h.applied && this._tryActions(CTX_DASH_ONLY)) { this._runCurrent(dt); return; }
    h.t += dt;
    if (!h.applied && h.t >= F.applyAt) {
      h.applied = true; this.flasks--; const before = this.hp; this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * this.flaskHealFrac));
      this.events?.emit('heal', { entity: this, amount: this.hp - before, flasks: this.flasks });
      this.procs.trigger('flask', { pos: this.pos });
    }
    this._locomote(dt, F.moveMul);
    if (h.t >= F.duration) { this.heal = null; this._setState('move'); }
  }

  // ── hurt / death
  _takeHit(hit) {
    if (!this.alive || this.state === 'dead') return { damage: 0, evaded: true, killed: false, staggered: false, blocked: false, knockback: 0 };
    // Hits delivered directly (e.g. by the EnemySystem, which emits its own 'hit' event) are routed through the
    // world so knockback, hit-stop, flash and player:damaged still happen exactly once.
    if (!this._inDealHit && this.world?.dealHit) return this.world.dealHit(this, hit, null, { silent: true }) || { damage: 0, evaded: true, killed: false, staggered: false, blocked: false, knockback: 0 };
    if ((this.shield > 0 || this.ward) && !this.invulnerable && hit.damage > 0) {
      let d = hit.damage; if (this.ward) d *= 1 - Math.min(0.9, this.ward.reductionPct / 100);
      const absorbed = Math.min(this.shield, d); this.shield -= absorbed; d -= absorbed;
      hit = { ...hit, damage: d }; if (absorbed > 0) this.events?.emit('player:shieldAbsorb', { amount: absorbed, remaining: this.shield });
    }
    const r = applyHit(this, hit);
    if (r.evaded) return r;
    this.invulnT = this.T.hurtInvuln;
    if (!r.killed && (r.staggered || (hit.poiseDamage || 0) > 0)) {
      this.hurt = { t: 0, dur: r.staggered ? this.T.staggerStun : this.T.hurtStun, staggered: r.staggered };
      this.atk = null; this.charge = null; this.heal = null; this.dash = null; this.reload = null;
      this._setState('hurt');
    }
    return r;
  }
  _tickHurt(dt) {
    const h = this.hurt; h.t += dt;
    if (h.t >= this.T.hurtDashCancel && this._tryActions(CTX_DASH_ONLY)) { this.hurt = null; this._runCurrent(dt); return; }
    this._locomote(dt, 0);
    if (h.t >= h.dur) { this.hurt = null; this._setState('move'); }
  }
  _tickReload(dt, first = false) {
    const r = this.reload; if (!r) { this._setState('move'); return; }
    // reload is dash-cancellable at any frame (progress is lost); swap also cancels
    if (!first && this._tryActions(CTX_DASH_ONLY)) { this.events?.emit('reload:cancel', { entity: this, weapon: r.weapon }); this._runCurrent(dt); return; }
    if (!first && this._has('swap')) { this._consume('swap'); this.reload = null; this._setState('move'); this._swap(); return; }
    // active reload: only the `reload` action (R / pad B) is a timing press (Gears-style); fire presses never jam
    if (this._has('attack')) this._consume('attack');
    if ((!r.forced || this.weapon.heat) && this._has('reload')) { this._consume('reload'); if (reloadPress(this) === 'perfect') { this._locomote(dt, 1); return; } }
    r.f++;
    this._locomote(dt, 0.8);
    if (this.aimSource !== 'move' && this.aimSource !== 'facing') this._turnToward(this.aimDir.x, this.aimDir.z, 30, dt);
    if (r.f >= r.frames) finishReload(this, false);
  }
  /** Invulnerable overlap with a live enemy attack (dash i-frames) → perfect dodge payoff, once per dash. */
  _onEvade(p) {
    const tok = this._dashToken;
    // perfect dodge: near-miss reported by the world while dashing or within 8 frames after the dash ended
    if (p.perfect === false || !tok || tok.perfect || this._perfectDodgeCd > 0) return;
    if (!(this.state === 'dash' || this.world.frame - tok.endFrame <= 8)) return;
    tok.perfect = true; this._perfectDodgeCd = 0.5;
    // base reward (no affix needed): next hit +50% damage and a dash charge back
    this.empower = { damagePct: Math.max(50, this.empower?.damagePct || 0), until: this.world.time + 2.5 };
    if (this.dashCharges < this.maxDashCharges) this.dashCharges++;
    this.events?.emit('player:perfectDash', { entity: this, source: p.source || p.attacker || null });
    this.ctx.gfx?.screenFlash?.(0x3fe3ff, 0.12);
    if (!this.ctx.settings?.get?.('reducedMotion')) this.world.requestSlowmo?.(0.4, 0.25);
    this.procs.trigger('perfect_dash', { pos: this.pos });
  }
  onDeath() { this._setState('dead'); this.deathT = 0; this.atk = null; this.charge = null; this.dash = null; this.heal = null; this.invulnerable = true; }

  /** Lab / respawn helper. */
  reset(x = 0, z = 0) {
    this.hp = this.maxHp; this.alive = true; this.poise = this.maxPoise; this.statuses.clear(); this.pos.set(x, 0, z); this.moveVel.set(0, 0, 0); this.vel.set(0, 0, 0); this.knock.set(0, 0, 0);
    this.state = 'move'; this.atk = this.charge = this.dash = this.heal = this.hurt = null; this.flasks = this.flaskMax; this.ammo = SIDEARM.ammo.max; this.dashCharges = this.maxDashCharges; this.buffs.length = 0; this.shield = 0; this.ward = null; this.empower = null; this.invulnT = 0; this.deathT = 0; this.specialCd = {}; this.gunStates = {}; this.reload = null;
  }
  _swap() {
    if (this.loadout.length < 2) return;
    this.weaponIndex = (this.weaponIndex + 1) % this.loadout.length; this.comboNext = null; this.reload = null; this._equipModel();
    this.events?.emit('weapon:swap', { entity: this, weapon: this.weaponId });
  }
  setWeapon(id) { const i = this.loadout.indexOf(id); if (i >= 0 && i !== this.weaponIndex) { this.weaponIndex = i; this._equipModel(); this.events?.emit('weapon:swap', { entity: this, weapon: id }); } }

  // ───────────────────────────────────────────── per-frame (render) — drive the rig
  update(realDt) {
    const eng = this.ctx.engine; const dt = eng && eng.hitstop > 0 ? 0 : realDt * (eng?.timeScale ?? 1);
    const s = this._rigState, f = this.facing, sf = Math.sin(f), cf = Math.cos(f);
    const vx = this.moveVel.x, vz = this.moveVel.z, sp = Math.hypot(vx, vz);
    s.speed = sp; s.maxSpeed = this.maxSpeed;
    s.moveLocal.x = (vx * cf - vz * sf) / this.maxSpeed; s.moveLocal.z = (vx * sf + vz * cf) / this.maxSpeed;
    s.turnRate = this.turnRateObserved;
    s.aimLocal.x = this.aimDir.x * cf - this.aimDir.z * sf; s.aimLocal.z = this.aimDir.x * sf + this.aimDir.z * cf;
    s.hitReact = this.hitReact || null; s.stagger = this.state === 'hurt' && !!this.hurt?.staggered;
    s.dead = !this.alive; s.deathT = this.deathT; s.dash = this.state === 'dash' ? this._dashState : null;
    s.weapon = this.weaponId; s.action = this._actionState();
    this.rig.update?.(dt, s);
  }
  _actionState() {
    const a = this._action;
    if (this.state === 'attack' && this.atk) {
      const d = this.atk.def, tot = this.atk.total, tr = d.tRange || [0, 1], k = tr[1] - tr[0];
      a.name = this.isGun && !String(d.anim).startsWith('gun_') ? 'gun_fire' : d.anim; a.id = d.id; a.kind = d.kind; a.weapon = this.atk.weapon; a.swing = d.swing || null;
      if (d.sustain && this.atk.f === d.frames.windup + (d.sustain.at || 0) && !this.atk.beamEnded) { a.t = 0.2; a.phase = 'active'; a.bounds[0] = 0.1; a.bounds[1] = 0.25; a.charge = 0; return a; }
      a.t = tr[0] + k * Math.min(1, this.atk.f / tot);
      a.phase = this.atk.phase || 'windup';
      a.bounds[0] = tr[0] + k * (d.frames.windup / tot); a.bounds[1] = tr[0] + k * ((d.frames.windup + d.frames.active) / tot);
      a.charge = this.charge?.level || 0; return a;
    }
    if (this.state === 'charge' && this.charge) {
      const C = this.weapon.heavy.charge, top = C.levels[C.levels.length - 1];
      a.name = C.anim; a.id = 'charge'; a.kind = 'heavy'; a.weapon = this.weaponId; a.swing = this.weapon.heavy.variants[0].swing;
      a.t = C.tCharge[0] + (C.tCharge[1] - C.tCharge[0]) * Math.min(1, this.charge.t / top) * 0.999;
      a.phase = 'windup'; a.charge = this.charge.level; a.bounds[0] = C.tCharge[1]; a.bounds[1] = C.tCharge[1] + 0.12; return a;
    }
    if (this.state === 'reload' && this.reload) {
      const r = this.reload; a.name = 'gun_reload'; a.id = r.kind === 'vent' ? 'vent' : 'reload'; a.kind = 'reload'; a.weapon = r.weapon; a.swing = null; a.charge = 0;
      a.t = Math.min(1, r.f / r.frames); a.phase = r.f < r.perfect[0] ? 'windup' : r.f <= r.perfect[1] ? 'active' : 'recover';
      a.bounds[0] = r.perfect[0] / r.frames; a.bounds[1] = r.perfect[1] / r.frames; return a;
    }
    if (this.state === 'heal' && this.heal) { a.name = this.isGun ? 'gun_aim' : 'heal'; a.id = 'heal'; a.kind = 'heal'; a.t = Math.min(1, this.heal.t / this.T.flask.duration); a.phase = this.heal.applied ? 'recover' : 'windup'; a.swing = null; return a; }
    if (this.isGun && this.alive && this.state !== 'dash') { a.name = 'gun_aim'; a.id = 'aim'; a.kind = 'aim'; a.weapon = this.weaponId; a.t = 0; a.phase = 'windup'; a.swing = null; a.charge = 0; a.bounds[0] = 0.1; a.bounds[1] = 0.25; return a; }
    return null;
  }
  dispose() { this._unsub.forEach((f) => f()); this._unsub.length = 0; if (this.weaponModel && !this.weaponModel.userData.sharedGeometry) disposeObject(this.weaponModel); this.rig.dispose?.(); }
}
