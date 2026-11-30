import { describe, it, expect } from 'vitest';
import { RNG } from '../src/core/rng.js';
import { createItem, MAX_ITEM_LEVEL } from '../src/meta/items.js';
import { getAffix } from '../src/meta/affixes.js';
import * as P from '../src/meta/progression.js';
import { defaultProfile } from '../src/meta/save.js';

describe('hunter XP curve', () => {
  it('monotonic and consistent', () => {
    for (let l = 1; l < 40; l++) expect(P.xpToNext(l + 1)).toBeGreaterThan(P.xpToNext(l));
    for (const l of [1, 2, 5, 17, 40]) expect(P.levelFromXp(P.totalXpForLevel(l)).level).toBe(l);
    expect(P.levelFromXp(P.totalXpForLevel(5) - 1).level).toBe(4);
  });
});

describe('forge costs', () => {
  it('level-up cost monotonic in level and rarity; null at cap', () => {
    for (const rarity of ['common', 'refined', 'rare', 'mythic', 'relic']) {
      let prev = null;
      for (let L = 1; L < MAX_ITEM_LEVEL; L++) {
        const c = P.levelUpCost(createItem({ baseId: 'ember_glaive', level: L, rarity }));
        if (prev) { expect(c.scrip).toBeGreaterThan(prev.scrip); expect(c.ash).toBeGreaterThanOrEqual(prev.ash); }
        prev = c;
      }
    }
    expect(P.levelUpCost(createItem({ baseId: 'ember_glaive', level: 30 }))).toBe(null);
    const a = P.levelUpCost(createItem({ baseId: 'ember_glaive', level: 5, rarity: 'common' }));
    const b = P.levelUpCost(createItem({ baseId: 'ember_glaive', level: 5, rarity: 'mythic' }));
    expect(b.scrip).toBeGreaterThan(a.scrip);
  });
  it('reroll and rarity costs increase', () => {
    const it = createItem({ baseId: 'ember_glaive', rarity: 'rare', affixes: [] });
    const c0 = P.rerollCost(it); it.rerolls = 3; expect(P.rerollCost(it).scrip).toBeGreaterThan(c0.scrip);
    const costs = ['common', 'refined', 'rare'].map((r) => P.rarityUpgradeCost(createItem({ baseId: 'ember_glaive', rarity: r })).shards);
    expect(costs[1]).toBeGreaterThan(costs[0]); expect(costs[2]).toBeGreaterThan(costs[1]);
    expect(P.rarityUpgradeCost(createItem({ baseId: 'ember_glaive', rarity: 'mythic' }))).toBe(null);
  });
  it('forge operations mutate item and wallet', () => {
    const w = { scrip: 1000, shards: 200, ash: 100, alloy: 50, prism: 10 };
    const it = createItem({ baseId: 'ember_glaive', rarity: 'common' });
    const dmg0 = it.stats.damage;
    expect(P.forgeLevelUp(it, w).ok).toBe(true); expect(it.level).toBe(2); expect(it.stats.damage).toBeGreaterThan(dmg0); expect(w.scrip).toBe(975);
    const rng = new RNG(5);
    expect(P.forgeUpgradeRarity(it, w, rng).ok).toBe(true); expect(it.rarity).toBe('refined'); expect(it.affixes).toHaveLength(1);
    expect(P.forgeUpgradeRarity(it, w, rng).ok).toBe(true); expect(it.affixes).toHaveLength(2);
    const old = it.affixes[0].id;
    const r = P.forgeReroll(it, 0, w, rng); expect(r.ok).toBe(true); expect(it.affixes[0].id).not.toBe(old);
    expect(new Set(it.affixes.map((a) => getAffix(a.id).group)).size).toBe(2);
    expect(P.forgeLevelUp(it, { scrip: 0 }).reason).toBe('cost');
  });
});

describe('hub & unlocks', () => {
  it('rekindle requires runs + shards and grants stations', () => {
    const p = defaultProfile();
    expect(P.canRekindle(p).ok).toBe(false);
    p.stats.runs = 1; p.wallet.shards = 24; expect(P.canRekindle(p).reason).toBe('cost');
    p.wallet.shards = 25; expect(P.rekindle(p).ok).toBe(true); expect(p.hub.stage).toBe(1); expect(p.wallet.shards).toBe(0);
    expect(P.hubPerks(1).stations).toContain('forge');
    expect(P.hubPerks(3).reliquaryKeep).toBe(2);
    const costs = P.HUB_STAGES.slice(1).map((s) => s.cost.shards); for (let i = 1; i < costs.length; i++) expect(costs[i]).toBeGreaterThan(costs[i - 1]);
  });
  it('weapon unlock tree', () => {
    const p = defaultProfile(); p.wallet.shards = 500;
    expect(P.canUnlockWeapon(p, 'riftbreaker_hammer').ok).toBe(false);
    p.hub.stage = 1; expect(P.unlockWeapon(p, 'riftbreaker_hammer').ok).toBe(true); expect(p.unlocks.weapons).toContain('riftbreaker_hammer');
    p.stats.bossKills.ilyth = 1; expect(P.canUnlockWeapon(p, 'void_scythe').reason).toBe('coming_soon');
  });
});

describe('boons', () => {
  it('offers distinct choices from the covenant; duo appears once eligible', () => {
    const rng = new RNG(1);
    const offer = P.offerBoons(rng, { covenant: 'ember' });
    expect(offer).toHaveLength(3); expect(new Set(offer.map((o) => o.id)).size).toBe(3);
    for (const o of offer) expect(['ember', 'warden']).toContain(o.covenant);
    let seenDuo = false;
    for (let i = 0; i < 50; i++) if (P.offerBoons(rng, { owned: [{ id: 'pyre_heart', level: 1 }, { id: 'overcharge', level: 1 }] }).some((o) => o.id === 'plasma_storm')) seenDuo = true;
    expect(seenDuo).toBe(true);
    expect(P.offerBoons(rng, { owned: [{ id: 'pyre_heart', level: 1 }] }).every((o) => o.id !== 'plasma_storm')).toBe(true);
  });
  it('choose levels up and caps; resolve gives stats/procs', () => {
    let owned = P.chooseBoon([], 'pyre_heart'); owned = P.chooseBoon(owned, 'pyre_heart'); owned = P.chooseBoon(owned, 'pyre_heart'); owned = P.chooseBoon(owned, 'pyre_heart');
    expect(owned).toEqual([{ id: 'pyre_heart', level: 3 }]);
    expect(P.resolveBoon(owned[0]).stats.emberDamagePct).toBe(35);
    expect(P.resolveBoon({ id: 'kindled_edge', level: 1 }).procs[0]).toMatchObject({ trigger: 'light_hit', status: 'burn', stacks: 1 });
  });
});

describe('gun unlocks & forge', () => {
  it('scatter cannon / void lance unlock via tree; rifle is default', () => {
    const p = defaultProfile(); p.wallet.shards = 500;
    expect(P.canUnlockWeapon(p, 'ember_rifle').reason).toBe('owned');
    expect(P.canUnlockWeapon(p, 'scatter_cannon').ok).toBe(false);
    p.hub.stage = 1; expect(P.unlockWeapon(p, 'scatter_cannon').ok).toBe(true);
    expect(P.canUnlockWeapon(p, 'void_lance').ok).toBe(false);
    p.hub.stage = 2; expect(P.unlockWeapon(p, 'void_lance').ok).toBe(true);
  });
  it('forge upgrade/reroll keeps gun affix gating', () => {
    const w = { scrip: 1e6, shards: 1e6, ash: 1e6, alloy: 1e6, prism: 1e6 }; const rng = new RNG(11);
    for (const baseId of ['ember_rifle', 'scatter_cannon', 'void_lance', 'ember_glaive']) {
      const it = createItem({ baseId, rarity: 'common', level: 12 });
      P.forgeUpgradeRarity(it, w, rng); P.forgeUpgradeRarity(it, w, rng); P.forgeUpgradeRarity(it, w, rng);
      for (let i = 0; i < 30; i++) P.forgeReroll(it, i % 3, w, rng);
      expect(it.affixes).toHaveLength(3);
      for (const a of it.affixes) { const d = getAffix(a.id); if (d.baseTags) expect(d.baseTags.some((t) => (baseId === 'ember_glaive' ? [] : ['gun', 'mag', 'pellets', 'beam']).includes(t))).toBe(true); }
      if (baseId === 'ember_glaive') expect(it.affixes.some((a) => getAffix(a.id).baseTags)).toBe(false);
      expect(P.forgeLevelUp(it, w).ok).toBe(true);
    }
  });
});
