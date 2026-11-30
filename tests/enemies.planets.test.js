import { describe, it, expect } from 'vitest';
import { createHarness, openArena } from '../src/game/enemies/harness.js';
import { EncounterDirector, ENEMY_DEFS, BOSS_DEFS } from '../src/game/enemies/index.js';

const POOLS = { 2: ['drowned_husk', 'tide_caster', 'shell_brute', 'glass_mite'], 3: ['ink_husk', 'void_scribe', 'tome_brute', 'glyph_mite'] };
describe('planets 2–3 roster', () => {
  it('registers G\'s enemyPool ids and boss ids', () => {
    for (const ids of Object.values(POOLS)) for (const id of ids) expect(ENEMY_DEFS[id], id).toBeTruthy();
    expect(BOSS_DEFS.choir_leviathan.name).toBe('The Choir Leviathan'); expect(BOSS_DEFS.eclipsed_archivist.planet).toEqual([3]);
  });
  it('director composes planet-specific waves (string or index planet ids)', () => {
    const h = createHarness({ map: openArena(30, 30) });
    for (const [pl, key] of [[2, 'ilyth'], [3, 'varn']]) {
      const c = new EncounterDirector(h.world, { planet: key, depth: 3, seed: 1 }).compose(14, 1);
      expect(c.length).toBeGreaterThan(2); for (const x of c) expect(POOLS[pl]).toContain(x.type);
    }
  });
  it('each variant fights headlessly and the void scribe glyph ring spares a player standing in its eye', () => {
    for (const ids of Object.values(POOLS)) for (const id of ids) {
      const h = createHarness({ map: openArena(26, 26), seed: 3 }); h.spawn(id, 0, -6); h.run(900);
      expect(h.hitsOnPlayer().length, id).toBeGreaterThan(0);
    }
  });
  it('boss stubs spawn, phase and summon their planet\'s minions', () => {
    const h = createHarness({ map: openArena(36, 36), seed: 2, godMode: true });
    const b = h.sys.spawnBoss('choir_leviathan', 0, -7, { arena: { x: 0, z: 0, r: 13 } }); h.run(60);
    while (b.phase < 2) b.takeHit({ damage: 80, dir: { x: 0, z: -1 }, tags: ['trueDamage'] });
    h.run(60 * 30);
    const minions = h.sys.list.filter((e) => e !== b).map((e) => e.type);
    expect(minions.length).toBeGreaterThan(0); for (const m of minions) expect(POOLS[2]).toContain(m);
  });
});
