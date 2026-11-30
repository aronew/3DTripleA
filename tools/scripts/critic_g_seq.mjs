// Critic G — deterministic frame sequences (one screenshot per sim frame or every N frames).
// env SEQ=glaive|hammer|husk|brutecharge|pound|swarm  OUT prefix under captures/tmp/critic_g/
import { installLib } from './critic_g_lib.mjs';
export default async function ({ page }) {
  await installLib(page);
  const seq = process.env.SEQ || 'glaive'; const out = `${process.env.CG_OUT || 'captures/tmp/critic_g'}/seq_${seq}`;
  const ev = (fn, a) => page.evaluate(fn, a);
  const shot = async (i) => page.screenshot({ path: `${out}_${String(i).padStart(4, '0')}.png` });
  await ev((seq) => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, sys = g.enemies.sys;
    L.clear(); P.reset(0, 4); P.facing = Math.PI; C.ctl([0, 0], [0, 0]); C.sim(2);
    g.lab.camera.follow(P, true);
    const place = (t, x, z) => { const e = sys.spawn(t, x, z, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; e.facing = Math.atan2(P.pos.x - x, P.pos.z - z); return e; };
    if (seq === 'glaive' || seq === 'hammer') { if (seq === 'hammer') P.setWeapon('hammer'); else P.setWeapon('glaive'); const e = place('husk', 0, 1.6); e.hp = e.maxHp = 9999; g.enemies.toggleAI(false); C.ctl([0, 0], [0, 1.6]); window.__E = e; }
    if (seq === 'husk') { window.__E = place('husk', 0, 2.2); window.__E.startAttack(window.__E.def.attacks[0]); }
    if (seq === 'brutecharge') { P.reset(0, 6); window.__E = place('brute', 0, -4); window.__E.startAttack(window.__E.def.attacks[0]); }
    if (seq === 'pound') { window.__E = place('brute', 0, 1.6); window.__E.startAttack(window.__E.def.attacks[1]); }
    if (seq === 'swarm') { window.__E = place('swarmling', 0, 2.5); window.__E.startAttack(window.__E.def.attacks[0]); }
    g.step(1);
  }, seq);
  const plan = { glaive: { n: 48, every: 1, presses: { 0: 'attack', 10: 'attack', 19: 'attack' } }, hammer: { n: 48, every: 1, presses: { 0: 'attack', 20: 'attack' } },
    husk: { n: 30, every: 2 }, brutecharge: { n: 36, every: 3 }, pound: { n: 36, every: 3 }, swarm: { n: 30, every: 2 } }[seq];
  for (let i = 0; i < plan.n; i++) {
    const p = plan.presses?.[i * plan.every];
    const info = await ev(({ p, every }) => { const g = window.__game; if (p) g.press(p); g.step(every); g.ctx.engine.hitstop = 0; const P = g.lab.player, e = window.__E; return { f: g.lab.world.frame, st: P.state, atk: P.atk?.def.id, af: P.atk?.f, ph: P.atk?.phase, e: e ? { st: e.state, ph: e.atk?.phase, hp: e.hp } : null }; }, { p, every: plan.every });
    await shot(i);
    if (i % 6 === 0) console.log(i, JSON.stringify(info));
  }
}
