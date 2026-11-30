// Critic G r2 — gun primaries: chain grammar, cadence, DPS vs melee, reload/vent, strafe-fire, dash-cancel, micro-freeze, aim assist, look-ahead, mirror acolyte.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, W = L.world, sys = g.enemies.sys, out = {};
    const fresh = (lo) => { L.clear(); if (lo) L.setLoadout(lo); P.reset(0, 6); P.facing = Math.PI; P.gunStates = {}; P.specialCd = {}; C.ctl([0, 0], [0, 0]); P.buffer.clear(); C.sim(3); };
    const dummy = (type, x, z, hp = 1e6) => { const e = sys.spawn(type, x, z, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; e.hp = e.maxHp = hp; return e; };
    const G = () => P.gunStates[P.weaponId];
    // ---- chain grammar: tap every k frames for 3 s, record attack ids + shots
    const chain = (lo, k, hold = false, d = 6) => { fresh(lo); const e = dummy('husk', 0, 6 - d); g.enemies.toggleAI(false); C.listen(['attack:start', 'gun:fire', 'hit', 'gun:dry', 'reload:start']); const f0 = W.frame; let hsMax = 0; let mf = 0;
      C.ctl([0, 0], [e.pos.x, e.pos.z], hold ? ['attack'] : []); for (let i = 0; i < 180; i++) { if (!hold && i % k === 0) g.press('attack'); C.sim(1); hsMax = Math.max(hsMax, C.hs()); g.ctx.engine.hitstop = 0; if (e.microFreezeT > 0 || e.freezeT > 0) mf++; }
      const L2 = C.log; const hits = L2.filter((x) => x.t === 'hit' && x.tgt === 'husk'); return { seq: L2.filter((x) => x.t === 'attack:start').map((x) => x.id.replace(/^[a-z]+_/, '')).join(' '), shots: L2.filter((x) => x.t === 'gun:fire').length, hits: hits.length, dmg3s: hits.reduce((a, b) => a + (b.dmg || 0), 0), globalHitstopMax: +hsMax.toFixed(3), dry: L2.filter((x) => x.t === 'gun:dry').length, mag: G()?.mag, heat: G()?.heat !== undefined ? Math.round(G().heat) : null, enemyFreezeFrames: mf, keys: Object.keys(e).filter((k) => /freeze/i.test(k)) }; };
    out.chain = {};
    for (const [lo, d] of [[['rifle', 'glaive'], 8], [['scatter', 'hammer'], 4], [['lance', 'glaive'], 5]]) { const n = lo[0]; out.chain[n] = { tap6: chain(lo, 6, false, d), tap12: chain(lo, 12, false, d), tap20: chain(lo, 20, false, d), hold: chain(lo, 0, true, d) }; }
    // ---- sustained DPS over 15 s incl. reloads; naive reload (press R when empty) vs perfect (press in window)
    const dps = (lo, d, perfect, melee = false) => { fresh(lo); const e = dummy('husk', 0, 6 - d); g.enemies.toggleAI(false); let dmg = 0; const off = g.ctx.events.on('hit', (p) => { if (p.target === e) dmg += p.result?.damage || 0; }); let res = { perfect: 0, jam: 0 };
      const off2 = g.ctx.events.on('reload:perfect', () => res.perfect++); const off3 = g.ctx.events.on('reload:jam', () => res.jam++);
      C.ctl([0, 0], [e.pos.x, e.pos.z], melee ? [] : ['attack']);
      for (let i = 0; i < 900; i++) { if (melee && i % 6 === 0) g.press('attack'); if (!melee) { const w = P.weapon, gs = G(); if (P.state !== 'reload' && gs && ((w.ammo && gs.mag <= 0) || (w.heat && gs.overheated))) g.press('reload'); if (perfect && P.state === 'reload' && P.reload && P.reload.f === P.reload.perfect[0] + 2) g.press('reload'); } C.sim(1); g.ctx.engine.hitstop = 0; e.hp = e.maxHp; e.poise = e.maxPoise; }
      off(); off2(); off3(); return { dps: +(dmg / 15).toFixed(1), ...res }; };
    out.dps = { rifle8m: dps(['rifle', 'glaive'], 8, false), rifle8mPerfect: dps(['rifle', 'glaive'], 8, true), scatter4m: dps(['scatter', 'hammer'], 4, false), scatter4mPerfect: dps(['scatter', 'hammer'], 4, true), lance5m: dps(['lance', 'glaive'], 5, false), lance5mPerfect: dps(['lance', 'glaive'], 5, true), glaive2m: dps(['glaive', 'hammer'], 2, false, true), hammer2m: dps(['hammer', 'glaive'], 2, false, true), rifle2m: dps(['rifle', 'glaive'], 2, false), scatter8m: dps(['scatter', 'hammer'], 8, false) };
    // ---- reload timeline
    const rl = (lo) => { const res = {}; for (const mode of ['naive', 'perfect', 'jam', 'dashcancel']) { fresh(lo); const w = P.weapon; const gs = G() || (P.gunStates[w.id] = { mag: 0, heat: 0 }); if (w.ammo) gs.mag = 0; else { gs.heat = w.heat.max; gs.overheated = true; } g.press('reload'); C.sim(1); const R = P.reload; if (!R) { res[mode] = 'no reload state: ' + P.state; continue; } let f = 0; for (; f < 200 && P.state === 'reload'; f++) { if (mode === 'perfect' && R.f === R.perfect[0] + 1) g.press('reload'); if (mode === 'jam' && R.f === 6) g.press('reload'); if (mode === 'dashcancel' && f === 10) { C.ctl([1, 0], [0, 0]); g.press('dash'); } C.sim(1); } res[mode] = { frames: f, total: R.frames, window: R.perfect, mag: G().mag, heat: Math.round(G().heat || 0), overheated: !!G().overheated, empowered: !!G().empowered, state: P.state }; } return res; };
    out.reload = { rifle: rl(['rifle', 'glaive']), scatter: rl(['scatter', 'hammer']), lance: rl(['lance', 'glaive']) };
    // ---- strafe-fire speed & dash-cancel latency
    out.strafe = {}; out.dashCancel = {};
    for (const lo of [['rifle', 'glaive'], ['scatter', 'hammer'], ['lance', 'glaive'], ['glaive', 'hammer']]) { fresh(lo); C.ctl([1, 0], [0, -10], ['attack']); g.press('attack'); const sp = []; C.sim(60, () => sp.push(Math.hypot(P.vel.x, P.vel.z))); out.strafe[lo[0]] = { avgSpeed: +(sp.reduce((a, b) => a + b, 0) / sp.length).toFixed(2), facing: +P.facing.toFixed(2) };
      const dc = []; for (const k of [1, 2, 3, 4, 6, 10]) { fresh(lo); C.ctl([0, 0], [0, -10]); C.listen(['attack:start', 'dash']); g.press('attack'); C.sim(k); C.ctl([1, 0], [0, -10]); g.press('dash'); C.sim(30); const a = C.log.find((x) => x.t === 'attack:start'), d = C.log.find((x) => x.t === 'dash'); dc.push(k + ':' + (d ? d.f - a.f : 'x')); } out.dashCancel[lo[0]] = dc.join(' '); }
    // ---- aim assist: target at 10 m (rifle) / 4 m (scatter), aim offset by angle; hits within 1 s
    const aa = (lo, d) => { const row = []; for (const deg of [0, 4, 8, 12, 16, 20, 25]) { fresh(lo); const a = deg * Math.PI / 180; const e = dummy('husk', Math.sin(Math.PI + a) * d, 6 + Math.cos(Math.PI + a) * d); g.enemies.toggleAI(false); C.listen(['hit']); g.control({ move: [0, 0], aim: [0, 1], held: [] }); g.press('attack'); C.sim(40); row.push(deg + '°:' + (C.log.filter((x) => x.t === 'hit' && x.tgt === 'husk').length)); } return row.join(' '); };
    out.aimAssist = { rifle10m: aa(['rifle', 'glaive'], 10), scatter4m: aa(['scatter', 'hammer'], 4), lance5m: aa(['lance', 'glaive'], 5) };
    // ---- camera look-ahead while aiming north at 15 m, gun vs melee
    out.lookAhead = {}; for (const lo of [['rifle', 'glaive'], ['glaive', 'hammer'], ['scatter', 'hammer']]) { fresh(lo); C.ctl([0, 0], [0, 6 - 15]); C.sim(90); const cam = L.camera; const v = new P.pos.constructor(0, 1, 6 - 13); v.project(cam.camera); out.lookAhead[lo[0]] = { focusDz: +(cam.focus.z - P.pos.z).toFixed(2), enemyAt13mNdcY: +v.y.toFixed(2) }; }
    // ---- mirror acolyte vs rifle from front / flank, and its return fire
    { fresh(['rifle', 'glaive']); const e = sys.spawn('mirror_acolyte', 0, 0, {}); C.sim(40); C.listen(['hit', 'enemy:reflect', 'attack:start', 'player:damaged']); C.ctl([0, 0], [e.pos.x, e.pos.z], ['attack']); P.godMode = true; let hp0 = e.hp; C.sim(240, () => { C.ctl([0, 0], [e.pos.x, e.pos.z], ['attack']); if (P.state !== 'reload' && G().mag <= 0) g.press('reload'); g.ctx.engine.hitstop = 0; });
      out.mirror = { reflects: C.log.filter((x) => x.t === 'enemy:reflect').length, dmgToAcolyte: hp0 - e.hp, acolyteAttacks: C.log.filter((x) => x.t === 'attack:start' && x.att === 'mirror_acolyte').map((x) => x.id), playerHitsByAcolyte: C.log.filter((x) => x.t === 'hit' && x.tgt === 'warden').length, alive: e.alive }; P.godMode = false; }
    g.enemies.toggleAI(true);
    return out;
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g_r2') + '/guns.json', JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r));
}
