// Critic V: lab combat mid-combo (and crowded variant via env CV_CROWD=1)
const OUT = process.env.CV_OUT || 'captures/tmp/critic_v_lab';
export default async function ({ page }) {
  const ev = (fn, a) => page.evaluate(fn, a);
  const crowd = process.env.CV_CROWD === '1';
  await ev((crowd) => {
    const g = window.__game, L = g.lab; g.setManual(true); L.player.godMode = true;
    if (crowd) { L.clear(); L.player.reset(0, 4); const T = ['husk', 'husk', 'swarmling', 'swarmling', 'swarmling', 'brute', 'warden_spitter', 'sentinel', 'husk', 'swarmling', 'husk', 'swarmling', 'brute']; for (const t of T) L.spawn(t, 1); }
    g.step(+(crowd ? 40 : 90));
  }, crowd);
  const fight = async (n, every) => {
    for (let i = 0; i < n; i++) {
      await ev((i) => {
        const g = window.__game, L = g.lab, P = L.player;
        const es = L.world.enemies.filter((x) => x.alive).sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos));
        const e = es[0]; const aim = e ? [e.pos.x, e.pos.z] : [0, 0];
        const dx = e ? e.pos.x - P.pos.x : 0, dz = e ? e.pos.z - P.pos.z : 0, d = Math.hypot(dx, dz) || 1;
        g.control({ move: d > 2.6 ? [dx / d, -dz / d] : [0, 0], aimPoint: aim, held: [] });
        g.press(i % 9 === 8 ? 'special' : i % 6 === 5 ? 'heavy' : 'attack'); g.step(6);
      }, i);
      if (every && i % every === every - 1) await page.screenshot({ path: `${OUT}_${String(i).padStart(2, '0')}.png` });
    }
  };
  await fight(+(process.env.CV_STEPS || (crowd ? 14 : 18)), +(process.env.CV_EVERY || 3));
  console.log('alive', await ev(() => window.__game.lab.world.enemies.filter((x) => x.alive).length));
}
