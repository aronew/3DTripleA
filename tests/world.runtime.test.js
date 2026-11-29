import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { generateDungeon } from '../src/world/generator.js';
import { buildDungeon, buildCollision, LightPool, MAX_POOL_LIGHTS } from '../src/world/build.js';
import { MapState, mapCellClass } from '../src/world/mapState.js';
import { HazardSystem } from '../src/world/hazards.js';
import { getPlanet, PLANET_IDS } from '../src/world/planets.js';
import { T, CELL, isWalkableTile } from '../src/world/tiles.js';

const gen = (seed = 5, planet = 'kharon', depth = 2) => generateDungeon({ seed, planet, depth, log: null });

describe('collision from layout', () => {
  it('walls/void/pits solid, walkable tiles open, pillars become circles', () => {
    const L = gen(); const col = buildCollision(L);
    for (let i = 0; i < L.tiles.length; i++) {
      const t = L.tiles[i], x = i % L.width, z = (i / L.width) | 0;
      if (isWalkableTile(t) || t === T.PILLAR) expect(col.isSolidCell(x, z)).toBe(false);
      else expect(col.isSolidCell(x, z)).toBe(true);
      if (t === T.PIT) expect(col.hazard[i]).toBe(1);
    }
    const pillars = L.tiles.reduce((n, t) => n + (t === T.PILLAR ? 1 : 0), 0);
    expect(col.circles.filter((c) => c.pillar).length).toBe(pillars);
    const [sx, sz] = L.start.pos; expect(col.isWalkable(sx, sz, 0.4)).toBe(true);
  });
});

describe('buildDungeon (node, fallback materials)', () => {
  for (const planet of PLANET_IDS) it(`${planet}: builds, locks/unlocks doors, breaks secret walls, disposes`, () => {
    const L = gen(11, planet, 2); const b = buildDungeon(L, {}, {});
    expect(b.group.children.length).toBe(L.rooms.length + 2); // rooms + lights + abyss
    expect(b.lights.lights.length).toBeLessThanOrEqual(MAX_POOL_LIGHTS);
    // every combat room has gates on all its doors; locking makes door cells solid
    const room = L.rooms.find((r) => r.type === 'combat' && r.onMain);
    const ds = b.doors.filter((d) => d.room === room.id); expect(ds.length).toBe(room.doors.length);
    b.setRoomLocked(room.id, true); for (const d of ds) for (const [x, y] of d.cells) expect(b.collision.isSolidCell(x, y)).toBe(true);
    b.setRoomLocked(room.id, false); for (const d of ds) for (const [x, y] of d.cells) expect(b.collision.isSolidCell(x, y)).toBe(false);
    // exit annex door is boss-locked until unlockBossDoors
    const exitDoors = b.doors.filter((d) => d.lockedBy === 'boss'); expect(exitDoors.length).toBe(2);
    for (const d of exitDoors) expect(b.collision.isSolidCell(...d.cells[0])).toBe(true);
    b.unlockBossDoors(); for (const d of exitDoors) expect(b.collision.isSolidCell(...d.cells[0])).toBe(false);
    // secret walls are solid until broken
    expect(b.breakables.length).toBeGreaterThan(0); const br = b.breakables[0];
    expect(b.collision.isSolidCell(...br.cells[0])).toBe(true); expect(b.breakWall(br)).toBe(true); expect(b.collision.isSolidCell(...br.cells[0])).toBe(false); expect(b.breakWall(br)).toBe(false);
    // interactables: shrine(s), chests, portal, breakables
    const kinds = new Set(b.interactables.map((i) => i.kind)); expect(kinds.has('portal')).toBe(true); expect(kinds.has('vault_chest')).toBe(true);
    // room culling
    b.update(0.016, ...L.start.pos); const vis = b.rooms.filter((r) => r.group.visible).length; expect(vis).toBeGreaterThan(0); expect(vis).toBeLessThan(L.rooms.length);
    b.dispose();
  });
  it('instanced floors: one draw per material per room (no per-tile meshes)', () => {
    const L = gen(3); const b = buildDungeon(L, {}, {});
    for (const r of b.rooms) { const inst = r.group.children.filter((c) => c.isInstancedMesh); const names = inst.map((c) => c.name); expect(new Set(names).size).toBe(names.length); }
    b.dispose();
  });
});

describe('LightPool', () => {
  it('selects the nearest anchors, capped, deterministic, and never changes light count', () => {
    const anchors = Array.from({ length: 40 }, (_, i) => ({ pos: [i * 3, 0], color: 0xffffff, intensity: 3, distance: 8 }));
    expect(LightPool.nearest(anchors, 0, 0, 6)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(LightPool.nearest(anchors, 60, 0, 3)).toEqual([20, 19, 21]);
    const scene = new THREE.Scene(); const pool = new LightPool(scene, anchors, { size: 20 });
    expect(pool.lights.length).toBe(MAX_POOL_LIGHTS);
    for (let k = 0; k < 30; k++) pool.update(0.05, 30, 0, k * 0.05);
    const lit = pool.lights.filter((l) => l.intensity > 0.5); expect(lit.length).toBeGreaterThan(0);
    for (const l of lit) expect(Math.abs(l.position.x - 30)).toBeLessThan(15);
    pool.update(-5, 30, 0); for (const l of pool.lights) expect(l.intensity).toBeGreaterThanOrEqual(0);
    expect(scene.children.length).toBe(MAX_POOL_LIGHTS);
  });
});

describe('MapState (fog of war)', () => {
  it('reveals rooms on visit, tracks clears, revealAll', () => {
    const L = gen(); const m = new MapState(L);
    expect(m.getMapState().rooms.every((r) => !r.explored)).toBe(true);
    expect(m.visit(...L.start.pos)).toBe(L.startRoom);
    const s = m.getMapState(); expect(s.rooms[L.startRoom].explored).toBe(true); expect(s.rooms[L.startRoom].current).toBe(true);
    const [sx, sz] = L.start.cell; expect(mapCellClass(s, sz * L.width + sx)).toBe(1);
    expect(s.markers.every((mk) => s.rooms[mk.room].explored)).toBe(true);
    const combat = L.rooms.find((r) => r.encounter); expect(s.rooms[combat.id].cleared).toBe(false); m.setCleared(combat.id); expect(m.getMapState().rooms[combat.id].cleared).toBe(true);
    m.revealAll(); expect(m.getMapState().rooms.every((r) => r.explored)).toBe(true); expect(m.exploredFraction()).toBe(1);
  });
});

describe('HazardSystem', () => {
  it('tile hazards tick DoT; point hazards telegraph then hit within radius', () => {
    let L = null; for (let s = 1; s < 50 && !L; s++) { const c = gen(s, 'ilyth', 2); if (c.hazards.some((h) => h.kind === 'point') && c.hazards.some((h) => h.kind === 'tiles')) L = c; }
    expect(L).not.toBeNull();
    const events = []; const bus = { emit: (t, p) => events.push([t, p]) };
    const hz = new HazardSystem(L, getPlanet('ilyth'), { events: bus });
    const tileH = L.hazards.find((h) => h.kind === 'tiles'); const point = L.hazards.find((h) => h.kind === 'point');
    const hits = []; const mk = (x, z) => ({ id: 'p' + x, pos: { x, z }, radius: 0.4, alive: true, takeHit: (h) => { hits.push(h); return {}; } });
    const onTile = mk((tileH.cells[0][0] + 0.5) * CELL, (tileH.cells[0][1] + 0.5) * CELL); const onPoint = mk(point.pos[0] + 0.5, point.pos[1]);
    for (let i = 0; i < 60 * 6; i++) hz.fixedUpdate(1 / 60, [onTile, onPoint]);
    expect(hits.some((h) => h.tags.includes('shock_pool'))).toBe(true);
    expect(hits.some((h) => h.tags.includes('arc_pylon'))).toBe(true);
    expect(events.some(([t, p]) => t === 'telegraph' && p.hazard === 'arc_pylon')).toBe(true);
    const tTele = events.findIndex(([t]) => t === 'telegraph'), tPulse = events.findIndex(([t]) => t === 'hazard:pulse'); expect(tTele).toBeLessThan(tPulse);
  });
});
