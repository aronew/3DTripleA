// Agent A: Riftbreaker Hammer — swap, overhead light, fully charged slam (+ void ring).
export default async function ({ page }) {
  const ev = (fn) => page.evaluate(fn);
  await ev(() => { const g = window.__game, L = g.lab; g.setManual(true); L.clear(); L.player.reset(0, 5); L.scene._spawnDummy(-1.2, 2.6); L.scene._spawnDummy(1.4, 2.4); L.scene._spawnDummy(0, 0.2);
    g.control({ move: [0, 0], aimPoint: [0, 0], held: [] }); g.press('swap'); g.step(20); g.press('attack'); g.step(18); });
  await page.screenshot({ path: 'captures/tmp/a_hammer_1_light.png' });
  await ev(() => { const g = window.__game; g.step(40); g.control({ move: [0, 0], aimPoint: [0, 0], held: ['heavy'] }); g.press('heavy'); g.step(75); g.control({ move: [0, 0], aimPoint: [0, 0], held: [] }); g.step(10); });
  await page.screenshot({ path: 'captures/tmp/a_hammer_2_slam.png' });
  await ev(() => window.__game.step(8));
  await page.screenshot({ path: 'captures/tmp/a_hammer_3_ring.png' });
  console.log(JSON.stringify(await ev(() => ({ w: window.__game.lab.player.weaponId, lat: window.__game.lab.player.latency.map((l) => l.frames) }))));
}
