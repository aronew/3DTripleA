// Critic G helper library: injects window.__C with sim-only stepping + probes (no rendering per step).
export async function installLib(page) {
  await page.evaluate(() => {
    const g = window.__game; g.setManual(true);
    const C = window.__C = {
      g,
      sim(n = 1, each) { for (let i = 0; i < n; i++) { g.ctx.engine._fixed(); if (each) each(i); } },
      log: [],
      listen(types) { C.log = []; if (C._off) C._off(); const W = () => (g.lab?.world || g.dungeon?.scene?.world); C._off = g.ctx.events.on('*', (t, p) => { if (types.includes(t)) C.log.push({ t, f: W()?.frame, att: p?.attacker?.type || p?.hit?.attacker?.type || p?.entity?.type, tgt: p?.target?.type, id: p?.attackId || p?.hit?.tags?.[2] || '', dmg: p?.result?.damage, ev: p?.result?.evaded }); }); },
      ctl(move = [0, 0], aimPoint = null, held = []) { g.control(aimPoint ? { move, aimPoint, held } : { move, held }); },
      P() { return g.lab?.player || g.dungeon?.scene?.player; },
      W() { return g.lab?.world || g.dungeon?.scene?.world; },
      sys() { return g.enemies?.sys; },
      hs() { return g.ctx.engine.hitstop; },
    };
  });
}
