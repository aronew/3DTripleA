import { installLib } from './critic_g_lib.mjs';
export default async function ({ page }) {
  await installLib(page); const W = process.env.GUN || 'rifle'; const O = (process.env.CG_OUT || 'captures/tmp/critic_g_r2') + '/gunseq_' + W;
  await page.evaluate((W) => { const C = window.__C, g = C.g, L = g.lab, P = L.player; L.clear(); L.setLoadout([W, 'glaive']); P.reset(0, 6); P.gunStates = {}; const s = g.enemies.sys; for (const [x, z] of [[-2, 0], [1.5, -1], [0, 2.5]]) { const e = s.spawn('husk', x, z, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; } g.enemies.toggleAI(false); C.ctl([0.6, 0], [0, 0.5], ['attack']); g.press('attack'); g.step(1); }, W);
  for (let i = 0; i < 16; i++) { await page.evaluate(() => { const g = window.__game; for (let k = 0; k < 4; k++) { g.step(1); g.ctx.engine.hitstop = 0; } }); await page.screenshot({ path: `${O}_${String(i).padStart(4, '0')}.png` }); }
}
