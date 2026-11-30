// Critic G — dodge reliability: dash at precise offsets relative to an enemy attack's active start.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, W = L.world, sys = g.enemies.sys;
    const fresh = () => { L.clear(); P.reset(0, 6); P.facing = Math.PI; C.ctl([0, 0], [0, 0]); P.buffer.clear(); C.sim(2); };
    // returns frames from startAttack to 'active' phase
    const activeAt = (type, id, ex, ez) => { fresh(); const e = sys.spawn(type, ex, ez, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; e.faceToward(P.pos.x, P.pos.z); e.facing = Math.atan2(P.pos.x - ex, P.pos.z - ez); e.startAttack(e.def.attacks.find((a) => a.id === id)); let f = 0; while (e.atk && e.atk.phase !== 'active' && f < 400) { C.sim(1); f++; } return f; };
    const trial = (type, id, ex, ez, move, k, opts = {}) => {
      fresh(); const e = sys.spawn(type, ex, ez, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false;
      e.facing = Math.atan2(P.pos.x - ex, P.pos.z - ez); e.startAttack(e.def.attacks.find((a) => a.id === id));
      const A = opts.A; const pressAt = A - k; let hp0 = P.hp; let hitF = null, ev = 0; let f = 0;
      const off = g.ctx.events.on('player:damaged', () => { if (hitF === null) hitF = f - A; }); const off2 = g.ctx.events.on('evade', (p) => { if (p.target === P) ev++; });
      for (f = 0; f < A + 90; f++) { if (f === pressAt) { C.ctl(move, [0, 0]); g.press('dash'); } C.sim(1); g.ctx.engine.hitstop = 0; if (opts.stopMoveAfterDash && f === pressAt + 14) C.ctl([0, 0], [0, 0]); }
      off(); off2(); return { k, dmg: hp0 - P.hp, hitF, ev };
    };
    const sweep = (name, type, id, ex, ez, moves, ks) => {
      const A = activeAt(type, id, ex, ez); const res = { A, rows: {} };
      for (const [mn, mv] of Object.entries(moves)) res.rows[mn] = ks.map((k) => { const t = trial(type, id, ex, ez, mv, k, { A, stopMoveAfterDash: true }); return `${k}:${t.dmg ? 'X' + t.dmg + '@' + t.hitF : '.'}${t.ev ? 'e' : ''}`; }).join(' ');
      // control: no dash
      fresh(); { const t = trial(type, id, ex, ez, [0, 0], -999, { A }); res.noDash = t; }
      return res;
    };
    const out = {};
    const ks = [-4, -2, 0, 1, 2, 3, 4, 6, 8, 10, 12, 15, 20, 25, 30];
    // player at (0,6). "up" = toward −Z on screen (move [0,1]).
    out.huskSwipe = sweep('husk', 'husk', 'swipe', 0, 4.1, { through: [0, 1], side: [1, 0], away: [0, -1] }, ks);
    out.sentinelLance = sweep('sentinel', 'sentinel', 'lance', 0, 3.0, { through: [0, 1], side: [1, 0], away: [0, -1] }, ks);
    out.swarmExplode = sweep('swarm', 'swarmling', 'explode', 0, 4.6, { through: [0, 1], side: [1, 0], away: [0, -1] }, ks);
    out.brutePound = sweep('pound', 'brute', 'pound', 0, 3.6, { through: [0, 1], side: [1, 0], away: [0, -1] }, ks);
    out.bruteCharge = sweep('charge', 'brute', 'charge', 0, -4, { through: [0, 1], side: [1, 0], away: [0, -1] }, [-40, -30, -25, -20, -15, -10, -5, 0, 5, 10, 20, 30]);
    // charge where the dash is pressed relative to the brute reaching the player (A + ~40)
    return out;
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g') + '/dodge.json', JSON.stringify(r, null, 1));
  for (const [k, v] of Object.entries(r)) { console.log(k, 'active@', v.A, 'noDash', JSON.stringify(v.noDash)); for (const [m, s] of Object.entries(v.rows)) console.log('   ', m.padEnd(8), s); }
}
