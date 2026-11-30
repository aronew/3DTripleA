// Critic G — dungeon probe: layout summary + room list.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const g = window.__game, D = g.dungeon, L = D.layout;
    return { seed: D.seed, planet: L.planet, depth: L.depth, bossId: L.bossId, start: L.start, rooms: L.rooms.map((r) => ({ id: r.id, type: r.type, name: r.name, mainIndex: r.mainIndex, enc: r.encounter ? { tier: r.encounter.tier, waves: r.encounter.waves, budget: r.encounter.budget } : null, bounds: r.bounds, doors: r.doors.length, center: r.center })), states: D.roomStates(), stats: D.stats(), keys: Object.keys(L) };
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g') + '/dun_layout.json', JSON.stringify(r, null, 1));
  await page.evaluate(() => window.__game.step(2));
  await page.screenshot({ path: (process.env.CG_OUT || 'captures/tmp/critic_g') + '/dun_start.png' });
  console.log(JSON.stringify({ n: r.rooms.length, rooms: r.rooms.map((x) => `${x.id}:${x.type}${x.enc ? '(' + x.enc.tier + ' w' + x.enc.waves + ' b' + x.enc.budget + ')' : ''}`).join(' '), keys: r.keys }));
}
