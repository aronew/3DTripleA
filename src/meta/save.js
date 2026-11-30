// Versioned save format, migrations, validation/repair, slot manager (localStorage or injected storage),
// and the death/return persistence rules (onRunEnd).
//
// PERSISTS after death: Ember Shards (wallet.shards, credited the moment they're picked up), hunter XP/level,
//   items owned before the run, weapon unlocks/blueprints, planet unlocks, hub stage, quests, codex, lifetime stats,
//   and up to `reliquaryKeep` run-found items chosen at the Reliquary.
// LOST on death: run Scrip, run materials, every other uncommitted run-found item, run boons, pity counter.
// Successful return (extraction/boss): run Scrip and materials are banked into the wallet, all run loot is committed.
import { createItem, getBase, SLOTS, RARITIES, MAX_ITEM_LEVEL, starterItems, refreshItem } from './items.js';
import { getAffix, isValidAffix } from './affixes.js';
import { createInventory, autoEquipEmpty, DEFAULT_CAPACITY, getItem, isEquipped } from './inventory.js';
import { QUEST_BY_ID, createQuestState } from './quests.js';
import { CODEX_BY_ID } from './codex.js';
import { MAX_HUB_STAGE, hubPerks, levelFromXp, BOON_BY_ID } from './progression.js';
import { PLANETS } from './loot.js';

export const SAVE_VERSION = 2;
export const SAVE_PREFIX = 'ashcircuit.save.';
export const SAVE_SLOTS = ['0', '1', '2'];
export const AUTOSAVE_SLOT = 'auto';
export const WALLET_KEYS = ['scrip', 'shards', 'ash', 'alloy', 'prism', 'emberCore'];

export function defaultProfile({ seed = 'warden', now = 0 } = {}) {
  return {
    version: SAVE_VERSION, seed: String(seed), createdAt: now, updatedAt: now,
    hunter: { xp: 0, level: 1 },
    wallet: Object.fromEntries(WALLET_KEYS.map((k) => [k, 0])),
    inventory: createInventory(starterItems(), DEFAULT_CAPACITY),
    unlocks: { weapons: [], planets: ['kharon'], blueprints: [] },
    hub: { stage: 0, shopVisit: 0, forgeOps: 0 },
    quests: createQuestState(),
    stash: { capacity: 30, items: [] }, // hub storage (UI owner H moves items here); always persists
    codex: [],
    stats: { runs: 0, deaths: 0, extractions: 0, kills: 0, bossKills: {}, deepest: {}, statusCounts: {} },
    run: null,
  };
}

export function createRunState({ seed = 'run', planet = 'kharon', now = 0 } = {}) {
  return { seed: String(seed), planet, depth: 0, maxDepth: 0, scrip: 0, shards: 0, xp: 0, boons: [], loot: [], reliquary: [],
    materials: {}, kills: 0, rooms: 0, pity: { sinceRare: 0 }, eventIndex: 0, startedAt: now };
}

// ---------------------------------------------------------------- migrations
// Each entry migrates FROM version n to n+1. Add new ones at the end; never edit old ones.
export const MIGRATIONS = {
  /** v1 (prototype): flat {shards, scrip, xp, items:[{id, base, rarity, level, mods:[{id,value}]}], equipped, unlockedWeapons, hubLevel, questsDone} */
  1: (d) => {
    const p = defaultProfile({ seed: d.seed || 'warden', now: d.savedAt || 0 });
    p.wallet.shards = d.shards; p.wallet.scrip = d.scrip; p.hunter.xp = d.xp;
    const items = (Array.isArray(d.items) ? d.items : []).map((o) => ({
      id: o.id, baseId: o.base, slot: getBase(o.base)?.slot, rarity: o.rarity, level: o.level, element: getBase(o.base)?.element,
      name: getBase(o.base)?.name, stats: {}, rerolls: 0, upgrades: 0,
      affixes: (o.mods || []).map((m) => { const def = getAffix(m.id); const tier = def ? Math.max(0, def.tiers.findIndex(([a, b]) => m.value >= a && m.value <= b)) : 0; return { id: m.id, tier, value: m.value }; }),
    }));
    p.inventory = { capacity: DEFAULT_CAPACITY, items, equipped: { ...Object.fromEntries(SLOTS.map((s) => [s, null])), ...(d.equipped || {}) } };
    p.unlocks.weapons = Array.isArray(d.unlockedWeapons) ? d.unlockedWeapons : [];
    p.hub.stage = d.hubLevel; p.quests.completed = Array.isArray(d.questsDone) ? d.questsDone : [];
    p.version = 2;
    return p; // repairProfile runs afterwards and fixes anything odd
  },
};

export function migrate(data) {
  let d = data; const steps = [];
  while (d.version < SAVE_VERSION) {
    const m = MIGRATIONS[d.version]; if (!m) throw new Error(`no migration from v${d.version}`);
    const from = d.version; d = m(d); if (d.version <= from) d.version = from + 1; steps.push(`v${from}→v${d.version}`);
  }
  return { data: d, steps };
}

// ---------------------------------------------------------------- validation & repair
const num = (v, def = 0, min = -Infinity, max = Infinity) => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Make an item valid or return null if unrecoverable. */
export function repairItem(it, repairs) {
  if (!isObj(it) || typeof it.id !== 'string' || !getBase(it.baseId)) { repairs.push(`dropped invalid item ${it?.id ?? '?'}`); return null; }
  const base = getBase(it.baseId);
  const rarity = RARITIES.includes(it.rarity) ? it.rarity : 'common';
  const level = Math.round(num(it.level, 1, 1, MAX_ITEM_LEVEL));
  const affixes = (Array.isArray(it.affixes) ? it.affixes : []).filter((a) => {
    const ok = isValidAffix(a, base.slot, it.baseId); if (!ok) repairs.push(`removed bad affix ${a?.id} on ${it.id}`); return ok;
  });
  const groups = new Set(); const dedup = [];
  for (const a of affixes) { const g = getAffix(a.id).group; if (groups.has(g)) { repairs.push(`removed duplicate-group affix ${a.id}`); continue; } groups.add(g); dedup.push(a); }
  const out = createItem({ id: it.id, baseId: it.baseId, rarity, level, affixes: dedup,
    element: ['physical', 'ember', 'arc', 'void'].includes(it.element) ? it.element : base.element, name: typeof it.name === 'string' && it.name ? it.name : base.name });
  out.rerolls = Math.round(num(it.rerolls, 0, 0)); out.upgrades = Math.round(num(it.upgrades, 0, 0));
  return refreshItem(out);
}

/** Validate + repair a (current-version) profile. Never throws for object input. → { profile, repairs[] } */
export function repairProfile(data, { now = 0 } = {}) {
  const repairs = [];
  const p = defaultProfile({ seed: data?.seed || 'warden', now });
  if (!isObj(data)) return { profile: p, repairs: ['not an object; reset'] };
  p.createdAt = num(data.createdAt, now); p.updatedAt = num(data.updatedAt, now);
  // hunter
  p.hunter.xp = Math.round(num(data.hunter?.xp, 0, 0)); p.hunter.level = levelFromXp(p.hunter.xp).level;
  // wallet
  for (const k of WALLET_KEYS) { const v = data.wallet?.[k]; p.wallet[k] = Math.floor(num(v, 0, 0)); if (v != null && !Number.isFinite(v)) repairs.push(`wallet.${k} reset`); }
  // inventory
  const inv = data.inventory;
  if (isObj(inv) && Array.isArray(inv.items)) {
    const seen = new Set(); const items = [];
    for (const raw of inv.items) { const it = repairItem(raw, repairs); if (it && !seen.has(it.id)) { seen.add(it.id); items.push(it); } }
    p.inventory = { capacity: Math.round(num(inv.capacity, DEFAULT_CAPACITY, 8, 200)), items, equipped: Object.fromEntries(SLOTS.map((s) => [s, null])) };
    for (const s of SLOTS) {
      const id = inv.equipped?.[s]; const it = id && items.find((i) => i.id === id);
      if (it && it.slot === s && getBase(it.baseId).implemented) p.inventory.equipped[s] = id; else if (id) repairs.push(`unequipped invalid ${s}`);
    }
  } else repairs.push('inventory reset to starter kit');
  if (!p.inventory.items.some((i) => i.slot === 'weapon' && getBase(i.baseId).implemented)) {
    p.inventory.items.push(createItem({ id: 'starter_glaive_r', baseId: 'ember_glaive' })); repairs.push('restored starter weapon');
  }
  autoEquipEmpty(p.inventory);
  // stash
  if (isObj(data.stash) && Array.isArray(data.stash.items)) {
    const seen = new Set(p.inventory.items.map((i) => i.id));
    p.stash.capacity = Math.round(num(data.stash.capacity, 30, 8, 500));
    for (const raw of data.stash.items) { const it = repairItem(raw, repairs); if (it && !seen.has(it.id)) { seen.add(it.id); p.stash.items.push(it); } }
  }
  // unlocks
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  p.unlocks.weapons = [...new Set(arr(data.unlocks?.weapons).filter((w) => getBase(w)))];
  p.unlocks.planets = [...new Set(['kharon', ...arr(data.unlocks?.planets).filter((x) => PLANETS.some((pl) => pl.id === x))])];
  p.unlocks.blueprints = [...new Set(arr(data.unlocks?.blueprints))];
  // hub
  p.hub.stage = Math.round(num(data.hub?.stage, 0, 0, MAX_HUB_STAGE)); p.hub.shopVisit = Math.round(num(data.hub?.shopVisit, 0, 0)); p.hub.forgeOps = Math.round(num(data.hub?.forgeOps, 0, 0));
  // quests
  const q = data.quests;
  if (isObj(q)) {
    p.quests.completed = [...new Set(arr(q.completed).filter((id) => QUEST_BY_ID[id]))];
    for (const [id, st] of Object.entries(isObj(q.active) ? q.active : {})) {
      const def = QUEST_BY_ID[id]; if (!def || p.quests.completed.includes(id)) { repairs.push(`dropped quest ${id}`); continue; }
      const prog = def.objectives.map((_, i) => Math.round(num(st?.progress?.[i], 0, 0)));
      p.quests.active[id] = { progress: prog };
    }
    p.quests.flags = isObj(q.flags) ? { ...q.flags } : {};
  }
  p.codex = [...new Set(arr(data.codex).filter((id) => CODEX_BY_ID[id]))];
  // stats
  const st = data.stats || {};
  for (const k of ['runs', 'deaths', 'extractions', 'kills']) p.stats[k] = Math.round(num(st[k], 0, 0));
  for (const k of ['bossKills', 'deepest', 'statusCounts']) if (isObj(st[k])) for (const [kk, v] of Object.entries(st[k])) if (Number.isFinite(v)) p.stats[k][kk] = v;
  // run
  if (isObj(data.run)) {
    const r = createRunState({ seed: data.run.seed, planet: data.run.planet, now: num(data.run.startedAt, now) });
    for (const k of ['depth', 'maxDepth', 'scrip', 'shards', 'xp', 'kills', 'rooms', 'eventIndex']) r[k] = Math.round(num(data.run[k], 0, 0));
    r.loot = arr(data.run.loot).filter((id) => p.inventory.items.some((i) => i.id === id));
    r.reliquary = arr(data.run.reliquary).filter((id) => r.loot.includes(id));
    r.boons = (Array.isArray(data.run.boons) ? data.run.boons : []).filter((b) => BOON_BY_ID[b?.id]).map((b) => ({ id: b.id, level: Math.round(num(b.level, 1, 1, 3)) }));
    if (isObj(data.run.materials)) for (const [k, v] of Object.entries(data.run.materials)) if (WALLET_KEYS.includes(k) && Number.isFinite(v)) r.materials[k] = v;
    r.pity.sinceRare = Math.round(num(data.run.pity?.sinceRare, 0, 0));
    p.run = r;
  }
  return { profile: p, repairs };
}

/** Parse + migrate + repair raw JSON. Throws only for unusable data (caller falls back to backup). */
export function deserialize(raw, opts = {}) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isObj(data)) throw new Error('save is not an object');
  if (!Number.isInteger(data.version) || data.version < 1) throw new Error('missing/invalid version');
  if (data.version > SAVE_VERSION) throw new Error(`save from newer version v${data.version}`);
  const { data: migrated, steps } = migrate(data);
  const { profile, repairs } = repairProfile(migrated, opts);
  return { profile, migrated: steps, repairs };
}
export const serialize = (profile) => JSON.stringify({ ...profile, version: SAVE_VERSION });

// ---------------------------------------------------------------- storage
export function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _map: m };
}
function defaultStorage() { try { if (globalThis.localStorage) { const k = '__ac_probe'; globalThis.localStorage.setItem(k, '1'); globalThis.localStorage.removeItem(k); return globalThis.localStorage; } } catch {} return memoryStorage(); }

export class SaveManager {
  constructor(storage = defaultStorage(), { now = () => Date.now() } = {}) { this.storage = storage; this.now = now; }
  key(slot) { return SAVE_PREFIX + slot; }
  _read(key) { try { return this.storage.getItem(key); } catch { return null; } }
  _tryParse(raw) { if (raw == null) return null; try { return deserialize(raw, { now: this.now() }); } catch { return null; } }

  /** Write a profile; the previous good primary is rotated into `<key>.bak` first. → {ok, error?} */
  save(slot, profile) {
    try {
      const key = this.key(slot);
      const prev = this._read(key);
      if (prev != null && this._tryParse(prev)) this.storage.setItem(key + '.bak', prev);
      profile.updatedAt = this.now();
      this.storage.setItem(key, serialize(profile));
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  }
  /** Never throws. → { ok, profile|null, source:'primary'|'backup'|'none', repairs[], migrated[] } */
  load(slot) {
    const key = this.key(slot);
    const primary = this._read(key);
    const a = this._tryParse(primary);
    if (a) return { ok: true, profile: a.profile, source: 'primary', repairs: a.repairs, migrated: a.migrated };
    const b = this._tryParse(this._read(key + '.bak'));
    if (b) {
      try { this.storage.setItem(key, serialize(b.profile)); } catch {}
      return { ok: true, profile: b.profile, source: 'backup', repairs: [...(primary != null ? ['primary save corrupt; restored backup'] : []), ...b.repairs], migrated: b.migrated };
    }
    return { ok: false, profile: null, source: 'none', repairs: primary != null ? ['save corrupt and no usable backup'] : [], migrated: [] };
  }
  exists(slot) { return this._read(this.key(slot)) != null; }
  remove(slot) { try { this.storage.removeItem(this.key(slot)); this.storage.removeItem(this.key(slot) + '.bak'); } catch {} }
  /** Summaries for a slot picker. */
  list() {
    return [...SAVE_SLOTS, AUTOSAVE_SLOT].map((slot) => {
      const raw = this._read(this.key(slot));
      if (raw == null) return { slot, exists: false };
      const r = this._tryParse(raw) || this._tryParse(this._read(this.key(slot) + '.bak'));
      if (!r) return { slot, exists: true, corrupt: true };
      const p = r.profile;
      return { slot, exists: true, corrupt: false, hunterLevel: p.hunter.level, shards: p.wallet.shards, hubStage: p.hub.stage, runs: p.stats.runs, updatedAt: p.updatedAt };
    });
  }
}

// ---------------------------------------------------------------- run end rules
/**
 * Apply death/return rules to `profile` (mutates) and clear profile.run.
 * opts: { died:bool, reliquaryItemIds?: string[] (defaults to run.reliquary), abandoned?: bool }
 * → summary { died, kept[], lost[], scripBanked, scripLost, materialsBanked, materialsLost, boonsLost, shardsEarned, xpEarned }
 */
export function onRunEnd(profile, { died = false, reliquaryItemIds = null, abandoned = false } = {}) {
  const run = profile.run;
  const summary = { died, abandoned, kept: [], lost: [], scripBanked: 0, scripLost: 0, materialsBanked: {}, materialsLost: {}, boonsLost: 0, shardsEarned: 0, xpEarned: 0, kills: 0 };
  if (!run) return summary;
  summary.shardsEarned = run.shards; summary.xpEarned = run.xp; summary.kills = run.kills;
  summary.boonsLost = run.boons.length; // boons are always run-only
  profile.stats.runs += 1;
  const inv = profile.inventory;
  if (died) {
    profile.stats.deaths += 1;
    const keepN = hubPerks(profile.hub.stage).reliquaryKeep;
    const chosen = (reliquaryItemIds ?? run.reliquary ?? []).filter((id) => run.loot.includes(id)).slice(0, keepN);
    for (const id of run.loot) {
      const it = getItem(inv, id); if (!it) continue;
      if (chosen.includes(id)) { summary.kept.push(it.name); continue; }
      for (const s of SLOTS) if (inv.equipped[s] === id) inv.equipped[s] = null;
      inv.items.splice(inv.items.indexOf(it), 1); summary.lost.push(it.name);
    }
    summary.scripLost = run.scrip; summary.materialsLost = { ...run.materials };
    autoEquipEmpty(inv);
    if (!inv.equipped.weapon) { const w = createItem({ id: `starter_glaive_${profile.stats.runs}`, baseId: 'ember_glaive' }); inv.items.push(w); inv.equipped.weapon = w.id; }
  } else {
    profile.stats.extractions += 1;
    profile.wallet.scrip += run.scrip; summary.scripBanked = run.scrip;
    for (const [k, v] of Object.entries(run.materials)) profile.wallet[k] = (profile.wallet[k] || 0) + v;
    summary.materialsBanked = { ...run.materials };
    summary.kept = run.loot.map((id) => getItem(inv, id)?.name).filter(Boolean);
  }
  profile.run = null;
  return summary;
}

export { isEquipped };
