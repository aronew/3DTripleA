import { describe, it, expect } from 'vitest';
import { generateShop, priceOf, sellValue, PACING } from '../src/meta/economy.js';
import { createItem } from '../src/meta/items.js';
import { Meta } from '../src/meta/index.js';
import { memoryStorage } from '../src/meta/save.js';
import { HUB_STAGES, levelUpCost, WEAPON_UNLOCKS } from '../src/meta/progression.js';
import { salvageValue } from '../src/meta/inventory.js';

describe('shop', () => {
  it('deterministic per visit, changes between visits', () => {
    const a = generateShop('p', { visit: 1 }); const b = generateShop('p', { visit: 1 }); const c = generateShop('p', { visit: 2 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b)); expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
    expect(a.items).toHaveLength(4); expect(['weapon', 'sidearm']).toContain(a.items[0].item.slot);
    for (const e of a.items) expect(e.item.rarity).not.toBe('common');
    expect(generateShop('p', { extraSlots: 2 }).items).toHaveLength(6);
  });
  it('shop stocks gun primaries', () => {
    const seen = new Set();
    for (let v = 0; v < 40; v++) for (const e of generateShop('g', { visit: v, unlocked: ['scatter_cannon', 'void_lance'] }).items) seen.add(e.item.baseId);
    for (const g of ['ember_rifle', 'scatter_cannon', 'void_lance']) expect(seen.has(g)).toBe(true);
  });
  it('prices scale with rarity and level; sell < buy', () => {
    const lo = createItem({ baseId: 'ember_glaive', level: 1 }); const hi = createItem({ baseId: 'ember_glaive', level: 10, rarity: 'rare' });
    expect(priceOf(hi)).toBeGreaterThan(priceOf(lo)); expect(sellValue(hi)).toBeLessThan(priceOf(hi)); expect(sellValue(lo)).toBeGreaterThan(0);
  });
});

describe('pacing (simulated typical runs)', () => {
  const simulateRun = (meta, n) => {
    meta.startRun({ planet: 'kharon', seed: `pace${n}` });
    let depth = 0;
    const k = PACING.run1.kills;
    const seq = [...Array(k.fodder).fill('fodder'), ...Array(k.standard).fill('standard'), ...Array(k.elite).fill('elite')];
    seq.forEach((tier, i) => {
      meta.onEnemyKilled({ kind: 'enemy', team: 'enemy', tier });
      if (i % 5 === 4) { depth++; meta.events.emit('room:enter', { room: { depth } }); meta.events.emit('room:clear', { room: { depth } }); }
    });
    for (let c = 0; c < PACING.run1.chests; c++) meta.openChest();
  };
  it('run 1 lands within target ranges and enables first Forge upgrade', async () => {
    const { EventBus } = await import('../src/core/events.js');
    const results = [];
    for (let s = 0; s < 10; s++) {
      const meta = new Meta({ events: new EventBus() }, { storage: memoryStorage(), autoload: false, now: () => 0 });
      meta.newGame('0', `pace-seed-${s}`);
      simulateRun(meta, 0);
      const scrip = meta.run.scrip; const items = meta.run.loot.length;
      meta.endRun({ died: false });
      results.push({ shards: meta.wallet.shards, scrip, items, level: meta.hunterLevel });
      const ex = PACING.run1.expected;
      expect(meta.wallet.shards).toBeGreaterThanOrEqual(ex.shards[0]); expect(meta.wallet.shards).toBeLessThanOrEqual(ex.shards[1]);
      expect(scrip).toBeGreaterThanOrEqual(ex.scrip[0]); expect(scrip).toBeLessThanOrEqual(ex.scrip[1]);
      expect(meta.hunterLevel).toBeGreaterThanOrEqual(ex.hunterLevel[0]); expect(meta.hunterLevel).toBeLessThanOrEqual(ex.hunterLevel[1]);
      // first forge upgrade: rekindle stage 1 then level up the starter glaive after salvaging run loot
      expect(meta.rekindle().ok).toBe(true);
      for (const it of [...meta.inv.items]) if (!Object.values(meta.inv.equipped).includes(it.id)) meta.salvage(it.id);
      const cost = levelUpCost(meta.inv.items.find((i) => i.id === meta.inv.equipped.weapon));
      expect(meta.wallet.ash).toBeGreaterThanOrEqual(cost.ash);
      expect(meta.forgeLevelUp(meta.inv.equipped.weapon).ok).toBe(true);
    }
    expect(results.length).toBe(10);
  });
  it('tables are ordered sensibly', () => {
    expect(HUB_STAGES[1].cost.shards).toBeLessThan(WEAPON_UNLOCKS.riftbreaker_hammer.cost.shards);
    expect(salvageValue(createItem({ baseId: 'ember_glaive' })).ash * 3).toBeGreaterThanOrEqual(levelUpCost(createItem({ baseId: 'ember_glaive' })).ash);
  });
});
