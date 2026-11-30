// Boss pressure vs fairness (G2-B). Uses src/game/enemies/criticbot.js — a headless replica of the critic's dodge bot.
//  - "greedy" (the critic rule: flee the soonest decal) must be punished: the boss's own attacks land.
//  - "planner" (reads ALL decals, goes to the nearest safe spot) must be nearly untouchable → every hit is avoidable by reading.
import { describe, it, expect } from 'vitest';
import { createHarness, openArena } from '../src/game/enemies/harness.js';
import { runCriticBot } from '../src/game/enemies/criticbot.js';

function bossDamage(seed, opts) {
  const h = createHarness({ map: openArena(34, 34), seed, playerHp: 126 });
  h.sys.spawnBoss('anvil_sovereign', 0, -7, { arena: { x: 0, z: 0, r: 13 } });
  const r = runCriticBot(h, { flasks: 99, hp: 1e5, secs: 120, ...opts });
  const hits = Object.entries(r.by).filter(([k]) => k.startsWith('anvil') && !k.endsWith(':dot'));
  return { dmg: hits.reduce((s, [, v]) => s + v, 0), by: r.by };
}

describe('boss pressure vs fairness (replica of the critic bot)', () => {
  it('greedy fleeing is punished by the boss itself; reading all decals avoids almost everything', () => {
    const greedy = [3, 4].map((s) => bossDamage(s, { react: 0.3 }).dmg);
    const planner = [3, 4].map((s) => bossDamage(s, { react: 0.25, planner: true }).dmg);
    console.log('boss direct dmg / 120 s — greedy@0.3', greedy, 'planner@0.25', planner);
    expect(Math.min(...greedy)).toBeGreaterThan(40);
    expect(Math.max(...planner)).toBeLessThanOrEqual(45); // ≤ ~3 hits in 2 minutes for a crude sampling planner
    expect(greedy.reduce((a, b) => a + b) / Math.max(1, planner.reduce((a, b) => a + b))).toBeGreaterThan(2.5);
  }, 60000);
});
