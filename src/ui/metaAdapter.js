// UI-facing view over ctx.meta (owner F). Every screen talks to this adapter only, so changes to F's facade are
// absorbed here. When ctx.meta is missing/incomplete, a local fallback profile is built from F's pure modules
// (items/inventory/progression) when importable, else from a tiny built-in table. Fallback state is in-memory only.
import { compareStats, summarize, rarityInfo, humanizeKey } from './logic/compare.js';

const PLANET_INFO = [
  { id: 'kharon', index: 1, name: 'Cinder Vault of Kharon-7', short: 'Kharon-7', bossName: 'The Anvil Sovereign', blurb: 'A collapsed forge-cathedral. Magma conduits still pulse beneath obsidian naves.', p1: '#ffb36a', p2: '#a8380c', pg: 'rgba(255,110,30,.45)', hazards: 'Lava vents · Forge hammers' },
  { id: 'ilyth', index: 2, name: 'Glasswater Necropolis of Ilyth', short: 'Ilyth', bossName: 'The Choir Leviathan', blurb: 'A drowned crystalline necropolis lit by a bioluminescent tide.', p1: '#9ff4ff', p2: '#0f6c86', pg: 'rgba(63,227,255,.4)', hazards: 'Arc pylons · Shock pools' },
  { id: 'varn', index: 3, name: 'Hollow Sun Archive of Varn', short: 'Varn', bossName: 'The Eclipsed Archivist', blurb: 'A Dyson-ruin library in permanent eclipse. Void storms erase the shelves.', p1: '#f0d48a', p2: '#3a1260', pg: 'rgba(164,107,255,.4)', hazards: 'Gravity wells · Corrosion fog' },
];
export const NPC_LINES = {
  ysolde: ['"Bring me slag and I will bring you an edge."', '"The forge remembers every blade. Even the bad ones."', '"Hold still. No — the weapon. You can fidget."'],
  mox: ['"Everything is for sale. Some things twice."', '"Scrip spends the same whether you earned it or not."', '"No refunds. No questions. Occasionally, answers."'],
  pell: ['"The archive keeps what the galaxy forgets."', '"Every contract is a story someone wants finished."', '"Mind the dust. Some of it is load-bearing."'],
};

const SLOT_LABEL = { weapon: 'Weapon', sidearm: 'Sidearm', armor: 'Armor', relic: 'Relic', charm: 'Charm' };
export const SLOT_ORDER = ['weapon', 'sidearm', 'armor', 'relic', 'charm'];

const first = (obj, names) => { for (const n of names) if (obj && typeof obj[n] === 'function') return obj[n].bind(obj); return null; };

export class MetaView {
  constructor(ctx) {
    this.ctx = ctx; this.mods = {}; this.fb = null; this.listeners = new Set();
    this.ready = this._loadMods();
  }
  async _loadMods() {
    const tryImp = async (k, p) => { try { this.mods[k] = await p(); } catch { /* not landed */ } };
    await Promise.all([
      tryImp('items', () => import('../meta/items.js')),
      tryImp('inv', () => import('../meta/inventory.js')),
      tryImp('prog', () => import('../meta/progression.js')),
      tryImp('loot', () => import('../meta/loot.js')),
      tryImp('affixes', () => import('../meta/affixes.js')),
      tryImp('rng', () => import('../core/rng.js')),
    ]);
  }
  get m() { return this.ctx.meta; }
  /** True when F's facade provides a profile. */
  get isReal() { return !!(this.m && (this.m.profile || this.m.getProfile)); }
  profile() {
    if (this.m?.getProfile) return this.m.getProfile();
    if (this.m?.profile) return this.m.profile;
    return this._fallback();
  }
  changed(what) { this.listeners.forEach((f) => f(what)); this.ctx.events?.emit('meta:changed', { what }); }
  onChange(f) { this.listeners.add(f); return () => this.listeners.delete(f); }

  // ---------------------------------------------------------------- fallback profile
  _fallback() {
    if (this.fb) return this.fb;
    const { items, inv, loot, rng } = this.mods;
    let inventory;
    if (items && inv) {
      const list = items.starterItems();
      if (loot && rng) {
        const r = new rng.RNG(1337);
        const specs = [['weapon', 'rare', 3], ['armor', 'refined', 2], ['relic', 'mythic', 4], ['charm', 'common', 1], ['sidearm', 'refined', 3], ['weapon', 'relic', 5], ['charm', 'rare', 2]];
        specs.forEach(([slot, rarity, level], i) => { try { const it = loot.generateItem(r, { slot, rarity, level }); it.id = it.id || `fb_${i}`; if (list.some((x) => x.id === it.id)) it.id += '_' + i; list.push(it); } catch { /* ignore */ } });
      }
      inventory = inv.createInventory(list);
    } else {
      const mk = (id, slot, name, rarity, level, stats) => ({ id, slot, name, rarity, level, stats, affixes: [] });
      const list = [mk('w1', 'weapon', 'Ember Glaive', 'common', 1, { damage: 14, attackSpeed: 1 }), mk('w2', 'weapon', 'Riftbreaker Hammer', 'rare', 3, { damage: 26, attackSpeed: 0.72 }), mk('s1', 'sidearm', 'Arc Pistol', 'common', 1, { damage: 6 }), mk('a1', 'armor', 'Warden Coat', 'common', 1, { maxHp: 20, armor: 4 })];
      inventory = { capacity: 24, items: list, equipped: { weapon: 'w1', sidearm: 's1', armor: 'a1', relic: null, charm: null } };
    }
    this.fb = {
      fallback: true,
      wallet: { scrip: 240, shards: 85, ash: 30, alloy: 4, prism: 0, emberCore: 0 },
      hub: { stage: 1 }, stats: { runs: 2, deaths: 1, bossKills: {} },
      unlocks: { weapons: [], planets: ['kharon'] },
      inventory, stash: { capacity: 30, items: [] },
      quests: {
        active: [{ id: 'q_cinder', title: 'Cool the Cinder Vault', desc: 'Destroy forge-priest shrines on Kharon-7.', progress: 1, goal: 3 }, { id: 'q_husks', title: 'Ash to Ash', desc: 'Defeat 40 Husks.', progress: 26, goal: 40 }],
        board: [{ id: 'q_relic', title: 'A Choir Unsung', desc: 'Recover a crystal reliquary from Ilyth.', reward: { shards: 40 }, locked: 'Requires Ilyth' }, { id: 'q_mites', title: 'Pest Control', desc: 'Defeat 30 Ember Mites without taking burn damage.', reward: { scrip: 120 } }, { id: 'q_dash', title: 'Untouchable', desc: 'Clear 5 rooms without being hit.', reward: { shards: 25 } }],
        completed: [],
      },
      boons: [],
      run: null,
    };
    return this.fb;
  }

  // ---------------------------------------------------------------- currencies & progression
  currencies() {
    const viaMeta = first(this.m, ['getCurrencies', 'currencies', 'getWallet']);
    const w = viaMeta ? viaMeta() : this.profile().wallet || {};
    const run = this.m?.run || this.m?.getRun?.() || null;
    return { scrip: Math.round(run?.scrip ?? w.scrip ?? 0), shards: Math.round(w.shards ?? 0), materials: { ash: w.ash || 0, alloy: w.alloy || 0, prism: w.prism || 0, emberCore: w.emberCore || 0 } };
  }
  stage() { const f = first(this.m, ['getHubStage', 'hubStage']); if (f) return f() | 0; return this.profile().hub?.stage | 0; }
  stageInfo() { const st = this.mods.prog?.HUB_STAGES; const s = this.stage(); return { stage: s, max: st ? st.length - 1 : 5, name: st?.[s]?.name || ['Cold Hull', 'First Spark', 'Warm Corridors', 'Reliquary Choir', 'Hearthline', 'Heart Rekindled'][s] || '', text: st?.[s]?.text || '', next: st?.[s + 1] || null }; }
  canRekindle() { const f = first(this.m, ['canRekindle']); if (f) return f(); if (this.mods.prog) return this.mods.prog.canRekindle(this.profile()); return { ok: false, reason: 'unavailable' }; }
  rekindle() { const f = first(this.m, ['rekindle']); const r = f ? f() : this.mods.prog ? this.mods.prog.rekindle(this.profile()) : { ok: false }; if (r?.ok) this.changed('hub'); return r; }
  hubPerks() { const f = first(this.m, ['hubPerks']); if (f) return f(); return this.mods.prog ? this.mods.prog.hubPerks(this.stage()) : { stations: ['astrolabe', 'quartermaster', 'forge', 'archive'], npcs: ['mox', 'ysolde', 'pell'] }; }
  stationUnlocked(id) { const p = this.hubPerks(); return !p.stations || p.stations.includes(id); }

  planets() {
    const f = first(this.m, ['getPlanets', 'planets']);
    const prof = this.profile();
    const raw = f ? f() : null;
    return PLANET_INFO.map((p) => {
      const r = Array.isArray(raw) ? raw.find((x) => x.id === p.id) : null;
      const kills = prof.stats?.bossKills || {};
      let unlocked = r?.unlocked; let lockReason = r?.lockReason || r?.reason || '';
      if (unlocked == null) {
        if (p.index === 1) unlocked = true;
        else { const prev = PLANET_INFO[p.index - 2]; unlocked = (kills[prev.id] > 0) || (prof.unlocks?.planets || []).includes(p.id); lockReason = unlocked ? '' : `Defeat ${prev.bossName}`; }
      }
      return { ...p, unlocked, lockReason, cleared: r?.cleared ?? (kills[p.id] > 0) };
    });
  }

  // ---------------------------------------------------------------- inventory
  _inv() { const f = first(this.m, ['getInventory']); return f ? f() : this.m?.inventory || this.profile().inventory; }
  inventory() {
    const inv = this._inv(); if (!inv) return { items: [], pack: [], equipped: {}, capacity: 0 };
    const byId = (id) => inv.items.find((i) => i.id === id) || null;
    const equipped = {}; for (const s of SLOT_ORDER) equipped[s] = byId(inv.equipped?.[s]);
    const eqIds = new Set(Object.values(inv.equipped || {}).filter(Boolean));
    return { items: inv.items, pack: inv.items.filter((i) => !eqIds.has(i.id)), equipped, capacity: inv.capacity || 24, isEquipped: (id) => eqIds.has(id) };
  }
  equip(id) {
    const f = first(this.m, ['equip', 'equipItem']); let r;
    if (f) r = f(id); else if (this.mods.inv) r = this.mods.inv.equip(this._inv(), id); else { const inv = this._inv(); const it = inv.items.find((i) => i.id === id); if (it) inv.equipped[it.slot] = id; r = { ok: !!it }; }
    this.changed('inventory'); return r || { ok: true };
  }
  unequip(slot) { const f = first(this.m, ['unequip', 'unequipSlot']); const r = f ? f(slot) : this.mods.inv ? this.mods.inv.unequip(this._inv(), slot) : null; this.changed('inventory'); return r || { ok: true }; }
  salvage(id) {
    const f = first(this.m, ['salvage', 'salvageItem']);
    let r;
    if (f) r = f(id);
    else if (this.mods.inv) { r = this.mods.inv.salvageItem(this._inv(), id); if (r.ok) this.mods.inv.addMaterials(this.profile().wallet, r.materials); }
    else r = { ok: false, reason: 'unavailable' };
    this.changed('inventory'); return r;
  }
  salvageValue(item) { const f = first(this.m, ['salvageValue']); return f ? f(item) : this.mods.inv?.salvageValue?.(item) || {}; }

  /** Structured tooltip data for an item. */
  describe(item) {
    if (!item) return null;
    const ri = rarityInfo(item.rarity);
    const base = this.mods.items?.getBase?.(item.baseId);
    const labels = this.mods.inv?.STAT_LABELS || {};
    const comp = this.mods.inv?.itemComparable ? this.mods.inv.itemComparable(item) : { ...(item.stats || {}) };
    const stats = Object.entries(comp).map(([k, v]) => ({ key: k, label: labels[k] || humanizeKey(k.replace('weapon.', '')), value: fmtVal(k, v) }));
    const mods = (item.affixes || []).map((a) => { try { return this.mods.affixes?.formatAffix ? this.mods.affixes.formatAffix(a) : a.text || a.id; } catch { return a.id; } });
    return { name: item.name, rarity: ri, rarityKey: item.rarity, level: item.level, slot: item.slot, slotLabel: SLOT_LABEL[item.slot] || item.slot, typeLabel: base?.name || SLOT_LABEL[item.slot] || '', element: item.element, stats, mods, flavor: base?.flavor || item.flavor || '' };
  }
  /** Comparison against equipped item in the same slot → {verdict, rows:[{label,text,arrow,verdict}], gained, lost, equipped}. */
  compare(item) {
    const inv = this.inventory(); const cur = inv.equipped[item.slot];
    if (!cur || cur.id === item.id) return { verdict: cur?.id === item.id ? 'equipped' : 'new', rows: [], gained: [], lost: [], equipped: cur };
    const f = first(this.m, ['compareItems', 'compare']) || this.mods.inv?.compareItems;
    if (f) {
      const c = f(item, cur);
      const rows = (c.lines || []).map((l) => ({ label: l.label, text: signedText(l), verdict: l.better ? 'better' : 'worse', arrow: l.better ? '▲' : '▼' }));
      return { verdict: c.verdict, rows, gained: c.gainedEffects || [], lost: c.lostEffects || [], equipped: cur, elementChange: c.elementChange };
    }
    const rows = compareStats(item.stats || {}, cur.stats || {}).filter((r) => r.verdict !== 'same').map((r) => ({ label: r.label, text: r.text, verdict: r.verdict, arrow: r.arrow }));
    const s = summarize(rows);
    return { verdict: s.verdict === 'upgrade' ? 'better' : s.verdict === 'downgrade' ? 'worse' : 'sidegrade', rows, gained: [], lost: [], equipped: cur };
  }

  // ---------------------------------------------------------------- stash
  stash() { const f = first(this.m, ['getStash']); return f ? f() : this.m?.stash || this.profile().stash || { items: [], capacity: 30 }; }
  toStash(id) {
    const f = first(this.m, ['stashItem', 'toStash', 'deposit']); if (f) { const r = f(id); this.changed('stash'); return r; }
    const inv = this._inv(); const inventory = this.inventory(); if (inventory.isEquipped(id)) return { ok: false, reason: 'equipped' };
    const st = this.stash(); if (st.items.length >= st.capacity) return { ok: false, reason: 'full' };
    const i = inv.items.findIndex((x) => x.id === id); if (i < 0) return { ok: false };
    st.items.push(inv.items.splice(i, 1)[0]); this.changed('stash'); return { ok: true };
  }
  fromStash(id) {
    const f = first(this.m, ['unstashItem', 'fromStash', 'withdraw']); if (f) { const r = f(id); this.changed('stash'); return r; }
    const inv = this._inv(); const st = this.stash(); const i = st.items.findIndex((x) => x.id === id); if (i < 0) return { ok: false };
    if (this.inventory().pack.length >= (inv.capacity || 24)) return { ok: false, reason: 'full' };
    inv.items.push(st.items.splice(i, 1)[0]); this.changed('stash'); return { ok: true };
  }

  // ---------------------------------------------------------------- quests
  quests() {
    const f = first(this.m, ['getQuests', 'quests']);
    const q = f ? f() : this.profile().quests || {};
    const norm = (x) => ({ id: x.id, title: x.title || x.name || x.id, desc: x.desc || x.text || x.description || '', progress: x.progress ?? x.count ?? 0, goal: x.goal ?? x.target ?? 1, reward: x.reward || null, locked: x.locked || null, done: x.done ?? ((x.progress ?? 0) >= (x.goal ?? 1)) });
    return { active: (q.active || []).map(norm), board: (q.board || q.available || []).map(norm), completed: q.completed || [] };
  }
  acceptQuest(id) {
    const f = first(this.m, ['acceptQuest']); if (f) { const r = f(id); this.changed('quests'); return r; }
    const q = this.profile().quests; const i = q.board.findIndex((x) => x.id === id); if (i < 0 || q.board[i].locked) return { ok: false, reason: q.board[i]?.locked || 'missing' };
    if (q.active.length >= 3) return { ok: false, reason: 'Contract slots full (3)' };
    const it = q.board.splice(i, 1)[0]; q.active.push({ ...it, progress: 0, goal: it.goal || 1 }); this.changed('quests'); return { ok: true };
  }
  claimQuest(id) {
    const f = first(this.m, ['claimQuest', 'turnInQuest']); if (f) { const r = f(id); this.changed('quests'); return r; }
    const q = this.profile().quests; const i = q.active.findIndex((x) => x.id === id); if (i < 0) return { ok: false };
    const it = q.active[i]; if ((it.progress || 0) < (it.goal || 1)) return { ok: false, reason: 'Not complete' };
    q.active.splice(i, 1); q.completed.push(it.id); const w = this.profile().wallet; for (const [k, v] of Object.entries(it.reward || {})) w[k] = (w[k] || 0) + v; this.changed('quests'); return { ok: true };
  }

  // ---------------------------------------------------------------- shop (Mox)
  shopStock() {
    const f = first(this.m, ['getShopStock', 'shopStock', 'getShop']);
    if (f) return (f() || []).map((s) => ({ id: s.id || s.item?.id, item: s.item, price: s.price ?? s.cost?.scrip ?? s.cost?.shards ?? 0, currency: s.currency || (s.cost?.shards ? 'shards' : 'scrip'), sold: !!s.sold, kind: s.kind || 'item', name: s.name, desc: s.desc }));
    const p = this.profile();
    if (!p._shop) {
      const out = [];
      const { loot, rng } = this.mods;
      if (loot && rng) { const r = new rng.RNG(4242); [['weapon', 'refined', 3], ['armor', 'rare', 3], ['charm', 'refined', 2], ['relic', 'rare', 4]].forEach(([slot, rarity, level], i) => { try { const it = loot.generateItem(r, { slot, rarity, level }); it.id = `shop_${i}_${it.id}`; out.push({ id: it.id, item: it, price: Math.round(60 + (it.power || 40) * 1.4), currency: 'scrip', kind: 'item' }); } catch { /* skip */ } }); }
      out.push({ id: 'cons_flask', kind: 'consumable', name: 'Flask Tincture', desc: '+1 Ember Flask charge on your next expedition.', price: 80, currency: 'scrip' });
      out.push({ id: 'cons_map', kind: 'consumable', name: 'Cartographer\'s Lens', desc: 'Reveals the vault layout on arrival.', price: 25, currency: 'shards' });
      p._shop = out;
    }
    return p._shop;
  }
  buy(id) {
    const f = first(this.m, ['buy', 'buyItem', 'purchase']); if (f) { const r = f(id); this.changed('wallet'); return r; }
    const p = this.profile(); const s = (p._shop || []).find((x) => x.id === id); if (!s || s.sold) return { ok: false, reason: 'Sold out' };
    if ((p.wallet[s.currency] || 0) < s.price) return { ok: false, reason: `Not enough ${s.currency === 'shards' ? 'Ember Shards' : 'Scrip'}` };
    if (s.item) { const inv = this._inv(); if (this.inventory().pack.length >= inv.capacity) return { ok: false, reason: 'Inventory full' }; inv.items.push(s.item); }
    p.wallet[s.currency] -= s.price; s.sold = true; this.changed('wallet'); return { ok: true };
  }

  // ---------------------------------------------------------------- forge (Ysolde)
  forgeOptions(item) {
    const f = first(this.m, ['getForgeOptions', 'forgeOptions']); if (f) return f(item);
    const prog = this.mods.prog; if (!prog || !item) return [];
    const opts = [];
    const lc = prog.levelUpCost?.(item); opts.push({ id: 'level', name: 'Temper', desc: `Raise item level ${item.level} → ${item.level + 1}.`, cost: lc, disabled: !lc });
    const rc = prog.rarityUpgradeCost?.(item); opts.push({ id: 'rarity', name: 'Ascend', desc: 'Upgrade rarity and roll a new affix.', cost: rc, disabled: !rc });
    if ((item.affixes || []).length) { const rr = prog.rerollCost?.(item); opts.push({ id: 'reroll', name: 'Re-forge', desc: 'Re-roll the first affix.', cost: rr, disabled: !rr }); }
    return opts.map((o) => ({ ...o, affordable: o.cost ? prog.canAfford(this.profile().wallet, o.cost) : false }));
  }
  forge(item, opId) {
    const f = first(this.m, ['forge', 'forgeItem']); if (f) { const r = f(item.id, opId); this.changed('inventory'); return r; }
    const prog = this.mods.prog; const w = this.profile().wallet; let r = { ok: false };
    try {
      if (opId === 'level') r = prog.forgeLevelUp(item, w);
      else if (opId === 'rarity') r = prog.forgeUpgradeRarity(item, w, new this.mods.rng.RNG((item.level * 977) ^ (item.upgrades || 0)));
      else if (opId === 'reroll') r = prog.forgeReroll(item, 0, w, new this.mods.rng.RNG((item.rerolls || 0) * 131 + 7));
    } catch (e) { r = { ok: false, reason: String(e.message || e) }; }
    this.changed('inventory'); return r;
  }

  // ---------------------------------------------------------------- save slots
  slots() {
    const f = first(this.m, ['listSlots', 'getSlots', 'slots']);
    if (f) return f();
    const out = [];
    for (let i = 1; i <= 3; i++) {
      let raw = null; try { raw = JSON.parse(localStorage.getItem(`ashcircuit.save.${i}`) || 'null'); } catch { raw = null; }
      out.push({ slot: i, exists: !!raw, summary: raw ? summarizeSave(raw) : null });
    }
    return out;
  }
  hasAnySave() { return this.slots().some((s) => s.exists); }
  lastSlot() { const f = first(this.m, ['lastSlot', 'getLastSlot']); if (f) return f(); try { return +(localStorage.getItem('ashcircuit.lastSlot') || 0) || null; } catch { return null; } }
  newGame(slot) { const f = first(this.m, ['newGame', 'newProfile']); if (f) return f(slot); this.fb = null; this._fallback(); this.activeSlot = slot; return { ok: true }; }
  loadSlot(slot) { const f = first(this.m, ['loadSlot', 'load']); if (f) return f(slot); this.activeSlot = slot; return { ok: true }; }
  save() { const f = first(this.m, ['save', 'saveNow', 'autosave']); if (f) { try { return f(); } catch (e) { console.warn('[ui] save failed', e); } } return { ok: false, reason: 'no-save-system' }; }

  // ---------------------------------------------------------------- run results
  /** Normalised run summary for the death/victory screen. */
  runSummary(raw = {}) {
    const f = first(this.m, ['getRunSummary', 'runSummary', 'lastRunSummary']);
    const s = { ...(f ? f() || {} : {}), ...raw };
    const kept = s.kept || [], lost = s.lost || [];
    if (!s.kept && !s.lost) {
      // Default rules per ARCHITECTURE.md persistence section.
      if (s.shards != null) kept.push({ label: 'Ember Shards', value: `+${s.shards}` });
      if (s.blueprints) kept.push({ label: 'Blueprints', value: s.blueprints });
      kept.push({ label: 'Quest progress', value: '✓' });
      if (s.outcome === 'victory') { if (s.scrip != null) kept.push({ label: 'Scrip', value: s.scrip }); if (s.items != null) kept.push({ label: 'Recovered loot', value: s.items }); }
      else { if (s.scrip != null) lost.push({ label: 'Run Scrip', value: s.scrip }); if (s.items != null) lost.push({ label: 'Uncommitted loot', value: s.items }); if (s.boons != null) lost.push({ label: 'Run boons', value: s.boons }); if (s.reliquaryItem) kept.push({ label: `Reliquary: ${s.reliquaryItem}`, value: '1' }); }
    }
    return { outcome: s.outcome || 'death', planet: s.planet || 'kharon', depth: s.depth ?? s.rooms ?? 0, kills: s.kills ?? 0, time: s.time ?? 0, killedBy: s.killedBy || null, kept, lost };
  }
}

function signedText(l) {
  // F gives "+3 Armor" style text; keep the signed value only, label shown separately.
  const t = String(l.text || ''); const lab = String(l.label || '');
  return lab && t.endsWith(lab) ? t.slice(0, -lab.length).trim() : t;
}
function fmtVal(k, v) {
  if (typeof v !== 'number') return String(v);
  if (/critChance|critDamage/.test(k)) return `${+(v * 100).toFixed(1)}%`;
  if (k.endsWith('Pct')) return `${v > 0 ? '+' : ''}${+v.toFixed(1)}%`;
  return `${+v.toFixed(1)}`;
}
function summarizeSave(raw) {
  const p = raw.profile || raw;
  return { stage: p.hub?.stage ?? 0, runs: p.stats?.runs ?? 0, shards: p.wallet?.shards ?? 0, level: p.level ?? p.hunter?.level ?? 1, savedAt: raw.savedAt || raw.time || null, playTime: p.stats?.playTime ?? raw.playTime ?? 0 };
}
export { PLANET_INFO, SLOT_LABEL };
