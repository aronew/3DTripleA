// Agent A: live fight vs EnemySystem enemies (AI on). Verifies two-way hits, knockback, deaths, no errors.
export default async function ({ page }) {
  const r = await page.evaluate(() => {
    const g = window.__game, L = g.lab; g.setManual(true); L.clear(); L.player.reset(0, 6); L.player.godMode = true;
    const types = L.types.filter((t) => t !== 'dummy'); const spawned = [];
    for (const t of types.slice(0, 4)) spawned.push(...L.spawn(t, 1).map((e) => e.type));
    const log = { hit: 0, playerHit: 0, death: 0, kinds: {} };
    g.ctx.events.on('hit', (p) => { log.hit++; if (p.target === L.player) log.playerHit++; });
    g.ctx.events.on('death', (p) => { log.death++; });
    g.ctx.events.on('*', (t) => { log.kinds[t] = (log.kinds[t] || 0) + 1; });
    for (let i = 0; i < 40; i++) {
      const e = L.world.enemies.find((x) => x.alive);
      const aim = e ? [e.pos.x, e.pos.z] : [0, 0];
      const dx = e ? e.pos.x - L.player.pos.x : 0, dz = e ? e.pos.z - L.player.pos.z : 0, d = Math.hypot(dx, dz) || 1;
      g.control({ move: d > 2.4 ? [dx / d, -dz / d] : [0, 0], aimPoint: aim, held: [] });
      g.press(i % 7 === 6 ? 'dash' : i % 5 === 4 ? 'special' : 'attack'); g.step(12);
    }
    return { spawned, ...log, alive: L.world.enemies.filter((x) => x.alive).length, player: { hp: L.player.hp, state: L.player.state } };
  });
  console.log(JSON.stringify(r));
}
