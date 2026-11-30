import { installLib } from './critic_g_lib.mjs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => { const C = window.__C, g = C.g, L = g.lab, P = L.player, out = {};
    L.clear(); P.reset(10.4, 6); C.ctl([1, 0]); C.sim(10); const c0 = P.dashCharges; const ev = []; const off = g.ctx.events.on('dash:refund', (p) => ev.push(+p.moved.toFixed(2))); g.press('dash'); C.sim(16); out.dashWall = { before: c0, after: P.dashCharges, refunds: ev, x: +P.pos.x.toFixed(2) }; off();
    // perfect dash payoff: slow-mo / empower on through-dash of husk swipe
    L.clear(); P.reset(0, 6); C.ctl([0, 0], [0, 0]); const e = g.enemies.sys.spawn('husk', 0, 4.1, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; e.facing = Math.PI; e.startAttack(e.def.attacks.find((a) => a.id === 'swipe'));
    const pe = []; const o2 = g.ctx.events.on('player:perfectDash', () => pe.push(L.world.frame)); let ts = []; for (let f = 0; f < 70; f++) { if (f === 41) { C.ctl([0, 1], [0, 0]); g.press('dash'); } C.sim(1); ts.push(+(g.ctx.engine.timeScale ?? 1).toFixed(2) + '/' + (L.world.slowmo ? JSON.stringify(L.world.slowmo).slice(0, 30) : '')); } o2();
    out.perfectDash = { events: pe.length, empower: JSON.stringify(P.empower), buffs: P.buffs.map((b) => JSON.stringify(b)).join(';'), timeScaleSamples: [...new Set(ts)].slice(0, 6), hp: P.hp };
    return out; });
  console.log(JSON.stringify(r));
}
