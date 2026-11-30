// Item model + base item tables. Pure data/logic, no rendering.
//
// Item = { id, baseId, slot, rarity, level, name, stats:{...}, affixes:[{id, tier, value}], element,
//          rerolls, upgrades, power }
// `stats` are the item's intrinsic numbers (already scaled by level & rarity). Stat keys are the same canonical keys
// used by affixes (see STAT_KEYS in inventory.js); weapon-intrinsic keys are damage/attackSpeed/critChance/poiseDamage/range.

export const SLOTS = ['weapon', 'sidearm', 'armor', 'relic', 'charm'];
export const ELEMENTS = ['physical', 'ember', 'arc', 'void'];

export const RARITIES = ['common', 'refined', 'rare', 'mythic', 'relic'];
export const RARITY_INFO = {
  common: { rank: 0, label: 'Common', color: '#b9b3a8', affixes: 0, maxProcs: 0, statMult: 1.0 },
  refined: { rank: 1, label: 'Refined', color: '#59d3c2', affixes: 1, maxProcs: 0, statMult: 1.08 },
  rare: { rank: 2, label: 'Rare', color: '#4f8dff', affixes: 2, maxProcs: 1, statMult: 1.16 },
  mythic: { rank: 3, label: 'Mythic', color: '#c46bff', affixes: 3, maxProcs: 1, statMult: 1.26 },
  relic: { rank: 4, label: 'Relic', color: '#ff9a3c', affixes: 4, maxProcs: 2, statMult: 1.38 },
};
export const rarityRank = (r) => RARITY_INFO[r]?.rank ?? 0;
export const MAX_ITEM_LEVEL = 30;

/** Intrinsic stats that scale with item level (others, like attackSpeed/critChance, do not). */
export const SCALING_STATS = new Set(['damage', 'maxHp', 'armor']);
export const levelScale = (level) => 1 + 0.07 * (Math.max(1, level) - 1);

// Weapon archetypes match Agent A's weapon ids. `implemented:false` bases never drop / can't be equipped until A ships them.
// `unlock`: 'default' = owned from the start; otherwise see progression.WEAPON_UNLOCKS.
export const BASE_ITEMS = {
  // ---- weapons (primary) ----
  ember_glaive: {
    slot: 'weapon', name: 'Ember Glaive', archetype: 'glaive', element: 'ember', implemented: true, unlock: 'default',
    stats: { damage: 14, attackSpeed: 1.0, critChance: 0.05, poiseDamage: 1.0, range: 2.6 }, tags: ['ember', 'light'],
    flavor: 'A crescent of folded slag-steel. The edge never fully cools.',
  },
  riftbreaker_hammer: {
    slot: 'weapon', name: 'Riftbreaker Hammer', archetype: 'hammer', element: 'physical', implemented: true, unlock: 'riftbreaker_hammer',
    stats: { damage: 26, attackSpeed: 0.72, critChance: 0.03, poiseDamage: 1.8, range: 2.3 }, tags: ['heavy'],
    flavor: 'Built to split reactor shielding. Works on most other things.',
  },
  void_scythe: {
    slot: 'weapon', name: 'Void Scythe', archetype: 'scythe', element: 'void', implemented: false, unlock: 'void_scythe',
    stats: { damage: 18, attackSpeed: 0.9, critChance: 0.06, poiseDamage: 1.1, range: 3.0 }, tags: ['void'],
    flavor: 'Its blade is a gap in the world, sharpened.',
  },
  tide_chakram: {
    slot: 'weapon', name: 'Tide Chakram', archetype: 'chakram', element: 'arc', implemented: false, unlock: 'tide_chakram',
    stats: { damage: 11, attackSpeed: 1.2, critChance: 0.07, poiseDamage: 0.7, range: 9.0 }, tags: ['arc', 'ranged'],
    flavor: 'Returns to the hand like a tide to the shore. Usually.',
  },
  // ---- gun primaries (hybrid combat: guns have equal depth to melee). attackSpeed 1.0 = A's authored fire cadence.
  // Base tags gate gun affixes: 'gun' (all guns), 'mag' (magazine + active reload), 'pellets' (spread shot), 'beam' (heat + ramp).
  ember_rifle: {
    slot: 'weapon', name: 'Ember Rifle', archetype: 'rifle', element: 'ember', implemented: true, unlock: 'default',
    stats: { damage: 10, attackSpeed: 1.0, critChance: 0.06, poiseDamage: 0.6, range: 22 }, tags: ['ember', 'ranged', 'gun', 'mag'],
    flavor: 'A long capacitor barrel that fires slivers of molten slag. Load it hot.',
  },
  scatter_cannon: {
    slot: 'weapon', name: 'Scatter Cannon', archetype: 'scatter', element: 'physical', implemented: true, unlock: 'scatter_cannon',
    stats: { damage: 7, attackSpeed: 1.0, critChance: 0.03, poiseDamage: 1.3, range: 8 }, tags: ['heavy', 'ranged', 'gun', 'mag', 'pellets'],
    flavor: 'Six shells, each a fistful of reactor shrapnel. Conversations end quickly.',
  },
  void_lance: {
    slot: 'weapon', name: 'Void Lance', archetype: 'lance', element: 'void', implemented: true, unlock: 'void_lance',
    stats: { damage: 4, attackSpeed: 1.0, critChance: 0.04, poiseDamage: 0.5, range: 9 }, tags: ['void', 'ranged', 'gun', 'beam'],
    flavor: 'A beam that grows hungrier the longer it touches something. Mind the heat.',
  },
  // ---- sidearms ----
  arc_pistol: {
    slot: 'sidearm', name: 'Arc Pistol', archetype: 'pistol', element: 'arc', implemented: true, unlock: 'default',
    stats: { damage: 6, attackSpeed: 1.0, critChance: 0.04, poiseDamage: 0.3, range: 14 }, tags: ['arc', 'ranged'],
    flavor: 'A capacitor with a grip. Hums when it is hungry.',
  },
  // ---- armor ----
  warden_coat: { slot: 'armor', name: 'Warden Coat', element: 'physical', implemented: true, unlock: 'default', stats: { maxHp: 20, armor: 4 }, tags: [] },
  ashplate_harness: { slot: 'armor', name: 'Ashplate Harness', element: 'physical', implemented: true, unlock: 'default', stats: { maxHp: 34, armor: 8, moveSpeedPct: -3 }, tags: ['heavy'] },
  tidewoven_wrap: { slot: 'armor', name: 'Tidewoven Wrap', element: 'arc', implemented: true, unlock: 'default', stats: { maxHp: 14, armor: 2, moveSpeedPct: 4 }, tags: ['dash'] },
  // ---- relics (slot) ----
  cinder_idol: { slot: 'relic', name: 'Cinder Idol', element: 'ember', implemented: true, unlock: 'default', stats: { emberDamagePct: 8 }, tags: ['ember'] },
  storm_lens: { slot: 'relic', name: 'Storm Lens', element: 'arc', implemented: true, unlock: 'default', stats: { arcDamagePct: 8 }, tags: ['arc'] },
  hollow_eye: { slot: 'relic', name: 'Hollow Eye', element: 'void', implemented: true, unlock: 'default', stats: { voidDamagePct: 8 }, tags: ['void'] },
  warden_sigil: { slot: 'relic', name: 'Warden Sigil', element: 'physical', implemented: true, unlock: 'default', stats: { damagePct: 5 }, tags: [] },
  // ---- charms ----
  ash_knot: { slot: 'charm', name: 'Ash Knot', element: 'physical', implemented: true, unlock: 'default', stats: { critChance: 0.03 }, tags: [] },
  quickstep_band: { slot: 'charm', name: 'Quickstep Band', element: 'physical', implemented: true, unlock: 'default', stats: { moveSpeedPct: 5 }, tags: ['dash'] },
  flask_charm: { slot: 'charm', name: 'Flask Charm', element: 'ember', implemented: true, unlock: 'default', stats: { flaskHealPct: 10 }, tags: ['ember'] },
};

export function getBase(baseId) { return BASE_ITEMS[baseId] || null; }

/** Bases that can currently drop/be sold: implemented and (default or in `unlockedWeapons`). */
export function availableBases({ slot = null, unlocked = null } = {}) {
  const out = [];
  for (const [id, b] of Object.entries(BASE_ITEMS)) {
    if (!b.implemented) continue;
    if (slot && b.slot !== slot) continue;
    if (b.unlock !== 'default' && !(unlocked && unlocked.includes(id))) continue;
    out.push(id);
  }
  return out;
}

/** Intrinsic stats of a base scaled by level & rarity. */
export function scaledBaseStats(baseId, level, rarity) {
  const base = getBase(baseId); if (!base) return {};
  const m = levelScale(level) * (RARITY_INFO[rarity]?.statMult ?? 1);
  const out = {};
  for (const [k, v] of Object.entries(base.stats)) out[k] = SCALING_STATS.has(k) ? Math.round(v * m * 10) / 10 : v;
  return out;
}

/** Construct an item (affixes supplied by caller; loot.js does the rolling). */
export function createItem({ id, baseId, rarity = 'common', level = 1, affixes = [], element = null, name = null }) {
  const base = getBase(baseId);
  if (!base) throw new Error(`unknown baseId ${baseId}`);
  const item = {
    id: id || `it_${baseId}_${level}_${rarity}`,
    baseId, slot: base.slot, rarity, level: Math.max(1, Math.min(MAX_ITEM_LEVEL, level | 0)),
    name: name || base.name, element: element || base.element,
    stats: {}, affixes: affixes.map((a) => ({ ...a })), rerolls: 0, upgrades: 0, power: 0,
  };
  refreshItem(item);
  return item;
}

/** Recompute derived fields (stats, power) after level/rarity change. */
export function refreshItem(item) {
  item.stats = scaledBaseStats(item.baseId, item.level, item.rarity);
  item.power = itemPower(item);
  return item;
}

/** Rough single-number power for sorting / auto-equip / shop prices. */
export function itemPower(item) {
  return Math.round(10 * item.level * (1 + 0.25 * rarityRank(item.rarity)) + 6 * (item.affixes?.length || 0));
}

/** Starter kit for a new profile (deterministic ids). */
export function starterItems() {
  return [
    createItem({ id: 'starter_glaive', baseId: 'ember_glaive', rarity: 'common', level: 1 }),
    createItem({ id: 'starter_pistol', baseId: 'arc_pistol', rarity: 'common', level: 1 }),
    createItem({ id: 'starter_coat', baseId: 'warden_coat', rarity: 'common', level: 1 }),
  ];
}

export const cloneItem = (it) => JSON.parse(JSON.stringify(it));
