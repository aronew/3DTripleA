// Gameplay-flow capture: enter a combat room (doors lock, director spawns), clear it, then boss → portal → hub.
export default async function ({ page, args }) {
  const P = args.prefix || 'captures/tmp/g_flow';
  const log = (...a) => console.log(...a);
  const L = await page.evaluate(() => { const L = window.__game.dungeon.layout; return { main: L.mainPath, types: L.rooms.map((r) => r.type), boss: L.bossRoom, exit: L.exitRoom }; });
  const combat = L.main.find((i) => L.types[i] === 'combat');
  await page.evaluate((i) => { window.__game.dungeon.teleportToRoom(i); window.__game.step(150); }, combat);
  log('combat', combat, JSON.stringify(await page.evaluate((i) => ({ st: window.__game.dungeon.roomStates()[i], enemies: window.__game.scene().world.enemies.length, locked: window.__game.scene().built.doors.filter((d) => d.room === i).map((d) => d.locked) }), combat)));
  await page.screenshot({ path: `${P}_combat.png` });
  await page.evaluate((i) => { window.__game.dungeon.clearRoom(i); window.__game.step(90); }, combat);
  log('after clear', JSON.stringify(await page.evaluate((i) => ({ st: window.__game.dungeon.roomStates()[i], locked: window.__game.scene().built.doors.filter((d) => d.room === i).map((d) => d.locked) }), combat)));
  await page.screenshot({ path: `${P}_cleared.png` });
  await page.evaluate((i) => { window.__game.dungeon.teleportToRoom(i); window.__game.step(240); }, L.boss);
  log('boss', JSON.stringify(await page.evaluate((i) => ({ st: window.__game.dungeon.roomStates()[i], enemies: window.__game.scene().world.enemies.map((e) => e.kind + ':' + e.type) }), L.boss)));
  await page.screenshot({ path: `${P}_boss.png` });
  await page.evaluate((i) => { window.__game.dungeon.clearRoom(i); window.__game.step(120); }, L.boss);
  await page.evaluate((i) => { window.__game.dungeon.teleportToRoom(i); window.__game.step(60); }, L.exit);
  await page.screenshot({ path: `${P}_exit.png` });
  const k = await page.evaluate(() => { const sc = window.__game.scene(); const it = sc.built.interactables.find((x) => x.kind === 'portal'); sc.player.pos.set(it.pos[0], 0, it.pos[1] + 1.5); window.__game.step(2); return window.__game.dungeon.interact(); });
  await page.waitForTimeout(3000);
  log('portal', k, 'scene now', await page.evaluate(() => window.__game.stats().scene), JSON.stringify(await page.evaluate(() => window.__game.ctx.meta?.lastRunSummary ? Object.keys(window.__game.ctx.meta.lastRunSummary) : null)));
  log('errors', JSON.stringify(await page.evaluate(() => window.__game.errors)));
}
