// Affix definitions. Two kinds:
//  - kind:'stat'  → adds `value * (scale ?? 1)` to canonical stat key `stat` (see inventory.STAT_KEYS).
//  - kind:'proc'  → a behaviour the combat code implements: { trigger, effect, ...params }. Rolled `value` fills `param`.
// Fields: tiers [[min,max], ...] (tier index grows with item level), slots allowed, weight, tags (build synergies:
// ember/arc/void/heavy/dash/ranged/light), group (no two affixes from the same group on one item),
// exclusive (proc affixes; capped per item by RARITY_INFO.maxProcs), minRarity.
import { rarityRank } from './items.js';

const W = ['weapon'], WS = ['weapon', 'sidearm'], WRC = ['weapon', 'relic', 'charm'];

export const AFFIXES = [
  // ---------------- stat affixes ----------------
  { id: 'dmg_pct', kind: 'stat', name: 'Honed', text: '+{v}% damage', stat: 'damagePct', tiers: [[4, 7], [8, 12], [13, 18]], slots: [...WRC, 'sidearm'], weight: 12, tags: [], group: 'dmg' },
  { id: 'atk_speed', kind: 'stat', name: 'Swift', text: '+{v}% attack speed', stat: 'attackSpeedPct', tiers: [[3, 5], [6, 9], [10, 14]], slots: ['weapon', 'sidearm', 'charm'], weight: 10, tags: ['light'], group: 'atkspd' },
  { id: 'crit_chance', kind: 'stat', name: 'Keen', text: '+{v}% critical chance', stat: 'critChance', scale: 0.01, tiers: [[2, 3], [4, 5], [6, 8]], slots: WRC, weight: 9, tags: [], group: 'critc' },
  { id: 'crit_damage', kind: 'stat', name: 'Cruel', text: '+{v}% critical damage', stat: 'critDamage', scale: 0.01, tiers: [[10, 15], [16, 25], [26, 40]], slots: ['weapon', 'relic', 'sidearm'], weight: 8, tags: [], group: 'critd' },
  { id: 'max_hp', kind: 'stat', name: 'Stout', text: '+{v} max HP', stat: 'maxHp', tiers: [[8, 12], [13, 20], [21, 32]], slots: ['armor', 'charm', 'relic'], weight: 12, tags: [], group: 'hp' },
  { id: 'max_hp_pct', kind: 'stat', name: 'Vital', text: '+{v}% max HP', stat: 'maxHpPct', tiers: [[4, 6], [7, 10], [11, 15]], slots: ['armor'], weight: 7, tags: [], group: 'hppct' },
  { id: 'armor', kind: 'stat', name: 'Plated', text: '+{v} armor', stat: 'armor', tiers: [[2, 4], [5, 8], [9, 14]], slots: ['armor', 'relic'], weight: 9, tags: ['heavy'], group: 'armor' },
  { id: 'move_speed', kind: 'stat', name: 'Fleet', text: '+{v}% move speed', stat: 'moveSpeedPct', tiers: [[3, 4], [5, 7], [8, 10]], slots: ['armor', 'charm'], weight: 8, tags: ['dash'], group: 'move' },
  { id: 'poise_dmg', kind: 'stat', name: 'Staggering', text: '+{v}% poise damage', stat: 'poiseDamagePct', tiers: [[8, 12], [13, 20], [21, 30]], slots: ['weapon', 'relic'], weight: 8, tags: ['heavy'], group: 'poise' },
  { id: 'heavy_charge', kind: 'stat', name: 'Tempered', text: 'Heavy charge speed +{v}%', stat: 'heavyChargeSpeedPct', tiers: [[10, 15], [16, 24], [25, 35]], slots: ['weapon', 'charm'], weight: 7, tags: ['heavy'], group: 'heavyc' },
  { id: 'ember_dmg', kind: 'stat', name: 'Smoldering', text: '+{v}% Ember damage', stat: 'emberDamagePct', tiers: [[6, 9], [10, 14], [15, 22]], slots: [...WRC, 'sidearm'], weight: 8, tags: ['ember'], group: 'elem_ember' },
  { id: 'arc_dmg', kind: 'stat', name: 'Charged', text: '+{v}% Arc damage', stat: 'arcDamagePct', tiers: [[6, 9], [10, 14], [15, 22]], slots: [...WRC, 'sidearm'], weight: 8, tags: ['arc'], group: 'elem_arc' },
  { id: 'void_dmg', kind: 'stat', name: 'Hollow', text: '+{v}% Void damage', stat: 'voidDamagePct', tiers: [[6, 9], [10, 14], [15, 22]], slots: [...WRC, 'sidearm'], weight: 8, tags: ['void'], group: 'elem_void' },
  { id: 'vs_burn', kind: 'stat', name: 'Pyre-hunting', text: '+{v}% damage vs Burning', stat: 'vsBurnPct', tiers: [[8, 12], [13, 19], [20, 28]], slots: WRC, weight: 6, tags: ['ember'], group: 'vs_burn' },
  { id: 'vs_shock', kind: 'stat', name: 'Grounding', text: '+{v}% damage vs Shocked', stat: 'vsShockPct', tiers: [[8, 12], [13, 19], [20, 28]], slots: [...WRC, 'sidearm'], weight: 6, tags: ['arc'], group: 'vs_shock' },
  { id: 'vs_corrode', kind: 'stat', name: 'Scouring', text: '+{v}% damage vs Corroded', stat: 'vsCorrodePct', tiers: [[8, 12], [13, 19], [20, 28]], slots: [...WRC, 'sidearm'], weight: 6, tags: ['void'], group: 'vs_corrode' },
  { id: 'ranged_dmg', kind: 'stat', name: 'Marksman', text: '+{v}% sidearm damage', stat: 'rangedDamagePct', tiers: [[8, 12], [13, 20], [21, 30]], slots: ['sidearm', 'relic', 'charm'], weight: 7, tags: ['ranged'], group: 'ranged' },
  { id: 'status_duration', kind: 'stat', name: 'Lingering', text: '+{v}% status duration', stat: 'statusDurationPct', tiers: [[10, 15], [16, 25], [26, 40]], slots: ['weapon', 'relic'], weight: 5, tags: ['ember', 'arc', 'void'], group: 'statdur' },
  { id: 'life_on_kill', kind: 'stat', name: 'Leeching', text: 'Heal {v} HP on kill', stat: 'lifeOnKill', tiers: [[1, 2], [3, 4], [5, 7]], slots: ['weapon', 'charm'], weight: 6, tags: [], group: 'lok' },
  { id: 'scrip_find', kind: 'stat', name: 'Scavenger\'s', text: '+{v}% Scrip found', stat: 'scripFindPct', tiers: [[8, 12], [13, 20], [21, 30]], slots: ['charm', 'relic'], weight: 5, tags: [], group: 'scrip' },
  { id: 'luck', kind: 'stat', name: 'Fortunate', text: '+{v} Luck', stat: 'luck', tiers: [[3, 5], [6, 9], [10, 15]], slots: ['charm', 'relic'], weight: 5, tags: [], group: 'luck' },
  { id: 'dash_charge', kind: 'stat', name: 'Phasing', text: '+{v} dash charge', stat: 'dashCharges', tiers: [[1, 1]], slots: ['armor', 'charm'], weight: 2, tags: ['dash'], group: 'dashc', minRarity: 'mythic' },
  { id: 'flask_charge', kind: 'stat', name: 'Brimming', text: '+{v} Ember flask charge', stat: 'flaskCharges', tiers: [[1, 1]], slots: ['armor', 'charm'], weight: 3, tags: ['ember'], group: 'flaskc', minRarity: 'rare' },

  // ---------------- proc affixes (change play) ----------------
  { id: 'combo_ignite', kind: 'proc', exclusive: true, name: 'Kindling', text: 'Light combo finisher ignites: applies {v} Burn', param: 'stacks', tiers: [[1, 1], [2, 2], [3, 3]], slots: W, weight: 6, tags: ['ember', 'light'], group: 'finisher', minRarity: 'refined',
    proc: { trigger: 'light_finisher', effect: 'apply_status', status: 'burn' } },
  { id: 'dash_mine', kind: 'proc', exclusive: true, name: 'Sparkstep', text: 'Dash leaves an Arc mine (dealing {v} Arc damage, Shocks)', param: 'damage', tiers: [[12, 18], [19, 28], [29, 40]], slots: ['armor', 'charm'], weight: 5, tags: ['arc', 'dash'], group: 'dash_proc', minRarity: 'refined',
    proc: { trigger: 'dash', effect: 'spawn_mine', element: 'arc', status: 'shock', radius: 2.2, armTime: 0.4, lifetime: 6, cooldown: 1.0 } },
  { id: 'burn_spread', kind: 'proc', exclusive: true, name: 'Wildfire', text: 'Kills on Burning enemies spread Burn to {v} nearby foes', param: 'targets', tiers: [[1, 2], [2, 3], [3, 4]], slots: ['weapon', 'relic'], weight: 5, tags: ['ember'], group: 'kill_proc', minRarity: 'refined',
    proc: { trigger: 'kill', condition: 'target_burning', effect: 'spread_status', status: 'burn', radius: 4.5 } },
  { id: 'shock_chain', kind: 'proc', exclusive: true, name: 'Forking', text: 'Shock chains to +{v} additional target', param: 'extraTargets', tiers: [[1, 1], [1, 2], [2, 2]], slots: ['weapon', 'sidearm', 'relic'], weight: 5, tags: ['arc'], group: 'shock_proc', minRarity: 'refined',
    proc: { trigger: 'status_apply', condition: 'status_shock', effect: 'chain_extra', status: 'shock', radius: 5 } },
  { id: 'flask_haste', kind: 'proc', exclusive: true, name: 'Quickening', text: 'Ember flask also grants {v}% attack speed for 3 s', param: 'attackSpeedPct', tiers: [[15, 20], [21, 25], [26, 35]], slots: ['charm', 'armor'], weight: 5, tags: ['ember'], group: 'flask_proc', minRarity: 'refined',
    proc: { trigger: 'flask', effect: 'buff', duration: 3 } },
  { id: 'heavy_quake', kind: 'proc', exclusive: true, name: 'Riftborn', text: 'Fully charged Heavy releases a Void shockwave ({v} damage) that Corrodes', param: 'damage', tiers: [[15, 22], [23, 34], [35, 50]], slots: W, weight: 4, tags: ['heavy', 'void'], group: 'heavy_proc', minRarity: 'rare',
    proc: { trigger: 'heavy_release_full', effect: 'shockwave', element: 'void', status: 'corrode', radius: 3.5 } },
  { id: 'heavy_corrode', kind: 'proc', exclusive: true, name: 'Etching', text: 'Heavy attacks apply {v} Corrode', param: 'stacks', tiers: [[1, 1], [2, 2], [3, 3]], slots: W, weight: 5, tags: ['heavy', 'void'], group: 'heavy_proc', minRarity: 'refined',
    proc: { trigger: 'heavy_hit', effect: 'apply_status', status: 'corrode' } },
  { id: 'crit_shock', kind: 'proc', exclusive: true, name: 'Voltaic', text: 'Critical hits have {v}% chance to Shock', param: 'chancePct', tiers: [[25, 35], [36, 50], [51, 70]], slots: WS, weight: 5, tags: ['arc'], group: 'crit_proc', minRarity: 'refined',
    proc: { trigger: 'crit', effect: 'apply_status', status: 'shock', stacks: 1 } },
  { id: 'corrode_refund', kind: 'proc', exclusive: true, name: 'Siphoning', text: 'Sidearm hits on Corroded foes have {v}% chance to refund a dash charge', param: 'chancePct', tiers: [[8, 12], [13, 18], [19, 25]], slots: ['sidearm'], weight: 4, tags: ['void', 'ranged', 'dash'], group: 'ranged_proc', minRarity: 'rare',
    proc: { trigger: 'ranged_hit', condition: 'target_corroded', effect: 'refund_dash', cooldown: 1.5 } },
  { id: 'perfect_dodge', kind: 'proc', exclusive: true, name: 'Ghosting', text: 'Dodging through an attack empowers your next hit (+{v}% damage)', param: 'damagePct', tiers: [[30, 45], [46, 65], [66, 90]], slots: ['armor', 'charm'], weight: 4, tags: ['dash'], group: 'dash_proc', minRarity: 'rare',
    proc: { trigger: 'perfect_dash', effect: 'empower_next', duration: 2.5 } },
  { id: 'kill_ward', kind: 'proc', exclusive: true, name: 'Hearthbound', text: 'Kills grant a {v} HP Ember ward (once per 2 s)', param: 'shield', tiers: [[4, 6], [7, 10], [11, 16]], slots: ['relic', 'armor'], weight: 4, tags: ['ember'], group: 'kill_proc', minRarity: 'refined',
    proc: { trigger: 'kill', effect: 'shield', duration: 5, cooldown: 2 } },
  { id: 'ranged_burn', kind: 'proc', exclusive: true, name: 'Tracer', text: 'Every 4th sidearm shot ignites ({v} Burn)', param: 'stacks', tiers: [[1, 1], [2, 2], [3, 3]], slots: ['sidearm'], weight: 5, tags: ['ember', 'ranged'], group: 'ranged_proc', minRarity: 'refined',
    proc: { trigger: 'ranged_shot', every: 4, effect: 'apply_status', status: 'burn' } },
  // Relic-rarity signature
  { id: 'covenant_brand', kind: 'proc', exclusive: true, signature: true, name: 'Covenant-Branded', text: 'Statuses you apply gain +{v} stack', param: 'stacks', tiers: [[1, 1]], slots: ['weapon', 'sidearm', 'relic'], weight: 3, tags: ['ember', 'arc', 'void'], group: 'signature', minRarity: 'relic',
    proc: { trigger: 'status_apply', effect: 'extra_stacks' } },
  { id: 'ember_heart', kind: 'proc', exclusive: true, signature: true, name: 'Heartfire', text: 'Below 35% HP, gain {v}% damage and attacks Burn', param: 'damagePct', tiers: [[20, 30]], slots: ['armor', 'relic', 'charm'], weight: 3, tags: ['ember'], group: 'signature', minRarity: 'relic',
    proc: { trigger: 'low_hp', threshold: 0.35, effect: 'buff', status: 'burn' } },
];

export const AFFIX_BY_ID = Object.fromEntries(AFFIXES.map((a) => [a.id, a]));
export const getAffix = (id) => AFFIX_BY_ID[id] || null;

/** Affix defs allowed on an item of this slot/rarity. */
export function eligibleAffixes(slot, rarity) {
  const rr = rarityRank(rarity);
  return AFFIXES.filter((a) => a.slots.includes(slot) && rr >= rarityRank(a.minRarity || 'common'));
}

/** Highest tier available at a level (+1 for mythic/relic), capped by table length. */
export function maxTierFor(def, level, rarity) {
  const t = Math.floor((Math.max(1, level) - 1) / 8) + (rarityRank(rarity) >= 3 ? 1 : 0);
  return Math.min(def.tiers.length - 1, t);
}

/** Roll one affix instance {id, tier, value}. Tier is skewed toward the max allowed tier. */
export function rollAffix(rng, def, level, rarity) {
  const maxT = maxTierFor(def, level, rarity);
  const choices = []; for (let t = 0; t <= maxT; t++) choices.push({ t, weight: t + 1 });
  const tier = rng.weighted(choices).t;
  const [lo, hi] = def.tiers[tier];
  return { id: def.id, tier, value: rng.int(lo, hi) };
}

/**
 * Pick `count` affixes for an item obeying: slot, minRarity, unique group, proc cap (maxProcs), and
 * relic rarity must carry a signature proc. Returns array of {id, tier, value}.
 */
export function rollAffixSet(rng, { slot, rarity, level, count, maxProcs, existing = [], exclude = [] }) {
  const out = existing.map((a) => ({ ...a }));
  const usedGroups = new Set(out.map((a) => getAffix(a.id)?.group));
  let procs = out.filter((a) => getAffix(a.id)?.exclusive).length;
  const pool = eligibleAffixes(slot, rarity);
  const canTake = (d) => !exclude.includes(d.id) && !usedGroups.has(d.group) && (!d.exclusive || procs < maxProcs);
  const take = (d) => { out.push(rollAffix(rng, d, level, rarity)); usedGroups.add(d.group); if (d.exclusive) procs++; };
  if (rarity === 'relic' && !out.some((a) => getAffix(a.id)?.signature)) {
    const sig = pool.filter((d) => d.signature && canTake(d));
    if (sig.length) take(rng.weighted(sig));
  }
  while (out.length < count) {
    const cands = pool.filter(canTake);
    if (!cands.length) break;
    take(rng.weighted(cands));
  }
  return out;
}

/** Human readable line for an affix instance. */
export function formatAffix(a) {
  const def = getAffix(a.id); if (!def) return `Unknown affix (${a.id})`;
  return def.text.replace('{v}', String(a.value));
}

/** Validate an affix instance against its def (used by save repair). */
export function isValidAffix(a, slot) {
  const def = a && getAffix(a.id);
  if (!def || !def.slots.includes(slot)) return false;
  const t = def.tiers[a.tier]; if (!t) return false;
  return Number.isFinite(a.value) && a.value >= t[0] && a.value <= t[1];
}
