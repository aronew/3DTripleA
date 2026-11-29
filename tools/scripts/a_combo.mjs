// Agent A scripted capture: move → light combo on a dummy → dash → charged heavy → special → sidearm.
// node tools/capture.mjs --url "http://localhost:5173/?scene=lab&enemies=dummy:1&debug=hitboxes" --script tools/scripts/a_combo.mjs --w 960 --h 540
const OUT = process.env.A_OUT || 'captures/tmp/a_combo';
export default async function ({ page }) {
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const shot = async (name) => { await page.screenshot({ path: `${OUT}_${name}.png` }); };
  await ev(() => {
    const g = window.__game; g.setManual(true);
    const L = g.lab; L.clear(); L.player.reset(0, 6); L.player.facing = Math.PI;
    const d = L.scene._spawnDummy(0, 1.2); window.__dummy = d;
    window.__log = []; g.ctx.events.on('*', (t, p) => { if (['attack:start', 'hit', 'dash', 'swing', 'charge:level', 'projectile:spawn'].includes(t)) window.__log.push({ t, f: L.world.frame, id: p?.attackId || p?.hit?.attackId || '', target: p?.target?.type, dmg: p?.result?.damage }); });
    g.control({ move: [0, 0], aimPoint: [0, -5], held: [] }); g.step(2);
  });
  await shot('0_start');
  // move north 0.35 s
  await ev(() => { const g = window.__game; g.control({ move: [0, 1], aimPoint: [0, -5], held: [] }); g.step(21); g.control({ move: [0, 0], aimPoint: [0, -5], held: [] }); g.step(6); });
  await shot('1_moved');
  // light combo
  const st = await ev(() => { const g = window.__game, P = g.lab.player; g.press('attack'); g.step(1); const s1 = { state: P.state, lat: P.latency.at(-1) }; g.step(8); return s1; });
  await shot('2_light1_active');
  await ev(() => { const g = window.__game; g.press('attack'); g.step(14); });
  await shot('3_light2');
  await ev(() => { const g = window.__game; g.step(10); g.press('attack'); g.step(18); });
  await shot('4_light3_spin');
  await ev(() => window.__game.step(30));
  // dash to the right
  await ev(() => { const g = window.__game; g.control({ move: [1, 0], aimPoint: [0, -5], held: [] }); g.press('dash'); g.step(7); });
  await shot('5_dash');
  await ev(() => { const g = window.__game; g.step(10); g.control({ move: [0, 0], aimPoint: [0, 1.2], held: [] }); g.step(20); });
  // charged heavy (hold 0.95 s → level 2)
  await ev(() => { const g = window.__game; g.control({ move: [0, 0], aimPoint: [0, 1.2], held: ['heavy'] }); g.press('heavy'); g.step(57); });
  await shot('6_heavy_charge');
  await ev(() => { const g = window.__game; g.control({ move: [0, 0], aimPoint: [0, 1.2], held: [] }); g.step(10); });
  await shot('7_heavy_release');
  await ev(() => window.__game.step(40));
  await ev(() => { const g = window.__game; g.press('special'); g.step(14); });
  await shot('8_special');
  await ev(() => { const g = window.__game; g.step(30); g.press('ranged'); g.step(4); });
  await shot('9_ranged');
  const res = await ev(() => { const P = window.__game.lab.player; return { latency: P.latency, dummyHp: window.__dummy.hp, log: window.__log.filter((l) => l.t !== 'swing'), player: { x: P.pos.x, z: P.pos.z, state: P.state } }; });
  console.log(JSON.stringify({ firstLight: st, ...res }));
}
