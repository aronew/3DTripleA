import { describe, it, expect } from 'vitest';
import { createHarness, pillarArena } from '../src/game/enemies/harness.js';
import { EncounterDirector, TELEGRAPH_MIN } from '../src/game/enemies/index.js';

// Every enemy hit on the player must be preceded by a telegraph from the same attacker, emitted at least its
// (class-minimum) duration earlier — i.e. there are no unannounced hits.
describe('fairness: no unavoidable hits', () => {
  it('every hit in a dense mixed encounter was telegraphed ≥ the minimum in advance', () => {
    for (const seed of [1, 2, 3]) {
      const h = createHarness({ map: pillarArena(30, 30, seed, 0.05), seed, godMode: true });
      new EncounterDirector(h.world, { depth: 4, intensity: 0.8, waves: 3, seed }).start();
      h.player.script = (t, p) => p.vel.set(Math.sin(t * 0.6) * 2.5, 0, Math.cos(t * 0.35) * 2.5);
      h.run(60 * 40);
      const hits = h.hitsOnPlayer(); expect(hits.length).toBeGreaterThan(5);
      for (const hit of hits) {
        const att = hit.p.attacker; const min = TELEGRAPH_MIN[att.def.weight];
        const ok = h.log.some((l) => l.type === 'telegraph' && l.p.entity === att && l.p.duration >= min - 1e-9 && hit.t - l.t >= l.p.duration - 1.5 / 60 && hit.t - l.t <= l.p.duration + 3.5);
        expect(ok, `${att.id} ${hit.p.hit.tags} at ${hit.t.toFixed(2)}`).toBe(true);
      }
      expect(h.sys.tokens.peak.melee).toBeLessThanOrEqual(3);
    }
  });
});
