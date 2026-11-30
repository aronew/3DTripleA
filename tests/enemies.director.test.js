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
      expect(c.some((x) => x.type === 'brute')).toBe(false); // minDepth 1 (0-based depth)
      expect(c.filter((x) => x.type === 'swarmling').length).toBeLessThanOrEqual(4);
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
  it('room caps: elite ≤ 2 waves / ≤ 14 enemies, normal ≤ 2 waves (G2-E)', () => {
    for (const elite of [true, false]) for (const depth of [0, 4, 8]) {
      const h = createHarness({ map: openArena(34, 34), seed: depth + 1, godMode: true });
      const d = new EncounterDirector(h.world, { depth, intensity: 0.9, waves: 4, seed: depth, room: { id: 'r', type: elite ? 'elite' : 'combat' } }).start();
      for (let i = 0; i < 200 && !d.done; i++) { h.run(30); for (const e of h.sys.list) if (e.alive && e.state !== 'spawn') e.takeHit({ damage: 9999, dir: { x: 1, z: 0 }, tags: ['trueDamage'] }); }
      const total = d.log.reduce((s, w) => s + w.placed, 0);
      expect(d.log.length).toBeLessThanOrEqual(2); expect(total).toBeLessThanOrEqual(elite ? 14 : 12);
      if (elite) expect(ENEMY_DEFS[d.log[0].comp[0]].elite).toBe(true);
    }
  });
  it('elite rooms always contain an elite, even on the first floor', () => {
    const h = createHarness({ map: openArena(30, 30) });
    for (let i = 0; i < 10; i++) { const d = new EncounterDirector(h.world, { depth: 0, seed: i, room: { id: 'r' + i, type: 'elite' } }); expect(d.compose(d.budget(), 0).some((x) => ENEMY_DEFS[x.type].elite)).toBe(true); }
  });
  it('compositions are seed-stable regardless of prior play (G1-11)', () => {
    const a = createHarness({ map: openArena(30, 30), seed: 1 }); a.sys.rng.next(); a.sys.rng.next();
    const b = createHarness({ map: openArena(30, 30), seed: 1 });
    const ca = new EncounterDirector(a.world, { depth: 2, seed: 'S', room: { id: 4 } }).compose(10, 0);
    const cb = new EncounterDirector(b.world, { depth: 2, seed: 'S', room: { id: 4 } }).compose(10, 0);
    expect(ca).toEqual(cb);
  });
  it('waits a ≥2 s rest beat after a wave drops to its last enemy', () => {
    const h = createHarness({ map: openArena(30, 30), seed: 2, godMode: true }); let waves = [];
    h.events.on('encounter:wave', (p) => waves.push(h.sys.time));
    new EncounterDirector(h.world, { depth: 0, waves: 2, seed: 2, compositions: [[{ type: 'husk' }, { type: 'husk' }], [{ type: 'husk' }]] }).start();
    h.run(90); const killT = h.sys.time; for (const e of h.sys.list) if (e.alive) { e.takeHit({ damage: 9999, dir: { x: 1, z: 0 }, tags: ['trueDamage'] }); break; }
    h.run(300); expect(waves.length).toBe(2); expect(waves[1] - killT).toBeGreaterThanOrEqual(2.0);
  });
  it('is deterministic for a seed', () => {
    const run = () => { const h = createHarness({ map: openArena(30, 30), seed: 9 }); const d = new EncounterDirector(h.world, { depth: 3, seed: 9 }).start(); h.run(300); return JSON.stringify([d.log, h.sys.list.map((e) => [e.type, e.pos.x.toFixed(3), e.pos.z.toFixed(3)])]); };
    expect(run()).toBe(run());
  });
});
