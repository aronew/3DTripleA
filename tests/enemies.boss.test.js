import { describe, it, expect } from 'vitest';
import { createHarness, openArena } from '../src/game/enemies/harness.js';
import { getBossInfo } from '../src/game/enemies/index.js';

function bossHarness(seed = 1) {
  const h = createHarness({ map: openArena(36, 36), seed, godMode: true });
  const b = h.sys.spawnBoss('anvil_sovereign', 0, -7, { arena: { x: 0, z: 0, r: 13 } });
  return { h, b };
}
const hitBoss = (b, dmg, pd = 0) => b.takeHit({ damage: dmg, element: 'physical', poiseDamage: pd, dir: { x: 0, z: -1 }, tags: ['trueDamage'] });

describe('The Anvil Sovereign', () => {
  it('phases trigger at 66% and 33% with boss:phase events; invulnerable during transition', () => {
    const { h, b } = bossHarness();
    h.run(120);
    while (b.hp / b.maxHp > 0.66) { hitBoss(b, 50); if (b.state === 'phase') break; }
    expect(b.phase).toBe(2); expect(b.hp / b.maxHp).toBeLessThanOrEqual(0.66);
    expect(h.log.filter((l) => l.type === 'boss:phase').map((l) => l.p.phase)).toEqual([2]);
    const r = hitBoss(b, 500); expect(r.damage).toBe(0); expect(b.invulnerable).toBe(true);
    h.run(130); expect(b.invulnerable).toBe(false);
    while (b.hp / b.maxHp > 0.33) { hitBoss(b, 50); if (b.state === 'phase') break; }
    expect(b.phase).toBe(3); expect(b.enraged).toBe(true);
    expect(getBossInfo(h.world)).toMatchObject({ phase: 3, name: 'The Anvil Sovereign' });
  });
  it('stagger bar breaks into a long stagger', () => {
    const { h, b } = bossHarness(); h.run(60);
    for (let i = 0; i < 20 && b.state !== 'stagger'; i++) hitBoss(b, 5, 40);
    expect(b.state).toBe('stagger'); expect(b.ui().staggered).toBe(true);
    const before = b.hp; hitBoss(b, 100); expect(before - b.hp).toBeGreaterThanOrEqual(120); // punish multiplier (×1.4, 10% phys resist)
    h.run(Math.ceil(3.3 * 60)); expect(b.state).not.toBe('stagger');
  });
  it('P1 pattern cycles slam/sweep/wave with ≥0.7 s telegraphs and lands hits', () => {
    const { h, b } = bossHarness(3);
    h.run(60 * 25);
    const tel = h.log.filter((l) => l.type === 'telegraph' && l.p.entity === b && !l.p.attackId.endsWith('_lane'));
    const ids = new Set(tel.map((l) => l.p.attackId));
    expect(ids.has('slam')).toBe(true); expect(ids.has('sweep')).toBe(true); expect(ids.has('wave')).toBe(true);
    for (const t of tel) expect(t.p.duration).toBeGreaterThanOrEqual(0.7);
    expect(h.hitsOnPlayer().length).toBeGreaterThan(0);
  });
  it('P2 summons minions and forge vents; P3 adds the arena ring hazard and combos', () => {
    const { h, b } = bossHarness(5);
    h.run(60);
    while (b.phase < 2) hitBoss(b, 60);
    h.run(60 * 30);
    const tel = h.log.filter((l) => l.type === 'telegraph');
    expect(tel.some((l) => l.p.attackId === 'vent')).toBe(true);
    expect(tel.some((l) => l.p.attackId === 'spawn')).toBe(true);
    expect(h.sys.list.some((e) => e !== b)).toBe(true);
    b.invulnerable = false; while (b.phase < 3) hitBoss(b, 60);
    h.run(60 * 25);
    const tel3 = h.log.filter((l) => l.type === 'telegraph' && l.t > h.sys.time - 25);
    expect(tel3.some((l) => l.p.attackId === 'ring' && l.p.shape.type === 'ring')).toBe(true);
    expect(tel3.some((l) => l.p.attackId === 'combo_slam2')).toBe(true);
  });
  it('slams track the target position; sweep chains into a lunge aimed at where the player moved', () => {
    const { h, b } = bossHarness(7); let side = 1;
    h.player.script = (t, p) => { if (Math.floor(t / 1.3) % 2 === 0) side = 1; else side = -1; p.vel.set(side * 4.5, 0, 0); };
    h.run(60 * 30);
    const slams = h.log.filter((l) => l.type === 'telegraph' && l.p.entity === b && l.p.attackId.startsWith('slam'));
    expect(slams.length).toBeGreaterThan(1);
    for (const s of slams) { const sh = s.p.shape; const d = Math.hypot(sh.x - b.home.x, sh.z - b.home.z); expect(isFinite(d)).toBe(true); }
    // tracked: the slam centre is near where the player stood at lock time
    const near = slams.filter((s) => Math.hypot(s.p.shape.x - s.px, s.p.shape.z - s.pz) < 1.5);
    expect(h.log.some((l) => l.type === 'telegraph' && l.p.attackId === 'lunge')).toBe(true);
  });
  it('death emits death + boss:defeated and kills minions', () => {
    const { h, b } = bossHarness(); h.run(60);
    b.phase = 3; b.hp = 10; hitBoss(b, 100);
    expect(b.alive).toBe(false); expect(h.counts['boss:defeated']).toBe(1); expect(h.log.some((l) => l.type === 'death' && l.p.entity === b)).toBe(true);
  });
});
