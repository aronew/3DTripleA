// Seeded loot generation. All randomness via RNG (src/core/rng.js); same seed + same inputs → same drops.
import { RNG } from '../core/rng.js';
import { RARITIES, RARITY_INFO, rarityRank, availableBases, getBase, createItem, MAX_ITEM_LEVEL } from './items.js';
import { rollAffixSet, getAffix } from './affixes.js';

export const PLANETS = [
  { id: 'kharon', index: 1, name: 'Cinder Vault of Kharon-7', boss: 'anvil_sovereign', bossName: 'The Anvil Sovereign' },
  { id: 'ilyth', index: 2, name: 'Glasswater Necropolis of Ilyth', boss: 'choir_leviathan', bossName: 'The Choir Leviathan' },
  { id: 'varn', index: 3, name: 'Hollow Sun Archive of Varn', boss: 'eclipsed_archivist', bossName: 'The Eclipsed Archivist' },
];
/** Accepts 1|2|3, 'kharon'|'ilyth'|'varn' (also loose matches like 'kharon-7', 'cinder', 'glasswater', 'hollow'). → 1..3 */
export function planetIndex(p) {
  if (typeof p === 'number' && p >= 1 && p <= 3) return p | 0;
  const s = String(p ?? '').toLowerCase();
  if (/^[123]$/.test(s)) return Number(s);
  if (s.includes('ilyth') || s.includes('glass') || s.includes('tide')) return 2;
  if (s.includes('varn') || s.includes('hollow') || s.includes('archive')) return 3;
  return 1;
}
export const planetId = (p) => PLANETS[planetIndex(p) - 1].id;

// ---------------------------------------------------------------- rarity
export const BASE_RARITY_WEIGHTS = { common: 60, refined: 28, rare: 9.5, mythic: 2.2, relic: 0.3 };
export const PITY_SOFT = 10;   // drops without rare+ before rare+ weights start climbing
export const PITY_HARD = 25;   // at this many, next drop is guaranteed rare+

/** Rarity weights for a context. Each rank above common is multiplied by f^rank, f = 1 + .25(planet-1) + .025 depth + .01 luck. */
export function rarityWeights({ planet = 1, depth = 0, luck = 0 } = {}) {
  const f = Math.max(0.5, 1 + 0.25 * (planetIndex(planet) - 1) + 0.025 * Math.max(0, depth) + 0.01 * luck);
  const w = {};
  for (const r of RARITIES) w[r] = BASE_RARITY_WEIGHTS[r] * Math.pow(f, RARITY_INFO[r].rank);
  return w;
}

/**
 * Roll a rarity. `pity` = mutable {sinceRare} (persist in run state) or null to disable bad-luck protection.
 * `minRarity` floors the result (boss/elite drops).
 */
export function rollRarity(rng, { planet = 1, depth = 0, luck = 0, minRarity = 'common', pity = null } = {}) {
  const w = rarityWeights({ planet, depth, luck });
  let floor = rarityRank(minRarity);
  if (pity) {
    const n = pity.sinceRare | 0;
    if (n >= PITY_HARD) floor = Math.max(floor, 2);
    else if (n >= PITY_SOFT) { const boost = 1 + (n - PITY_SOFT + 1) * 0.5; for (const r of ['rare', 'mythic', 'relic']) w[r] *= boost; }
  }
  const items = RARITIES.filter((r) => RARITY_INFO[r].rank >= floor).map((r) => ({ r, weight: w[r] }));
  const r = rng.weighted(items).r;
  if (pity) pity.sinceRare = RARITY_INFO[r].rank >= 2 ? 0 : (pity.sinceRare | 0) + 1;
  return r;
}

/** Item level for a planet/depth: planet 1 → 1..10, planet 2 → 11..20, planet 3 → 21..30. */
export function itemLevelFor(planet = 1, depth = 0) {
  return Math.max(1, Math.min(MAX_ITEM_LEVEL, 1 + (planetIndex(planet) - 1) * 10 + Math.floor(Math.max(0, depth) * 0.6)));
}

export const SLOT_WEIGHTS = { weapon: 22, sidearm: 14, armor: 24, relic: 18, charm: 22 };

/** Generate a full item. opts: {level, rarity, slot?, baseId?, unlocked? (weapon unlock ids), planet?} */
export function generateItem(rng, { level = 1, rarity = 'common', slot = null, baseId = null, unlocked = [] } = {}) {
  if (!baseId) {
    let slots = Object.keys(SLOT_WEIGHTS);
    if (slot) slots = [slot];
    const withBases = slots.filter((s) => availableBases({ slot: s, unlocked }).length);
    const s = rng.weighted(withBases.map((x) => ({ x, weight: SLOT_WEIGHTS[x] }))).x;
    baseId = rng.pick(availableBases({ slot: s, unlocked }));
  }
  const base = getBase(baseId);
  const info = RARITY_INFO[rarity];
  const affixes = rollAffixSet(rng, { slot: base.slot, baseId, rarity, level, count: info.affixes, maxProcs: info.maxProcs });
  let element = base.element;
  // Weapons/sidearms of rare+ may be attuned to another element — a real playstyle change.
  if ((base.slot === 'weapon' || base.slot === 'sidearm') && rarityRank(rarity) >= 2 && rng.chance(0.25)) {
    element = rng.pick(['ember', 'arc', 'void'].filter((e) => e !== base.element));
  }
  const id = `it_${(rng.next() * 2 ** 32 >>> 0).toString(36)}${(rng.next() * 2 ** 20 >>> 0).toString(36)}`;
  const first = affixes.find((a) => getAffix(a.id)?.exclusive) || affixes[0];
  const prefix = first ? getAffix(first.id).name + ' ' : '';
  const suffix = element !== base.element ? ` of ${element[0].toUpperCase() + element.slice(1)}` : '';
  return createItem({ id, baseId, rarity, level, affixes, element, name: `${prefix}${base.name}${suffix}` });
}

// ---------------------------------------------------------------- drop tables
// itemChance: probability of 1 item; items: guaranteed count. scrip/shards: [min,max]; shardChance: chance shards drop.
// materials: rolled salvage-material bundles. minRarity floors item rarity.
export const DROP_TABLES = {
  fodder: { itemChance: 0.04, scrip: [1, 3], shardChance: 0.02, shards: [1, 1], xp: 4 },
  standard: { itemChance: 0.1, scrip: [3, 7], shardChance: 0.06, shards: [1, 2], xp: 10 },
  elite: { itemChance: 0.6, scrip: [10, 20], shardChance: 0.5, shards: [2, 4], xp: 35, minRarity: 'refined', materials: { ash: [2, 5] } },
  miniboss: { items: 1, scrip: [30, 50], shardChance: 1, shards: [5, 8], xp: 120, minRarity: 'rare', materials: { ash: [5, 10], alloy: [1, 3] } },
  boss: { items: 2, scrip: [80, 120], shardChance: 1, shards: [20, 30], xp: 500, minRarity: 'rare', relicBonus: 0.12, materials: { alloy: [4, 8], prism: [1, 3] } },
  chest: { items: 1, scrip: [8, 16], shardChance: 1, shards: [2, 4], xp: 0, minRarity: 'refined', materials: { ash: [3, 6] } },
};
export const SCRIP_PLANET_MULT = [1, 1.5, 2.1];
export const SHARD_PLANET_MULT = [1, 1.35, 1.75];

/** Map an enemy entity to a drop tier (tolerant of whatever fields C provides). */
export function tierForEntity(e) {
  if (!e) return 'standard';
  if (e.kind === 'boss') return 'boss';
  const t = e.tier || e.def?.tier || e.rank;
  if (t && DROP_TABLES[t]) return t;
  if (e.elite || e.def?.elite) return 'elite';
  if (e.swarm || e.def?.swarm || e.def?.role === 'swarm' || (e.maxHp && e.maxHp <= 20)) return 'fodder';
  if (e.def?.weight === 'heavy' && e.def?.cost >= 5) return 'elite'; // e.g. Slag Brute
  return 'standard';
}

/**
 * Roll all drops for one kill/chest. ctx: {tier, planet, depth, luck, scripFindPct, pity, unlocked, shardGainPct}.
 * → { items:[], scrip, shards, xp, materials:{} }
 */
export function rollDrops(rng, { tier = 'standard', planet = 1, depth = 0, luck = 0, scripFindPct = 0, shardGainPct = 0, pity = null, unlocked = [] } = {}) {
  const t = DROP_TABLES[tier] || DROP_TABLES.standard;
  const pi = planetIndex(planet) - 1;
  const out = { items: [], scrip: 0, shards: 0, xp: Math.round(t.xp * (1 + 0.6 * pi)), materials: {} };
  out.scrip = Math.round(rng.int(t.scrip[0], t.scrip[1]) * SCRIP_PLANET_MULT[pi] * (1 + scripFindPct / 100));
  if (rng.chance(t.shardChance)) out.shards = Math.round(rng.int(t.shards[0], t.shards[1]) * SHARD_PLANET_MULT[pi] * (1 + shardGainPct / 100));
  let n = t.items || 0;
  if (!n && rng.chance(t.itemChance * (1 + luck / 100))) n = 1;
  const level = itemLevelFor(planet, depth) + (tier === 'boss' ? 2 : tier === 'miniboss' ? 1 : 0);
  for (let i = 0; i < n; i++) {
    let rarity = rollRarity(rng, { planet, depth, luck, minRarity: t.minRarity || 'common', pity });
    if (t.relicBonus && i === 0 && rarityRank(rarity) < 4 && rng.chance(t.relicBonus)) rarity = 'relic';
    out.items.push(generateItem(rng, { level: Math.min(MAX_ITEM_LEVEL, level), rarity, unlocked }));
  }
  for (const [m, [a, b]] of Object.entries(t.materials || {})) out.materials[m] = rng.int(a, b);
  return out;
}

/** Deterministic RNG for a run event: seed + label (e.g. kill index). */
export const lootRng = (seed, label) => new RNG(seed).fork(String(label));
