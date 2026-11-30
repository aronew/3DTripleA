// Critic V: deterministic motion sequence (run → light combo x3 → dash → heavy), 1 screenshot every 4 sim frames.
export default async function ({ page }) {
  const ev = (fn, a) => page.evaluate(fn, a);
  await ev(() => { const g = window.__game, L = g.lab; g.setManual(true); L.clear(); L.player.reset(-4, 6); L.player.godMode = true; L.scene._spawnDummy(2, 0); g.step(5); });
  const plan = [];
  for (let i = 0; i < 8; i++) plan.push({ move: [1, 0.6], aim: [6, -2] });           // run diag
  for (let i = 0; i < 4; i++) plan.push({ move: [0, 0], aim: [2, 0] });               // settle
  for (let c = 0; c < 3; c++) { plan.push({ move: [0, 0], aim: [2, 0], press: 'attack' }); for (let i = 0; i < 3; i++) plan.push({ move: [0, 0], aim: [2, 0] }); }
  plan.push({ move: [-1, 0], aim: [2, 0], press: 'dash' }); plan.push({ move: [-1, 0], aim: [2, 0] }); plan.push({ move: [0, 0], aim: [2, 0] });
  plan.push({ move: [0, 0], aim: [2, 0], press: 'heavy' }); for (let i = 0; i < 3; i++) plan.push({ move: [0, 0], aim: [2, 0] });
  let n = 0;
  for (const p of plan) {
    await ev((p) => { const g = window.__game; g.control({ move: p.move, aimPoint: p.aim, held: [] }); if (p.press) g.press(p.press); g.step(4); }, p);
    await page.screenshot({ path: `${process.env.CV_OUT || 'captures/tmp/critic_v_mo'}_${String(n++).padStart(2, '0')}.png`, clip: { x: 240, y: 60, width: 800, height: 600 } });
  }
}
