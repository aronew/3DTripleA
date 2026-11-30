// Agent A: scripted gun captures — Ember Rifle, Scatter Cannon, Void Lance (light chain/beam, heavy, special, reload).
// node tools/capture.mjs --url "http://localhost:5173/?scene=lab&enemies=" --script tools/scripts/a_guns.mjs --w 960 --h 540
export default async function ({ page }) {
  const ev = (fn, a) => page.evaluate(fn, a);
  const out = {};
  for (const gun of ['rifle', 'scatter', 'lance']) {
    await ev((gun) => {
      const g = window.__game, L = g.lab; g.setManual(true); L.clear(); L.player.reset(0, 6); L.setLoadout([gun, 'glaive'], 0); L.player.facing = Math.PI;
      for (const [x, z] of [[-1.2, 1.5], [1.4, 0.5], [0, -2.5]]) L.scene._spawnDummy(x, z);
      window.__ev = {}; window.__off?.(); window.__off = g.ctx.events.on('*', (t) => { if (/^(gun:|reload:|hit$|attack:start)/.test(t)) window.__ev[t] = (window.__ev[t] || 0) + 1; });
      g.control({ move: [0, 0], aimPoint: [0, 0], held: ['attack'] }); g.press('attack'); g.step(gun === 'lance' ? 50 : 22);
    }, gun);
    await page.screenshot({ path: `captures/tmp/a_gun_${gun}_1_fire.png` });
    await ev(() => { const g = window.__game; g.control({ move: [0, 0], aimPoint: [0, 0], held: [] }); g.step(40); g.control({ move: [0, 0], aimPoint: [0, 0], held: ['heavy'] }); g.press('heavy'); g.step(50); g.control({ move: [0, 0], aimPoint: [0, 0], held: [] }); g.step(4); });
    await page.screenshot({ path: `captures/tmp/a_gun_${gun}_2_heavy.png` });
    await ev((gun) => { const g = window.__game; g.step(40); g.control({ move: [0, 0], aimPoint: [0.5, 0.5], held: [] }); g.press('special'); g.step(gun === 'scatter' ? 12 : 45); }, gun);
    await page.screenshot({ path: `captures/tmp/a_gun_${gun}_3_special.png` });
    out[gun] = await ev((gun) => { const g = window.__game, P = g.lab.player; g.step(60); g.press('reload'); g.step(1); const R = P.reload; if (R) { g.step(R.perfect[0]); g.press('attack'); g.step(1); } return { ev: window.__ev, hud: P.hud(), state: P.state }; }, gun);
  }
  console.log(JSON.stringify(out));
}
