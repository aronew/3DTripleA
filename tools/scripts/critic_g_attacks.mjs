// Critic G — attack rhythm & impact per weapon vs a husk (AI off) and a brute.
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const r = await page.evaluate(() => {
    const C = window.__C, g = C.g, L = g.lab, P = L.player, W = L.world, out = {};
    const fresh = () => { L.clear(); P.reset(0, 6); P.facing = Math.PI; C.ctl([0, 0], [0, 0]); P.buffer.clear(); P.specialCd = {}; C.sim(3); };
    const target = (type, d, ang = 0) => { const e = g.enemies.sys.spawn(type, Math.sin(Math.PI + ang) * d, 6 + Math.cos(Math.PI + ang) * d, { initialCooldown: 99 }); e.state = 'approach'; e.invulnerable = false; e.hp = e.maxHp = 100000; g.enemies.toggleAI(false); return e; };
    const run = (weapon, action, holdFrames, type = 'husk', d = 2.0) => {
      fresh(); P.setWeapon(weapon); const e = target(type, d); const x0 = e.pos.x, z0 = e.pos.z;
      C.listen(['attack:start', 'hit']); const hs = []; let hsMax = 0;
      const held = holdFrames ? [action] : [];
      C.ctl([0, 0], [e.pos.x, e.pos.z], held); g.press(action);
      let endF = null; const f0 = W.frame;
      C.sim(120, (i) => { if (holdFrames && i === holdFrames) C.ctl([0, 0], [0, 0], []); const h = C.hs(); if (h > hsMax) hsMax = h; if (h > 0) { hs.push(+h.toFixed(3)); g.ctx.engine.hitstop = 0; } if (endF === null && i > 2 && P.state === 'move') endF = W.frame - f0; });
      const starts = C.log.filter((l) => l.t === 'attack:start'); const hits = C.log.filter((l) => l.t === 'hit' && l.tgt === type);
      const s0 = starts[0]?.f ?? f0;
      return { id: starts.map((s) => s.id).join('>'), hitFrames: hits.map((h) => h.f - s0), dmg: hits.map((h) => h.dmg), hitstop: hs, kbDist: +Math.hypot(e.pos.x - x0, e.pos.z - z0).toFixed(2), playerLunge: +Math.hypot(P.pos.x, P.pos.z - 6).toFixed(2), totalFrames: endF, enemyState: e.state, poise: Math.round(e.poise) };
    };
    const res = {};
    for (const w of ['glaive', 'hammer']) {
      res[w + '_light1'] = run(w, 'attack');
      // full chain: press every 8 frames
      fresh(); P.setWeapon(w); { const e = target('husk', 2.0); C.listen(['attack:start', 'hit']); C.ctl([0, 0], [e.pos.x, e.pos.z]); let f0 = W.frame; for (let i = 0; i < 12; i++) { g.press('attack'); C.sim(8, () => { g.ctx.engine.hitstop = 0; }); } C.sim(60); res[w + '_chain'] = { seq: C.log.filter((l) => l.t === 'attack:start').map((l) => l.id + '@' + (l.f - f0)), hits: C.log.filter((l) => l.t === 'hit' && l.tgt === 'husk').map((l) => l.dmg + '@' + (l.f - f0)), dist: +Math.hypot(e.pos.x - P.pos.x, e.pos.z - P.pos.z).toFixed(2), state: e.state }; }
      res[w + '_heavy_tap'] = run(w, 'heavy', 2);
      res[w + '_heavy_l1'] = run(w, 'heavy', w === 'glaive' ? 30 : 36);
      res[w + '_heavy_full'] = run(w, 'heavy', w === 'glaive' ? 60 : 72);
      res[w + '_special'] = run(w, 'special', 0, 'husk', 3.0);
    }
    res.pistol = run('glaive', 'ranged', 0, 'husk', 6);
    // pistol hold: auto-fire cadence + ammo
    { fresh(); const e = target('husk', 7); C.listen(['attack:start', 'hit', 'ranged:empty']); C.ctl([0, 0], [e.pos.x, e.pos.z], ['ranged']); g.press('ranged'); const f0 = W.frame; C.sim(150, () => { g.ctx.engine.hitstop = 0; }); res.pistolHold = { shots: C.log.filter((l) => l.t === 'attack:start').map((l) => l.f - f0), hits: C.log.filter((l) => l.t === 'hit').length, totalDmg: C.log.filter((l) => l.t === 'hit').reduce((a, b) => a + (b.dmg || 0), 0) }; }
    out.attacks = res;
    // reach: glaive l1 & hammer l1 vs husk at distance d, straight ahead, aim assist off by aiming at it anyway
    const reach = {};
    for (const w of ['glaive', 'hammer']) { reach[w] = []; for (let d = 1.0; d <= 5.01; d += 0.25) { const x = run(w, 'attack', 0, 'husk', d); reach[w].push(+d.toFixed(2) + ':' + (x.hitFrames.length ? 'H' : '.')); } }
    // side angle reach for glaive l1 at 2m
    reach.glaiveAngles = []; for (const a of [0, 30, 60, 75, 90, 110, 130, 150, 180]) { fresh(); P.setWeapon('glaive'); const e = target('husk', 2.0, a * Math.PI / 180); C.listen(['hit']); C.ctl([0, 0], [0, 0]); P.facing = Math.PI; P.aimHoldT = 0; g.control({ move: [0, 0], aim: [0, 1], held: [] }); g.press('attack'); C.sim(30, () => { g.ctx.engine.hitstop = 0; }); reach.glaiveAngles.push(a + ':' + (C.log.length ? 'H' : '.') + ':f' + (P.facing.toFixed(2))); }
    out.reach = reach;
    // vs brute (armor/poise): how many glaive chains to stagger; DPS estimates on husk (glaive mash)
    { fresh(); P.setWeapon('glaive'); const e = target('brute', 2.4); e.hp = e.maxHp = 260; C.listen(['hit', 'enemy:stagger', 'death']); C.ctl([0, 0], [e.pos.x, e.pos.z]); let f0 = W.frame; let ttk = null, stag = null;
      for (let i = 0; i < 400 && e.alive; i++) { if (i % 6 === 0) g.press('attack'); C.sim(1, () => { g.ctx.engine.hitstop = 0; }); if (!stag && e.state === 'stagger') stag = W.frame - f0; C.ctl([0, 0], [e.pos.x, e.pos.z]); }
      ttk = e.alive ? null : W.frame - f0; out.bruteGlaive = { ttkFrames: ttk, firstStaggerFrame: stag, hits: C.log.filter((l) => l.t === 'hit' && l.tgt === 'brute').length, dmg: C.log.filter((l) => l.t === 'hit' && l.tgt === 'brute').map((l) => l.dmg).slice(0, 8) }; }
    { fresh(); P.setWeapon('hammer'); const e = target('brute', 2.4); e.hp = e.maxHp = 260; C.listen(['hit']); C.ctl([0, 0], [e.pos.x, e.pos.z]); let f0 = W.frame; let stag = null;
      for (let i = 0; i < 600 && e.alive; i++) { if (i % 6 === 0) g.press('attack'); C.sim(1, () => { g.ctx.engine.hitstop = 0; }); if (!stag && e.state === 'stagger') stag = W.frame - f0; C.ctl([0, 0], [e.pos.x, e.pos.z]); }
      out.bruteHammer = { ttkFrames: e.alive ? null : W.frame - f0, firstStaggerFrame: stag }; }
    // husk TTK with each weapon (60 hp, real hp)
    for (const w of ['glaive', 'hammer']) { fresh(); P.setWeapon(w); const e = g.enemies.sys.spawn('husk', 0, 4, {}); g.enemies.toggleAI(false); e.state = 'approach'; e.invulnerable = false; C.sim(2); C.ctl([0, 0], [e.pos.x, e.pos.z]); const f0 = W.frame; for (let i = 0; i < 300 && e.alive; i++) { if (i % 6 === 0) g.press('attack'); C.sim(1, () => { g.ctx.engine.hitstop = 0; }); } out['huskTTK_' + w] = { frames: W.frame - f0, hp: e.maxHp }; }
    g.enemies.toggleAI(true);
    return out;
  });
  fs.writeFileSync((process.env.CG_OUT || 'captures/tmp/critic_g') + '/attacks.json', JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r, null, 0).slice(0, 200));
}
