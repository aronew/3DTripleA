// Hunter XP/levels, Forge (level up / re-roll affix / upgrade rarity), hub rekindling, run boons, weapon unlock tree.
import { RARITIES, RARITY_INFO, rarityRank, refreshItem, MAX_ITEM_LEVEL, getBase } from './items.js';
import { rollAffixSet, getAffix } from './affixes.js';

// ---------------------------------------------------------------- wallet helpers
// wallet = { scrip, shards, ash, alloy, prism, emberCore }
export function canAfford(wallet, cost) { return Object.entries(cost || {}).every(([k, v]) => (wallet[k] || 0) >= v); }
export function pay(wallet, cost) {
  if (!canAfford(wallet, cost)) return false;
  for (const [k, v] of Object.entries(cost)) wallet[k] = (wallet[k] || 0) - v;
  return true;
}

// ---------------------------------------------------------------- hunter level
export const MAX_HUNTER_LEVEL = 40;
/** XP needed to go from `level` to `level+1`. */
export const xpToNext = (level) => Math.round(60 * Math.pow(level, 1.5) + 40);
/** Total XP needed to reach `level` from level 1. */
export function totalXpForLevel(level) { let t = 0; for (let l = 1; l < level; l++) t += xpToNext(l); return t; }
export function levelFromXp(xp) {
  let lvl = 1; let rem = Math.max(0, xp | 0);
  while (lvl < MAX_HUNTER_LEVEL && rem >= xpToNext(lvl)) { rem -= xpToNext(lvl); lvl++; }
  return { level: lvl, into: rem, next: lvl >= MAX_HUNTER_LEVEL ? 0 : xpToNext(lvl) };
}
/** Stat source granted by hunter level (feeds computePlayerStats boons list). */
export const hunterLevelBonus = (level) => ({ id: 'hunter_level', stats: { maxHp: 3 * (level - 1), damagePct: 1 * (level - 1) }, procs: [] });

// ---------------------------------------------------------------- Forge
export const RARITY_COST_MULT = { common: 1, refined: 1.25, rare: 1.6, mythic: 2.1, relic: 2.8 };

/** Cost to raise item level L → L+1 (null at cap). */
export function levelUpCost(item) {
  const L = item.level; if (L >= MAX_ITEM_LEVEL) return null;
  const rm = RARITY_COST_MULT[item.rarity] || 1;
  const c = { scrip: Math.round(25 * Math.pow(1.18, L - 1) * rm), ash: Math.ceil(8 * Math.pow(1.12, L - 1) * rm) };
  if (L >= 10) c.alloy = Math.ceil((L - 9) * rm);
  if (L >= 20) c.prism = Math.ceil((L - 19) * 0.5 * rm);
  return c;
}
export function rerollCost(item) {
  const rm = RARITY_COST_MULT[item.rarity] || 1; const n = item.rerolls || 0;
  return { scrip: Math.round(40 * (1 + 0.5 * n) * rm), alloy: 1 + n };
}
/** Rarity upgrade common→refined→rare→mythic. Relic rarity is drop-only. */
export function rarityUpgradeCost(item) {
  const r = rarityRank(item.rarity); if (r >= 3) return null;
  return [{ shards: 15, ash: 10 }, { shards: 40, alloy: 6 }, { shards: 90, alloy: 12, prism: 4 }][r];
}

export function forgeLevelUp(item, wallet) {
  const cost = levelUpCost(item); if (!cost) return { ok: false, reason: 'max_level' };
  if (!pay(wallet, cost)) return { ok: false, reason: 'cost', cost };
  item.level += 1; item.upgrades = (item.upgrades || 0) + 1; refreshItem(item);
  return { ok: true, cost };
}

export function forgeReroll(item, index, wallet, rng) {
  const old = item.affixes[index]; if (!old) return { ok: false, reason: 'no_affix' };
  const cost = rerollCost(item);
  if (!canAfford(wallet, cost)) return { ok: false, reason: 'cost', cost };
  const rest = item.affixes.filter((_, i) => i !== index);
  const info = RARITY_INFO[item.rarity];
  const opts = { slot: item.slot, baseId: item.baseId, rarity: item.rarity, level: item.level, count: item.affixes.length, maxProcs: info.maxProcs, existing: rest };
  let next = rollAffixSet(rng, { ...opts, exclude: [old.id] });
  if (next.length < item.affixes.length) next = rollAffixSet(rng, opts);
  const added = next[rest.length];
  if (!added) return { ok: false, reason: 'no_candidates' };
  pay(wallet, cost);
  item.affixes[index] = added; item.rerolls = (item.rerolls || 0) + 1; refreshItem(item);
  return { ok: true, cost, old, added };
}

export function forgeUpgradeRarity(item, wallet, rng) {
  const cost = rarityUpgradeCost(item); if (!cost) return { ok: false, reason: 'max_rarity' };
  if (!pay(wallet, cost)) return { ok: false, reason: 'cost', cost };
  item.rarity = RARITIES[rarityRank(item.rarity) + 1];
  const info = RARITY_INFO[item.rarity];
  item.affixes = rollAffixSet(rng, { slot: item.slot, baseId: item.baseId, rarity: item.rarity, level: item.level, count: info.affixes, maxProcs: info.maxProcs, existing: item.affixes });
  refreshItem(item);
  return { ok: true, cost, rarity: item.rarity };
}

// ---------------------------------------------------------------- hub: The Last Ember rekindling
// requires: { runs, bossDefeated:'kharon'|'ilyth'|'varn', quest }  perks: aggregated by hubPerks()
export const HUB_STAGES = [
  { stage: 0, name: 'Cold Hull', cost: {}, requires: {}, stations: ['astrolabe', 'quartermaster', 'reliquary'], npcs: ['mox'], perks: { reliquaryKeep: 1 },
    text: 'Emergency lights. Frost on the bulkheads. Mox is trading out of a cargo crate.' },
  { stage: 1, name: 'First Spark', cost: { shards: 25 }, requires: { runs: 1 }, stations: ['forge'], npcs: ['ysolde'], perks: {},
    text: 'The forge coughs awake. Ysolde stops pretending she was asleep.' },
  { stage: 2, name: 'Warm Corridors', cost: { shards: 60 }, requires: { runs: 3 }, stations: ['archive'], npcs: ['pell'], perks: { shopSlots: 1 },
    text: 'Heat reaches the archive deck. Pell emerges, blinking, holding a lamp and a grudge.' },
  { stage: 3, name: 'Reliquary Choir', cost: { shards: 120 }, requires: { bossDefeated: 'kharon' }, stations: ['shrine_workshop'], npcs: [], perks: { reliquaryKeep: 2, flaskCharges: 1 },
    text: 'The reliquary hums in three-part harmony. It can now hold two things you cannot bear to lose.' },
  { stage: 4, name: 'Hearthline', cost: { shards: 200 }, requires: { bossDefeated: 'ilyth' }, stations: ['observatory'], npcs: [], perks: { startingBoon: true, shopSlots: 2 },
    text: 'Warm light runs the length of the spine. The station sounds like it is breathing.' },
  { stage: 5, name: 'Heart Rekindled', cost: { shards: 350 }, requires: { bossDefeated: 'varn' }, stations: ['heart'], npcs: [], perks: { shardGainPct: 10 },
    text: 'The Last Ember burns. For the first time in an age, someone else might see it.' },
];
export const MAX_HUB_STAGE = HUB_STAGES.length - 1;

function meetsRequires(profile, req = {}) {
  if (req.runs && (profile.stats?.runs || 0) < req.runs) return { ok: false, reason: `Complete ${req.runs} expedition(s)` };
  if (req.bossDefeated && !(profile.stats?.bossKills?.[req.bossDefeated] > 0)) return { ok: false, reason: `Defeat the guardian of ${req.bossDefeated}` };
  if (req.quest && !(profile.quests?.completed || []).includes(req.quest)) return { ok: false, reason: `Complete quest ${req.quest}` };
  if (req.hubStage != null && (profile.hub?.stage || 0) < req.hubStage) return { ok: false, reason: `Rekindle the station to stage ${req.hubStage}` };
  return { ok: true };
}
export function canRekindle(profile) {
  const next = HUB_STAGES[(profile.hub?.stage || 0) + 1];
  if (!next) return { ok: false, reason: 'max' };
  const r = meetsRequires(profile, next.requires); if (!r.ok) return { ...r, next };
  if (!canAfford(profile.wallet, next.cost)) return { ok: false, reason: 'cost', cost: next.cost, next };
  return { ok: true, next, cost: next.cost };
}
export function rekindle(profile) {
  const c = canRekindle(profile); if (!c.ok) return c;
  pay(profile.wallet, c.cost); profile.hub.stage = c.next.stage;
  return { ok: true, stage: c.next };
}
/** Aggregate perks + unlocked stations/npcs for a hub stage. */
export function hubPerks(stage) {
  const out = { reliquaryKeep: 1, shopSlots: 0, flaskCharges: 0, startingBoon: false, shardGainPct: 0, stations: [], npcs: [] };
  for (const s of HUB_STAGES) {
    if (s.stage > stage) break;
    for (const [k, v] of Object.entries(s.perks)) out[k] = typeof v === 'boolean' ? v : k === 'reliquaryKeep' ? v : (out[k] || 0) + v;
    out.stations.push(...s.stations); out.npcs.push(...s.npcs);
  }
  return out;
}

// ---------------------------------------------------------------- weapon unlock tree
export const WEAPON_UNLOCKS = {
  ember_glaive: { cost: {}, requires: {}, default: true },
  arc_pistol: { cost: {}, requires: {}, default: true },
  ember_rifle: { cost: {}, requires: {}, default: true },
  scatter_cannon: { cost: { shards: 45 }, requires: { hubStage: 1 } },
  riftbreaker_hammer: { cost: { shards: 60 }, requires: { hubStage: 1 } },
  void_lance: { cost: { shards: 90 }, requires: { hubStage: 2 } },
  tide_chakram: { cost: { shards: 120 }, requires: { bossDefeated: 'kharon' } },
  void_scythe: { cost: { shards: 150 }, requires: { bossDefeated: 'ilyth' } },
};
export function canUnlockWeapon(profile, id) {
  const u = WEAPON_UNLOCKS[id]; if (!u) return { ok: false, reason: 'unknown' };
  if (u.default || profile.unlocks.weapons.includes(id)) return { ok: false, reason: 'owned' };
  if (!getBase(id)?.implemented) return { ok: false, reason: 'coming_soon' };
  const r = meetsRequires(profile, u.requires); if (!r.ok) return r;
  if (!canAfford(profile.wallet, u.cost)) return { ok: false, reason: 'cost', cost: u.cost };
  return { ok: true, cost: u.cost };
}
export function unlockWeapon(profile, id) {
  const c = canUnlockWeapon(profile, id); if (!c.ok) return c;
  pay(profile.wallet, c.cost); profile.unlocks.weapons.push(id);
  return { ok: true };
}

// ---------------------------------------------------------------- boons (run-only)
// Each boon has 3 levels (`values`). Duo boons need ≥1 boon from each of two covenants.
export const COVENANTS = {
  ember: { name: 'Ember Covenant', patron: 'the Kiln-Mother', color: '#ff8a3c' },
  arc: { name: 'Arc Covenant', patron: 'the Stormwright', color: '#5ad8ff' },
  void: { name: 'Void Covenant', patron: 'the Quiet Between', color: '#a46bff' },
  warden: { name: 'Warden\'s Oath', patron: 'the Last Ember', color: '#e8d9b0' },
};
export const BOONS = [
  // Ember
  { id: 'kindled_edge', covenant: 'ember', name: 'Kindled Edge', text: 'Light attacks apply {v} Burn', values: [1, 1, 2], kind: 'proc', param: 'stacks', proc: { trigger: 'light_hit', effect: 'apply_status', status: 'burn' }, tags: ['ember', 'light'] },
  { id: 'pyre_heart', covenant: 'ember', name: 'Pyre Heart', text: '+{v}% Ember damage', values: [15, 25, 35], kind: 'stat', stat: 'emberDamagePct', tags: ['ember'] },
  { id: 'ash_step', covenant: 'ember', name: 'Ash Step', text: 'Dash leaves a burning trail ({v} Burn/s)', values: [1, 2, 3], kind: 'proc', param: 'stacks', proc: { trigger: 'dash', effect: 'trail', status: 'burn', duration: 2 }, tags: ['ember', 'dash'] },
  { id: 'cinder_bloom', covenant: 'ember', name: 'Cinder Bloom', text: 'Burning enemies explode on death for {v} Ember damage', values: [20, 32, 45], kind: 'proc', param: 'damage', proc: { trigger: 'kill', condition: 'target_burning', effect: 'explode', element: 'ember', radius: 3 }, tags: ['ember'] },
  // Arc
  { id: 'static_lash', covenant: 'arc', name: 'Static Lash', text: 'Heavy attacks Shock ({v} stacks)', values: [1, 2, 3], kind: 'proc', param: 'stacks', proc: { trigger: 'heavy_hit', effect: 'apply_status', status: 'shock' }, tags: ['arc', 'heavy'] },
  { id: 'conductor', covenant: 'arc', name: 'Conductor', text: 'Shock chains to +{v} additional target', values: [1, 2, 3], kind: 'proc', param: 'extraTargets', proc: { trigger: 'status_apply', condition: 'status_shock', effect: 'chain_extra', radius: 5 }, tags: ['arc'] },
  { id: 'overcharge', covenant: 'arc', name: 'Overcharge', text: '+{v}% damage vs Shocked', values: [20, 30, 40], kind: 'stat', stat: 'vsShockPct', tags: ['arc'] },
  { id: 'thunder_step', covenant: 'arc', name: 'Thunder Step', text: 'Dash ends in an Arc nova ({v} damage)', values: [15, 24, 34], kind: 'proc', param: 'damage', proc: { trigger: 'dash_end', effect: 'nova', element: 'arc', radius: 2.5, status: 'shock' }, tags: ['arc', 'dash'] },
  // Void
  { id: 'hollow_touch', covenant: 'void', name: 'Hollow Touch', text: 'Sidearm shots apply {v} Corrode', values: [1, 2, 2], kind: 'proc', param: 'stacks', proc: { trigger: 'ranged_hit', effect: 'apply_status', status: 'corrode' }, tags: ['void', 'ranged'] },
  { id: 'entropy', covenant: 'void', name: 'Entropy', text: '+{v}% damage vs Corroded', values: [20, 30, 40], kind: 'stat', stat: 'vsCorrodePct', tags: ['void'] },
  { id: 'event_horizon', covenant: 'void', name: 'Event Horizon', text: 'Charged Heavy pulls enemies in ({v} m)', values: [3, 4, 5], kind: 'proc', param: 'radius', proc: { trigger: 'heavy_release_full', effect: 'pull', status: 'corrode' }, tags: ['void', 'heavy'] },
  { id: 'null_veil', covenant: 'void', name: 'Null Veil', text: 'After dashing, take {v}% less damage for 1 s', values: [20, 30, 40], kind: 'proc', param: 'reductionPct', proc: { trigger: 'dash', effect: 'ward', duration: 1 }, tags: ['void', 'dash'] },
  // Warden (neutral)
  { id: 'second_wind', covenant: 'warden', name: 'Second Wind', text: '+{v} dash charge', values: [1, 1, 1], maxLevel: 1, kind: 'stat', stat: 'dashCharges', tags: ['dash'] },
  { id: 'deep_flask', covenant: 'warden', name: 'Deep Flask', text: '+{v} Ember flask charge', values: [1, 1, 2], kind: 'stat', stat: 'flaskCharges', tags: [] },
  { id: 'hunters_poise', covenant: 'warden', name: 'Hunter\'s Poise', text: '+{v}% poise damage', values: [20, 35, 50], kind: 'stat', stat: 'poiseDamagePct', tags: ['heavy'] },
  // Duo boons
  { id: 'plasma_storm', covenant: 'duo', duo: ['ember', 'arc'], name: 'Plasma Storm', text: 'Shock chains spread Burn; +{v}% damage vs Burning & Shocked', values: [15, 25, 35], kind: 'proc', param: 'damagePct', proc: { trigger: 'status_apply', condition: 'status_shock', effect: 'spread_status', status: 'burn' }, tags: ['ember', 'arc'] },
  { id: 'black_flame', covenant: 'duo', duo: ['ember', 'void'], name: 'Black Flame', text: 'Burn ticks have {v}% chance to apply Corrode', values: [20, 30, 45], kind: 'proc', param: 'chancePct', proc: { trigger: 'burn_tick', effect: 'apply_status', status: 'corrode', stacks: 1 }, tags: ['ember', 'void'] },
  { id: 'singularity_coil', covenant: 'duo', duo: ['arc', 'void'], name: 'Singularity Coil', text: 'Shocking a Corroded enemy implodes it for {v} Void damage', values: [30, 45, 60], kind: 'proc', param: 'damage', proc: { trigger: 'status_apply', condition: 'status_shock_on_corroded', effect: 'implode', element: 'void', radius: 2 }, tags: ['arc', 'void'] },
];
export const BOON_BY_ID = Object.fromEntries(BOONS.map((b) => [b.id, b]));
const maxLevelOf = (b) => b.maxLevel || b.values.length;

/** Resolve a boon instance {id, level} into a stat source for computePlayerStats. */
export function resolveBoon(inst) {
  const b = inst && BOON_BY_ID[inst.id]; if (!b) return null;
  const lvl = Math.max(1, Math.min(maxLevelOf(b), inst.level || 1));
  const v = b.values[lvl - 1];
  if (b.kind === 'stat') return { id: b.id, stats: { [b.stat]: v }, procs: [], tags: b.tags };
  return { id: b.id, stats: {}, procs: [{ id: `boon_${b.id}`, ...b.proc, param: b.param, [b.param]: v, tags: b.tags, text: boonText(b, lvl), source: 'boon' }], tags: b.tags };
}
export const boonText = (b, level) => b.text.replace('{v}', String(b.values[Math.max(0, Math.min(b.values.length, level) - 1)]));

function covenantsOwned(owned) { const s = new Set(); for (const o of owned) { const b = BOON_BY_ID[o.id]; if (b && b.covenant !== 'duo') s.add(b.covenant); } return s; }

/**
 * Offer `count` distinct choices at a shrine. covenant: 'ember'|'arc'|'void'|null (mixed). Owned non-maxed boons appear
 * as upgrades; eligible duo boons are strongly weighted. → [{id, level, upgrade, name, covenant, text}]
 */
export function offerBoons(rng, { owned = [], covenant = null, count = 3 } = {}) {
  const have = covenantsOwned(owned);
  const lvlOf = (id) => owned.find((o) => o.id === id)?.level || 0;
  const pool = [];
  for (const b of BOONS) {
    const lvl = lvlOf(b.id); if (lvl >= maxLevelOf(b)) continue;
    if (b.duo) { if (b.duo.every((c) => have.has(c)) && (!covenant || b.duo.includes(covenant))) pool.push({ b, weight: 6 }); continue; }
    if (covenant && b.covenant !== covenant && b.covenant !== 'warden') continue;
    pool.push({ b, weight: (b.covenant === 'warden' ? 1.5 : 4) + (lvl ? 2 : 0) });
  }
  const out = [];
  while (out.length < count && pool.length) {
    const pick = rng.weighted(pool); pool.splice(pool.indexOf(pick), 1);
    const lvl = lvlOf(pick.b.id) + 1;
    out.push({ id: pick.b.id, level: lvl, upgrade: lvl > 1, name: pick.b.name, covenant: pick.b.covenant, text: boonText(pick.b, lvl) });
  }
  return out;
}
/** Apply a chosen boon to the owned list (adds or levels up). Returns new list. */
export function chooseBoon(owned, id) {
  const b = BOON_BY_ID[id]; if (!b) return owned;
  const cur = owned.find((o) => o.id === id);
  if (cur) return owned.map((o) => (o.id === id ? { ...o, level: Math.min(maxLevelOf(b), o.level + 1) } : o));
  return [...owned, { id, level: 1 }];
}

export { getAffix };
