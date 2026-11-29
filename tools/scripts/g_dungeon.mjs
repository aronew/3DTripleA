// Capture script for the dungeon scene: teleports through rooms and screenshots at the gameplay camera.
export default async function ({ page, args }) {
  const prefix = args.prefix || 'captures/tmp/g_dun';
  const info = await page.evaluate(() => { const d = window.__game.dungeon; return d ? { rooms: d.layout.rooms.map((r) => [r.id, r.type, r.template]), main: d.layout.mainPath, errs: window.__game.errors } : null; });
  console.log(JSON.stringify(info));
  if (!info) return;
  const pick = (args.rooms ? String(args.rooms).split(',').map(Number) : [info.main[0], info.main[1], info.main[Math.floor(info.main.length / 2)], info.main[info.main.length - 1]]);
  for (const i of pick) {
    await page.evaluate((i) => { window.__game.dungeon.teleportToRoom(i, { clear: true }); window.__game.step(30); }, i);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${prefix}_r${i}.png` });
    console.log(i, JSON.stringify(await page.evaluate(() => ({ ...window.__game.dungeon.stats(), s: window.__game.stats() }))));
  }
}
