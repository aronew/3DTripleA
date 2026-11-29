// Quartermaster shop (seeded per visit), prices, sell values, and balance/pacing targets.
import { RNG, hashString } from '../core/rng.js';
import { rollRarity, generateItem, itemLevelFor } from './loot.js';
import { MAX_ITEM_LEVEL } from './items.js';

export const RARITY_PRICE = { common: 35, refined: 80, rare: 180, mythic: 420, relic: 950 };
export const SELL_RATIO = 0.25;

export function priceOf(item) {
  return Math.round((RARITY_PRICE[item.rarity] || 35) * (1 + 0.12 * (item.level - 1)) * (1 + 0.1 * (item.affixes?.length || 0)));
}
export const sellValue = (item) => Math.max(1, Math.floor(priceOf(item) * SELL_RATIO));

export const SHOP_SERVICES = [
  { id: 'ash_bundle', name: 'Crate of Ash', give: { ash: 10 }, cost: { scrip: 30 }, minHubStage: 0 },
  { id: 'alloy_bundle', name: 'Salvaged Alloy', give: { alloy: 3 }, cost: { scrip: 90 }, minHubStage: 1 },
  { id: 'prism_shard', name: 'Cut Prism', give: { prism: 1 }, cost: { scrip: 220 }, minHubStage: 3 },
];
export const BASE_SHOP_SLOTS = 4;

/**
 * Generate the Quartermaster's stock. Deterministic for (profileSeed, visit).
 * opts: { visit, hunterLevel, maxPlanet (1..3 highest unlocked), unlocked (weapon unlock ids), hubStage, extraSlots }
 */
export function generateShop(profileSeed, { visit = 0, hunterLevel = 1, maxPlanet = 1, unlocked = [], hubStage = 0, extraSlots = 0 } = {}) {
  const rng = new RNG(hashString(`${profileSeed}|shop|${visit}`));
  const band = itemLevelFor(maxPlanet, 0);
  const n = BASE_SHOP_SLOTS + extraSlots;
  const items = [];
  for (let i = 0; i < n; i++) {
    const level = Math.max(1, Math.min(MAX_ITEM_LEVEL, Math.max(band, hunterLevel) + rng.int(-1, 1)));
    const rarity = rollRarity(rng, { planet: maxPlanet, depth: 6, minRarity: 'refined' });
    const slot = i === 0 ? rng.pick(['weapon', 'sidearm']) : null; // first slot always a weapon or sidearm
    const item = generateItem(rng, { level, rarity, slot, unlocked });
    items.push({ item, price: priceOf(item), sold: false });
  }
  const services = SHOP_SERVICES.filter((s) => hubStage >= s.minHubStage).map((s) => ({ ...s }));
  return { visit, items, services, line: rng.pick(MOX_GREETINGS) };
}

export const MOX_GREETINGS = [
  'Mox: "Everything here is gently used. Mostly by people who no longer need it."',
  'Mox: "Scrip up front. The station runs on trust, and I ran out of that years ago."',
  'Mox: "Fresh stock! Well. Freshly looted."',
  'Mox: "If it hums, don\'t lick it. That\'s policy."',
];

// ---------------------------------------------------------------- balance / pacing targets (documented in README)
// Numbers are targets used by tests/meta.economy.test.js to sanity check the tables, not hard rules.
export const PACING = {
  run1: { rooms: 12, kills: { fodder: 25, standard: 30, elite: 3 }, chests: 2, expected: { shards: [20, 60], scrip: [180, 400], items: [3, 10], hunterLevel: [2, 4] } },
  firstForgeUpgradeAfterRuns: 1,      // hub stage 1 (25 shards) + level-up cost (25 scrip, 8 ash) affordable after run 1
  riftbreakerUnlockRuns: [2, 4],      // 60 shards
  planet2Unlock: 'defeat The Anvil Sovereign (main quest m2_anvil)',
  planet3Unlock: 'defeat The Choir Leviathan (main quest m4_choir)',
  roomClearShards: 1,                 // +1 Ember Shard per cleared room (×planet shard mult)
};
