// Critic G — camera metrics in lab (sim-only) : follow lag, settle, look-ahead, shake/kick magnitudes, boss framing.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, cam = L.camera, out = {};
    L.clear(); P.reset(-8, 6); C.ctl([0, 0], null); C.sim(60);
    const tr = []; C.ctl([1, 0], null); C.sim(90, (i) => { if (i % 6 === 0) tr.push(+(cam.focus.x - P.pos.x).toFixed(2)); });
    out.runRightFocusMinusPlayer = tr; C.ctl([0, 0], null); const st = []; C.sim(60, (i) => { if (i % 6 === 0) st.push(+(cam.focus.x - P.pos.x).toFixed(2)); }); out.afterStop = st;
    // ndc of player while running (how far from centre)
    // shake: hammer full heavy on dummy
    L.clear(); P.reset(0, 6); P.setWeapon('hammer'); const d = L.scene._spawnDummy(0, 4); C.ctl([0, 0], [0, 4], ['heavy']); g.press('heavy'); C.sim(80); C.ctl([0, 0], [0, 4], []); let maxT = 0, maxK = 0; C.sim(60, () => { maxT = Math.max(maxT, cam.trauma); maxK = Math.max(maxK, Math.hypot(cam.kick.x, cam.kick.z)); g.ctx.engine.hitstop = 0; });
    out.hammerFull = { maxTrauma: +maxT.toFixed(2), shakeOffsetM: +(0.35 * maxT * maxT).toFixed(3), maxKickM: +maxK.toFixed(3) };
    L.clear(); P.reset(0, 6); P.setWeapon('glaive'); L.scene._spawnDummy(0, 4.2); C.ctl([0, 0], [0, 4]); maxT = 0; maxK = 0; g.press('attack'); C.sim(40, () => { maxT = Math.max(maxT, cam.trauma); maxK = Math.max(maxK, Math.hypot(cam.kick.x, cam.kick.z)); g.ctx.engine.hitstop = 0; });
    out.glaiveL1 = { maxTrauma: +maxT.toFixed(2), maxKickM: +maxK.toFixed(3) };
    // boss framing in lab: boss 8..16 m away, is boss on screen?
    L.clear(); P.reset(0, 8); g.enemies.spawnBoss('anvil_sovereign', 0, -2); g.enemies.toggleAI(false); const b = g.enemies.sys.boss; b.state = 'approach';
    const fr = []; for (const [bx, bz] of [[0, -2], [0, -6], [8, 0], [-10, 2], [0, 14], [10, 12]]) { b.pos.set(bx, 0, bz); for (let i = 0; i < 90; i++) { L.scene.update(1 / 60); } C.sim(1); L.scene.update(0); const v = b.pos.clone(); v.y = 2.5; v.project(cam.camera); const p = P.pos.clone(); p.y = 1; p.project(cam.camera); fr.push({ boss: [bx, bz], bossNdc: [+v.x.toFixed(2), +v.y.toFixed(2)], playerNdc: [+p.x.toFixed(2), +p.y.toFixed(2)], dist: +cam.curDistance.toFixed(1) }); }
    out.bossFraming = fr; g.enemies.toggleAI(true);
    return out;
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g') + '/cam.json', JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r));
}
