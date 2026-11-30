// Agent A: Void Lance beam in real time (not manual stepping) — FX beam is refreshed per fire tick.
export default async function ({ page }) {
  await page.evaluate(() => { const g = window.__game, L = g.lab; L.clear(); L.player.reset(0, 6); L.setLoadout(['lance', 'glaive'], 0);
    for (const [x, z] of [[-0.6, 2], [0.8, 0.5]]) L.scene._spawnDummy(x, z); g.control({ move: [0, 0], aimPoint: [0, 0], held: ['attack'] }); g.press('attack'); });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'captures/tmp/a_gun_lance_beam_rt.png' });
  console.log(JSON.stringify(await page.evaluate(() => ({ st: window.__game.lab.player.state, heat: window.__game.lab.player.hud().heat }))));
}
