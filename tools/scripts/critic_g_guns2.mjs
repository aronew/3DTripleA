// Critic G r2 — guns follow-up: reload edge cases (R on empty, mash-fire on empty, perfect from partial mag), fixed DPS (pinned target).
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, W = L.world, sys = g.enemies.sys, out = {};
    const fresh = (lo) => { L.clear(); if (lo) L.setLoadout(lo); P.reset(0, 6); P.facing = Math.PI; P.gunStates = {}; P.specialCd = {}; C.ctl([0, 0], [0, 0]); P.buffer.clear(); C.sim(3); };
    const G = () => P.gunStates[P.weaponId];
    const ev = []; g.ctx.events.on('*', (t) => { if (/^reload:/.test(t)) ev.push(t.slice(7)); });
    const run = (lo, setup, act, n = 140) => { fresh(lo); ev.length = 0; setup(); let f = 0; for (; f < n; f++) { act(f); C.sim(1); } return { events: ev.join(','), mag: G()?.mag, empowered: !!G()?.empowered, state: P.state }; };
    for (const lo of [['rifle', 'glaive'], ['scatter', 'hammer']]) {
      const w = lo[0]; out[w] = {
        R_on_empty: run(lo, () => { G().mag = 0; }, (f) => { if (f === 2) g.press('reload'); }),
        R_on_empty_then_perfect: run(lo, () => { G().mag = 0; }, (f) => { if (f === 2) g.press('reload'); if (P.reload && P.reload.f === P.reload.perfect[0] + 2) g.press('reload'); }),
        R_partial_perfect: run(lo, () => { G().mag = 3; }, (f) => { if (f === 0) g.press('reload'); if (f > 2 && P.reload && P.reload.f === P.reload.perfect[0] + 2) g.press('reload'); }),
        R_partial_early: run(lo, () => { G().mag = 3; }, (f) => { if (f === 0) g.press('reload'); if (f === 10) g.press('reload'); }),
        mashFire_until_empty: run(lo, () => { G().mag = 2; }, (f) => { C.ctl([0, 0], [0, 0], ['attack']); if (f % 6 === 0) g.press('attack'); }, 160),
        holdFire_until_empty: run(lo, () => { G().mag = 2; }, (f) => { C.ctl([0, 0], [0, 0], ['attack']); if (f === 0) g.press('attack'); }, 160),
      }; C.ctl([0, 0], [0, 0], []);
    }
    // DPS 15 s, target pinned (no knockback drift), presses every 6 frames + hold; naive reloads = auto-reload only
    const dps = (lo, d, perfect) => { fresh(lo); const e = sys.spawn('husk', 0, 6 - d, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; e.hp = e.maxHp = 1e7; g.enemies.toggleAI(false); let dmg = 0; const off = g.ctx.events.on('hit', (p) => { if (p.target === e) dmg += p.result?.damage || 0; });
      ev.length = 0; const melee = !P.isGun;
      for (let i = 0; i < 900; i++) { C.ctl([0, 0], [e.pos.x, e.pos.z], melee ? [] : ['attack']); if (i % 6 === 0 && P.state !== 'reload') g.press('attack'); if (perfect && P.state === 'reload' && P.reload && P.reload.f === P.reload.perfect[0] + 2) g.press('reload'); C.sim(1); g.ctx.engine.hitstop = 0; e.pos.set(0, 0, 6 - d); e.knock.set(0, 0, 0); e.poise = e.maxPoise; }
      off(); const evs = ev.join(','); return { dps: +(dmg / 15).toFixed(1), perfect: (evs.match(/perfect/g) || []).length, jam: (evs.match(/jam/g) || []).length }; };
    out.dps = { glaive2m: dps(['glaive', 'hammer'], 2), hammer2m: dps(['hammer', 'glaive'], 2), rifle8m: dps(['rifle', 'glaive'], 8), rifle8mPerfect: dps(['rifle', 'glaive'], 8, true), rifle16m: dps(['rifle', 'glaive'], 16), scatter3m: dps(['scatter', 'hammer'], 3), scatter3mPerfect: dps(['scatter', 'hammer'], 3, true), scatter7m: dps(['scatter', 'hammer'], 7), lance5m: dps(['lance', 'glaive'], 5), lance5mPerfect: dps(['lance', 'glaive'], 5, true) };
    g.enemies.toggleAI(true); return out;
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g_r2') + '/guns2.json', JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r, null, 0).replace(/\},"/g, '},\n"'));
}
