// ctx.meta — facade over the RPG systems. Holds the current profile (+ run state), listens to gameplay events,
// emits `meta:changed {reason}`, `loot:drop {item, pos}`, `meta:currency {...}`, `meta:levelup`, `quest:progress`,
// `quest:complete`, `boon:offer`, `codex:unlock`, `run:end`, and `ui:toast {text}`. See src/meta/README.md.
import { RNG, hashString } from '../core/rng.js';
import * as items from './items.js';
import * as affixes from './affixes.js';
import * as loot from './loot.js';
import * as inventory from './inventory.js';
import * as progression from './progression.js';
import * as economy from './economy.js';
import * as quests from './quests.js';
import * as save from './save.js';
import * as codex from './codex.js';

const { RARITY_INFO, rarityRank } = items;

export class Meta {
  /**
   * @param ctx  { events?: EventBus, params?: URLSearchParams }
   * @param opts { storage?, now?: () => number, slot?: string, autoload?: bool }
   */
  constructor(ctx = {}, { storage, now = () => Date.now(), slot = null, autoload = true } = {}) {
    this.ctx = ctx; this.events = ctx.events || null; this.now = now;
    this.saves = new save.SaveManager(storage, { now });
    this.slot = slot ?? save.SAVE_SLOTS[0];
    this.systems = { items, affixes, loot, inventory, progression, economy, quests, save, codex };
    this.shop = null; this.pendingBoonOffer = null; this.lastRunSummary = null;
    this._unsubs = [];
    this.profile = null;
    if (autoload) this.loadOrNew(this.slot); else this.newGame(this.slot);
    if (this.events) this._wire();
  }

  // ------------------------------------------------------------ helpers
  emit(type, payload) { this.events?.emit(type, payload); }
  toast(text) { this.emit('ui:toast', { text }); }
  changed(reason) { this.emit('meta:changed', { reason, meta: this }); }
  get run() { return this.profile.run; }
  get wallet() { return this.profile.wallet; }
  get inv() { return this.profile.inventory; }
  get hunterLevel() { return this.profile.hunter.level; }
  get perks() { return progression.hubPerks(this.profile.hub.stage); }
  rng(label) { return new RNG(hashString(`${this.profile.seed}|${label}`)); }

  // ------------------------------------------------------------ profile / save
  newGame(slot = this.slot, seed = null) {
    this.slot = slot;
    this.profile = save.defaultProfile({ seed: seed ?? `warden-${slot}-${this.now()}`, now: this.now() });
    codex.checkCodex(this.profile, { type: 'start' });
    quests.refreshAutoQuests(this.profile);
    this.shop = null;
    this.changed('new');
    return this.profile;
  }
  /** Load a slot (falls back to its backup, then to a new game). Abandoned runs are resolved as deaths. */
  loadOrNew(slot = this.slot) {
    const r = this.saves.load(slot);
    this.slot = slot;
    if (!r.ok) { this.newGame(slot); return { ...r, created: true }; }
    this.profile = r.profile;
    if (r.source === 'backup') this.toast('Save data was damaged — restored from backup.');
    if (this.profile.run) { this.lastRunSummary = save.onRunEnd(this.profile, { died: true, abandoned: true }); }
    quests.refreshAutoQuests(this.profile);
    this.shop = null;
    this.changed('load');
    return r;
  }
  saveNow(slot = this.slot) { const r = this.saves.save(slot, this.profile); if (!r.ok) this.toast('Save failed: storage unavailable.'); return r; }
  autosave() { this.saves.save(save.AUTOSAVE_SLOT, this.profile); return this.saveNow(); }
  listSaves() { return this.saves.list(); }

  // ------------------------------------------------------------ stats for the player controller
  /** Final player numbers (see README "computePlayerStats mapping"). */
  playerStats(baseStats = {}) {
    const extra = [progression.hunterLevelBonus(this.profile.hunter.level)];
    const fc = this.perks.flaskCharges; if (fc) extra.push({ id: 'hub', stats: { flaskCharges: fc }, procs: [] });
    return inventory.computePlayerStats(baseStats, inventory.equippedItems(this.inv), [...extra, ...(this.run?.boons || [])]);
  }

  // ------------------------------------------------------------ runs
  startRun({ planet = 'kharon', seed = null, implicit = false } = {}) {
    if (this.run) this.endRun({ died: true, abandoned: true });
    const pid = loot.planetId(planet);
    this.profile.run = save.createRunState({ seed: seed ?? `${this.profile.seed}|run${this.profile.stats.runs}`, planet: pid, now: this.now() });
    this.run.implicit = implicit;
    if (this.perks.startingBoon) this.offerBoons({ covenant: null });
    this._questEvent({ type: 'enter', planet: pid });
    this.changed('run:start');
    return this.run;
  }
  /** End the current run (death or successful return). Applies persistence rules, autosaves, emits run:end. */
  endRun({ died = false, reliquaryItemIds = null, abandoned = false } = {}) {
    if (!this.run) return null;
    const planet = this.run.planet;
    const summary = save.onRunEnd(this.profile, { died, reliquaryItemIds, abandoned });
    if (!died) this._questEvent({ type: 'extract', planet });
    this.profile.hub.shopVisit += 1; this.shop = null; this.pendingBoonOffer = null;
    this.lastRunSummary = summary;
    this._syncLevel();
    this.autosave();
    this.emit('run:end', summary);
    this.toast(died ? `You fell. Kept ${summary.kept.length} relic item(s); ${summary.scripLost} Scrip lost.` : `Returned to The Last Ember with ${summary.scripBanked} Scrip.`);
    this.changed('run:end');
    return summary;
  }
  /** Choose run-found items to keep if you die (Reliquary). Limited by hub perk reliquaryKeep. */
  setReliquary(ids) {
    if (!this.run) return { ok: false, reason: 'no_run' };
    const keep = this.perks.reliquaryKeep;
    this.run.reliquary = (ids || []).filter((id) => this.run.loot.includes(id)).slice(0, keep);
    this.changed('reliquary');
    return { ok: true, reliquary: this.run.reliquary, max: keep };
  }
  _ensureRun() { if (!this.run) this.startRun({ planet: 'kharon', seed: `${this.profile.seed}|implicit`, implicit: true }); return this.run; }

  // ------------------------------------------------------------ kills / drops
  /** Handle an enemy death: roll drops (deterministic per run seed + kill index), XP, quests. → drops */
  onEnemyKilled(entity) {
    const run = this._ensureRun();
    const tier = loot.tierForEntity(entity);
    const stats = this.playerStats();
    const drops = loot.rollDrops(loot.lootRng(run.seed, `e${run.eventIndex++}`), {
      tier, planet: run.planet, depth: run.depth, luck: stats.luck, scripFindPct: stats.scripFindPct,
      shardGainPct: this.perks.shardGainPct, pity: run.pity, unlocked: this.profile.unlocks.weapons,
    });
    this._grant(drops, entity?.pos);
    run.kills++; this.profile.stats.kills++;
    const statuses = entity?.statuses instanceof Map ? [...entity.statuses.keys()] : Array.isArray(entity?.statuses) ? entity.statuses : Object.keys(entity?.statuses || {});
    const enemyType = entity?.type || entity?.enemyType || entity?.def?.id || entity?.defId || null;
    this._questEvent({ type: 'kill', enemyType, planet: run.planet, tier, statuses });
    if (entity?.kind === 'boss' || tier === 'boss') {
      const pid = run.planet; this.profile.stats.bossKills[pid] = (this.profile.stats.bossKills[pid] || 0) + 1;
      this._questEvent({ type: 'boss', planet: pid, boss: enemyType });
      this.autosave();
    }
    this.changed('kill');
    return drops;
  }
  /** Open a chest (tier 'chest'). */
  openChest(pos) { const run = this._ensureRun(); const d = loot.rollDrops(loot.lootRng(run.seed, `c${run.eventIndex++}`), { tier: 'chest', planet: run.planet, depth: run.depth, pity: run.pity, unlocked: this.profile.unlocks.weapons }); this._grant(d, pos); this.changed('chest'); return d; }

  _grant(drops, pos) {
    const run = this.run;
    run.scrip += drops.scrip; run.shards += drops.shards; run.xp += drops.xp;
    this.wallet.shards += drops.shards; // shards are persistent the moment they're collected
    this.profile.hunter.xp += drops.xp;
    for (const [k, v] of Object.entries(drops.materials)) run.materials[k] = (run.materials[k] || 0) + v;
    if (drops.scrip || drops.shards || drops.xp) this.emit('meta:currency', { scrip: drops.scrip, shards: drops.shards, xp: drops.xp, pos });
    const worldHandlesDrops = !!this.events?.map?.get('loot:drop')?.size;
    for (const it of drops.items) {
      if (worldHandlesDrops) this.emit('loot:drop', { item: it, pos, rarityColor: RARITY_INFO[it.rarity].color });
      else this.pickupItem(it);
    }
    this._syncLevel();
  }
  _syncLevel() {
    const lv = progression.levelFromXp(this.profile.hunter.xp).level;
    if (lv > this.profile.hunter.level) { this.profile.hunter.level = lv; this.emit('meta:levelup', { level: lv }); this.toast(`Hunter level ${lv}`); }
  }

  /** Put a dropped item into the pack. Returns false (and toasts) if the pack is full. */
  pickupItem(item) {
    if (!item?.baseId) return false;
    const r = inventory.addItem(this.inv, item);
    if (!r.ok) { if (r.reason === 'full') this.toast('Pack full — salvage something first.'); return false; }
    if (this.run) this.run.loot.push(item.id);
    this.toast(`${RARITY_INFO[item.rarity].label}: ${item.name}`);
    if (rarityRank(item.rarity) >= 2) this._questEvent({ type: 'collect', tag: 'rare+', count: 1 });
    this.changed('pickup');
    return true;
  }

  // ------------------------------------------------------------ equipment
  equip(itemId) { const r = inventory.equip(this.inv, itemId, { hunterLevel: this.hunterLevel }); if (r.ok) this.changed('equip'); else if (r.reason === 'level') this.toast(`Requires hunter level ${r.required}`); return r; }
  unequip(slot) { const r = inventory.unequip(this.inv, slot); if (r.ok) this.changed('equip'); return r; }
  compare(itemId) { const it = inventory.getItem(this.inv, itemId); if (!it) return null; return inventory.compareItems(it, inventory.getItem(this.inv, this.inv.equipped[it.slot])); }
  describe(itemId) { const it = inventory.getItem(this.inv, itemId); return it ? inventory.describeItem(it) : null; }
  salvage(itemId) {
    const r = inventory.salvageItem(this.inv, itemId); if (!r.ok) return r;
    if (this.run) { this.run.loot = this.run.loot.filter((x) => x !== itemId); this.run.reliquary = this.run.reliquary.filter((x) => x !== itemId); }
    inventory.addMaterials(this.wallet, r.materials); this.changed('salvage'); return r;
  }

  // ------------------------------------------------------------ forge (requires hub stage with forge)
  _forgeOk() { return this.perks.stations.includes('forge'); }
  _forgeRng() { return this.rng(`forge${this.profile.hub.forgeOps++}`); }
  forgeLevelUp(itemId) {
    if (!this._forgeOk()) return { ok: false, reason: 'forge_cold' };
    const it = inventory.getItem(this.inv, itemId); if (!it) return { ok: false, reason: 'missing' };
    const r = progression.forgeLevelUp(it, this.wallet);
    if (r.ok) { this._questEvent({ type: 'forge', action: 'level' }); this.changed('forge'); this.autosave(); }
    return r;
  }
  forgeReroll(itemId, index) {
    if (!this._forgeOk()) return { ok: false, reason: 'forge_cold' };
    const it = inventory.getItem(this.inv, itemId); if (!it) return { ok: false, reason: 'missing' };
    const r = progression.forgeReroll(it, index, this.wallet, this._forgeRng());
    if (r.ok) { this._questEvent({ type: 'forge', action: 'reroll' }); this.changed('forge'); this.autosave(); }
    return r;
  }
  forgeUpgradeRarity(itemId) {
    if (!this._forgeOk()) return { ok: false, reason: 'forge_cold' };
    const it = inventory.getItem(this.inv, itemId); if (!it) return { ok: false, reason: 'missing' };
    const r = progression.forgeUpgradeRarity(it, this.wallet, this._forgeRng());
    if (r.ok) { this._questEvent({ type: 'forge', action: 'rarity' }); this.changed('forge'); this.autosave(); }
    return r;
  }

  // ------------------------------------------------------------ hub
  canRekindle() { return progression.canRekindle(this.profile); }
  rekindle() {
    const r = progression.rekindle(this.profile);
    if (r.ok) { quests.refreshAutoQuests(this.profile); this.toast(`The Last Ember: ${r.stage.name}`); this.emit('hub:stage', { stage: r.stage }); this.changed('hub'); this.autosave(); }
    return r;
  }
  unlockWeapon(id) { const r = progression.unlockWeapon(this.profile, id); if (r.ok) { this.toast(`Blueprint unlocked: ${items.getBase(id).name}`); this.changed('unlock'); this.autosave(); } return r; }

  // ------------------------------------------------------------ Quartermaster
  openShop() {
    if (!this.shop || this.shop.visit !== this.profile.hub.shopVisit) {
      const maxPlanet = Math.max(...this.profile.unlocks.planets.map(loot.planetIndex));
      this.shop = economy.generateShop(this.profile.seed, { visit: this.profile.hub.shopVisit, hunterLevel: this.hunterLevel, maxPlanet,
        unlocked: this.profile.unlocks.weapons, hubStage: this.profile.hub.stage, extraSlots: this.perks.shopSlots });
    }
    return this.shop;
  }
  buy(index) {
    const shop = this.openShop(); const e = shop.items[index];
    if (!e || e.sold) return { ok: false, reason: 'sold' };
    if (this.wallet.scrip < e.price) return { ok: false, reason: 'cost', cost: { scrip: e.price } };
    const r = inventory.addItem(this.inv, e.item); if (!r.ok) return r;
    this.wallet.scrip -= e.price; e.sold = true;
    if (rarityRank(e.item.rarity) >= 2) this._questEvent({ type: 'collect', tag: 'rare+', count: 1 });
    this.changed('buy'); this.autosave(); return { ok: true, item: e.item };
  }
  buyService(id) {
    const s = this.openShop().services.find((x) => x.id === id); if (!s) return { ok: false, reason: 'unknown' };
    if (!progression.pay(this.wallet, s.cost)) return { ok: false, reason: 'cost', cost: s.cost };
    inventory.addMaterials(this.wallet, s.give); this.changed('buy'); return { ok: true };
  }
  sell(itemId) {
    if (inventory.isEquipped(this.inv, itemId)) return { ok: false, reason: 'equipped' };
    const it = inventory.removeItem(this.inv, itemId); if (!it) return { ok: false, reason: 'missing' };
    const v = economy.sellValue(it); this.wallet.scrip += v;
    if (this.run) this.run.loot = this.run.loot.filter((x) => x !== itemId);
    this.changed('sell'); return { ok: true, scrip: v };
  }

  // ------------------------------------------------------------ boons
  offerBoons({ covenant = null } = {}) {
    const run = this._ensureRun();
    const choices = progression.offerBoons(loot.lootRng(run.seed, `b${run.eventIndex++}`), { owned: run.boons, covenant });
    this.pendingBoonOffer = { covenant, choices };
    this.emit('boon:offer', this.pendingBoonOffer);
    return choices;
  }
  chooseBoon(id) {
    if (!this.run || !this.pendingBoonOffer?.choices.some((c) => c.id === id)) return { ok: false, reason: 'not_offered' };
    this.run.boons = progression.chooseBoon(this.run.boons, id); this.pendingBoonOffer = null;
    this.toast(`Boon: ${progression.BOON_BY_ID[id].name}`); this.changed('boon');
    return { ok: true, boons: this.run.boons };
  }

  // ------------------------------------------------------------ quests / npcs / codex
  questLog() { return [...Object.keys(this.profile.quests.active), ...this.profile.quests.completed].map((id) => quests.questProgress(this.profile, id)); }
  /** Talk to an NPC: advances talk objectives, returns greeting + offerable quests. */
  talk(npc) {
    this._questEvent({ type: 'talk', npc });
    const def = quests.NPCS[npc]; if (!def) return null;
    const line = this.rng(`talk${npc}${this.profile.stats.runs}`).pick(def.greet);
    return { npc, name: def.name, role: def.role, line, offers: quests.availableQuests(this.profile, npc).map((q) => ({ id: q.id, title: q.title, summary: q.summary, line: q.lines.offer })) };
  }
  acceptQuest(id) { const r = quests.acceptQuest(this.profile, id); if (r.ok) { this.toast(`Quest accepted: ${r.quest.title}`); this.changed('quest'); } return r; }

  _questEvent(ev) {
    const { progressed, completed } = quests.processQuestEvent(this.profile, ev);
    for (const id of progressed) this.emit('quest:progress', quests.questProgress(this.profile, id) || { id });
    for (const q of completed) {
      const g = quests.grantRewards(this.profile, q);
      const newCodex = codex.unlockCodex(this.profile, g.codex);
      this.emit('quest:complete', { quest: q, rewards: g.lines, line: q.lines.complete });
      this.toast(`Quest complete: ${q.title} (${g.lines.join(', ')})`);
      for (const c of newCodex) this.emit('codex:unlock', { entry: codex.CODEX_BY_ID[c] });
    }
    if (completed.length) { quests.refreshAutoQuests(this.profile); this._syncLevel(); }
    for (const c of codex.checkCodex(this.profile, ev)) { this.emit('codex:unlock', { entry: codex.CODEX_BY_ID[c] }); this.toast(`Codex: ${codex.CODEX_BY_ID[c].title}`); }
  }

  // ------------------------------------------------------------ event wiring (gameplay → meta)
  _wire() {
    const on = (t, f) => this._unsubs.push(this.events.on(t, f));
    on('death', (p) => { const e = p?.entity; if (e && (e.team === 'enemy' || e.kind === 'enemy' || e.kind === 'boss')) this.onEnemyKilled(e); });
    on('player:death', () => this.endRun({ died: true }));
    on('run:extract', () => this.endRun({ died: false }));
    on('pickup', (p) => {
      const it = p?.item; if (!it) return;
      if (it.baseId) this.pickupItem(it);
      else if (it.tag) { this._questEvent({ type: 'collect', tag: it.tag, count: it.count || 1 }); this.changed('collect'); }
    });
    on('chest:open', (p) => this.openChest(p?.pos));
    const depth = (d) => { const run = this.run; if (!run || !Number.isFinite(d)) return; run.depth = d; if (d > run.maxDepth) { run.maxDepth = d; const s = this.profile.stats.deepest; s[run.planet] = Math.max(s[run.planet] || 0, d); this._questEvent({ type: 'depth', planet: run.planet, depth: d }); this.changed('depth'); } };
    on('room:enter', (p) => depth(p?.room?.depth ?? p?.depth));
    on('dungeon:depth', (p) => depth(p?.depth));
    on('room:clear', (p) => {
      const run = this.run; if (!run) return;
      run.rooms++;
      const s = Math.round(economy.PACING.roomClearShards * loot.SHARD_PLANET_MULT[loot.planetIndex(run.planet) - 1]);
      run.shards += s; this.wallet.shards += s;
      if (p?.room?.depth != null) depth(p.room.depth);
      this.saves.save(save.AUTOSAVE_SLOT, this.profile);
      this.changed('room:clear');
    });
    on('status:apply', (p) => {
      if (!p?.id || p.target?.team === 'player') return;
      const sc = this.profile.stats.statusCounts; sc[p.id] = (sc[p.id] || 0) + 1;
      this._questEvent({ type: 'status', status: p.id });
    });
    on('npc:talk', (p) => { const r = this.talk(p?.npc); if (r) this.emit('npc:dialogue', r); });
    on('shrine:use', (p) => this.offerBoons({ covenant: p?.covenant ?? null }));
  }
  dispose() { for (const u of this._unsubs) u(); this._unsubs = []; }
}

export default function install(ctx) {
  const params = ctx.params;
  const meta = new Meta(ctx, { slot: params?.get?.('slot') || '0', autoload: params?.get?.('newgame') !== '1' });
  ctx.meta = meta;
  if (typeof window !== 'undefined') {
    let tries = 0;
    const attach = () => {
      if (window.__game) {
        window.__game.meta = {
          meta, profile: () => meta.profile, stats: () => meta.playerStats(),
          give: (k = 'shards', n = 100) => { meta.wallet[k] = (meta.wallet[k] || 0) + n; meta.changed('debug'); },
          grantItem: (rarity = 'rare', slot = null) => { const it = loot.generateItem(meta.rng(`dbg${meta.profile.hub.forgeOps++}`), { level: loot.itemLevelFor(meta.run?.planet || 1, meta.run?.depth || 0), rarity, slot, unlocked: meta.profile.unlocks.weapons }); meta.pickupItem(it); return it; },
          kill: (tier = 'standard') => meta.onEnemyKilled({ kind: tier === 'boss' ? 'boss' : 'enemy', team: 'enemy', tier }),
          newGame: () => meta.newGame(), save: () => meta.saveNow(),
        };
      } else if (tries++ < 50) setTimeout(attach, 100);
    };
    attach();
    window.addEventListener?.('beforeunload', () => { if (!meta.run) meta.saveNow(); });
  }
  return meta;
}
