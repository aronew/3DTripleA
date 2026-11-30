// Gun primaries — same attack-def grammar as melee (frames windup/active/recover, cancel, chain, lunge, turn)
// plus gun-only fields:
//   shots: [{ at, kind, ammo, pellets, spread, speed, radius, range, pierce, falloff:{start,end,min}, hit, y, fwd,
//             arc (grenade lob height), explode:{r, hit, pulses, every} , well:{r, frames, every, pull, hit} }]
//   sustain: { at, tick, maxFrames, minFrames, len, radius, heat, ramp:{time, mult}, corrodeEvery, hit }   (beam)
//   auto: true  → holding the button keeps the light chain firing
// Weapon-level: gun:true, ammo:{size, reloadFrames, perfect:[f0,f1], jamFrames, perfectBonus:{damagePct, shots}}
//               or heat:{max, coolPerSec, overheatFrames, vent:{frames, perfect:[f0,f1]}}
// Per-shot feel: guns use per-target micro-freeze (hit.microFreeze) instead of global hit-stop, plus recoil kicks.
import { publishSwing } from './defs.js';
const PI = Math.PI;
const hit = (o) => ({ element: 'physical', critChance: 0.06, hitstop: 0, microFreeze: 0.045, tags: [], ...o });
const NO_LUNGE = undefined;

// ───────────────────────────────── EMBER RIFLE — precise, tap-tap-finisher; Burn synergy
const RIFLE = {
  id: 'rifle', name: 'Ember Rifle', gun: true, element: 'ember', model: 'ember_rifle', moveSpeedMul: 1.0, fireMove: 0.92,
  aimRange: 18, assist: { maxDist: 18, cone: 0.16 },
  ammo: { size: 18, reloadFrames: 50, perfect: [24, 31], jamFrames: 22, perfectBonus: { damagePct: 25 } },
  attacks: {
    rifle_l1: { id: 'rifle_l1', anim: 'gun_fire', kind: 'light', frames: { windup: 2, active: 1, recover: 8 }, move: 0.92, turn: { windup: 60, active: 60, recover: 40 },
      shots: [{ at: 0, kind: 'bolt', ammo: 1, speed: 62, radius: 0.16, range: 22, falloff: { start: 12, end: 22, min: 0.6 }, y: 1.3, fwd: 0.9,
        hit: hit({ damage: 10, poiseDamage: 4, knockback: 1.2 }) }],
      cancel: { dash: 3, chain: 5, chainEnd: 16 }, next: 'rifle_l2', auto: true, cameraKick: 0.05, recoil: 0.06 },
    rifle_l2: { id: 'rifle_l2', anim: 'gun_fire', kind: 'light', frames: { windup: 2, active: 1, recover: 8 }, move: 0.92, turn: { windup: 60, active: 60, recover: 40 },
      shots: [{ at: 0, kind: 'bolt', ammo: 1, speed: 62, radius: 0.16, range: 22, falloff: { start: 12, end: 22, min: 0.6 }, y: 1.3, fwd: 0.9,
        hit: hit({ damage: 10, poiseDamage: 4, knockback: 1.2 }) }],
      cancel: { dash: 3, chain: 5, chainEnd: 16 }, next: 'rifle_l3', auto: true, cameraKick: 0.05, recoil: 0.06 },
    // finisher: 3-round burst, last round ignites
    rifle_l3: { id: 'rifle_l3', anim: 'gun_fire', kind: 'light', frames: { windup: 3, active: 8, recover: 14 }, move: 0.88, turn: { windup: 60, active: 30, recover: 30 },
      shots: [0, 4, 8].map((at, i) => ({ at, kind: 'burst', ammo: 1, speed: 66, radius: 0.17, range: 22, falloff: { start: 12, end: 22, min: 0.6 }, y: 1.3, fwd: 0.9,
        hit: hit({ damage: 9, poiseDamage: 6, knockback: 1.5, ...(i === 2 ? { element: 'ember', status: { id: 'burn', stacks: 1 } } : {}) }) })),
      cancel: { dash: 4, chain: 99, chainEnd: 99 }, next: null, auto: true, cameraKick: 0.07, recoil: 0.08 },
  },
  heavy: {
    charge: { levels: [0, 0.55], maxHold: 2.0, moveMul: 0.6, anim: 'gun_aim', tCharge: [0, 0.3] },
    variants: [
      { id: 'rifle_h0', anim: 'gun_fire', kind: 'heavy', frames: { windup: 3, active: 1, recover: 14 }, move: 0.85, turn: { windup: 40, active: 40, recover: 20 },
        shots: [{ at: 0, kind: 'shot', ammo: 2, speed: 75, radius: 0.2, range: 24, pierce: 1, falloff: { start: 16, end: 24, min: 0.7 }, y: 1.3, fwd: 0.9, hit: hit({ damage: 22, poiseDamage: 14, knockback: 3, microFreeze: 0.06 }) }],
        cancel: { dash: 4, chain: 99, chainEnd: 99 }, cameraKick: 0.1, recoil: 0.14 },
      // rail: piercing, ignites everything in the line
      { id: 'rifle_rail', anim: 'gun_fire', kind: 'heavy', frames: { windup: 4, active: 2, recover: 22 }, move: 0.6, turn: { windup: 30, active: 0, recover: 12 },
        shots: [{ at: 0, kind: 'rail', ammo: 3, speed: 140, radius: 0.32, range: 28, pierce: 99, y: 1.3, fwd: 0.9, wallRadius: 0.1,
          hit: hit({ damage: 52, poiseDamage: 38, knockback: 6, element: 'ember', status: { id: 'burn', stacks: 2 }, hitstop: 0.06, microFreeze: 0.08, tags: ['rail'] }) }],
        cancel: { dash: 6, chain: 99, chainEnd: 99 }, cameraKick: 0.25, recoil: 0.35, shake: 0.22 },
    ],
  },
  special: { cooldown: 6, attack: {
    id: 'rifle_grenade', anim: 'gun_fire', kind: 'special', frames: { windup: 8, active: 1, recover: 16 }, move: 0.5, turn: { windup: 30, active: 0, recover: 10 },
    shots: [{ at: 0, kind: 'grenade', ammo: 0, speed: 16, radius: 0.35, range: 10, toAim: true, minRange: 3, arc: 2.6, y: 1.3, fwd: 0.6, pierce: 0, explodeAtEnd: true,
      hit: hit({ damage: 6, poiseDamage: 6, knockback: 1, element: 'ember' }),
      explode: { r: 3.0, pulses: 4, every: 30, hit: hit({ damage: 18, poiseDamage: 22, knockback: 6, element: 'ember', status: { id: 'burn', stacks: 2 }, hitstop: 0.04, microFreeze: 0 }),
        pulseHit: hit({ damage: 4, poiseDamage: 2, knockback: 0, element: 'ember', status: { id: 'burn', stacks: 1 }, microFreeze: 0 }) } }],
    cancel: { dash: 9, chain: 99, chainEnd: 99 }, cameraKick: 0.1, recoil: 0.08 } },
  quick: 'bash',
};

// ───────────────────────────────── SCATTER CANNON — close-mid, pump blasts, huge poise
// G2-G: full damage to ~5 m, ≥45% at 8 m; slightly tighter fans so 5–6 m targets still eat most pellets
const pellets = (n, spread, o) => ({ at: 0, kind: 'pellets', ammo: 1, pellets: n, spread, speed: 44, radius: 0.24, range: 9, falloff: { start: 4.6, end: 8.2, min: 0.45 }, y: 1.2, fwd: 0.8, ...o });
const SCATTER = {
  id: 'scatter', name: 'Scatter Cannon', gun: true, element: 'physical', model: 'scatter_cannon', moveSpeedMul: 0.95, fireMove: 0.85,
  aimRange: 9, assist: { maxDist: 9.5, cone: 0.3 },
  ammo: { size: 6, reloadFrames: 62, perfect: [28, 36], jamFrames: 26, perfectBonus: { damagePct: 30 } },
  attacks: {
    scatter_l1: { id: 'scatter_l1', anim: 'gun_fire', kind: 'light', frames: { windup: 4, active: 1, recover: 22 }, move: 0.85, turn: { windup: 40, active: 40, recover: 14 },
      shots: [pellets(7, 0.36, { hit: hit({ damage: 6, poiseDamage: 7, knockback: 2.2 }) })],
      cancel: { dash: 5, chain: 16, chainEnd: 34 }, next: 'scatter_l2', auto: true, cameraKick: 0.16, recoil: 0.22, shake: 0.12 },
    scatter_l2: { id: 'scatter_l2', anim: 'gun_fire', kind: 'light', frames: { windup: 3, active: 1, recover: 24 }, move: 0.85, turn: { windup: 40, active: 40, recover: 14 },
      shots: [pellets(9, 0.46, { hit: hit({ damage: 6, poiseDamage: 9, knockback: 3.2 }) })],
      cancel: { dash: 4, chain: 99, chainEnd: 99 }, next: null, auto: true, cameraKick: 0.2, recoil: 0.26, shake: 0.16 },
  },
  heavy: {
    charge: { levels: [0, 0.45], maxHold: 2.0, moveMul: 0.5, anim: 'gun_aim', tCharge: [0, 0.3] },
    variants: [
      { id: 'scatter_slug0', anim: 'gun_fire', kind: 'heavy', frames: { windup: 4, active: 1, recover: 26 }, move: 0.7, turn: { windup: 30, active: 0, recover: 10 },
        shots: [{ at: 0, kind: 'slug', ammo: 2, speed: 55, radius: 0.3, range: 14, pierce: 0, falloff: { start: 8, end: 14, min: 0.6 }, y: 1.2, fwd: 0.8, hit: hit({ damage: 34, poiseDamage: 70, knockback: 9, hitstop: 0.06, microFreeze: 0.07 }) }],
        cancel: { dash: 5, chain: 99, chainEnd: 99 }, cameraKick: 0.25, recoil: 0.35, shake: 0.2 },
      { id: 'scatter_slug1', anim: 'gun_fire', kind: 'heavy', frames: { windup: 4, active: 1, recover: 30 }, move: 0.6, turn: { windup: 30, active: 0, recover: 10 },
        shots: [{ at: 0, kind: 'slug', ammo: 2, speed: 60, radius: 0.36, range: 16, pierce: 1, falloff: { start: 10, end: 16, min: 0.6 }, y: 1.2, fwd: 0.8, hit: hit({ damage: 55, poiseDamage: 120, knockback: 12, hitstop: 0.08, microFreeze: 0.09, tags: ['breaksArmor'] }) }],
        cancel: { dash: 5, chain: 99, chainEnd: 99 }, cameraKick: 0.32, recoil: 0.45, shake: 0.3 },
    ],
  },
  special: { cooldown: 5, attack: {
    id: 'scatter_concussion', anim: 'gun_fire', kind: 'special', frames: { windup: 7, active: 3, recover: 20 }, move: 0, turn: { windup: 25, active: 0, recover: 8 },
    lunge: { dist: -1.4, from: 7, to: 14 },
    hitboxes: [{ at: 0, frames: 3, shape: { type: 'sector', r: 4.6, from: -0.85, to: 0.85 }, hit: hit({ damage: 10, poiseDamage: 55, knockback: 16, hitstop: 0.07, microFreeze: 0, pushAlongFacing: false, tags: ['concussive'] }) }],
    gunFire: { kind: 'blast' },
    cancel: { dash: 10, chain: 99, chainEnd: 99 }, cameraKick: 0.3, recoil: 0.4, shake: 0.35, swing: { radius: 4.6, from: -0.85, to: 0.85 } } },
  quick: 'bash',
};

// ───────────────────────────────── VOID LANCE — beam projector: sustained, ramping, heat
const LANCE = {
  id: 'lance', name: 'Void Lance', gun: true, element: 'void', model: 'void_lance_beam', moveSpeedMul: 0.95, fireMove: 0.85,
  aimRange: 9, assist: { maxDist: 10, cone: 0.22 },
  heat: { max: 100, coolPerSec: 38, overheatFrames: 96, vent: { frames: 54, perfect: [22, 30] }, perfectBonus: { damagePct: 25, frames: 300 } },
  attacks: {
    lance_beam: { id: 'lance_beam', anim: 'gun_fire', kind: 'light', frames: { windup: 7, active: 1, recover: 12 }, move: 0.85, turn: { windup: 30, active: 7, recover: 12 },
      sustain: { at: 0, tick: 6, minFrames: 18, maxFrames: 600, len: 9, radius: 0.45, heat: 0.95, ramp: { time: 1.6, mult: 2.4 }, corrodeEvery: 2,
        hit: hit({ damage: 4, poiseDamage: 3, knockback: 0.4, element: 'void', microFreeze: 0.02 }) },
      cancel: { dash: 7, chain: 99, chainEnd: 99 }, next: null, cameraKick: 0.02, recoil: 0.02 },
  },
  heavy: {
    charge: { levels: [0, 0.7], maxHold: 2.2, moveMul: 0.5, anim: 'gun_aim', tCharge: [0, 0.3] },
    variants: [
      { id: 'lance_burst0', anim: 'gun_fire', kind: 'heavy', frames: { windup: 4, active: 4, recover: 20 }, move: 0.6, turn: { windup: 30, active: 0, recover: 10 }, heatCost: 18,
        hitboxes: [{ at: 0, frames: 4, beam: true, shape: { type: 'capsule', len: 10, radius: 0.55, fwd: 0.6 }, hit: hit({ damage: 26, poiseDamage: 26, knockback: 4, element: 'void', status: { id: 'corrode', stacks: 1 }, hitstop: 0.05 }) }],
        gunFire: { kind: 'lance' }, cancel: { dash: 6, chain: 99, chainEnd: 99 }, cameraKick: 0.15, recoil: 0.2 },
      { id: 'lance_burst1', anim: 'gun_fire', kind: 'heavy', frames: { windup: 5, active: 6, recover: 24 }, move: 0.4, turn: { windup: 30, active: 0, recover: 10 }, heatCost: 34,
        hitboxes: [{ at: 0, frames: 6, beam: true, shape: { type: 'capsule', len: 13, radius: 0.9, fwd: 0.6 }, hit: hit({ damage: 58, poiseDamage: 60, knockback: 7, element: 'void', status: { id: 'corrode', stacks: 3 }, hitstop: 0.08, tags: ['breaksArmor'] }) }],
        gunFire: { kind: 'lance' }, cancel: { dash: 8, chain: 99, chainEnd: 99 }, cameraKick: 0.3, recoil: 0.4, shake: 0.3 },
    ],
  },
  special: { cooldown: 7, attack: {
    id: 'lance_gravity_well', anim: 'gun_fire', kind: 'special', frames: { windup: 9, active: 1, recover: 16 }, move: 0.5, turn: { windup: 30, active: 0, recover: 10 },
    shots: [{ at: 0, kind: 'well', ammo: 0, speed: 18, radius: 0.4, range: 9, toAim: true, minRange: 3, y: 1.2, fwd: 0.6, pierce: 99, explodeAtEnd: true, wallStop: true,
      hit: hit({ damage: 0, poiseDamage: 0, knockback: 0, element: 'void' }),
      well: { r: 4.2, frames: 150, every: 10, pull: -5.5, hit: hit({ damage: 3, poiseDamage: 6, knockback: -5.5, element: 'void', microFreeze: 0, tags: ['pull'] }),
        endHit: hit({ damage: 20, poiseDamage: 40, knockback: 7, element: 'void', status: { id: 'corrode', stacks: 2 }, hitstop: 0.05, microFreeze: 0 }) } }],
    cancel: { dash: 10, chain: 99, chainEnd: 99 }, cameraKick: 0.1, recoil: 0.1 } },
  quick: 'bash',
};

// Quick melee bash used on the secondary button (E) while a gun is active: close-range poise tool.
export const GUN_BASH = {
  id: 'gun_bash', anim: 'light1', kind: 'quick', frames: { windup: 5, active: 4, recover: 14 }, move: 0, turn: { windup: 30, active: 2, recover: 6 },
  lunge: { dist: 0.9, from: 2, to: 8 },
  hitboxes: [{ at: 0, frames: 4, shape: { type: 'sector', r: 2.0, from: -0.9, to: 0.9 }, hit: { element: 'physical', critChance: 0.05, damage: 9, poiseDamage: 28, knockback: 9, hitstop: 0.06, tags: ['bash'] } }],
  cancel: { dash: 6, chain: 99, chainEnd: 99 }, cameraKick: 0.2, swing: { radius: 2.0, from: -0.9, to: 0.9 },
};

export const GUNS = { rifle: RIFLE, scatter: SCATTER, lance: LANCE };

for (const w of Object.values(GUNS)) { Object.values(w.attacks).forEach(publishSwing); w.heavy.variants.forEach(publishSwing); publishSwing(w.special.attack); }
publishSwing(GUN_BASH);
