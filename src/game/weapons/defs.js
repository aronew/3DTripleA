// Data-driven weapon & attack definitions. All timings are in SIM FRAMES at 60 Hz.
//
// Attack def:
//   id, anim (rig action name), kind: 'light'|'heavy'|'special'|'ranged'
//   frames: { windup, active, recover }          → phase timing (anticipation / active / recovery)
//   tRange: [t0, t1]                              → rig normalized time range this attack covers (default [0,1])
//   hitboxes: [{ at, frames, shape, hit }]        → `at` = frame offset from ACTIVE start; shape per hitboxes.js
//   projectiles: [{ at, kind, speed, radius, range, pierce, hit, fwd, y }]
//   lunge: { dist, from, to }                     → forward displacement (m) over frames [from,to) from attack start
//   move: 0..1                                    → locomotion allowed during attack (fraction of max speed)
//   turn: { windup, active, recover }             → max turn rate (rad/s) toward aim per phase
//   cancel: { dash, chain, chainEnd }             → frames from attack start: earliest dash cancel, combo window
//   next: id of next light in chain                → combo routing
//   cameraKick (m), swing: {radius, from, to}     → presentation hints forwarded through events
// Hit template fields map onto the Hit contract in combat/damage.js.

const PI = Math.PI;

const hit = (o) => ({ element: 'physical', critChance: 0.08, tags: [], ...o });

// ───────────────────────────────── EMBER GLAIVE — reach + flow; the showcase weapon
const GLAIVE = {
  id: 'glaive', name: 'Ember Glaive', element: 'ember', model: 'glaive',
  moveSpeedMul: 1.0,
  attacks: {
    glaive_l1: {
      id: 'glaive_l1', anim: 'light1', kind: 'light', frames: { windup: 6, active: 5, recover: 15 },
      lunge: { dist: 0.75, from: 2, to: 9 }, move: 0, turn: { windup: 16, active: 2.5, recover: 4 },
      hitboxes: [{ at: 0, frames: 5, shape: { type: 'sector', r: 2.6, innerR: 0, from: -1.35, to: 1.15, sweep: true, fwd: -0.15 },
        hit: hit({ damage: 14, poiseDamage: 9, knockback: 4.0, hitstop: 0.045 }) }],
      cancel: { dash: 10, chain: 9, chainEnd: 30 }, next: 'glaive_l2', cameraKick: 0.16,
      swing: { radius: 2.6, from: -1.35, to: 1.15 },
    },
    glaive_l2: {
      id: 'glaive_l2', anim: 'light2', kind: 'light', frames: { windup: 6, active: 5, recover: 16 },
      lunge: { dist: 0.85, from: 2, to: 9 }, move: 0, turn: { windup: 16, active: 2.5, recover: 4 },
      hitboxes: [{ at: 0, frames: 5, shape: { type: 'sector', r: 2.6, from: 1.25, to: -1.3, sweep: true, fwd: -0.15 },
        hit: hit({ damage: 15, poiseDamage: 10, knockback: 4.2, hitstop: 0.045 }) }],
      cancel: { dash: 10, chain: 9, chainEnd: 31 }, next: 'glaive_l3', cameraKick: 0.18,
      swing: { radius: 2.6, from: 1.25, to: -1.3 },
    },
    // finisher: lunging thrust → spin
    glaive_l3: {
      id: 'glaive_l3', anim: 'light3', kind: 'light', frames: { windup: 9, active: 14, recover: 20 },
      lunge: { dist: 1.6, from: 6, to: 13 }, move: 0, turn: { windup: 14, active: 1.0, recover: 3 },
      hitboxes: [
        { at: 0, frames: 4, shape: { type: 'capsule', len: 2.3, radius: 0.45, fwd: 0.2 },
          hit: hit({ damage: 16, poiseDamage: 12, knockback: 3.0, hitstop: 0.05 }) },
        { at: 5, frames: 9, shape: { type: 'sector', r: 2.6, from: 0, to: 2 * PI, sweep: true },
          hit: hit({ damage: 22, poiseDamage: 22, knockback: 9.0, hitstop: 0.075, element: 'ember', status: { id: 'burn', stacks: 1 } }) },
      ],
      cancel: { dash: 22, chain: 99, chainEnd: 99 }, next: null, cameraKick: 0.32,
      swing: { radius: 2.6, from: 0, to: 2 * PI },
    },
  },
  // Charged heavy: hold to charge, release to strike. Level thresholds in seconds.
  heavy: {
    charge: { levels: [0, 0.38, 0.85], maxHold: 2.0, moveMul: 0.32, anim: 'heavy', tCharge: [0, 0.38] },
    variants: [
      { id: 'glaive_h0', anim: 'heavy', kind: 'heavy', frames: { windup: 5, active: 6, recover: 22 }, tRange: [0.38, 1],
        lunge: { dist: 1.0, from: 0, to: 7 }, move: 0, turn: { windup: 10, active: 1, recover: 3 },
        hitboxes: [{ at: 0, frames: 6, shape: { type: 'sector', r: 2.7, from: -1.6, to: 1.6, sweep: true },
          hit: hit({ damage: 24, poiseDamage: 26, knockback: 7, hitstop: 0.075 }) }],
        cancel: { dash: 13, chain: 99, chainEnd: 99 }, cameraKick: 0.3, swing: { radius: 2.7, from: -1.6, to: 1.6 } },
      { id: 'glaive_h1', anim: 'heavy', kind: 'heavy', frames: { windup: 4, active: 7, recover: 24 }, tRange: [0.38, 1],
        lunge: { dist: 2.2, from: 0, to: 8 }, move: 0, turn: { windup: 10, active: 1, recover: 3 },
        hitboxes: [{ at: 0, frames: 7, shape: { type: 'sector', r: 2.9, from: -2.1, to: 2.1, sweep: true },
          hit: hit({ damage: 38, poiseDamage: 40, knockback: 9.5, hitstop: 0.09, element: 'ember', status: { id: 'burn', stacks: 1 } }) }],
        cancel: { dash: 14, chain: 99, chainEnd: 99 }, cameraKick: 0.42, shake: 0.35, swing: { radius: 2.9, from: -2.1, to: 2.1 } },
      { id: 'glaive_h2', anim: 'heavy', kind: 'heavy', frames: { windup: 4, active: 14, recover: 26 }, tRange: [0.38, 1],
        lunge: { dist: 2.6, from: 0, to: 9 }, move: 0, turn: { windup: 10, active: 0.8, recover: 3 },
        hitboxes: [
          { at: 0, frames: 7, shape: { type: 'sector', r: 3.0, from: -2.4, to: 2.4, sweep: true },
            hit: hit({ damage: 40, poiseDamage: 45, knockback: 6, hitstop: 0.08, element: 'ember', status: { id: 'burn', stacks: 2 } }) },
          { at: 7, frames: 7, shape: { type: 'circle', r: 3.0 },
            hit: hit({ damage: 34, poiseDamage: 45, knockback: 12, hitstop: 0.1, element: 'ember', status: { id: 'burn', stacks: 2 }, tags: ['breaksArmor'] }) },
        ],
        cancel: { dash: 22, chain: 99, chainEnd: 99 }, cameraKick: 0.5, shake: 0.55, swing: { radius: 3.0, from: -2.4, to: 2.4 } },
    ],
  },
  // Special: Cinder Arc — a crescent of molten ember launched forward.
  special: {
    cooldown: 4.0,
    attack: {
      id: 'glaive_cinder_arc', anim: 'special', kind: 'special', frames: { windup: 11, active: 4, recover: 18 },
      lunge: { dist: 0.5, from: 6, to: 11 }, move: 0, turn: { windup: 18, active: 1, recover: 3 },
      hitboxes: [{ at: 0, frames: 4, shape: { type: 'sector', r: 2.4, from: -1.2, to: 1.2 },
        hit: hit({ damage: 12, poiseDamage: 10, knockback: 5, hitstop: 0.05, element: 'ember' }) }],
      projectiles: [{ at: 0, kind: 'wave', speed: 17, radius: 1.5, range: 11.5, pierce: 99, fwd: 0.8, y: 0.9, wallRadius: 0.12,
        hit: hit({ damage: 24, poiseDamage: 20, knockback: 6, hitstop: 0.05, element: 'ember', status: { id: 'burn', stacks: 2 }, cameraKick: 0.15 }) }],
      cancel: { dash: 15, chain: 99, chainEnd: 99 }, cameraKick: 0.3, swing: { radius: 2.4, from: -1.2, to: 1.2 },
    },
  },
};

// ───────────────────────────────── RIFTBREAKER HAMMER — slow, crushing poise damage, ground slams
const HAMMER = {
  id: 'hammer', name: 'Riftbreaker Hammer', element: 'void', model: 'hammer',
  moveSpeedMul: 0.92,
  attacks: {
    hammer_l1: {
      id: 'hammer_l1', anim: 'light1', kind: 'light', frames: { windup: 15, active: 5, recover: 22 },
      lunge: { dist: 0.9, from: 8, to: 16 }, move: 0, turn: { windup: 9, active: 1, recover: 2.5 },
      hitboxes: [{ at: 0, frames: 5, shape: { type: 'capsule', len: 1.6, radius: 0.55, fwd: 0.3 },
        hit: hit({ damage: 30, poiseDamage: 34, knockback: 7, hitstop: 0.075 }) }],
      cancel: { dash: 20, chain: 19, chainEnd: 44 }, next: 'hammer_l2', cameraKick: 0.38, shake: 0.25,
      swing: { radius: 2.45, from: 0, to: 0, overhead: true },
    },
    hammer_l2: {
      id: 'hammer_l2', anim: 'light2', kind: 'light', frames: { windup: 13, active: 7, recover: 26 },
      lunge: { dist: 1.0, from: 6, to: 15 }, move: 0, turn: { windup: 9, active: 1, recover: 2.5 },
      hitboxes: [{ at: 0, frames: 7, shape: { type: 'sector', r: 2.5, from: -1.7, to: 1.7, sweep: true },
        hit: hit({ damage: 32, poiseDamage: 38, knockback: 10, hitstop: 0.08 }) }],
      cancel: { dash: 21, chain: 99, chainEnd: 99 }, next: null, cameraKick: 0.42, shake: 0.25,
      swing: { radius: 2.5, from: -1.7, to: 1.7 },
    },
  },
  heavy: {
    charge: { levels: [0, 0.5, 1.1], maxHold: 2.2, moveMul: 0.22, anim: 'heavy', tCharge: [0, 0.4] },
    variants: [
      { id: 'hammer_h0', anim: 'heavy', kind: 'heavy', frames: { windup: 8, active: 4, recover: 28 }, tRange: [0.4, 1],
        lunge: { dist: 0.6, from: 0, to: 8 }, move: 0, turn: { windup: 6, active: 0, recover: 2 },
        hitboxes: [{ at: 0, frames: 4, shape: { type: 'circle', r: 2.6, fwd: 1.5 },
          hit: hit({ damage: 40, poiseDamage: 60, knockback: 9, hitstop: 0.09, tags: ['slam'] }) }],
        cancel: { dash: 18, chain: 99, chainEnd: 99 }, cameraKick: 0.45, shake: 0.4, swing: { radius: 2.6, from: 0, to: 0, slam: true, center: 1.5 } },
      { id: 'hammer_h1', anim: 'heavy', kind: 'heavy', frames: { windup: 8, active: 5, recover: 30 }, tRange: [0.4, 1],
        lunge: { dist: 1.0, from: 0, to: 8 }, move: 0, turn: { windup: 6, active: 0, recover: 2 },
        hitboxes: [{ at: 0, frames: 5, shape: { type: 'circle', r: 3.1, fwd: 1.5 },
          hit: hit({ damage: 56, poiseDamage: 85, knockback: 11, hitstop: 0.1, element: 'void', status: { id: 'corrode', stacks: 1 }, tags: ['slam'] }) }],
        cancel: { dash: 20, chain: 99, chainEnd: 99 }, cameraKick: 0.55, shake: 0.55, swing: { radius: 3.1, from: 0, to: 0, slam: true, center: 1.5 } },
      { id: 'hammer_h2', anim: 'heavy', kind: 'heavy', frames: { windup: 8, active: 14, recover: 32 }, tRange: [0.4, 1],
        lunge: { dist: 1.2, from: 0, to: 8 }, move: 0, turn: { windup: 6, active: 0, recover: 2 },
        hitboxes: [
          { at: 0, frames: 5, shape: { type: 'circle', r: 3.6, fwd: 1.5 },
            hit: hit({ damage: 76, poiseDamage: 130, knockback: 13, hitstop: 0.12, element: 'void', status: { id: 'corrode', stacks: 2 }, tags: ['slam', 'breaksArmor'] }) },
          { at: 8, frames: 6, shape: { type: 'sector', r: 5.6, innerR: 3.2, from: 0, to: 2 * PI, fwd: 1.5 },
            hit: hit({ damage: 22, poiseDamage: 30, knockback: 8, hitstop: 0.05, element: 'void', status: { id: 'corrode', stacks: 1 }, tags: ['shockwave'] }) },
        ],
        cancel: { dash: 26, chain: 99, chainEnd: 99 }, cameraKick: 0.6, shake: 0.75, swing: { radius: 3.6, from: 0, to: 0, slam: true, center: 1.5 } },
    ],
  },
  // Special: Rift Quake — leaping slam that tears a void ring.
  special: {
    cooldown: 6.0,
    attack: {
      id: 'hammer_rift_quake', anim: 'special', kind: 'special', frames: { windup: 18, active: 16, recover: 26 },
      lunge: { dist: 3.6, from: 4, to: 18 }, move: 0, turn: { windup: 8, active: 0, recover: 2 }, superArmor: true,
      hitboxes: [
        { at: 0, frames: 4, shape: { type: 'circle', r: 3.4 },
          hit: hit({ damage: 45, poiseDamage: 90, knockback: 12, hitstop: 0.1, element: 'void', status: { id: 'corrode', stacks: 2 }, tags: ['slam'] }) },
        { at: 8, frames: 8, shape: { type: 'sector', r: 6.5, innerR: 3.0, from: 0, to: 2 * PI },
          hit: hit({ damage: 20, poiseDamage: 35, knockback: 9, hitstop: 0.04, element: 'void', status: { id: 'corrode', stacks: 1 }, tags: ['shockwave'] }) },
      ],
      cancel: { dash: 40, chain: 99, chainEnd: 99 }, cameraKick: 0.6, shake: 0.8, swing: { radius: 3.4, from: 0, to: 0, slam: true },
    },
  },
};

// ───────────────────────────────── ARC PISTOLS — sidearm on E, ammo regenerates
export const SIDEARM = {
  id: 'arc_pistols', name: 'Arc Pistols', element: 'arc', model: 'pistol',
  ammo: { max: 6, regenDelay: 0.55, regenInterval: 0.42 },
  autoFireFrames: 9, // holding E refires at this cadence
  attack: {
    id: 'pistol_shot', anim: 'ranged', kind: 'ranged', frames: { windup: 2, active: 1, recover: 9 },
    move: 0.6, turn: { windup: 40, active: 20, recover: 14 },
    projectiles: [{ at: 0, kind: 'bolt', speed: 34, radius: 0.2, range: 17, pierce: 0, fwd: 0.7, y: 1.25,
      hit: hit({ damage: 8, poiseDamage: 4, knockback: 1.6, hitstop: 0.02, element: 'arc', status: { id: 'shock', stacks: 1 }, cameraKick: 0.05, critChance: 0.1 }) }],
    cancel: { dash: 3, chain: 4, chainEnd: 12 }, cameraKick: 0.07, aimAssistMul: 1.0,
  },
};

export const WEAPONS = { glaive: GLAIVE, hammer: HAMMER };
export const DEFAULT_LOADOUT = ['glaive', 'hammer'];

/**
 * Publish exact swing geometry + timing on every attack (consumed by rigs via state.action.swing and by FX):
 * swing = { radius, from, to, reach (outer hitbox reach from the character centre, m), tStart, tEnd (rig-normalized
 * active window), frames:{windup,active,recover}, shape (first hitbox shape type) }.
 */
export function publishSwing(a) {
  const F = a.frames, tot = F.windup + F.active + F.recover, tr = a.tRange || [0, 1], k = tr[1] - tr[0];
  const hb = a.hitboxes?.[0]; let reach = 0;
  for (const h of a.hitboxes || []) { const sh = h.shape; const r = sh.type === 'capsule' ? (sh.fwd || 0) + sh.len + sh.radius : (sh.fwd || 0) + (sh.r || 0); reach = Math.max(reach, r); }
  if (!a.swing && hb) a.swing = { radius: hb.shape.r ?? hb.shape.len, from: hb.shape.from ?? 0, to: hb.shape.to ?? 0 };
  if (!a.swing) return a;
  a.swing.reach = +reach.toFixed(2); a.swing.shape = hb?.shape.type || null; a.swing.frames = { ...F };
  a.swing.tStart = +(tr[0] + k * (F.windup / tot)).toFixed(4); a.swing.tEnd = +(tr[0] + k * ((F.windup + F.active) / tot)).toFixed(4);
  return a;
}
for (const w of [GLAIVE, HAMMER]) { Object.values(w.attacks).forEach(publishSwing); w.heavy.variants.forEach(publishSwing); publishSwing(w.special.attack); }

/** Total frames of an attack. */
export function attackFrames(a) { return a.frames.windup + a.frames.active + a.frames.recover; }
/** First light attack of a weapon. */
export function firstLight(w) { return Object.values(w.attacks)[0]; }
