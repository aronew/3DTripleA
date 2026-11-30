// Critic G — long AI sims: crowd pressure, token behaviour, off-screen attacks, stuck/nav failures.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page, args }) {
  await installLib(page);
  const mode = process.env.CROWD_MODE || 'still';
  const comp = process.env.CROWD || 'husk:3,swarmling:2,warden_spitter:2,brute:1,sentinel:1';
  const secs = +(process.env.CROWD_SECS || 60);
  await page.evaluate((god) => { window.__GOD = god; }, process.env.GOD !== '0');
  const r = await page.evaluate(({ mode, comp, secs }) => {
    const C = window.__C, g = C.g, L = g.lab || null, P = C.P(), W = C.W(), sys = g.enemies.sys;
    if (L) { L.clear(); P.reset(0, 6); }
    P.godMode = (window.__GOD ?? true); let clearF = null; C.ctl([0, 0], [0, 0]);
    if (L) for (const part of comp.split(',')) { const [t, n] = part.split(':'); for (let i = 0; i < +n; i++) { const a = Math.random() * 6.28; sys.spawn(t, Math.sin(a) * (7 + Math.random() * 4), 6 + Math.cos(a) * (7 + Math.random() * 4) * 0.8, { aggro: true }); } }
    const cam = W.cameraRig?.camera || g.scene().camera;
    const onScreen = (e) => sys.onScreen(e);
    const st = { hits: [], offscreenStarts: 0, starts: 0, offscreenHits: 0, maxActiveThreats: 0, threatHist: {}, stackedHits: 0, stuck: [], inWall: 0, projSpawnOff: 0, byAttack: {} };
    const offA = g.ctx.events.on('attack:start', (p) => { if (p.entity?.team !== 'enemy') return; st.starts++; if (!onScreen(p.entity)) st.offscreenStarts++; });
    const offH = g.ctx.events.on('player:damaged', (p) => { const a = p.hit?.attacker; const id = (a?.type || '?') + ':' + (p.hit?.tags?.[2] || ''); st.byAttack[id] = (st.byAttack[id] || 0) + 1; st.hits.push({ f: W.frame, a: a?.type, id: a?.id, on: a ? onScreen(a) : null }); if (a && !onScreen(a)) st.offscreenHits++; });
    const offP = g.ctx.events.on('projectile:spawn', (p) => { const o = p.proj?.owner; if (o?.team === 'enemy' && !onScreen(o)) st.projSpawnOff++; });
    const track = new Map(); const frames = secs * 60; let ang = 0;
    for (let f = 0; f < frames; f++) {
      if (mode === 'circle') { ang += 0.012; const tx = Math.sin(ang) * 6, tz = 2 + Math.cos(ang) * 6; const dx = tx - P.pos.x, dz = tz - P.pos.z, d = Math.hypot(dx, dz) || 1; C.ctl([dx / d, -dz / d], [0, 0]); }
      if (mode === 'fight' && f % 10 === 0) { const e = sys.list.filter((x) => x.alive).sort((a, b) => a.dist2(P) - b.dist2(P))[0]; if (e) { const dx = e.pos.x - P.pos.x, dz = e.pos.z - P.pos.z, d = Math.hypot(dx, dz); C.ctl(d > 2.5 ? [dx / d, -dz / d] : [0, 0], [e.pos.x, e.pos.z]); g.press(f % 70 === 0 ? 'dash' : 'attack'); } }
      C.sim(1); g.ctx.engine.hitstop = 0; if (clearF === null && f > 60 && !sys.list.some((x) => x.alive) && !sys.pending.length) clearF = f; if (!P.alive) { st.diedAt = st.diedAt ?? f; }
      // threats currently in telegraph/active
      let th = 0; for (const e of sys.list) if (e.alive && e.atk && (e.atk.phase === 'telegraph' || e.atk.phase === 'active')) th++;
      st.threatHist[th] = (st.threatHist[th] || 0) + 1; if (th > st.maxActiveThreats) st.maxActiveThreats = th;
      if (f % 30 === 0) for (const e of sys.list) {
        if (!e.alive) continue; if (sys.col && sys.col.overlaps(e.pos.x, e.pos.z, e.radius * 0.9)) st.inWall++;
        const t = track.get(e) || { x: e.pos.x, z: e.pos.z, still: 0 }; const m = Math.hypot(e.pos.x - t.x, e.pos.z - t.z);
        const far = Math.sqrt(e.dist2(P)) > 5;
        if (m < 0.15 && e.wish.speed > 0.5 && far && e.state !== 'attack') t.still += 0.5; else t.still = 0;
        if (t.still >= 3 && !t.flagged) { t.flagged = true; st.stuck.push({ id: e.id, x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1), state: e.state, dist: +Math.sqrt(e.dist2(P)).toFixed(1) }); }
        t.x = e.pos.x; t.z = e.pos.z; track.set(e, t);
      }
    }
    offA(); offH(); offP();
    for (let i = 1; i < st.hits.length; i++) if (st.hits[i].f - st.hits[i - 1].f <= 30 && st.hits[i].id !== st.hits[i - 1].id) st.stackedHits++;
    const alive = sys.list.filter((e) => e.alive);
    return { clearF, diedAt: st.diedAt ?? null, hpEnd: P.hp, mode, comp, secs, hitsOnPlayer: st.hits.length, hitsPerSec: +(st.hits.length / secs).toFixed(2), byAttack: st.byAttack, starts: st.starts, offscreenStarts: st.offscreenStarts, offscreenHits: st.offscreenHits, projSpawnOff: st.projSpawnOff, maxConcurrentThreats: st.maxActiveThreats, threatHist: st.threatHist, stackedHitsWithin0_5s: st.stackedHits, stuck: st.stuck, inWallSamples: st.inWall, tokensPeak: g.enemies.tokens().peak, alive: alive.length, killed: sys.stats.killed,
      final: alive.map((e) => ({ id: e.id, st: e.state, d: +Math.sqrt(e.dist2(P)).toFixed(1) })) };
  }, { mode, comp, secs });
  fs.writeFileSync(`${process.env.CG_OUT || 'captures/tmp/critic_g'}/crowd_${mode}_${process.env.TAG || 'lab'}.json`, JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r));
}
