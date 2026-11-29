import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { RNG } from '../src/core/rng.js';
import { THEMES, getTheme } from '../src/art/env/themes.js';
import { buildArena } from '../src/art/env/arena.js';
import { selectPracticals } from '../src/art/env/lighting.js';
import { fbm, vnoise } from '../src/art/materials/textures.js';

describe('env: procedural textures', () => {
  it('periodic noise tiles seamlessly', () => {
    for (const v of [0.1, 0.37, 0.8]) { expect(fbm(0, v, 4, 4, 3)).toBeCloseTo(fbm(1, v, 4, 4, 3), 6); expect(vnoise(0, v * 8, 8, 1)).toBeCloseTo(vnoise(8, v * 8, 8, 1), 6); }
  });
});

describe('env: arena', () => {
  for (const id of Object.keys(THEMES)) {
    it(`builds within budget (${id})`, () => {
      const A = buildArena(THEMES[id], new RNG('lab:' + id));
      let meshes = 0, tris = 0;
      A.group.traverse((o) => { if (o.isMesh || o.isPoints) { meshes++; const g = o.geometry; const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3; tris += o.isPoints ? 0 : n * (o.isInstancedMesh ? o.count : 1); } });
      expect(meshes).toBeLessThanOrEqual(150);
      expect(tris).toBeLessThanOrEqual(400000);
      expect(A.colliders.length).toBeGreaterThan(8);
      const inB = (p) => p.x > A.bounds.minX && p.x < A.bounds.maxX && p.z > A.bounds.minZ && p.z < A.bounds.maxZ;
      expect(inB(A.spawnPoints.player)).toBe(true);
      for (const e of A.spawnPoints.enemies) expect(inB(e)).toBe(true);
      // spawn points never inside a circular collider
      for (const p of [A.spawnPoints.player, ...A.spawnPoints.enemies]) for (const c of A.colliders) if (c.r) expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeGreaterThan(c.r + 0.4);
      expect(A.occluders.every((o) => o.userData.occluder)).toBe(true);
      A.update(1 / 60); A.dispose();
    });
  }
  it('deterministic for a seed', () => {
    const a = buildArena(THEMES.kharon, new RNG('x')), b = buildArena(THEMES.kharon, new RNG('x'));
    expect(JSON.stringify(a.colliders)).toBe(JSON.stringify(b.colliders));
  });
  it('theme lookup falls back', () => { expect(getTheme('kharon-7').id).toBe('kharon'); expect(getTheme('nope').id).toBe('kharon'); });
  it('practical selection respects budget + spacing', () => {
    const m = []; for (let i = 0; i < 20; i++) m.push({ spec: { priority: i % 3, intensity: 1 }, pos: new THREE.Vector3(i * 3, 0, 0) });
    m.push({ spec: { priority: 9, intensity: 1 }, pos: new THREE.Vector3(0.5, 0, 0) });
    const s = selectPracticals(m, 8); expect(s.length).toBe(8); expect(s[0].spec.priority).toBe(9);
  });
});
