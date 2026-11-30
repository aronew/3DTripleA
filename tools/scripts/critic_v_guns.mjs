// Critic V r2: gun primaries in the lab — fire light chain, heavy, special; screenshots at muzzle frames.
const OUT = process.env.CV_OUT || 'captures/tmp/critic_v_r2/gun';
export default async function ({ page }) {
  const ev = (fn, a) => page.evaluate(fn, a);
  console.log('active', await ev(() => { const g = window.__game, L = g.lab; g.setManual(true); L.player.godMode = true; L.player.reset(0, 5); g.step(10); if (!L.player.weapon.gun) { g.press('swap'); } g.step(50); return L.player.weaponId; }));
  const seq = ['attack', 'attack', 'attack', 'attack', 'heavy', 'heavy', 'special', 'attack', 'attack'];
  for (let i = 0; i < seq.length; i++) {
    await ev((a) => { const g = window.__game, L = g.lab, P = L.player; const e = L.world.enemies.filter((x) => x.alive).sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos))[0]; const aim = e ? [e.pos.x, e.pos.z] : [0, -4]; g.control({ move: [0, 0], aimPoint: aim, held: [] }); g.press(a); g.step(a === 'heavy' ? 6 : 3); }, seq[i]);
    await page.screenshot({ path: `${OUT}_${String(i).padStart(2, '0')}.png` });
    await ev(() => window.__game.step(6));
  }
}
