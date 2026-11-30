// Critic V r2: place the hunter directly behind the boss (away from camera) and check the occlusion ghost.
export default async function ({ page }) {
  const ev = (fn, a) => page.evaluate(fn, a);
  await ev(() => { const g = window.__game, D = g.dungeon; g.setManual(true); const i = D.layout.rooms.findIndex((r) => r.type === 'boss'); D.teleportToRoom(i); const P = D.scene.player; P.godMode = true; g.control({ move: [0, 1], aimPoint: [P.pos.x, P.pos.z - 5], held: [] }); g.step(60); g.control({ move: [0, 0], aimPoint: [P.pos.x, P.pos.z - 5], held: [] }); g.step(60); g.enemies.toggleAI(false); });
  for (const off of [1.6, 2.4]) {
    const r = await ev((off) => { const g = window.__game, P = g.dungeon.scene.player, b = g.enemies.sys.boss; P.pos.set(b.pos.x, 0, b.pos.z - off); g.control({ move: [0, 0], aimPoint: [b.pos.x, b.pos.z], held: [] }); g.step(20); const cr = g.dungeon.scene.camRig; return { occ: cr?.playerOccluded, boss: [b.pos.x, b.pos.z], r: b.radius, h: b.height, kind: b.kind }; }, off);
    console.log('ghost', off, JSON.stringify(r));
    await page.screenshot({ path: `captures/tmp/critic_v_r2/ghost_${off}.png` });
  }
}
