// Critic G — responsiveness: latency, accel/stop, turn, buffer windows, cancels.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, W = L.world, out = {};
    const fresh = (x = 0, z = 6) => { L.clear(); P.reset(x, z); P.facing = Math.PI; C.ctl([0, 0], null); P.buffer.clear(); C.sim(3); };
    // ---------- acceleration / stop
    fresh();
    const acc = []; C.ctl([1, 0]); C.sim(20, () => acc.push(+Math.hypot(P.vel.x, P.vel.z).toFixed(2)));
    C.sim(40); const x0 = P.pos.x; C.ctl([0, 0]); const dec = []; C.sim(20, () => dec.push(+Math.hypot(P.vel.x, P.vel.z).toFixed(2)));
    out.accel = { speeds: acc, framesTo95: acc.findIndex((v) => v >= 6.65) + 1 };
    out.stop = { speeds: dec, framesToZero: dec.findIndex((v) => v < 0.05) + 1, slideM: +(P.pos.x - x0).toFixed(3) };
    // reversal: run right at full speed, then left
    fresh(); C.ctl([1, 0]); C.sim(40); const xr = P.pos.x; C.ctl([-1, 0]); const rev = []; C.sim(20, () => rev.push({ vx: +P.vel.x.toFixed(2), f: +P.facing.toFixed(2) }));
    out.reverse = { framesToNegVel: rev.findIndex((v) => v.vx < 0) + 1, framesToFullLeft: rev.findIndex((v) => v.vx <= -6.9) + 1, overshootM: +(Math.max(...[xr, P.pos.x]) - xr).toFixed(3), facingSeq: rev.slice(0, 10).map((v) => v.f) };
    // 90° turn while running
    fresh(); C.ctl([1, 0]); C.sim(40); C.ctl([0, 1]); const turn = []; C.sim(15, () => turn.push(+P.facing.toFixed(3)));
    out.turn90 = { facing: turn, framesToNorth: turn.findIndex((f) => Math.abs(Math.abs(f) - Math.PI) < 0.02) + 1 };
    // ---------- input → action latency (sim frames) from move state
    const lat = {};
    for (const a of ['attack', 'heavy', 'special', 'ranged', 'dash', 'heal']) {
      fresh(); if (a === 'heal') P.hp = 50; const held = a === 'heavy' ? ['heavy'] : [];
      C.ctl([0, 0], [0, 0], held); const f0 = W.frame; g.press(a); let started = -1;
      C.sim(10, () => { if (started < 0 && P.state !== 'move') started = W.frame - f0; });
      lat[a] = { firstStateChangeFrame: started, state: P.state, latencyLog: P.latency.at(-1) };
    }
    out.latency = lat;
    // ---------- light→light chain buffer sweep (glaive): press 2nd attack k frames after first press
    const chainSweep = (weapon, kMax) => {
      const res = [];
      for (let k = 1; k <= kMax; k++) {
        fresh(); P.setWeapon(weapon); C.ctl([0, 0], [0, -10]); C.listen(['attack:start']);
        g.press('attack'); C.sim(k); g.press('attack'); C.sim(90);
        const starts = C.log.filter((l) => l.t === 'attack:start');
        res.push({ k, n: starts.length, f2: starts[1] ? starts[1].f - starts[0].f : null, id2: starts[1]?.id || '-' });
      }
      return res;
    };
    out.chainGlaive = chainSweep('glaive', 50);
    out.chainHammer = chainSweep('hammer', 64);
    // ---------- dash during attack: press dash k frames after attack press
    const dashSweep = (weapon) => { const res = []; for (let k = 1; k <= 30; k += 1) { fresh(); P.setWeapon(weapon); C.ctl([0, 0], [0, -10]); C.listen(['attack:start', 'dash']); g.press('attack'); C.sim(k); C.ctl([1, 0], [0, -10]); g.press('dash'); C.sim(40); const s = C.log; const a = s.find((l) => l.t === 'attack:start'), d = s.find((l) => l.t === 'dash'); res.push({ k, dashAt: d ? d.f - a.f : null }); } return res; };
    out.dashCancelGlaive = dashSweep('glaive');
    out.dashCancelHammer = dashSweep('hammer');
    // ---------- attack during dash: press attack k frames after dash press
    { const res = []; for (let k = 1; k <= 22; k++) { fresh(); C.ctl([1, 0], [0, -10]); C.listen(['attack:start', 'dash']); g.press('dash'); C.sim(k); g.press('attack'); C.sim(40); const d = C.log.find((l) => l.t === 'dash'), a = C.log.find((l) => l.t === 'attack:start'); res.push({ k, attackAt: a ? a.f - d.f : null }); } out.attackDuringDash = res; }
    // ---------- dash distance/time/charges
    { fresh(); C.ctl([1, 0]); const x0 = P.pos.x; g.press('dash'); const tr = []; C.sim(20, () => tr.push({ s: P.state, x: +(P.pos.x - x0).toFixed(2), inv: P.invulnerable })); out.dash = { trace: tr, iframes: tr.filter((t) => t.inv).length, dashFrames: tr.filter((t) => t.s === 'dash').length };
      fresh(); C.ctl([1, 0]); const ch = []; for (let i = 0; i < 5; i++) { g.press('dash'); C.sim(14); ch.push({ i, charges: P.dashCharges, st: P.state }); } C.listen(['dash']); for (let i = 0; i < 4; i++) { g.press('dash'); C.sim(14); } out.dashSpam = { ch, dashesIn4x14f: C.log.length };
      // dash into wall: lab bounds x=15
      fresh(13, 6); C.ctl([1, 0]); g.press('dash'); const w = []; C.sim(16, () => w.push(+P.pos.x.toFixed(2))); out.dashWall = w;
    }
    // ---------- heavy charge: release timings → variant
    { const res = []; for (const hold of [1, 10, 23, 30, 52, 60, 130]) { fresh(); C.ctl([0, 0], [0, -10], ['heavy']); C.listen(['attack:start']); g.press('heavy'); C.sim(hold); C.ctl([0, 0], [0, -10], []); C.sim(60); res.push({ hold, id: C.log[0]?.id, frame: C.log[0]?.f }); } out.heavyHold = res; }
    // ---------- held-attack: does holding attack auto-repeat? (mash every 2 frames for 2 s)
    { fresh(); C.ctl([0, 0], [0, -10]); C.listen(['attack:start']); for (let i = 0; i < 60; i++) { g.press('attack'); C.sim(2); } out.mash2f = C.log.map((l) => l.id); }
    // ---------- hurt: hit-stun & dash cancel
    { fresh(); const e = L.spawn('husk', 1)[0]; g.enemies.toggleAI(false); P.hp = 100; const hit = { attacker: e, damage: 8, element: 'physical', poiseDamage: 8, knockback: 4, dir: { x: 0, z: 1 }, hitstop: 0.05, tags: [] };
      W.dealHit(P, hit); const st = []; C.sim(40, () => st.push(P.state[0])); out.hurt = { states: st.join(''), hp: P.hp, hitstop: C.hs() }; g.enemies.toggleAI(true); }
    return out;
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g') + '/resp.json', JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r).slice(0, 3000));
}
