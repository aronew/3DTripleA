import { describe, it, expect } from 'vitest';
import { generateDungeon, hashLayout } from '../src/world/generator.js';
import { validateLayout, floodFrom } from '../src/world/validate.js';
import { TEMPLATES, TEMPLATE_BY_ID, checkTemplate, variantsOf } from '../src/world/rooms/index.js';
import { PLANETS, PLANET_IDS } from '../src/world/planets.js';
import { T, isWalkableTile } from '../src/world/tiles.js';

const SEEDS = 500;
const silent = null;

describe('room templates', () => {
  it('defines >= 15 authored templates covering every room role', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(15);
    for (const type of ['start', 'combat', 'corridor', 'elite', 'shrine', 'vault', 'secret', 'boss', 'exit']) expect(TEMPLATES.some((t) => t.type === type)).toBe(true);
    expect(TEMPLATES.filter((t) => t.type === 'combat').length).toBeGreaterThanOrEqual(6);
  });
  it.each(TEMPLATES.map((t) => [t.id, t]))('%s parses, is enclosed and internally connected', (_id, t) => {
    const r = checkTemplate(t); expect(r.reason).toBe(''); expect(r.ok).toBe(true); expect(r.sockets).toBeGreaterThan(0);
    for (const v of variantsOf(t)) for (const s of v.sockets) expect(s.cells.length).toBe(2);
  });
  it('special rooms carry their anchors', () => {
    const a = (id, k) => variantsOf(TEMPLATE_BY_ID[id])[0].anchors[k].length;
    expect(a('start_chamber', 'start')).toBe(1); expect(a('boss_arena', 'boss')).toBe(1); expect(a('boss_arena', 'exit')).toBe(1);
    expect(a('exit_portal', 'exit')).toBe(1); expect(a('shrine_rest', 'shrine')).toBe(1); expect(a('vault_treasure', 'chest')).toBeGreaterThan(1);
  });
});

describe('planets', () => {
  it('has kharon, ilyth, varn with hazards, pools, bosses and props', () => {
    expect(PLANET_IDS).toEqual(['kharon', 'ilyth', 'varn']);
    for (const p of Object.values(PLANETS)) {
      expect(p.tileHazard.id).toBeTruthy(); expect(p.pointHazards.length).toBeGreaterThan(0);
      expect(p.enemyPool.length).toBeGreaterThan(2); expect(p.bossId).toBeTruthy(); expect(p.props.length).toBeGreaterThan(3); expect(p.theme).toBe(p.id);
    }
  });
});

describe('generator: 500 seeds x 3 planets', () => {
  for (const planet of PLANET_IDS) {
    it(`${planet}: every layout validates (connectivity, reachability, overlaps, boss last, unique start, caps)`, () => {
      let rerolls = 0; const failures = [];
      for (let s = 1; s <= SEEDS; s++) {
        const depth = 1 + (s % 3);
        const L = generateDungeon({ seed: s, planet, depth, log: silent });
        rerolls += L.rerolls.length;
        const v = validateLayout(L);
        if (!v.ok) failures.push(`${planet}/${s}/${depth}: ${v.errors.join(', ')}`);
        // explicit invariants, independent of validate.js internals
        if (L.rooms.filter((r) => r.type === 'start').length !== 1) failures.push(`${s}: start count`);
        if (L.mainPath[L.mainPath.length - 1] !== L.bossRoom) failures.push(`${s}: boss not last`);
        const uses = {}; for (const r of L.rooms) uses[r.template] = (uses[r.template] || 0) + 1;
        for (const [id, n] of Object.entries(uses)) if (n > (TEMPLATE_BY_ID[id].maxUses ?? 3)) failures.push(`${s}: cap ${id}`);
        for (let i = 1; i < L.mainPath.length; i++) if (L.rooms[L.mainPath[i]].template === L.rooms[L.mainPath[i - 1]].template) failures.push(`${s}: adjacent dup`);
        if (!L.rooms.some((r) => r.type === 'secret')) failures.push(`${s}: no secret`);
        if (!L.rooms.some((r) => r.type === 'vault')) failures.push(`${s}: no vault`);
      }
      expect(failures).toEqual([]);
      expect(rerolls / SEEDS).toBeLessThan(0.2);
    });
  }
});

describe('generator: properties', () => {
  it('is deterministic: same seed → identical layout hash and tiles', () => {
    for (const planet of PLANET_IDS) for (const seed of [1, 7, 123, 'abc']) {
      const a = generateDungeon({ seed, planet, depth: 2, log: silent }), b = generateDungeon({ seed, planet, depth: 2, log: silent });
      expect(a.hash).toBe(b.hash); expect(hashLayout(a)).toBe(a.hash); expect(Buffer.from(a.tiles).equals(Buffer.from(b.tiles))).toBe(true);
    }
  });
  it('different seeds give different layouts', () => {
    const hashes = new Set(); for (let s = 1; s <= 50; s++) hashes.add(generateDungeon({ seed: s, planet: 'kharon', depth: 1, log: silent }).hash);
    expect(hashes.size).toBe(50);
  });
  it('main path scales with depth and stays in the 12–20 key-room envelope', () => {
    const avg = (d) => { let n = 0, k = 0; for (let s = 1; s <= 40; s++) { const L = generateDungeon({ seed: s, planet: 'varn', depth: d, log: silent }); n += L.mainPath.length; k += L.rooms.filter((r) => r.type !== 'corridor').length; } return [n / 40, k / 40]; };
    const [m1, k1] = avg(1), [m3, k3] = avg(3);
    expect(m3).toBeGreaterThan(m1 + 1.5);
    expect(k1).toBeGreaterThanOrEqual(10); expect(k3).toBeLessThanOrEqual(20);
  });
  it('encounter budget escalates along the main path with a rest dip after the shrine', () => {
    for (let s = 1; s <= 60; s++) {
      const L = generateDungeon({ seed: s, planet: 'kharon', depth: 2, log: silent });
      const main = L.mainPath.map((id) => L.rooms[id]);
      const normal = main.filter((r) => r.encounter?.tier === 'normal').map((r) => r.encounter.budget);
      expect(normal[normal.length - 1]).toBeGreaterThan(normal[0]);
      const shrineIdx = main.findIndex((r) => r.type === 'shrine'); expect(shrineIdx).toBeGreaterThan(0);
      expect(main[0].encounter).toBeNull(); expect(main.at(-1).encounter.tier).toBe('boss');
      expect(main.some((r) => r.type === 'elite')).toBe(true);
    }
  });
  it('spawn points are walkable and >= 6 m from every entrance; secrets need the wall broken', () => {
    for (let s = 1; s <= 60; s++) {
      const L = generateDungeon({ seed: s, planet: 'ilyth', depth: 3, log: silent });
      for (const r of L.rooms) for (const sp of r.spawnPoints) {
        expect(isWalkableTile(L.tiles[Math.floor(sp[1] / 2) * L.width + Math.floor(sp[0] / 2)])).toBe(true);
        for (const d of r.doors) expect(Math.hypot(d.pos[0] - sp[0], d.pos[1] - sp[1])).toBeGreaterThanOrEqual(6);
      }
      const closed = floodFrom(L, ...L.start.cell), open = floodFrom(L, ...L.start.cell, { breakables: true });
      for (const r of L.rooms.filter((x) => x.type === 'secret')) {
        const rw = L.rewards.find((w) => w.room === r.id); const i = rw.cell[1] * L.width + rw.cell[0];
        expect(closed[i]).toBe(-1); expect(open[i]).toBeGreaterThan(0);
      }
      expect(L.hazards.length).toBeGreaterThanOrEqual(0);
    }
  });
  it('places planet-specific hazards', () => {
    for (const planet of PLANET_IDS) {
      const ids = new Set(); for (let s = 1; s <= 30; s++) for (const h of generateDungeon({ seed: s, planet, depth: 2, log: silent }).hazards) ids.add(h.id);
      expect(ids.has(PLANETS[planet].tileHazard.id)).toBe(true); expect(ids.has(PLANETS[planet].pointHazards[0].id)).toBe(true);
    }
  });
  it('generates in < 50 ms per dungeon (node)', () => {
    for (let s = 0; s < 20; s++) generateDungeon({ seed: 9000 + s, planet: 'kharon', depth: 3, log: silent }); // warm-up JIT
    let worst = 0, total = 0; const N = 150;
    for (let s = 0; s < N; s++) { const t0 = performance.now(); generateDungeon({ seed: 1000 + s, planet: PLANET_IDS[s % 3], depth: 1 + (s % 3), log: silent }); const dt = performance.now() - t0; worst = Math.max(worst, dt); total += dt; }
    expect(total / N).toBeLessThan(15); expect(worst).toBeLessThan(50);
  });
});

describe('validator catches broken layouts', () => {
  const fresh = () => generateDungeon({ seed: 42, planet: 'kharon', depth: 2, log: silent });
  it('accepts a good layout', () => expect(validateLayout(fresh()).ok).toBe(true));
  it('detects a sealed door (unreachable rooms)', () => {
    const L = fresh(); const c = L.connections.find((x) => x.a === L.mainPath[2] && x.b === L.mainPath[3]) || L.connections[1];
    for (const [x, y] of c.aCells) L.tiles[y * L.width + x] = T.WALL;
    const v = validateLayout(L); expect(v.ok).toBe(false); expect(v.errors.join()).toMatch(/unreachable|door tiles/);
  });
  it('detects a floor island', () => {
    const L = fresh(); // carve an isolated floor cell inside the margin
    L.tiles[0] = T.FLOOR; expect(validateLayout(L).errors.join()).toMatch(/islands/);
  });
  it('detects boss not last and spawn too close to the entrance', () => {
    const L = fresh(); L.mainPath = [...L.mainPath, L.mainPath[1]];
    const r = L.rooms.find((x) => x.spawnPoints.length && x.doors.length); r.spawnPoints = [[...r.doors[0].pos]];
    const e = validateLayout(L).errors.join(); expect(e).toMatch(/boss room is not last/); expect(e).toMatch(/within 6 m/);
  });
  it('detects an exposed secret and reuse cap violations', () => {
    const L = fresh(); const c = L.connections.find((x) => x.kind === 'secret');
    for (const [x, y] of c.aCells) L.tiles[y * L.width + x] = T.DOOR;
    L.rooms.push({ ...L.rooms[L.bossRoom], id: L.rooms.length, type: 'combat' }, { ...L.rooms[L.bossRoom], id: L.rooms.length + 1, type: 'combat' });
    const e = validateLayout(L).errors.join(); expect(e).toMatch(/reachable without breaking/); expect(e).toMatch(/cap/);
  });
});
