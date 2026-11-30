// Agent A: boss framing (V1-07) — boss north of player, then boss between camera and player (occlusion marker).
export default async function ({ page }) {
  const r = await page.evaluate(async () => {
    const g = window.__game, L = g.lab; g.setManual(true); L.clear(); L.player.reset(0, 6); L.player.godMode = true;
    const sys = L.scene.enemySystem; await import('/src/game/enemies/boss.js');
    const types = Object.keys((await import('/src/game/enemies/boss.js')).BOSS_DEFS || {});
    const b = sys.spawnBoss(types[0], 0, -4, {}); sys.setAI(false);
    g.control({ move: [0, 0], aimPoint: [0, 0], held: [] }); g.step(90);
    window.__boss = b; return { type: types[0], h: b.height, r: b.radius };
  });
  await page.screenshot({ path: 'captures/tmp/a_boss_frame_1.png' });
  const r2 = await page.evaluate(() => { const g = window.__game, L = g.lab, b = window.__boss; b.pos.set(0, 0, 4.2); b.syncRoot?.(); L.player.pos.set(0, 0, 1.0); g.step(60); return { occluded: L.camera.playerOccluded, dist: +L.camera.curDistance.toFixed(2) }; });
  await page.screenshot({ path: 'captures/tmp/a_boss_frame_2_occluded.png' });
  console.log(JSON.stringify({ r, r2 }));
}
export async function probe(page) {}
