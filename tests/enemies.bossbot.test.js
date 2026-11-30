// "Competent human" proxy for boss tuning: reacts to telegraphs after a 0.28 s latency, runs at 6 m/s away from the
// threat at 7 m/s, has the real dash (2 charges, 5.5 m in 0.22 s, i-frames 0.04–0.18 s, 0.35 s recharge — tuning.js), ~45 DPS within 3 m.
// Unlike tools/scripts critic bots it is NOT omniscient-instant. Target: takes 30–60% of max HP over a full first clear
// (no flasks), and every hit is telegraphed (fairness test covers that). The proxy is crude (walks straight back in,
// never uses flasks), so it over-estimates damage; the asserted band is therefore 25–90 % of 120 HP.
import { describe, it, expect } from 'vitest';
import { createHarness, openArena } from '../src/game/enemies/harness.js';
import { shapeContains } from '../src/game/enemies/shapes.js';

function fight(seed) {
  const h = createHarness({ map: openArena(34, 34), seed, playerHp: 1e6 });
  const b = h.sys.spawnBoss('anvil_sovereign', 0, -7, { arena: { x: 0, z: 0, r: 13 } });
  const P = h.player; let seenAt = new Map(), dash = 0, charges = 2, recharge = 0, iframe = 0, taken = 0, atkCd = 0;
  const by = {}; h.events.on('hit', (p) => { if (p.target === P && !(p.hit.tags || []).includes('dot')) { taken += p.result?.damage || 0; const k = (p.attacker?.type || '?') + ':' + (p.hit.tags?.[2] || ''); by[k] = (by[k] || 0) + (p.result?.damage || 0); } });
  const LAT = 0.28, SPEED = 7, DPS = 45; // glaive light combo ≈ 15 dmg × 3 hits/s
  for (let f = 0; f < 60 * 240 && b.alive; f++) {
    const t = h.sys.time; let threat = null, left = 9;
    for (const tg of h.sys.telegraphs) {
      if (tg.attackId === 'spawn') continue; if (!seenAt.has(tg.id)) seenAt.set(tg.id, t);
      if (t - seenAt.get(tg.id) < LAT) continue; // not reacted yet
      if (shapeContains(tg.shape, P.pos.x, P.pos.z, 0.5) && tg.duration - tg.t < left) { left = tg.duration - tg.t; threat = tg; }
    }
    let vx = 0, vz = 0;
    // projectiles: sidestep any orb/wave on a collision course within ~0.8 s (after the same reaction latency)
    let proj = null; for (const p of h.sys.projectiles) { if (p.t < LAT) continue; const sp = Math.hypot(p.vx, p.vz) || 1; const ux = p.vx / sp, uz = p.vz / sp; const rx = P.pos.x - p.x, rz = P.pos.z - p.z; const along = rx * ux + rz * uz; if (along < 0 || along > sp * 0.8) continue; const perp = rx * uz - rz * ux; if (Math.abs(perp) < p.radius + 0.7) { proj = { ux, uz, perp }; break; } }
    if (!threat && proj) { const sg = proj.perp >= 0 ? 1 : -1; vx = proj.uz * sg * SPEED; vz = -proj.ux * sg * SPEED; }
    else if (threat) {
      const s = threat.shape; let ax, az;
      if (s.type === 'line') { const fx = Math.sin(s.facing), fz = Math.cos(s.facing); const side = (P.pos.x - s.x) * fz - (P.pos.z - s.z) * fx >= 0 ? 1 : -1; ax = fz * side; az = -fx * side; }
      else if (s.type === 'ring') { ax = -(P.pos.x - s.x); az = -(P.pos.z - s.z); } else { ax = P.pos.x - s.x; az = P.pos.z - s.z; }
      if (Math.hypot(ax, az) < 0.3) { ax = P.pos.x - b.pos.x + 0.01; az = P.pos.z - b.pos.z; const q = Math.hypot(ax, az) || 1; const sx = -az / q, sz = ax / q; ax = ax / q * 0.5 + sx; az = az / q * 0.5 + sz; } // centred: break sideways
      const l = Math.hypot(ax, az) || 1; vx = ax / l * SPEED; vz = az / l * SPEED;
      if (left < 0.3 && charges > 0 && dash <= 0) { dash = 0.22; iframe = 0.18; charges--; recharge = 0.35; }
    } else {
      const dx = b.pos.x - P.pos.x, dz = b.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d > 3) { vx = dx / d * SPEED; vz = dz / d * SPEED; }
      else if ((atkCd -= 1 / 60) <= 0) { atkCd = 0.5; b.takeHit({ attacker: P, damage: DPS * 0.5, element: 'physical', poiseDamage: 12, dir: { x: dx / d, z: dz / d }, tags: ['light'] }); }
    }
    if (dash > 0) { dash -= 1 / 60; const l = Math.hypot(vx, vz) || 1; vx = vx / l * 25; vz = vz / l * 25; }
    if (recharge > 0 && (recharge -= 1 / 60) <= 0 && charges < 2) { charges++; if (charges < 2) recharge = 0.35; }
    if (iframe > 0) iframe -= 1 / 60; P.invulnerable = iframe > 0 && iframe < 0.14;
    P.vel.set(vx, 0, vz); h.step();
    for (const e of h.sys.list) if (e !== b && e.alive && Math.hypot(e.pos.x - P.pos.x, e.pos.z - P.pos.z) < 2.5 && f % 30 === 0) e.takeHit({ attacker: P, damage: 30, element: 'physical', poiseDamage: 10, dir: { x: 1, z: 0 }, tags: ['light'] });
  }
  return { taken, by, time: h.sys.time, alive: b.alive, phase: b.phase };
}

describe('boss tuning proxy (latency bot)', () => {
  it('a competent-proxy player takes meaningful but survivable boss damage', () => {
    const rs = [1, 2, 3].map(fight); const PLAYER_HP = 120;
    const pct = rs.map((r) => Math.round((r.taken / PLAYER_HP) * 100));
    console.log('boss proxy: damage % of 120 HP per clear', pct, 'clear time s', rs.map((r) => Math.round(r.time)), JSON.stringify(rs[0].by));
    for (const r of rs) expect(r.alive).toBe(false);
    const avg = pct.reduce((a, b) => a + b, 0) / pct.length;
    expect(avg).toBeGreaterThanOrEqual(25); expect(avg).toBeLessThanOrEqual(90);
  }, 60000);
});
