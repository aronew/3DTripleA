// Critic G — dungeon visuals: wall occlusion next to south walls, boss fight frames.
import { installLib } from './critic_g_lib.mjs';
export default async function ({ page }) {
  await installLib(page);
  const O = (process.env.CG_OUT || 'captures/tmp/critic_g') + '/';
  // occlusion: find spots with a solid wall 0.8–1.6 m to the south (toward camera)
  const spots = await page.evaluate(() => {
    const g = window.__game, D = g.dungeon, S = D.scene, col = S.world.collision, P = S.player; const res = [];
    for (const room of [0, 1, 2, 4]) { const r = D.layout.rooms[room]; const b = r.bounds; for (let z = b.minZ + 1; z < b.maxZ; z += 0.5) for (let x = b.minX + 1; x < b.maxX; x += 0.5) { if (col.overlaps(x, z, 0.45)) continue; if (col.overlaps(x, z + 1.2, 0.3) && !col.overlaps(x, z + 0.6, 0.3)) { res.push([x, z, room]); } } }
    return res.filter((_, i) => i % 17 === 0).slice(0, 4);
  });
  console.log('spots', JSON.stringify(spots));
  let k = 0;
  for (const [x, z] of spots) {
    await page.evaluate(([x, z]) => { const g = window.__game; g.dungeon.clearRoom(g.dungeon.scene.map.currentRoom); g.dungeon.teleport(x, z); window.__C.ctl([0, 0], null); g.step(30); }, [x, z]);
    await page.screenshot({ path: `${O}dun_occl_${k++}.png` });
  }
  // boss fight frames
  await page.evaluate(() => { const g = window.__game, D = g.dungeon, P = D.scene.player; D.teleportToRoom(8); P.godMode = true; const r = D.layout.rooms[8]; for (let i = 0; i < 200 && D.roomStates()[8].state === 'idle'; i++) { const dx = r.center[0] - P.pos.x, dz = r.center[1] - P.pos.z, d = Math.hypot(dx, dz) || 1; window.__C.ctl([dx / d, -dz / d], null); g.step(1); } window.__C.ctl([0, 0], null); });
  for (let i = 0; i < 30; i++) {
    const info = await page.evaluate((i) => { const g = window.__game, S = g.dungeon.scene, P = S.player, b = g.enemies.sys.boss; if (i === 14 && b) { b.hp = b.maxHp * 0.6; b.checkPhase(); } if (i === 22 && b) { b.hp = b.maxHp * 0.3; b.checkPhase(); } const a = (i * 0.5); window.__C.ctl([Math.cos(a) * 0.5, Math.sin(a) * 0.5], null); for (let s = 0; s < 15; s++) { g.step(1); g.ctx.engine.hitstop = 0; } return b ? { ph: b.phase, st: b.state, atk: b.atk?.def.id, aph: b.atk?.phase, d: +Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z).toFixed(1), tele: g.enemies.sys.telegraphs.length } : null; }, i);
    await page.screenshot({ path: `${O}seq_boss_${String(i).padStart(4, '0')}.png` });
    console.log(i, JSON.stringify(info));
  }
}
