import { describe, it, expect } from 'vitest';
import { createHarness, pillarArena } from '../src/game/enemies/harness.js';
import { RNG } from '../src/core/rng.js';

describe('perf', () => {
  it('30 enemies: enemy sim stays well under the 3 ms/frame budget (headless node)', () => {
    const h = createHarness({ map: pillarArena(40, 40, 2, 0.05), seed: 2, godMode: true }); const rng = new RNG(5);
    const types = ['husk', 'husk', 'warden_spitter', 'swarmling', 'sentinel', 'brute'];
    while (h.sys.list.length < 30) { const x = rng.range(-18, 18), z = rng.range(-18, 18); if (!h.col.overlaps(x, z, 1.1) && Math.hypot(x, z) > 5) h.spawn(rng.pick(types), x, z); }
    h.player.script = (t, p) => p.vel.set(Math.sin(t) * 3, 0, Math.cos(t * 0.7) * 3);
    h.run(120);
    const t0 = performance.now(); const N = 600; for (let i = 0; i < N; i++) { h.player.script(h.sys.time, h.player); h.sys.fixedUpdate(1 / 60); h.world.fixedUpdate(1 / 60); }
    const ms = (performance.now() - t0) / N; console.log('enemy+world sim ms/frame', ms.toFixed(3));
    expect(ms).toBeLessThan(3);
  });
});
