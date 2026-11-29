import { installLib } from './critic_g_lib.mjs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => { const C = window.__C, g = C.g, L = g.lab, P = L.player; L.clear(); P.reset(0, 6); P.godMode = true; const out = {};
    for (const n of [0, 10, 30]) { L.clear(); for (let i = 0; i < n; i++) g.enemies.sys.spawn(['husk','swarmling','warden_spitter','sentinel','brute'][i % 5], Math.sin(i) * 9, 6 + Math.cos(i) * 7, {}); C.sim(60); const t0 = performance.now(); C.sim(600); out['sim_ms_per_step_' + n] = +((performance.now() - t0) / 600).toFixed(3); }
    const t = []; for (let i = 0; i < 20; i++) { const t0 = performance.now(); g.step(1); t.push(performance.now() - t0); } out.renderStepMs_30enemies_swiftshader = { med: +t.sort((a, b) => a - b)[10].toFixed(0), max: +t[19].toFixed(0) }; out.stats = g.stats(); out.frameTimesTail = g.frameTimes().slice(0, 10); return out; });
  console.log(JSON.stringify(r));
}
