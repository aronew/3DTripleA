// Critic V: Anvil Sovereign boss fight in kharon dungeon room 8; screenshots during fight.
const OUT = process.env.CV_OUT || 'captures/tmp/critic_v_boss';
export default async function ({ page }) {
  const ev = (fn, a) => page.evaluate(fn, a);
  const info = await ev(() => {
    const g = window.__game, D = g.dungeon; g.setManual(true);
    const i = D.layout.rooms.findIndex((r) => r.type === 'boss');
    D.teleportToRoom(i); const P = D.scene.player; P.godMode = true; if (P.hp != null) P.maxHp = P.hp = 99999;
    g.control({ move: [0, 1], aimPoint: [P.pos.x, P.pos.z - 5], held: [] }); g.step(60);
    g.control({ move: [0, 0], aimPoint: [P.pos.x, P.pos.z - 5], held: [] }); g.step(120);
    return { i, boss: g.enemies?.boss?.(), alive: g.enemies?.stats?.() };
  });
  console.log(JSON.stringify(info));
  if (!info.boss) await ev(() => window.__game.enemies.spawnBoss());
  for (let k = 0; k < 40; k++) {
    await ev((k) => {
      const g = window.__game, P = g.dungeon.scene.player; P.godMode = true;
      const b = g.enemies.sys.boss || g.enemies.sys.list.find((e) => e.alive);
      const aim = b ? [b.pos.x, b.pos.z] : [0, 0];
      const dx = b ? b.pos.x - P.pos.x : 0, dz = b ? b.pos.z - P.pos.z : 0, d = Math.hypot(dx, dz) || 1;
      g.control({ move: d > 4 ? [dx / d, -dz / d] : [0, 0], aimPoint: aim, held: [] });
      g.press(k % 7 === 6 ? 'dash' : k % 5 === 4 ? 'special' : 'attack'); g.step(10);
    }, k);
    if (k % 4 === 3) await page.screenshot({ path: `${OUT}_${String(k).padStart(2, '0')}.png` });
  }
  console.log(JSON.stringify(await ev(() => window.__game.enemies.boss())));
}
