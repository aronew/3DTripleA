import { describe, it, expect } from 'vitest';
import { createItem } from '../src/meta/items.js';
import { createInventory, equip, unequip, addItem, computePlayerStats, equippedItems, compareItems, salvageItem, isFull, levelRequirement, describeItem } from '../src/meta/inventory.js';

const glaive = (id, extra = {}) => createItem({ id, baseId: 'ember_glaive', ...extra });

describe('inventory rules', () => {
  it('equip/unequip slot rules', () => {
    const inv = createInventory([glaive('g1'), createItem({ id: 'c1', baseId: 'warden_coat' })]);
    expect(inv.equipped.weapon).toBe('g1'); expect(inv.equipped.armor).toBe('c1');
    expect(unequip(inv, 'weapon').reason).toBe('weapon_required');
    expect(unequip(inv, 'armor').ok).toBe(true);
    expect(inv.equipped.armor).toBe(null);
    addItem(inv, glaive('g2', { level: 5 }));
    const r = equip(inv, 'g2'); expect(r.ok).toBe(true); expect(r.swapped).toBe('g1');
    expect(equip(inv, 'nope').ok).toBe(false);
  });
  it('rejects unimplemented bases and level requirements', () => {
    const inv = createInventory([glaive('g1')]);
    inv.items.push(createItem({ id: 's', baseId: 'void_scythe' }));
    expect(equip(inv, 's').reason).toBe('not_implemented');
    addItem(inv, glaive('hi', { level: 20 }));
    expect(levelRequirement(inv.items.at(-1))).toBe(16);
    expect(equip(inv, 'hi', { hunterLevel: 3 }).reason).toBe('level');
  });
  it('capacity counts only pack items', () => {
    const inv = createInventory([glaive('g0')], 3);
    for (let i = 1; i <= 3; i++) expect(addItem(inv, glaive('x' + i)).ok).toBe(true);
    expect(isFull(inv)).toBe(true);
    expect(addItem(inv, glaive('x4')).reason).toBe('full');
  });
});

describe('computePlayerStats', () => {
  it('aggregates base, items, affixes, procs and boons', () => {
    const w = glaive('w', { rarity: 'rare', affixes: [{ id: 'dmg_pct', tier: 0, value: 10 }, { id: 'combo_ignite', tier: 1, value: 2 }] });
    const armor = createItem({ id: 'a', baseId: 'warden_coat', rarity: 'refined', affixes: [{ id: 'max_hp_pct', tier: 0, value: 5 }] });
    const charm = createItem({ id: 'c', baseId: 'ash_knot', rarity: 'refined', affixes: [{ id: 'crit_chance', tier: 0, value: 3 }] });
    const relic = createItem({ id: 'r', baseId: 'cinder_idol' });
    const s = computePlayerStats({}, { weapon: w, armor, charm, relic }, [{ id: 'pyre_heart', level: 2 }, { id: 'second_wind', level: 1 }, { stats: { damagePct: 5 } }]);
    expect(s.damageMult).toBeCloseTo(1.15);
    expect(s.maxHp).toBe(Math.round((100 + armor.stats.maxHp) * 1.05));
    expect(s.critChance).toBeCloseTo(0.05 + 0.03 + 0.03 + 0.05);
    expect(s.elementBonuses.ember).toBeCloseTo(1 + 0.08 + 0.25);
    expect(s.dashCharges).toBe(3);
    expect(s.armor).toBe(Math.round(armor.stats.armor));
    expect(s.weapon.damage).toBe(w.stats.damage);
    expect(s.weapon.element).toBe('ember');
    const p = s.procs.find((x) => x.id === 'combo_ignite'); expect(p.trigger).toBe('light_finisher'); expect(p.stacks).toBe(2); expect(p.status).toBe('burn');
    expect(s.tags.ember).toBeGreaterThan(0);
  });
  it('accepts an inventory and handles empty equipment', () => {
    const s0 = computePlayerStats({}, {}, []); expect(s0.maxHp).toBe(100); expect(s0.weapon).toBe(null); expect(s0.damageMult).toBe(1);
    const inv = createInventory([glaive('g')]); expect(computePlayerStats({}, inv).weapon.itemId).toBe('g');
  });
  it('same proc from two sources merges values', () => {
    const w = glaive('w', { rarity: 'rare', affixes: [{ id: 'burn_spread', tier: 0, value: 1 }] });
    const r = createItem({ id: 'r', baseId: 'warden_sigil', rarity: 'rare', affixes: [{ id: 'burn_spread', tier: 0, value: 2 }] });
    const s = computePlayerStats({}, { weapon: w, relic: r });
    expect(s.procs.filter((p) => p.id === 'burn_spread')).toHaveLength(1); expect(s.procs[0].targets).toBe(3);
  });
});

describe('comparison & salvage', () => {
  it('deltas, readable lines and verdict', () => {
    const cur = glaive('a', { level: 1 }); const cand = glaive('b', { level: 10, rarity: 'rare', affixes: [{ id: 'crit_damage', tier: 0, value: 12 }] });
    const c = compareItems(cand, cur);
    expect(c.verdict).toBe('better');
    const dmg = c.lines.find((l) => l.key === 'weapon.damage'); expect(dmg.delta).toBeGreaterThan(0); expect(dmg.better).toBe(true); expect(dmg.text).toMatch(/^\+.*Weapon damage/);
    expect(c.lines.find((l) => l.key === 'critDamage').text).toContain('12%');
    expect(compareItems(cur, cand).verdict).toBe('worse');
    expect(compareItems(cand, null).verdict).toBe('new');
    const procCand = glaive('p', { rarity: 'rare', affixes: [{ id: 'combo_ignite', tier: 0, value: 1 }] });
    expect(compareItems(procCand, cur).gainedEffects[0]).toMatch(/ignites/);
    expect(describeItem(cand).lines.length).toBeGreaterThan(3);
  });
  it('salvage gives materials and refuses equipped', () => {
    const inv = createInventory([glaive('g'), glaive('x', { rarity: 'rare', level: 10 })]);
    equip(inv, 'g'); expect(salvageItem(inv, 'g').reason).toBe('equipped');
    const r = salvageItem(inv, 'x'); expect(r.ok).toBe(true); expect(r.materials.alloy).toBe(3); expect(r.materials.ash).toBe(8);
    expect(inv.items).toHaveLength(1);
  });
});

describe('gun stats block', () => {
  it('aggregates gun affixes into stats.gun and weapon block carries archetype', () => {
    const rifle = createItem({ id: 'r', baseId: 'ember_rifle', rarity: 'mythic', affixes: [{ id: 'mag_size', tier: 0, value: 20 }, { id: 'reload_speed', tier: 0, value: 10 }, { id: 'pierce', tier: 0, value: 1 }] });
    const s = computePlayerStats({}, { weapon: rifle });
    expect(s.weapon).toMatchObject({ baseId: 'ember_rifle', archetype: 'rifle', element: 'ember', damage: rifle.stats.damage });
    expect(s.gun).toMatchObject({ magSizeMult: 1.2, reloadSpeed: 1.1, extraPierce: 1, extraPellets: 0, beamRampMult: 1, heatCapacityMult: 1, perfectReloadDamagePct: 0 });
    const lance = createItem({ id: 'l', baseId: 'void_lance', rarity: 'rare', affixes: [{ id: 'beam_ramp', tier: 0, value: 12 }, { id: 'vent_nova', tier: 0, value: 25 }] });
    const s2 = computePlayerStats({}, { weapon: lance });
    expect(s2.gun.beamRampMult).toBeCloseTo(1.12); expect(s2.procs[0]).toMatchObject({ trigger: 'overheat', effect: 'nova', damage: 25 });
    expect(computePlayerStats({}, {}).gun.magSizeMult).toBe(1);
  });
  it('compare shows gun stat lines', () => {
    const a = createItem({ id: 'a', baseId: 'scatter_cannon' });
    const b = createItem({ id: 'b', baseId: 'scatter_cannon', rarity: 'refined', affixes: [{ id: 'pellet_count', tier: 0, value: 1 }] });
    expect(compareItems(b, a).lines.find((l) => l.key === 'pellets').text).toBe('+1 Pellets');
  });
});
