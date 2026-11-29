import { describe, it, expect } from 'vitest';
import { RNG } from '../src/core/rng.js';
import { rollDrops, rollRarity, rarityWeights, generateItem, PITY_HARD, itemLevelFor, planetIndex, tierForEntity } from '../src/meta/loot.js';
import { RARITIES, RARITY_INFO, getBase } from '../src/meta/items.js';
import { getAffix, isValidAffix, eligibleAffixes, AFFIXES } from '../src/meta/affixes.js';

describe('loot determinism', () => {
  it('same seed → identical drops', () => {
    const a = []; const b = [];
    const r1 = new RNG('seed-42'); const r2 = new RNG('seed-42');
    for (let i = 0; i < 200; i++) { a.push(rollDrops(r1, { tier: 'elite', planet: 2, depth: 5 })); b.push(rollDrops(r2, { tier: 'elite', planet: 2, depth: 5 })); }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('different seed → different drops', () => {
    const x = JSON.stringify(rollDrops(new RNG('a'), { tier: 'boss' }));
    const y = JSON.stringify(rollDrops(new RNG('b'), { tier: 'boss' }));
    expect(x).not.toBe(y);
  });
});

describe('rarity distribution', () => {
  for (const ctx of [{ planet: 1, depth: 0 }, { planet: 3, depth: 15, luck: 20 }]) {
    it(`matches weights within tolerance over 10k rolls ${JSON.stringify(ctx)}`, () => {
      const w = rarityWeights(ctx); const tot = Object.values(w).reduce((s, v) => s + v, 0);
      const rng = new RNG(1234); const counts = Object.fromEntries(RARITIES.map((r) => [r, 0]));
      const N = 10000;
      for (let i = 0; i < N; i++) counts[rollRarity(rng, ctx)]++;
      for (const r of RARITIES) {
        const p = w[r] / tot; const sd = Math.sqrt(p * (1 - p) / N);
        expect(Math.abs(counts[r] / N - p)).toBeLessThan(Math.max(4 * sd, 0.002));
      }
    });
  }
  it('deeper/later planets & luck raise rare+ share', () => {
    const share = (c) => { const w = rarityWeights(c); const t = Object.values(w).reduce((s, v) => s + v, 0); return (w.rare + w.mythic + w.relic) / t; };
    expect(share({ planet: 2 })).toBeGreaterThan(share({ planet: 1 }));
    expect(share({ planet: 1, depth: 10 })).toBeGreaterThan(share({ planet: 1, depth: 0 }));
    expect(share({ luck: 30 })).toBeGreaterThan(share({ luck: 0 }));
  });
  it('bad-luck protection caps streaks without rare+', () => {
    const rng = new RNG(99); const pity = { sinceRare: 0 }; let streak = 0; let maxStreak = 0;
    for (let i = 0; i < 20000; i++) { const r = rollRarity(rng, { pity }); if (RARITY_INFO[r].rank >= 2) streak = 0; else maxStreak = Math.max(maxStreak, ++streak); }
    expect(maxStreak).toBeLessThanOrEqual(PITY_HARD);
  });
  it('boss drops are always rare+ and multiple', () => {
    const rng = new RNG(7);
    for (let i = 0; i < 300; i++) { const d = rollDrops(rng, { tier: 'boss', planet: 1 }); expect(d.items.length).toBe(2); for (const it of d.items) expect(RARITY_INFO[it.rarity].rank).toBeGreaterThanOrEqual(2); expect(d.shards).toBeGreaterThan(0); }
  });
});

describe('affix constraints', () => {
  const rng = new RNG('affix');
  const all = [];
  for (let i = 0; i < 3000; i++) all.push(generateItem(rng, { level: 1 + (i % 30), rarity: RARITIES[i % 5], unlocked: ['riftbreaker_hammer'] }));
  it('affix count matches rarity', () => { for (const it of all) expect(it.affixes.length).toBe(RARITY_INFO[it.rarity].affixes); });
  it('affixes valid for slot, within tier range, min rarity respected', () => {
    for (const it of all) for (const a of it.affixes) {
      expect(isValidAffix(a, it.slot)).toBe(true);
      const d = getAffix(a.id); expect(RARITY_INFO[it.rarity].rank).toBeGreaterThanOrEqual(RARITY_INFO[d.minRarity || 'common'].rank);
    }
  });
  it('no duplicate groups, proc cap, relic has signature', () => {
    for (const it of all) {
      const groups = it.affixes.map((a) => getAffix(a.id).group); expect(new Set(groups).size).toBe(groups.length);
      expect(it.affixes.filter((a) => getAffix(a.id).exclusive).length).toBeLessThanOrEqual(RARITY_INFO[it.rarity].maxProcs);
      if (it.rarity === 'relic') expect(it.affixes.some((a) => getAffix(a.id).signature)).toBe(true);
    }
  });
  it('only implemented & unlocked bases drop', () => {
    for (const it of all) { const b = getBase(it.baseId); expect(b.implemented).toBe(true); expect(['void_scythe', 'tide_chakram']).not.toContain(it.baseId); }
    const locked = []; const r2 = new RNG(3); for (let i = 0; i < 500; i++) locked.push(generateItem(r2, { slot: 'weapon' }));
    expect(locked.every((i) => i.baseId === 'ember_glaive')).toBe(true);
  });
  it('every affix has sane tables and play-changing procs exist', () => {
    for (const a of AFFIXES) { expect(a.tiers.length).toBeGreaterThan(0); for (const [lo, hi] of a.tiers) expect(lo).toBeLessThanOrEqual(hi); expect(a.slots.length).toBeGreaterThan(0); }
    expect(AFFIXES.filter((a) => a.kind === 'proc').length).toBeGreaterThanOrEqual(8);
    expect(eligibleAffixes('weapon', 'rare').length).toBeGreaterThan(5);
  });
  it('helpers', () => {
    expect(itemLevelFor(1, 0)).toBe(1); expect(itemLevelFor(2, 0)).toBe(11); expect(itemLevelFor(3, 100)).toBe(30);
    expect(planetIndex('ilyth')).toBe(2); expect(planetIndex(3)).toBe(3); expect(planetIndex('Hollow Sun')).toBe(3);
    expect(tierForEntity({ kind: 'boss' })).toBe('boss'); expect(tierForEntity({ kind: 'enemy', tier: 'elite' })).toBe('elite');
  });
});
