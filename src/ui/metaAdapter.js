// UI-facing view over ctx.meta (owner F, src/meta/index.js `Meta`). Every screen talks to this adapter only, so
// changes to F's facade are absorbed here. If ctx.meta is absent, a private in-memory Meta is created from F's
// module (no events, memory storage) so menus still render; if even that fails, methods return empty data.
import { rarityInfo, humanizeKey } from './logic/compare.js';

export const PLANET_INFO = [
  { id: 'kharon', index: 1, name: 'Cinder Vault of Kharon-7', short: 'Kharon-7', bossName: 'The Anvil Sovereign', blurb: 'A collapsed forge-cathedral. Magma conduits still pulse beneath obsidian naves.', p1: '#ffc07a', p2: '#b8400c', pg: 'rgba(255,110,30,.45)', hazards: 'Lava vents · Forge hammers' },
  { id: 'ilyth', index: 2, name: 'Glasswater Necropolis of Ilyth', short: 'Ilyth', bossName: 'The Choir Leviathan', blurb: 'A drowned crystalline necropolis lit by a bioluminescent tide.', p1: '#b0f6ff', p2: '#0f6c86', pg: 'rgba(63,227,255,.4)', hazards: 'Arc pylons · Shock pools' },
  { id: 'varn', index: 3, name: 'Hollow Sun Archive of Varn', short: 'Varn', bossName: 'The Eclipsed Archivist', blurb: 'A Dyson-ruin library in permanent eclipse. Void storms erase the shelves.', p1: '#f4d88e', p2: '#3a1260', pg: 'rgba(164,107,255,.4)', hazards: 'Gravity wells · Corrosion fog' },
];
export const SLOT_LABEL = { weapon: 'Weapon', sidearm: 'Sidearm', armor: 'Armor', relic: 'Relic', charm: 'Charm' };
export const SLOT_ORDER = ['weapon', 'sidearm', 'armor', 'relic', 'charm'];
export const MAT_LABEL = { ash: 'Ash', alloy: 'Alloy', prism: 'Prism', emberCore: 'Ember Core', scrip: 'Scrip', shards: 'Ember Shards' };
const STAGE_NAMES = ['Cold Hull', 'First Spark', 'Warm Corridors', 'Reliquary Choir', 'Hearthline', 'Heart Rekindled'];

export class MetaView {
  constructor(ctx) {
    this.ctx = ctx; this._own = null;
    this.ready = this._init();
  }
  async _init() {
    if (this.ctx.meta?.profile) return;
    try {
      const mod = await import('../meta/index.js'); const save = await import('../meta/save.js');
      if (this.ctx.meta?.profile) return;
      this._own = new mod.Meta({}, { storage: save.memoryStorage(), autoload: false });
    } catch (e) { console.warn('[ui] meta unavailable, menus will be empty', e); }
  }
  /** The live Meta instance (F's) or the private fallback. */
  get m() { return this.ctx.meta?.profile ? this.ctx.meta : this._own; }
  get isReal() { return !!this.ctx.meta?.profile; }
  get sys() { return this.m?.systems || {}; }
  profile() { return this.m?.profile || null; }

  // ---------------------------------------------------------------- currencies & progression
  /** In a run the HUD shows run Scrip (lost on death); in the hub the banked wallet. */
  currencies() {
    const p = this.profile(); if (!p) return { scrip: 0, shards: 0, materials: {}, inRun: false };
    const w = p.wallet || {}; const run = p.run;
    return { scrip: Math.round(run ? run.scrip : w.scrip || 0), bankedScrip: w.scrip || 0, shards: Math.round(w.shards || 0), inRun: !!run,
      materials: { ash: w.ash || 0, alloy: w.alloy || 0, prism: w.prism || 0, emberCore: w.emberCore || 0 } };
  }
  wallet() { return this.profile()?.wallet || {}; }
  canAfford(cost) { const w = this.wallet(); return Object.entries(cost || {}).every(([k, v]) => (w[k] || 0) >= v); }
  stage() { return this.profile()?.hub?.stage | 0; }
  stageInfo() {
    const st = this.sys.progression?.HUB_STAGES; const s = this.stage();
    return { stage: s, max: st ? st.length - 1 : 5, name: st?.[s]?.name || STAGE_NAMES[s] || '', text: st?.[s]?.text || '', next: st?.[s + 1] || null };
  }
  canRekindle() { return this.m?.canRekindle?.() || { ok: false, reason: 'unavailable' }; }
  rekindle() { return this.m?.rekindle?.() || { ok: false }; }
  hubPerks() { try { return this.m.perks; } catch { return { stations: ['astrolabe', 'quartermaster'], npcs: ['mox'], reliquaryKeep: 1 }; } }
  stationUnlocked(id) { const p = this.hubPerks(); return !p?.stations || p.stations.includes(id); }
  hunter() { const p = this.profile(); const lv = this.sys.progression?.levelFromXp?.(p?.hunter?.xp || 0); return { level: p?.hunter?.level || 1, into: lv?.into || 0, next: lv?.next || 0 }; }
  run() { return this.profile()?.run || null; }

  planets() {
    const p = this.profile(); const unl = p?.unlocks?.planets || ['kharon']; const kills = p?.stats?.bossKills || {}; const deep = p?.stats?.deepest || {};
    return PLANET_INFO.map((pl) => {
      const unlocked = unl.includes(pl.id) || pl.index === 1;
      const prev = PLANET_INFO[pl.index - 2];
      return { ...pl, unlocked, lockReason: unlocked ? '' : `Defeat ${prev.bossName}`, cleared: (kills[pl.id] || 0) > 0, deepest: deep[pl.id] || 0 };
    });
  }
  /** Start a run (called by the hub on departure). Returns run seed. */
  startRun(planet, seed) {
    const m = this.m; if (!m) return seed;
    if (m.run && m.run.planet === planet && !m.run.implicit) return m.run.seed;
    try { m.startRun({ planet, seed }); } catch (e) { console.warn('[ui] startRun failed', e); }
    return seed;
  }

  // ---------------------------------------------------------------- inventory
  inventory() {
    const inv = this.profile()?.inventory; if (!inv) return { items: [], pack: [], equipped: {}, capacity: 0, isEquipped: () => false };
    const byId = (id) => inv.items.find((i) => i.id === id) || null;
    const equipped = {}; for (const s of SLOT_ORDER) equipped[s] = byId(inv.equipped?.[s]);
    const eqIds = new Set(Object.values(inv.equipped || {}).filter(Boolean));
    return { items: inv.items, pack: inv.items.filter((i) => !eqIds.has(i.id)), equipped, capacity: inv.capacity || 24, isEquipped: (id) => eqIds.has(id) };
  }
  equip(id) { return this.m?.equip?.(id) || { ok: false }; }
  unequip(slot) { return this.m?.unequip?.(slot) || { ok: false }; }
  salvage(id) { return this.m?.salvage?.(id) || { ok: false }; }
  sell(id) { return this.m?.sell?.(id) || { ok: false }; }
  salvageValue(item) { return this.sys.inventory?.salvageValue?.(item) || {}; }
  sellValue(item) { return this.sys.economy?.sellValue?.(item) || 0; }
  levelRequirement(item) { return this.sys.inventory?.levelRequirement?.(item) || 1; }

  /** Structured tooltip data for an item. */
  describe(item) {
    if (!item) return null;
    const ri = rarityInfo(item.rarity); const inv = this.sys.inventory; const base = this.sys.items?.getBase?.(item.baseId);
    const labels = inv?.STAT_LABELS || {};
    const comp = inv?.itemComparable ? inv.itemComparable(item) : { ...(item.stats || {}) };
    const stats = Object.entries(comp).map(([k, v]) => ({ key: k, label: labels[k] || humanizeKey(k.replace('weapon.', '')), value: fmtVal(k, v) }));
    const mods = (item.affixes || []).map((a) => { try { return this.sys.affixes.formatAffix(a); } catch { return a.text || a.id; } });
    return { name: item.name, rarity: ri, rarityKey: item.rarity, level: item.level, slot: item.slot, slotLabel: SLOT_LABEL[item.slot] || item.slot,
      typeLabel: base?.name || SLOT_LABEL[item.slot] || '', element: item.element, stats, mods, flavor: base?.flavor || '', req: this.levelRequirement(item) };
  }
  /** Comparison against the equipped item in the same slot. Rows carry sign + arrow + verdict word (never colour-only). */
  compare(item) {
    const cur = this.inventory().equipped[item.slot];
    if (!cur || cur.id === item.id) return { verdict: cur?.id === item.id ? 'equipped' : 'new', rows: [], gained: [], lost: [], equipped: cur };
    const fn = this.sys.inventory?.compareItems; if (!fn) return { verdict: 'sidegrade', rows: [], gained: [], lost: [], equipped: cur };
    const c = fn(item, cur);
    const rows = (c.lines || []).map((l) => ({ label: l.label, text: signedText(l), verdict: l.better ? 'better' : 'worse', arrow: l.better ? '▲' : '▼' }));
    return { verdict: c.verdict, rows, gained: c.gainedEffects || [], lost: c.lostEffects || [], equipped: cur, elementChange: c.elementChange };
  }

  // ---------------------------------------------------------------- stash (UI-side; F has no stash yet → kept on profile.stash)
  stash() { const p = this.profile(); if (!p) return { items: [], capacity: 0 }; p.stash ||= { capacity: 30, items: [] }; return p.stash; }
  toStash(id) {
    const p = this.profile(); const inv = p?.inventory; if (!inv) return { ok: false };
    if (this.inventory().isEquipped(id)) return { ok: false, reason: 'Unequip it first' };
    const st = this.stash(); if (st.items.length >= st.capacity) return { ok: false, reason: 'Stash full' };
    const i = inv.items.findIndex((x) => x.id === id); if (i < 0) return { ok: false };
    st.items.push(inv.items.splice(i, 1)[0]);
    if (p.run) p.run.loot = p.run.loot.filter((x) => x !== id);
    this.m.changed?.('stash'); return { ok: true };
  }
  fromStash(id) {
    const inv = this.profile()?.inventory; const st = this.stash(); const i = st.items.findIndex((x) => x.id === id); if (i < 0 || !inv) return { ok: false };
    if (this.inventory().pack.length >= inv.capacity) return { ok: false, reason: 'Pack full' };
    inv.items.push(st.items.splice(i, 1)[0]); this.m.changed?.('stash'); return { ok: true };
  }

  // ---------------------------------------------------------------- quests
  quests() {
    const p = this.profile(); const Q = this.sys.quests; if (!p || !Q) return { active: [], board: [], completed: [] };
    const norm = (qp) => {
      const have = qp.objectives.reduce((a, o) => a + Math.min(o.have, o.need), 0), need = qp.objectives.reduce((a, o) => a + o.need, 0);
      return { id: qp.id, title: qp.title, desc: qp.summary, giver: qp.giver, chain: qp.chain, objectives: qp.objectives, progress: have, goal: need, done: qp.done };
    };
    const active = Object.keys(p.quests.active).map((id) => Q.questProgress(p, id)).filter(Boolean).map(norm);
    const board = Q.availableQuests(p).map((q) => ({ id: q.id, title: q.title, desc: q.summary, giver: q.giver, chain: q.chain, offer: q.lines?.offer, rewards: q.rewards, objectives: q.objectives.map((o) => ({ text: o.text, have: 0, need: o.count || o.depth || 1 })) }));
    const completed = p.quests.completed.map((id) => Q.QUEST_BY_ID[id]).filter(Boolean).map((q) => ({ id: q.id, title: q.title, desc: q.summary }));
    return { active, board, completed };
  }
  acceptQuest(id) { return this.m?.acceptQuest?.(id) || { ok: false }; }
  npc(id) { return this.sys.quests?.NPCS?.[id] || { name: id, role: '' }; }
  /** Greeting line + quest offers; advances 'talk' objectives via F. */
  talk(npc) { try { return this.m.talk(npc); } catch { return null; } }

  // ---------------------------------------------------------------- shop (Mox)
  shop() {
    const s = this.m?.openShop?.(); if (!s) return { items: [], services: [], line: '' };
    return {
      line: s.line,
      items: s.items.map((e, i) => ({ key: 'i' + i, index: i, item: e.item, price: e.price, currency: 'scrip', sold: e.sold })),
      services: s.services.map((sv) => ({ key: 's:' + sv.id, id: sv.id, name: sv.name, give: sv.give, cost: sv.cost })),
    };
  }
  buy(entry) { return entry.id ? this.m.buyService(entry.id) : this.m.buy(entry.index); }

  // ---------------------------------------------------------------- forge (Ysolde)
  forgeOptions(item) {
    const P = this.sys.progression; if (!P || !item) return [];
    const opts = [];
    const lc = P.levelUpCost(item); opts.push({ id: 'level', name: 'Temper', desc: lc ? `Raise item level ${item.level} → ${item.level + 1}.` : 'Maximum level reached.', cost: lc });
    const rc = P.rarityUpgradeCost(item); opts.push({ id: 'rarity', name: 'Ascend', desc: rc ? 'Raise rarity one tier and roll a new affix.' : 'Highest rarity reached.', cost: rc });
    if ((item.affixes || []).length) { const rr = P.rerollCost(item); opts.push({ id: 'reroll', name: 'Re-forge', desc: 'Re-roll the first affix.', cost: rr }); }
    return opts.map((o) => ({ ...o, disabled: !o.cost, affordable: o.cost ? this.canAfford(o.cost) : false }));
  }
  forgeReady() { return this.stationUnlocked('forge'); }
  forge(item, op) {
    const m = this.m; if (!m) return { ok: false };
    if (op === 'level') return m.forgeLevelUp(item.id);
    if (op === 'rarity') return m.forgeUpgradeRarity(item.id);
    if (op === 'reroll') return m.forgeReroll(item.id, 0);
    return { ok: false };
  }
  unlockables() {
    const P = this.sys.progression; const I = this.sys.items; const p = this.profile(); if (!P || !p) return [];
    return Object.entries(P.WEAPON_UNLOCKS).filter(([, u]) => !u.default).map(([id, u]) => {
      const c = P.canUnlockWeapon(p, id); const b = I.getBase(id);
      return { id, name: b?.name || id, archetype: b?.archetype, flavor: b?.flavor, cost: u.cost, owned: p.unlocks.weapons.includes(id), ok: c.ok, reason: c.reason, comingSoon: c.reason === 'coming_soon' };
    });
  }
  unlockWeapon(id) { return this.m?.unlockWeapon?.(id) || { ok: false }; }

  // ---------------------------------------------------------------- save slots ('0','1','2')
  slots() {
    const list = this.isReal ? this.m.listSaves() : [];
    return ['0', '1', '2'].map((slot) => {
      const s = list.find((x) => x.slot === slot) || { slot, exists: false };
      return { slot, exists: !!s.exists, corrupt: !!s.corrupt, summary: s.exists && !s.corrupt ? { level: s.hunterLevel, shards: s.shards, stage: s.hubStage, runs: s.runs, updatedAt: s.updatedAt } : null };
    });
  }
  hasAnySave() { return this.slots().some((s) => s.exists && !s.corrupt); }
  currentSlot() { return this.m?.slot ?? '0'; }
  newGame(slot) { const m = this.m; if (!m) return { ok: false }; m.newGame(String(slot)); m.saveNow?.(); try { localStorage.setItem('ashcircuit.lastSlot', String(slot)); } catch { /* ignore */ } return { ok: true }; }
  loadSlot(slot) { const m = this.m; if (!m) return { ok: false }; const r = m.loadOrNew(String(slot)); try { localStorage.setItem('ashcircuit.lastSlot', String(slot)); } catch { /* ignore */ } return r; }
  lastSlot() { try { const v = localStorage.getItem('ashcircuit.lastSlot'); return v != null ? v : null; } catch { return null; } }
  save() { try { return this.m?.saveNow?.(); } catch (e) { console.warn('[ui] save failed', e); return { ok: false }; } }
  autosave() { try { return this.m?.autosave?.(); } catch (e) { console.warn('[ui] autosave failed', e); return { ok: false }; } }

  // ---------------------------------------------------------------- run results
  /** Normalised run summary for the death/victory screen (from F's lastRunSummary unless provided). */
  runSummary(raw = {}) {
    const s = { ...(raw.summary || this.m?.lastRunSummary || {}), ...raw };
    const died = s.outcome ? s.outcome === 'death' : s.died !== false;
    const kept = [], lost = [];
    if (s.shardsEarned != null) kept.push({ label: 'Ember Shards', value: `+${s.shardsEarned}` });
    if (s.xpEarned) kept.push({ label: 'Hunter XP', value: `+${s.xpEarned}` });
    if (!died && s.scripBanked != null) kept.push({ label: 'Scrip banked', value: `+${s.scripBanked}` });
    for (const [k, v] of Object.entries(s.materialsBanked || {})) if (v) kept.push({ label: MAT_LABEL[k] || k, value: `+${v}` });
    for (const n of s.kept || []) kept.push({ label: typeof n === 'string' ? n : n.label, value: died ? 'Reliquary' : 'Recovered' });
    kept.push({ label: 'Quest & codex progress', value: 'Kept' });
    if (died) {
      if (s.scripLost != null) lost.push({ label: 'Run Scrip', value: `−${s.scripLost}` });
      for (const [k, v] of Object.entries(s.materialsLost || {})) if (v) lost.push({ label: MAT_LABEL[k] || k, value: `−${v}` });
      for (const n of s.lost || []) lost.push({ label: typeof n === 'string' ? n : n.label, value: 'Lost' });
    }
    if (s.boonsLost) lost.push({ label: 'Run boons', value: `${s.boonsLost}` });
    return { outcome: died ? 'death' : 'victory', planet: s.planet || null, depth: s.depth ?? null, kills: s.kills ?? 0, time: s.time ?? null, killedBy: s.killedBy || null, kept, lost };
  }
  // ---------------------------------------------------------------- boons
  boonInfo(opt) { const b = this.sys.progression?.BOON_BY_ID?.[opt.id]; const cov = this.sys.progression?.COVENANTS?.[b?.covenant] || null; return { boon: b, covenant: cov }; }
  chooseBoon(id) { return this.m?.chooseBoon?.(id) || { ok: false }; }
}

function signedText(l) {
  const t = String(l.text || ''); const lab = String(l.label || '');
  return lab && t.endsWith(lab) ? t.slice(0, -lab.length).trim() : t;
}
function fmtVal(k, v) {
  if (typeof v !== 'number') return String(v);
  if (/critChance|critDamage/.test(k)) return `${+(v * 100).toFixed(1)}%`;
  if (k.endsWith('Pct')) return `${v > 0 ? '+' : ''}${+v.toFixed(1)}%`;
  return `${+v.toFixed(1)}`;
}
export function costText(cost) { return Object.entries(cost || {}).map(([k, v]) => `${v} ${MAT_LABEL[k] || k}`).join(' · '); }
