import { describe, it, expect } from 'vitest';
import { initCombatant, computeDamage, applyHit, applyStatus, tickCombatant, effectiveArmor, moveMult, rollCrit, STATUS_DEFS, COMBAT, shockChainDamage } from '../src/game/combat/damage.js';
import { RNG } from '../src/core/rng.js';

const mk = (o = {}) => initCombatant({ facing: 0, ...o }, { hp: 100, maxPoise: 30, ...o });
const hit = (o = {}) => ({ damage: 10, element: 'physical', poiseDamage: 0, knockback: 0, dir: { x: 0, z: 1 }, hitstop: 0, ...o });

describe('damage rules', () => {
  it('applies base damage with no armor/resist', () => { const t = mk(); const r = applyHit(t, hit()); expect(r.damage).toBe(10); expect(t.hp).toBe(90); });
  it('armor reduces with K/(K+armor)', () => { expect(computeDamage(hit({ damage: 100 }), mk({ armor: 100 }))).toBe(50); });
  it('resist reduces per element and caps at 90%', () => {
    const t = mk({ resist: { ember: 0.5, arc: 2 } });
    expect(computeDamage(hit({ damage: 20, element: 'ember' }), t)).toBe(10);
    expect(computeDamage(hit({ damage: 100, element: 'arc' }), t)).toBe(10);
    expect(computeDamage(hit({ damage: 20, element: 'physical' }), t)).toBe(20);
  });
  it('crit multiplies', () => { expect(computeDamage(hit({ damage: 20, crit: true }), mk())).toBe(Math.round(20 * COMBAT.critMult)); });
  it('hit.critMult overrides and vsStatus multiplies only vs afflicted targets', () => {
    expect(computeDamage(hit({ damage: 20, crit: true, critMult: 1.5 }), mk())).toBe(30);
    const t = mk(); expect(computeDamage(hit({ damage: 20, vsStatus: { burn: 1.5 } }), t)).toBe(20);
    applyStatus(t, { id: 'burn' }); expect(computeDamage(hit({ damage: 20, vsStatus: { burn: 1.5 } }), t)).toBe(Math.round(20 * 1.5));
  });
  it('min damage is 1 for positive hits, 0 for zero hits', () => {
    expect(computeDamage(hit({ damage: 0.2 }), mk({ armor: 1000 }))).toBe(1); expect(computeDamage(hit({ damage: 0 }), mk())).toBe(0);
  });
  it('rollCrit is deterministic with RNG', () => {
    const a = new RNG(5), b = new RNG(5); const sa = [], sb = [];
    for (let i = 0; i < 20; i++) { sa.push(rollCrit(a, 0.3)); sb.push(rollCrit(b, 0.3)); }
    expect(sa).toEqual(sb); expect(rollCrit(new RNG(1), 0)).toBe(false);
  });
  it('i-frames: invulnerable target is evaded and untouched', () => {
    const t = mk(); t.invulnerable = true; const r = applyHit(t, hit({ poiseDamage: 50, status: { id: 'burn' } }));
    expect(r.evaded).toBe(true); expect(t.hp).toBe(100); expect(t.poise).toBe(30); expect(t.statuses.size).toBe(0);
  });
  it('godMode takes 0 damage but still reacts', () => { const t = mk(); t.godMode = true; const r = applyHit(t, hit({ poiseDamage: 40 })); expect(r.damage).toBe(0); expect(r.staggered).toBe(true); });
  it('kills at 0 hp', () => { const t = mk({ hp: 5 }); const r = applyHit(t, hit()); expect(r.killed).toBe(true); expect(t.alive).toBe(false); expect(t.hp).toBe(0); expect(applyHit(t, hit()).damage).toBe(0); });
  it('frontal guard blocks', () => {
    const t = mk(); t.facing = 0; t.guard = { halfAngle: 1.0, mult: 0.2 };
    // attacker in front (at +z) hitting toward -z
    const r = applyHit(t, hit({ damage: 50, dir: { x: 0, z: -1 } })); expect(r.blocked).toBe(true); expect(r.damage).toBe(10);
    const r2 = applyHit(t, hit({ damage: 50, dir: { x: 0, z: 1 } })); expect(r2.blocked).toBe(false); expect(r2.damage).toBe(50);
  });
});

describe('poise / stagger / knockback', () => {
  it('breaks poise → stagger, resets poise and sets staggerT', () => {
    const t = mk(); let r = applyHit(t, hit({ poiseDamage: 20 })); expect(r.staggered).toBe(false); expect(t.poise).toBe(10);
    r = applyHit(t, hit({ poiseDamage: 15 })); expect(r.staggered).toBe(true); expect(t.poise).toBe(30); expect(t.staggerT).toBeCloseTo(COMBAT.staggerTime);
  });
  it('super armor prevents stagger unless breaksArmor', () => {
    const t = mk(); t.superArmor = true;
    expect(applyHit(t, hit({ poiseDamage: 999 })).staggered).toBe(false);
    expect(applyHit(t, hit({ poiseDamage: 999, tags: ['breaksArmor'] })).staggered).toBe(true);
  });
  it('knockback scales by mass, super armor, stagger and clamps', () => {
    expect(applyHit(mk({ mass: 2 }), hit({ knockback: 8 })).knockback).toBeCloseTo(4);
    const sa = mk(); sa.superArmor = true; expect(applyHit(sa, hit({ knockback: 10 })).knockback).toBeCloseTo(10 * COMBAT.superArmorKnockMul);
    expect(applyHit(mk(), hit({ knockback: 10, poiseDamage: 99 })).knockback).toBeCloseTo(10 * COMBAT.staggerKnockMul);
    expect(applyHit(mk({ mass: 0.1 }), hit({ knockback: 100 })).knockback).toBe(COMBAT.maxKnockSpeed);
  });
  it('poise regenerates after delay', () => {
    const t = mk(); applyHit(t, hit({ poiseDamage: 20 }));
    tickCombatant(t, 1.0); expect(t.poise).toBe(10);
    for (let i = 0; i < 120; i++) tickCombatant(t, 1 / 60); // 2 s more → delay passed, regen running
    expect(t.poise).toBeGreaterThan(10);
    for (let i = 0; i < 600; i++) tickCombatant(t, 1 / 60); expect(t.poise).toBe(30);
  });
});

describe('statuses', () => {
  it('burn stacks (capped), refreshes, ticks DoT and expires', () => {
    const t = mk({ hp: 1000 });
    for (let i = 0; i < 8; i++) applyStatus(t, { id: 'burn' });
    expect(t.statuses.get('burn').stacks).toBe(STATUS_DEFS.burn.maxStacks);
    let total = 0; for (let i = 0; i < 60; i++) total += tickCombatant(t, 1 / 60); // 1 s
    expect(total).toBe(Math.round(STATUS_DEFS.burn.dps * 0.5 * 5) * 2);
    for (let i = 0; i < 60 * 3; i++) tickCombatant(t, 1 / 60);
    expect(t.statuses.has('burn')).toBe(false);
  });
  it('burn DoT can kill', () => { const t = mk({ hp: 3 }); applyStatus(t, { id: 'burn', stacks: 5 }); for (let i = 0; i < 60; i++) tickCombatant(t, 1 / 60); expect(t.alive).toBe(false); });
  it('hits apply their status unless blocked', () => {
    const t = mk(); const r = applyHit(t, hit({ element: 'arc', status: { id: 'shock', stacks: 2 } }));
    expect(r.status).toBe('shock'); expect(t.statuses.get('shock').stacks).toBe(2);
  });
  it('shock slows movement (floored)', () => { const t = mk(); expect(moveMult(t)).toBe(1); applyStatus(t, { id: 'shock', stacks: 3 }); expect(moveMult(t)).toBeCloseTo(1 - 3 * STATUS_DEFS.shock.slowPerStack); });
  it('corrode shreds armor and amplifies damage', () => {
    const t = mk({ armor: 30 }); const base = computeDamage(hit({ damage: 100 }), t);
    applyStatus(t, { id: 'corrode', stacks: 2 });
    expect(effectiveArmor(t)).toBe(30 - 2 * STATUS_DEFS.corrode.armorShred);
    expect(computeDamage(hit({ damage: 100 }), t)).toBeGreaterThan(base);
    applyStatus(t, { id: 'corrode', stacks: 9 }); expect(effectiveArmor(t)).toBe(0);
  });
  it('shock chain damage is a fraction', () => { expect(shockChainDamage(20)).toBe(Math.round(20 * STATUS_DEFS.shock.chainRatio)); expect(shockChainDamage(1)).toBe(1); });
  it('unknown status ignored', () => { const t = mk(); expect(applyStatus(t, { id: 'nope' })).toBe(null); });
});
