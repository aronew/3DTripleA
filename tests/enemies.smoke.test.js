import { describe, it, expect } from 'vitest';
import { createHarness, openArena } from '../src/game/enemies/harness.js';
describe('smoke', () => {
  it('husk attacks', () => {
    const h = createHarness({ map: openArena(24, 24) });
    const e = h.spawn('husk', 0, 6);
    h.run(600);
    console.log(e.state, e.pos.x.toFixed(2), e.pos.z.toFixed(2), h.counts, h.hitsOnPlayer().length);
    expect(h.hitsOnPlayer().length).toBeGreaterThan(0);
  });
});
