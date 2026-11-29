// Real lab fight capture for FX review: auto-aims at the nearest enemy, alternates light/heavy/dash, screenshots N frames.
// usage: node tools/capture.mjs --url "http://localhost:5173/?scene=lab&enemies=husk:2,warden_spitter:1,brute:1,swarmling:1,sentinel:1" --script tools/viewers/e_labfight.mjs --prefix captures/tmp/e_fight --n 16
export default async function ({ page, args }) {
  const n = +(args.n || 16), prefix = args.prefix || 'captures/tmp/e_fight';
  await page.mouse.click(5, 5);
  for (let i = 0; i < n; i++) {
    await page.evaluate((i) => {
      const g = window.__game; const w = g.scene()?.world; if (!w) return; const p = w.player;
      let best = null, bd = 1e9; for (const e of w.enemies || []) { if (e.alive === false) continue; const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z); if (d < bd) { bd = d; best = e; } }
      if (!best) return; const dx = best.pos.x - p.pos.x, dz = best.pos.z - p.pos.z; const L = Math.hypot(dx, dz) || 1;
      const move = bd > 2.2 ? [dx / L, -dz / L] : [0, 0];
      g.control({ move, aimPoint: [best.pos.x, best.pos.z], held: i % 5 === 3 ? ['heavy'] : ['attack'] });
      if (i % 7 === 6) g.press('dash');
    }, i);
    await page.waitForTimeout(+(args.every || 450));
    await page.screenshot({ path: `${prefix}_${String(i).padStart(2, '0')}.png` });
  }
  console.log(JSON.stringify(await page.evaluate(() => ({ audio: window.__game.ctx.audio?.stats(), alive: window.__game.scene()?.world?.enemies?.filter((e) => e.alive !== false).length }))));
}
