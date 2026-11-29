import { describe, it, expect } from 'vitest';
import { createHarness, openArena, pillarArena } from '../src/game/enemies/harness.js';
import { EncounterDirector, ENEMY_DEFS } from '../src/game/enemies/index.js';

describe('EncounterDirector', () => {
  it('compositions respect budget, caps and planet/depth gating; budgets escalate', () => {
    const h = createHarness({ map: openArena(30, 30) });
    const d0 = new EncounterDirector(h.world, { depth: 0, seed: 1 });
    const d5 = new EncounterDirector(h.world, { depth: 5, intensity: 0.8, seed: 1 });
    expect(d5.budget()).toBeGreaterThan(d0.budget());
    for (let i = 0; i < 20; i++) {
      const c = d0.compose(d0.budget(), i % 3); const cost = c.reduce((s, x) => s + ENEMY_DEFS[x.type].cost, 0);
      expect(cost).toBeLessThanOrEqual(d0.budget() + 0.5 + 1e-9);
      expect(c.some((x) => x.type === 'brute' || x.type === 'sentinel')).toBe(false); // minDepth 1
    }
    const big = d5.compose(d5.budget(), 2); expect(big.length).toBeGreaterThan(3);
    expect(big.filter((x) => x.type === 'brute').length).toBeLessThanOrEqual(2);
  });
  it('spawns are telegraphed, walkable and away from the player; waves run to encounter:clear', () => {
    const h = createHarness({ map: pillarArena(32, 32, 3, 0.05), seed: 3, godMode: true });
    const dir = new EncounterDirector(h.world, { depth: 2, intensity: 0.3, waves: 2, room: { id: 'r1' }, seed: 3 }).start();
    const tel = h.log.filter((l) => l.type === 'telegraph' && l.p.attackId === 'spawn');
    expect(tel.length).toBeGreaterThan(2);
    for (const t of tel) { const s = t.p.shape; expect(Math.hypot(s.x - h.player.pos.x, s.z - h.player.pos.z)).toBeGreaterThanOrEqual(6.5 * 0.5); expect(h.col.overlaps(s.x, s.z, 0.9)).toBe(false); expect(t.p.duration).toBeGreaterThanOrEqual(0.9); }
    h.run(70); expect(h.sys.aliveCount()).toBeGreaterThan(0);
    // kill everything repeatedly until clear
    for (let i = 0; i < 120 && !dir.done; i++) { h.run(30); for (const e of h.sys.list) if (e.alive && e.state !== 'spawn') e.takeHit({ damage: 9999, dir: { x: 1, z: 0 }, tags: ['trueDamage'] }); }
    expect(dir.done).toBe(true); expect(dir.log.length).toBe(2);
    expect(h.counts['encounter:clear']).toBe(1); expect(h.counts['room:clear']).toBe(1);
  });
  it('is deterministic for a seed', () => {
    const run = () => { const h = createHarness({ map: openArena(30, 30), seed: 9 }); const d = new EncounterDirector(h.world, { depth: 3, seed: 9 }).start(); h.run(300); return JSON.stringify([d.log, h.sys.list.map((e) => [e.type, e.pos.x.toFixed(3), e.pos.z.toFixed(3)])]); };
    expect(run()).toBe(run());
  });
});
