// Data-driven enemy registry. Every attack is described by timing + a ground shape that is used for BOTH the telegraph
// event and the real hitbox. Timings (s):  aim (tracks target, no telegraph yet) → telegraph (locked shape shown on ground)
// → active (hitbox live) → recover (punish window). `telegraph` must be ≥ TELEGRAPH_MIN[weight].
// Shape specs are local: `offset` metres forward of the entity; facing = entity facing at lock time.

export const TELEGRAPH_MIN = { small: 0.45, medium: 0.6, heavy: 0.7, boss: 0.7 };
export const COLORS = { telegraph: 0xd2243a, hot: 0xff7a1a, spawn: 0xff9a3c, hazard: 0xff5a1a, shield: 0x6fd8ff };
const D = Math.PI / 180;

export const PROJECTILE_DEFS = {
  // Slow, fat, glowing — readable at a glance. speed m/s, radius m, life s.
  ember_orb: { id: 'ember_orb', speed: 6.5, radius: 0.38, life: 2.4, damage: 12, element: 'ember', poiseDamage: 6, knockback: 3, hitstop: 0.04, status: { id: 'burn', stacks: 1, duration: 3 }, color: 0xff7a1a, hitWalls: true, pierce: false, visual: 'ember_orb' },
  ember_orb_small: { id: 'ember_orb_small', speed: 7.0, radius: 0.3, life: 1.9, damage: 7, element: 'ember', poiseDamage: 4, knockback: 2, hitstop: 0.03, status: { id: 'burn', stacks: 1, duration: 2 }, color: 0xff9a3c, hitWalls: true, pierce: false, visual: { color: '#ff7a1a', core: '#ffe0b0', size: 0.32, trail: 0.16, intensity: 3.0, particle: [1, 0.45, 0.1] } },
  ember_wave: { id: 'ember_wave', speed: 11, radius: 0.75, life: 1.6, damage: 15, element: 'ember', poiseDamage: 12, knockback: 6, hitstop: 0.06, status: { id: 'burn', stacks: 2, duration: 3 }, color: 0xff5a1a, hitWalls: true, pierce: true, visual: { color: '#ff4a14', core: '#ffc890', size: 0.85, trail: 0.5, intensity: 3.4, particle: [1, 0.3, 0.05] } },
};

/** @type {Record<string, any>} */
export const ENEMY_DEFS = {
  husk: {
    type: 'husk', tier: 'fodder', name: 'Ash Husk', planet: [1], role: 'melee', weight: 'small', cost: 1, minDepth: 0, maxPerWave: 8,
    hp: 85, armor: 0, resist: { physical: 0, ember: 0.15, arc: 0, void: 0 }, poise: 18, mass: 1, radius: 0.45, height: 1.7,
    speed: 4.5, accel: 24, turnRate: 9, aggroRange: 16, flinch: true, flinchTime: 0.3, flinchImmune: 1.0, staggerTime: 1.1,
    ringRange: 3.4, color: 0x7a5a48,
    attacks: [
      // gap-closer: leaps onto the target's position at lock time (punishes gunners who stand still)
      { id: 'leap', kind: 'leap', token: 'melee', range: [4.2, 7.5], aim: 0.2, telegraph: 0.55, active: 0.35, recover: 0.6, cooldown: 4.5, needsLOS: true, commit: 0.25,
        shape: { type: 'circle', r: 1.5 }, maxLeap: 7.5, damage: 9, element: 'physical', poiseDamage: 10, knockback: 6, hitstop: 0.06 },
      { id: 'swipe', kind: 'melee', token: 'melee', range: [0, 2.1], aim: 0.2, telegraph: 0.5, commit: 0.25, active: 0.12, recover: 0.25, cooldown: 1.4,
        shape: { type: 'sector', r: 2.2, angle: 110 * D, offset: -0.1 }, damage: 10, element: 'physical', poiseDamage: 8, knockback: 4, hitstop: 0.05, lunge: 3.0, combo: 'swipe2' },
      { id: 'swipe2', kind: 'melee', token: 'melee', comboOnly: true, range: [0, 2.6], aim: 0.12, telegraph: 0.45, commit: 0.25, active: 0.12, recover: 0.85, cooldown: 1.6,
        shape: { type: 'sector', r: 2.3, angle: 120 * D, offset: -0.1 }, damage: 11, element: 'physical', poiseDamage: 10, knockback: 6, hitstop: 0.06, lunge: 3.5 },
    ],
  },
  warden_spitter: {
    type: 'warden_spitter', tier: 'standard', name: 'Warden Spitter', planet: [1], role: 'ranged', weight: 'small', cost: 2, minDepth: 0, maxPerWave: 4,
    hp: 60, armor: 0, resist: { physical: 0, ember: 0.5, arc: 0, void: 0 }, poise: 14, mass: 0.9, radius: 0.42, height: 1.6,
    speed: 3.6, accel: 20, turnRate: 7, aggroRange: 18, flinch: true, flinchTime: 0.3, flinchImmune: 1.0, staggerTime: 1.0,
    keepRange: [6.5, 10.5], fleeRange: 4.8, color: 0x5a4a3a,
    attacks: [
      { id: 'orb', kind: 'projectile', token: 'ranged', range: [3.5, 13], aim: 0.25, telegraph: 0.5, commit: 0.2, active: 0.1, recover: 0.5, cooldown: 2.0, needsLOS: true,
        projectile: 'ember_orb', count: 1, spread: 0, shape: { type: 'line', width: 0.8, offset: 0.4 } },
      { id: 'fan', kind: 'projectile', token: 'ranged', range: [3, 9.5], aim: 0.25, telegraph: 0.6, active: 0.1, recover: 0.7, cooldown: 3.2, needsLOS: true,
        projectile: 'ember_orb_small', count: 3, spread: 18 * D, shape: { type: 'line', width: 0.65, offset: 0.4 } },
      // lobbed ember: lands where the target stands at lock time → punishes standing still (dodge by moving ≥1.6 m)
      { id: 'mortar', kind: 'mortar', token: 'ranged', range: [5, 14], aim: 0.3, telegraph: 0.9, active: 0.25, recover: 0.6, cooldown: 4.0, needsLOS: false,
        shape: { type: 'circle', r: 1.6 }, damage: 11, element: 'ember', poiseDamage: 8, knockback: 4, hitstop: 0.05, status: { id: 'burn', stacks: 1, duration: 3 } },
    ],
  },
  brute: {
    type: 'brute', tier: 'elite', name: 'Slag Brute', planet: [1], role: 'heavy', weight: 'heavy', cost: 5, minDepth: 1, maxPerWave: 2, elite: true,
    hp: 320, armor: 25, resist: { physical: 0.1, ember: 0.3, arc: 0, void: 0 }, poise: 90, mass: 4, radius: 0.95, height: 2.6,
    speed: 2.8, accel: 12, turnRate: 3.5, aggroRange: 18, flinch: false, staggerTime: 1.8, wallStun: 2.2,
    color: 0x4a3a32,
    attacks: [
      { id: 'charge', kind: 'charge', token: 'heavy', range: [4.5, 13], aim: 0.3, telegraph: 0.95, active: 1.3, recover: 0.9, cooldown: 4.5, needsLOS: true, superArmor: true,
        chargeSpeed: 13, maxLen: 13, shape: { type: 'line', width: 2.1, offset: 0 }, damage: 26, element: 'physical', poiseDamage: 40, knockback: 12, hitstop: 0.09 },
      { id: 'pound', kind: 'pound', token: 'heavy', range: [0, 3.0], aim: 0.2, telegraph: 0.85, active: 0.1, recover: 1.0, cooldown: 3.0, superArmor: true,
        shape: { type: 'circle', r: 2.9, offset: 0.4 }, damage: 18, element: 'physical', poiseDamage: 30, knockback: 9, hitstop: 0.08,
        wave: { inner: 2.9, outer: 5.2, time: 0.22, band: 0.6, damage: 10, poiseDamage: 12, knockback: 6 } },
    ],
  },
  swarmling: {
    type: 'swarmling', tier: 'fodder', name: 'Cinder Swarmling', planet: [1], role: 'swarm', weight: 'small', cost: 0.5, minDepth: 0, maxPerWave: 4,
    hp: 22, armor: 0, resist: { physical: 0, ember: 0.5, arc: 0, void: 0 }, poise: 4, mass: 0.4, radius: 0.32, height: 0.7,
    speed: 6.2, accel: 30, turnRate: 12, aggroRange: 20, flinch: true, flinchTime: 0.2, flinchImmune: 0.8, staggerTime: 0.6,
    ringRange: 3.2, color: 0x6a2a1a,
    attacks: [
      { id: 'explode', kind: 'explode', token: 'explode', range: [0, 1.8], aim: 0.05, telegraph: 0.8, active: 0.08, recover: 0, cooldown: 0, superArmor: true,
        shape: { type: 'circle', r: 2.2, offset: 0 }, damage: 16, element: 'ember', poiseDamage: 14, knockback: 7, hitstop: 0.06, status: { id: 'burn', stacks: 1, duration: 2.5 } },
    ],
  },
  sentinel: {
    type: 'sentinel', tier: 'standard', name: 'Basalt Sentinel', planet: [1], role: 'melee', weight: 'medium', cost: 3, minDepth: 0, maxPerWave: 3, elite: true,
    hp: 170, armor: 20, resist: { physical: 0.1, ember: 0.2, arc: -0.1, void: 0 }, poise: 60, mass: 2.2, radius: 0.6, height: 2.1,
    speed: 2.7, accel: 14, turnRate: 2.4, aggroRange: 16, flinch: false, staggerTime: 1.4,
    shield: { arc: 120 * D, damageMult: 0.25, poiseMult: 0.3 }, ringRange: 3.6, color: 0x3c3f46,
    attacks: [
      { id: 'lance', kind: 'melee', token: 'melee', range: [0, 3.4], aim: 0.3, telegraph: 0.6, active: 0.15, recover: 0.8, cooldown: 1.8,
        shape: { type: 'line', len: 3.9, width: 1.0, offset: 0.2 }, damage: 18, element: 'physical', poiseDamage: 18, knockback: 8, hitstop: 0.07, lunge: 4 },
      // shield rush: gap closer along a telegraphed lane (shield up — projectiles still blocked from the front)
      { id: 'rush', kind: 'charge', token: 'heavy', range: [5, 10], aim: 0.3, telegraph: 0.7, active: 0.9, recover: 0.7, cooldown: 5.5, needsLOS: true, superArmor: true,
        chargeSpeed: 10, maxLen: 9, shape: { type: 'line', width: 1.4, offset: 0 }, damage: 14, element: 'physical', poiseDamage: 20, knockback: 9, hitstop: 0.07, wallStun: 1.2 },
    ],
  },
  // Projectile-blocker: a frontal mirror absorbs player projectiles (0 damage) and stores them as charge, then releases a
  // telegraphed fan ("mirror burst") scaled by the charge. Melee or flanking bypasses the mirror.
  mirror_acolyte: {
    type: 'mirror_acolyte', tier: 'standard', name: 'Mirror Acolyte', planet: [1], role: 'mirror', brain: 'mirror', weight: 'medium', cost: 3, minDepth: 0, maxPerWave: 2, elite: true,
    hp: 90, armor: 10, resist: { physical: 0, ember: 0.3, arc: 0, void: 0 }, poise: 40, mass: 1.4, radius: 0.5, height: 2.0,
    speed: 3.0, accel: 16, turnRate: 4.0, aggroRange: 18, flinch: true, flinchTime: 0.35, flinchImmune: 1.2, staggerTime: 1.3,
    mirror: { arc: 110 * D, maxCharge: 6 }, keepRange: [4.5, 8], fleeRange: 2.5, color: 0x3a3440,
    attacks: [
      { id: 'mirror_burst', kind: 'projectile', token: 'ranged', range: [2, 12], aim: 0.3, telegraph: 0.65, active: 0.1, recover: 0.8, cooldown: 2.5, needsLOS: true, needsCharge: 2,
        projectile: 'ember_orb_small', count: 3, spread: 14 * D, shape: { type: 'line', width: 0.65, offset: 0.5 } },
      { id: 'palm', kind: 'melee', token: 'melee', range: [0, 2.0], aim: 0.2, telegraph: 0.6, active: 0.12, recover: 0.6, cooldown: 2.4, commit: 0.25,
        shape: { type: 'circle', r: 2.0, offset: 0 }, damage: 9, element: 'physical', poiseDamage: 12, knockback: 11, hitstop: 0.05 },
    ],
  },
};

/** Add/override an enemy definition (planets 2–3 etc). */
export function registerEnemyDef(def) { if (!def?.type) throw new Error('enemy def needs type'); ENEMY_DEFS[def.type] = def; return def; }

/** Defs usable on a planet at a depth. */
export function defsFor(planet = 1, depth = 0) { return Object.values(ENEMY_DEFS).filter((d) => d.role !== 'boss' && (d.planet || [1]).includes(planet) && (d.minDepth || 0) <= depth); }

/** Depth/intensity scaling (applied on spawn). */
export function scaling(depth = 0, intensity = 0) {
  return { hp: 1 + 0.12 * depth + 0.15 * intensity, damage: 1 + 0.07 * depth + 0.1 * intensity };
}

export function attackById(def, id) { return def.attacks.find((a) => a.id === id) || null; }
