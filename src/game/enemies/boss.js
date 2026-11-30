// The Anvil Sovereign — Planet 1 boss. Colossal forge-priest automaton.
// Learnable, phase-scripted pattern cycles (range-aware substitutions), stagger bar, phase transitions (boss:phase).
//  P1 (100–66%): hammer slam (circle), sweeping arc (sector), ember wave lines (3 travelling waves)
//  P2 (≤66%):   + summons (husks/swarmlings through spawn telegraphs) + forge vents (delayed eruptions under/near player)
//  P3 (≤33%):   enraged (faster recovery, +move speed): slam→slam→sweep combos, 5-line waves, arena ring hazard every ~9 s
// Every boss telegraph is ≥ 0.7 s.
import { Enemy } from './enemy.js';
import { makeShape } from './shapes.js';
import { registerBossFactory } from './system.js';
import { COLORS, ENEMY_DEFS } from './defs.js';
import { TOKEN_CAPS } from './tokens.js';

const D = Math.PI / 180;
export const BOSS_DEFS = {
  anvil_sovereign: {
    type: 'anvil_sovereign', tier: 'boss', boss: true, name: 'The Anvil Sovereign', planet: [1], role: 'boss', weight: 'boss',
    hp: 2700, armor: 30, resist: { physical: 0.1, ember: 0.6, arc: 0, void: 0 }, poise: 320, mass: 40, radius: 1.6, height: 5.2,
    speed: 2.3, accel: 8, turnRate: 2.0, aggroRange: 40, flinch: false, staggerTime: 3.2, punishMult: 1.4, color: 0x3a2c26,
    phaseAt: [0.66, 0.33], transitionTime: 1.8, arenaRadius: 13,
    attacks: [
      // track:true → the slam circle is placed on the target's position at lock (clamped to reach), not a fixed offset
      { id: 'slam', kind: 'melee', token: 'boss', track: true, reach: [2.2, 7.5], range: [0, 8], aim: 0.35, telegraph: 0.8, active: 0.15, recover: 0.8, cooldown: 0,
        shape: { type: 'circle', r: 3.0 }, damage: 16, element: 'physical', poiseDamage: 35, knockback: 10, hitstop: 0.1, shake: 0.5 },
      // feint: long hammer hold (aim, no decal), then a long telegraph — breaks rhythm-dodging
      { id: 'slam_delay', kind: 'melee', token: 'boss', track: true, reach: [2.2, 7.5], range: [0, 8], aim: 0.75, telegraph: 1.25, active: 0.15, recover: 0.7, cooldown: 0,
        shape: { type: 'circle', r: 3.4 }, damage: 17, element: 'physical', poiseDamage: 40, knockback: 11, hitstop: 0.1, shake: 0.55 },
      // tracked slam ringed by forge vents on the escape routes (vents erupt 0.25 s after the slam) — both fully telegraphed
      { id: 'slam_vents', kind: 'melee', token: 'boss', track: true, reach: [2.2, 7.5], range: [0, 9], aim: 0.35, telegraph: 0.85, active: 0.15, recover: 0.6, cooldown: 0,
        ringVents: { count: 4, r: 1.5, gap: 1.0, delay: 0.25 }, shape: { type: 'circle', r: 2.8 }, damage: 15, element: 'physical', poiseDamage: 35, knockback: 9, hitstop: 0.09, shake: 0.5,
        ventHit: { damage: 9, element: 'ember', poiseDamage: 15, knockback: 5, hitstop: 0.06, status: { id: 'burn', stacks: 2, duration: 3 } } },
      { id: 'slam_c', kind: 'melee', token: 'boss', track: true, reach: [2.2, 7.5], range: [0, 8], aim: 0.3, telegraph: 0.8, active: 0.15, recover: 0.2, cooldown: 0,
        shape: { type: 'circle', r: 3.0 }, damage: 15, element: 'physical', poiseDamage: 35, knockback: 9, hitstop: 0.09, shake: 0.45, combo: 'slam_track' },
      { id: 'slam_track', kind: 'melee', token: 'boss', comboOnly: true, track: true, reach: [2.2, 8], range: [0, 12], aim: 0.2, telegraph: 0.75, active: 0.15, recover: 0.9, cooldown: 0,
        shape: { type: 'circle', r: 2.8 }, damage: 14, element: 'ember', poiseDamage: 30, knockback: 9, hitstop: 0.09, shake: 0.45, status: { id: 'burn', stacks: 1, duration: 3 } },
      { id: 'sweep', kind: 'melee', token: 'boss', range: [0, 6.0], aim: 0.3, telegraph: 0.9, active: 0.2, recover: 0.2, cooldown: 0,
        shape: { type: 'sector', r: 5.6, angle: 200 * D, offset: -0.4 }, damage: 12, element: 'physical', poiseDamage: 25, knockback: 9, hitstop: 0.08, shake: 0.3, combo: 'lunge' },
      // follow-up aimed at where the player ended up (dash landing point): snaps facing at lock, lane telegraph, rush
      { id: 'lunge', kind: 'charge', token: 'boss', comboOnly: true, snap: true, range: [0, 14], aim: 0.2, telegraph: 0.7, active: 1.0, recover: 1.0, cooldown: 0,
        chargeSpeed: 14, maxLen: 9, overshoot: 1.5, shape: { type: 'line', width: 2.4, offset: 0 }, damage: 12, element: 'physical', poiseDamage: 30, knockback: 12, hitstop: 0.09, wallStun: 1.6 },
      { id: 'wave', kind: 'projectile', token: 'boss', range: [0, 40], aim: 0.3, telegraph: 0.8, active: 0.1, recover: 0.6, cooldown: 0,
        projectile: 'ember_wave', count: 3, spread: 24 * D, shape: { type: 'line', width: 1.6, offset: 1.6 } },
      { id: 'wave5', kind: 'projectile', token: 'boss', range: [0, 40], aim: 0.25, telegraph: 0.75, active: 0.1, recover: 0.5, cooldown: 0,
        projectile: 'ember_wave', count: 5, spread: 20 * D, shape: { type: 'line', width: 1.6, offset: 1.6 } },
      { id: 'vents', kind: 'vents', token: 'boss', range: [0, 40], aim: 0.3, telegraph: 1.0, active: 0.4, recover: 0.4, cooldown: 0,
        count: 4, r: 1.7, damage: 9, element: 'ember', poiseDamage: 15, knockback: 5, hitstop: 0.06, status: { id: 'burn', stacks: 2, duration: 3 } },
      { id: 'summon', kind: 'summon', token: 'boss', range: [0, 40], aim: 0.25, telegraph: 1.0, active: 0.1, recover: 0.5, cooldown: 0,
        summons: ['husk', 'husk', 'swarmling', 'warden_spitter'], maxMinions: 4 },
      { id: 'summon3', kind: 'summon', token: 'boss', range: [0, 40], aim: 0.25, telegraph: 1.0, active: 0.1, recover: 0.4, cooldown: 0,
        summons: ['husk', 'mirror_acolyte', 'swarmling', 'swarmling'], maxMinions: 4 },
      // ---- layered strikes (kind 'multi'): every part has its own decal, all shown at lock; parts resolve at tele+delay.
      // Reading all decals at once gives a safe line; greedy "run straight away from the nearest decal" does not.
      // cascade: slam on you + a lane along your movement (your escape line) 0.3 s later
      // cascade: slam on you, the anvil's backlash around the boss (+0.25 s) and a lane along your movement (+0.45 s)
      { id: 'cascade', kind: 'multi', token: 'boss', range: [0, 9], aim: 0.3, telegraph: 0.75, active: 0.12, recover: 0.6, cooldown: 0,
        damage: 15, element: 'physical', poiseDamage: 30, knockback: 9, hitstop: 0.08, shake: 0.45,
        parts: [{ anchor: 'target', shape: { type: 'circle', r: 3.0 } }, { anchor: 'self', delay: 0.25, shape: { type: 'circle', r: 4.4 } },
          { anchor: 'ahead', delay: 0.45, shape: { type: 'line', len: 9, width: 2.6, offset: -1 } }] },
      // sweep2: 200° sweep, then a longer 110° sweep 0.45 s later that covers where you run to
      { id: 'sweep2', kind: 'multi', token: 'boss', range: [0, 7], aim: 0.3, telegraph: 0.9, active: 0.15, recover: 0.6, cooldown: 0,
        damage: 13, element: 'physical', poiseDamage: 25, knockback: 9, hitstop: 0.08, shake: 0.3,
        parts: [{ anchor: 'self', shape: { type: 'sector', r: 5.6, angle: 200 * D, offset: -0.4 } }, { anchor: 'self', delay: 0.35, shape: { type: 'sector', r: 9, angle: 110 * D, offset: -0.4 } }] },
      // hammer_cross: slam on you + 4 lanes radiating along/through the boss axis 0.35 s later (escape diagonally)
      { id: 'hammer_cross', kind: 'multi', token: 'boss', range: [0, 10], aim: 0.3, telegraph: 0.75, active: 0.12, recover: 0.6, cooldown: 0,
        damage: 14, element: 'ember', poiseDamage: 25, knockback: 8, hitstop: 0.07, shake: 0.45, status: { id: 'burn', stacks: 1, duration: 3 },
        parts: [{ anchor: 'target', shape: { type: 'circle', r: 2.6 } }, { anchor: 'self', delay: 0.2, shape: { type: 'circle', r: 4.2 } },
          ...[0, 90, 180, 270].map((rot) => ({ anchor: 'target', delay: 0.4, rot: rot * D, shape: { type: 'line', len: 7, width: 1.8, offset: 0 } }))] },
      // judgment: the hammer's full reach — a huge tracked circle. Escape needs ~7.2 m in 0.95 s: run immediately and dash
      // late (≈ 8.3 m at 0.25 s reaction, ≈ 7.9 m at 0.3 s, ≈ 7.2 m at 0.4 s) — damage scales with reaction time.
      { id: 'judgment', kind: 'melee', token: 'boss', track: true, reach: [0, 12], range: [0, 14], aim: 0.45, telegraph: 0.85, active: 0.12, recover: 0.8, cooldown: 0,
        shape: { type: 'circle', r: 7.4 }, damage: 22, element: 'ember', poiseDamage: 40, knockback: 10, hitstop: 0.1, shake: 0.7, status: { id: 'burn', stacks: 1, duration: 3 } },
      // heal punish: fast tracked slam when the target starts a flask near the boss
      { id: 'punish', kind: 'melee', token: 'boss', comboOnly: true, track: true, reach: [2.2, 8], range: [0, 10], aim: 0.1, telegraph: 0.7, active: 0.12, recover: 0.6, cooldown: 0,
        shape: { type: 'circle', r: 3.0 }, damage: 16, element: 'physical', poiseDamage: 30, knockback: 9, hitstop: 0.08, shake: 0.4 },
      // P3 combo chain (each link has its own ≥0.7 s telegraph); slams track the target
      { id: 'combo_slam1', kind: 'melee', token: 'boss', track: true, reach: [2.2, 7.5], range: [0, 8], aim: 0.25, telegraph: 0.75, active: 0.15, recover: 0.15, cooldown: 0,
        shape: { type: 'circle', r: 3.0 }, damage: 14, element: 'physical', poiseDamage: 30, knockback: 9, hitstop: 0.08, shake: 0.45, combo: 'combo_slam2' },
      { id: 'combo_slam2', kind: 'melee', token: 'boss', comboOnly: true, track: true, reach: [2.2, 8], range: [0, 12], aim: 0.2, telegraph: 0.7, active: 0.15, recover: 0.15, cooldown: 0,
        shape: { type: 'circle', r: 3.0 }, damage: 14, element: 'physical', poiseDamage: 30, knockback: 9, hitstop: 0.08, shake: 0.45, combo: 'combo_sweep' },
      { id: 'combo_sweep', kind: 'melee', token: 'boss', comboOnly: true, range: [0, 14], aim: 0.2, telegraph: 0.75, active: 0.2, recover: 0.15, cooldown: 0,
        shape: { type: 'sector', r: 5.6, angle: 220 * D, offset: -0.4 }, damage: 12, element: 'ember', poiseDamage: 25, knockback: 10, hitstop: 0.08, shake: 0.3, status: { id: 'burn', stacks: 1, duration: 3 }, combo: 'lunge' },
    ],
    // Learnable cycles. Melee entries walk into range for up to 1.6 s, else swap for a wave.
    patterns: [
      ['cascade', 'judgment', 'sweep2', 'wave', 'slam_delay', 'judgment', 'sweep', 'cascade', 'vents'],
      ['slam_c', 'judgment', 'hammer_cross', 'sweep2', 'summon', 'slam_vents', 'cascade', 'judgment', 'wave', 'slam_delay'],
      ['combo_slam1', 'judgment', 'hammer_cross', 'wave5', 'sweep2', 'summon3', 'judgment', 'cascade', 'combo_slam1', 'slam_vents'],
    ],
    gaps: [0.35, 0.25, 0.15],
    ring: { every: 9, telegraph: 1.2, active: 0.35, width: 3.2, damage: 10, element: 'ember', poiseDamage: 10, knockback: 7, hitstop: 0.05, status: { id: 'burn', stacks: 2, duration: 3 } },
  },
};
ENEMY_DEFS.anvil_sovereign = BOSS_DEFS.anvil_sovereign; // registry lookups (spawn by type) — kept out of defsFor() via role 'boss'

const BOSS_BRAIN = {
  approach(e, dt, t) { e.bossThink(dt, t); },
  reposition(e) { e.setState('approach'); },
};

export class AnvilSovereign extends Enemy {
  constructor(sys, def, x, z, opts = {}) {
    super(sys, def, x, z, { ...opts, kind: 'boss', initialCooldown: 0 });
    this.brain = BOSS_BRAIN; this.phase = 1; this.patIdx = 0; this.chaseT = 0; this.enraged = false; this.ringT = 0;
    this.arena = opts.arena || autoArena(sys, x, z, def.arenaRadius); this.minions = new Set(); this.punishMult = def.punishMult;
    this.transitionT = 0; this.pendingPhases = [];
    if (!sys.tokens.caps.boss) sys.tokens.caps.boss = { ...TOKEN_CAPS.boss };
    sys.emit('boss:spawn', { boss: this, name: def.name });
    this._offHeal = sys.events.on('heal:start', (p) => { if (p.entity === sys.target()) this.punishHeal(); });
  }
  /** For UI: HP/phase/stagger bar. */
  onRemoved() { this._offHeal?.(); super.onRemoved(); }
  ui() { return { name: this.def.name, hp: this.hp, maxHp: this.maxHp, phase: this.phase, stagger: 1 - Math.max(0, this.poise) / this.maxPoise, staggered: this.state === 'stagger', enraged: this.enraged, transitioning: this.state === 'phase' }; }

  think(dt) {
    if (this.alive && this.phase >= 2 && this.state !== 'spawn') this.tickRing(dt);
    if (this.alive && this.state === 'phase') {
      this.stateT += dt; this.invulnerable = true; this.wish.speed = 0; this.wantFacing = null;
      const tgt = this.sys.target(); if (tgt) this.faceToward(tgt.pos.x, tgt.pos.z);
      if (this.stateT >= this.def.transitionTime) { this.invulnerable = false; this.setState('approach'); }
      this.tickStatuses(dt); this.integrate(dt, false); return;
    }
    super.think(dt);
  }
  afterHit() { this.checkPhase(); }
  checkPhase() {
    if (!this.alive) return; const f = this.hp / this.maxHp; const th = this.def.phaseAt;
    let target = 1; if (f <= th[0]) target = 2; if (f <= th[1]) target = 3;
    if (target <= this.phase) return;
    while (this.phase < target) { this.phase++; this.sys.emit('boss:phase', { boss: this, phase: this.phase }); }
    this.patIdx = 0; this.cancelAttack();
    this.ringT = 3; if (this.phase >= 3) this.enraged = true;
    this.setState('phase'); this.invulnerable = true; this.poise = this.maxPoise;
    this.sys.emit('camera:shake', { strength: 0.6, duration: 0.6 });
    this.sys.emit('ui:toast', { text: this.phase >= 3 ? 'The Anvil Sovereign is enraged!' : 'The forge awakens…' });
  }
  /** Flask use within reach is punished with a fast (still ≥0.7 s telegraphed) tracked slam. */
  punishHeal() {
    if (!this.alive || this.state === 'phase' || this.state === 'stagger' || this.state === 'spawn') return;
    const t = this.sys.target(); if (!t || Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) > 9) return;
    if (this.atk && this.atk.phase !== 'aim' && this.atk.phase !== 'recover') return;
    const a = this.def.attacks.find((x) => x.id === 'punish'); if (!a) return;
    if (this.atk) this.cancelAttack(); this.sys.tokens.release('boss', this); this.sys.tokens.request('boss', this, true); this.gapT = 0; this.startAttack(a);
    this.sys.emit('boss:punish', { boss: this });
  }
  speedMult() { return this.enraged ? 1.25 : 1; }

  bossThink(dt, t) {
    const pat = this.def.patterns[this.phase - 1]; const id = pat[this.patIdx % pat.length];
    const a = this.def.attacks.find((x) => x.id === id);
    const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    this.faceToward(t.pos.x, t.pos.z);
    if (this.gapT > 0) { this.gapT -= dt; if (d > 4) this.navTo(t.pos.x, t.pos.z, this.def.speed * this.speedMult() * 0.6, dt); return; }
    let use = a;
    if (d > a.range[1]) { // walk into range for a while, then substitute a ranged pattern
      this.chaseT += dt; this.navTo(t.pos.x, t.pos.z, this.def.speed * this.speedMult(), dt);
      if (this.chaseT < 1.6) return;
      use = this.def.attacks.find((x) => x.id === (this.phase >= 3 ? 'wave5' : 'wave'));
    }
    if (use.kind === 'summon' && this.liveMinions() >= use.maxMinions) use = this.def.attacks.find((x) => x.id === 'vents');
    if (this.facingDiff(t.pos.x, t.pos.z) > 0.9 && use.kind === 'melee') return; // turn first
    if (this.sys.tokens.request('boss', this)) { this.chaseT = 0; this.patIdx++; this.startAttack(use); }
  }
  liveMinions() { let n = 0; for (const m of this.minions) if (m.alive) n++; else this.minions.delete(m); return n; }

  startAttack(a) {
    // enrage: shorter recovery only (telegraphs never shrink)
    super.startAttack(a);
  }
  runAttack(dt, tgt) {
    const A = this.atk; super.runAttack(dt, tgt);
    if (A && !this.atk) this.gapT = this.def.gaps?.[this.phase - 1] ?? 0.4; // short breathing room between patterns
  }
  lockAttack(a, A) {
    const tele = Math.max(a.telegraph, 0.7); A.tele = tele;
    if (a.kind === 'vents') {
      const t = this.sys.target(); const col = this.sys.col; const rng = this.sys.rng; const n = a.count + (this.phase >= 3 ? 2 : 0);
      const pts = [];
      if (t) pts.push([t.pos.x, t.pos.z]);
      for (let k = 0; k < 30 && pts.length < n; k++) {
        const ang = rng.next() * Math.PI * 2, rr = 2.6 + rng.next() * 3.4; const bx = t ? t.pos.x : this.pos.x, bz = t ? t.pos.z : this.pos.z;
        const x = bx + Math.sin(ang) * rr, z = bz + Math.cos(ang) * rr;
        if (col && col.overlaps(x, z, 0.3)) continue; if (pts.some(([px, pz]) => Math.hypot(px - x, pz - z) < a.r * 1.6)) continue; pts.push([x, z]);
      }
      for (const [x, z] of pts) this.sys.hazard(this, makeShape('circle', x, z, { r: a.r }), tele, a.active, this.makeHit(a), 'vent', COLORS.hazard);
      return;
    }
    if (a.kind === 'summon') {
      const t = this.sys.target(); const rng = this.sys.rng; const col = this.sys.col; let placed = 0;
      for (let k = 0; k < 40 && placed < a.summons.length; k++) {
        const ang = rng.next() * Math.PI * 2, rr = 2.5 + rng.next() * 3; const x = this.pos.x + Math.sin(ang) * rr, z = this.pos.z + Math.cos(ang) * rr;
        const type = a.summons[placed]; const r = ENEMY_DEFS[type].radius;
        if (col && col.overlaps(x, z, r + 0.1)) continue; if (t && Math.hypot(t.pos.x - x, t.pos.z - z) < 4) continue;
        this.sys.queueSpawn(type, x, z, tele, { aggro: true, onSpawn: (m) => this.minions.add(m), summoned: true }); placed++;
      }
      this.sys.emit('boss:summon', { boss: this, count: placed });
      return;
    }
    const t = this.sys.target();
    if (a.kind === 'multi') { this.lockMulti(a, A, t, tele); return; }
    if (t && (a.snap || a.track)) this.facing = Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    if (a.track && t) { // circle on the target's current spot (clamped to the hammer's reach)
      let dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      const reach = Math.max(a.reach[0], Math.min(a.reach[1], d));
      const sh = makeShape('circle', this.pos.x + dx * reach, this.pos.z + dz * reach, { r: a.shape.r });
      A.dirX = dx; A.dirZ = dz; A.shapes.push(sh); A.teleIds.push(this.sys.telegraph(this, sh, tele, a.id));
      if (a.ringVents) { const v = a.ringVents; const col = this.sys.col; const base = this.sys.rng.next() * Math.PI * 2;
        for (let k = 0; k < v.count; k++) { const ang = base + (k / v.count) * Math.PI * 2; const rr = a.shape.r + v.gap + v.r; const x = sh.x + Math.sin(ang) * rr, z = sh.z + Math.cos(ang) * rr;
          if (col && col.overlaps(x, z, 0.3)) continue; this.sys.hazard(this, makeShape('circle', x, z, { r: v.r }), tele + v.delay, 0.35, this.makeHit({ ...a.ventHit, id: 'vent' }), 'vent', COLORS.hazard); } }
      return;
    }
    if (a.kind === 'charge' && a.overshoot && t) { // lunge lane: through the target's landing point and a little past it
      const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
      A.maxLenOverride = Math.min(a.maxLen, Math.max(2, d + a.overshoot)); super.lockAttack(a, A); A.tele = tele; return;
    }
    super.lockAttack(a, A); A.tele = tele;
  }
  activateAttack(a, A) {
    if (a.kind === 'vents' || a.kind === 'summon' || a.kind === 'multi') { A.teleIds.length = 0; if (a.kind === 'multi' && a.shake) this.sys.emit('camera:shake', { strength: a.shake, duration: 0.35 }); return; }
    super.activateAttack(a, A);
    if (a.shake) this.sys.emit('camera:shake', { strength: a.shake, duration: 0.35 });
  }
  /**
   * Layered strike: parts anchored to 'target' (your position), 'self' (boss, facing you) or 'ahead' (your position, facing
   * your movement — or away from the boss when still). Optional `rot` (rad) and `side` (m, lateral shift). Each part is a
   * scheduled hazard with its own decal (duration = tele + delay ≥ 0.7 s), so it resolves even if the boss is staggered.
   */
  lockMulti(a, A, t, tele) {
    const tx = t ? t.pos.x : this.pos.x + Math.sin(this.facing) * 4, tz = t ? t.pos.z : this.pos.z + Math.cos(this.facing) * 4;
    const toT = Math.atan2(tx - this.pos.x, tz - this.pos.z); this.facing = toT;
    const sp = t?.vel ? Math.hypot(t.vel.x, t.vel.z) : 0; const moveF = sp > 1 ? Math.atan2(t.vel.x, t.vel.z) : toT;
    const col = this.sys.col; const skip = a.gapPart ? Math.floor(this.sys.rng.next() * a.parts.length) : -1;
    for (let pi = 0; pi < a.parts.length; pi++) {
      const pt = a.parts[pi]; if (pi === skip) continue;
      const sh = pt.shape; let ox, oz, f;
      if (pt.anchor === 'self') { f = toT + (pt.rot || 0); ox = this.pos.x + Math.sin(f) * (sh.offset || 0); oz = this.pos.z + Math.cos(f) * (sh.offset || 0); }
      else if (pt.anchor === 'ahead') { f = moveF + (pt.rot || 0); ox = tx + Math.sin(f) * (sh.offset || 0); oz = tz + Math.cos(f) * (sh.offset || 0); }
      else { f = toT + (pt.rot || 0); ox = tx; oz = tz; }
      if (pt.side) { ox += Math.cos(f) * pt.side; oz -= Math.sin(f) * pt.side; }
      if (col && sh.type === 'circle' && col.overlaps(ox, oz, 0.3)) continue;
      const shape = makeShape(sh.type, ox, oz, { r: sh.r, inner: sh.inner, angle: sh.angle, facing: f, len: sh.len, width: sh.width });
      this.sys.hazard(this, shape, tele + (pt.delay || 0), a.active, this.makeHit({ ...a, ...(pt.hit || {}) }), a.id, pt.color ?? COLORS.telegraph, { pull: !!pt.pull });
    }
  }
  /** P3 arena ring: annulus hazard hugging the arena edge — pushes the fight inward. */
  tickRing(dt) {
    if (this.state === 'phase') return; this.ringT -= dt; if (this.ringT > 0) return;
    const R = this.def.ring; this.ringT = this.phase >= 3 ? R.every : R.every * 1.35;
    const ar = this.arena; this.sys.hazard(this, makeShape('ring', ar.x, ar.z, { r: ar.r + 2, inner: ar.r - R.width }), R.telegraph, R.active, this.makeHit({ ...R, id: 'ring' }), 'ring', COLORS.hazard);
    this.sys.emit('boss:ring', { boss: this });
  }
  die(hit, cause) {
    if (this._dead) return;
    super.die(hit, cause);
    for (const m of this.minions) if (m.alive) m.die(null, 'master'); // the forge goes cold
    this.sys.hazards.length = 0;
    this._offHeal?.();
    this.sys.emit('boss:defeated', { boss: this });
  }
}

/** Arena circle from the boss room: median wall clearance around the spawn (capped by def.arenaRadius). */
function autoArena(sys, x, z, maxR) {
  if (!sys.col) return { x, z, r: maxR }; const ds = [];
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; ds.push(sys.clearance(x, z, Math.sin(a), Math.cos(a), 30, 0.2)); }
  ds.sort((a, b) => a - b); return { x, z, r: Math.max(6, Math.min(maxR, ds[8])) };
}

export function createBoss(sys, type, x, z, opts = {}) {
  const def = BOSS_DEFS[type]; if (!def) throw new Error('Unknown boss ' + type);
  return new AnvilSovereign(sys, def, x, z, opts);
}
registerBossFactory(createBoss);
