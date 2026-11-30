// Critic G — dungeon encounters with a reactive "competent player" bot.
// env: ROOMS=1,6,8  BOT=dodge|mash  GOD=0|1  SECS=120  SHOTS=1 (screenshots at key moments)
import { installLib } from './critic_g_lib.mjs';
import fs from 'fs';
export default async function ({ page }) {
  await installLib(page);
  const rooms = (process.env.ROOMS || '1').split(',').map(Number);
  const bot = process.env.BOT || 'dodge'; const god = process.env.GOD === '1'; const secs = +(process.env.SECS || 120);
  const tag = process.env.TAG || bot; const react = +(process.env.REACT || 0) / 60; const shots = process.env.SHOTS === '1';
  await page.evaluate(async () => { window.__shapes = await import('/src/game/enemies/shapes.js'); });
  const results = [];
  for (const room of rooms) {
    const res = await page.evaluate(({ room, bot, god, secs, react }) => {
      const C = window.__C, g = C.g, D = g.dungeon, S = D.scene, P = S.player, W = S.world, sys = g.enemies?.sys || S.sys; const SH = window.__shapes;
      P.godMode = god; P.hp = P.maxHp; P.flasks = P.flaskMax;
      const tl = []; const W0 = W.frame; const rel = () => W.frame - W0;
      const offs = [];
      const on = (t, f) => offs.push(g.ctx.events.on(t, f));
      on('encounter:start', () => tl.push({ f: rel(), e: 'encounter:start' }));
      on('encounter:wave', (p) => tl.push({ f: rel(), e: 'wave', w: p.wave, types: p.types.join(',') }));
      on('room:clear', () => tl.push({ f: rel(), e: 'room:clear' }));
      on('boss:phase', (p) => tl.push({ f: rel(), e: 'boss:phase', ph: p.phase, hp: Math.round(p.boss.hp) }));
      on('boss:defeated', () => tl.push({ f: rel(), e: 'boss:defeated' }));
      on('player:death', () => tl.push({ f: rel(), e: 'player:death' }));
      on('loot:drop', (p) => tl.push({ f: rel(), e: 'loot', item: p?.item?.name || p?.item?.id || '?' }));
      const dmgBy = {}; on('player:damaged', (p) => { const k = (p.hit?.attacker?.type || '?') + ':' + (p.hit?.tags?.[2] || p.hit?.tags?.[1] || ''); dmgBy[k] = (dmgBy[k] || 0) + (p.result?.damage || 0); });
      const hitBy = {}; on('hit', (p) => { if (p.target !== P) return; const h = p.hit || {}; const k = (h.attacker?.type || (h.tags?.includes?.('dot') ? 'DoT' : '?')) + ':' + (h.tags?.[2] || h.tags?.[0] || '') + (p.result?.evaded ? '(evaded)' : ''); hitBy[k] = (hitBy[k] || 0) + (p.result?.damage || 0); });
      const pos0 = D.teleportToRoom(room); C.ctl([0, 0], null); C.sim(8);
      // walk a little toward room centre if encounter didn't trigger
      const r = D.layout.rooms[room]; let guard = 0;
      while (D.roomStates()[room].state === 'idle' && guard++ < 240) { const c = r.center; const dx = c[0] - P.pos.x, dz = c[1] - P.pos.z, d = Math.hypot(dx, dz) || 1; C.ctl([dx / d, -dz / d], null); C.sim(1); }
      const startF = rel(); let lockedProbe = null;
      // door-lock probe: try to walk back out through the entry door for 1 s
      { const door = r.doors[0]; if (door) { const p0 = [P.pos.x, P.pos.z]; for (let i = 0; i < 60; i++) { const dx = door.pos[0] - P.pos.x, dz = door.pos[1] - P.pos.z, d = Math.hypot(dx, dz) || 1; C.ctl([dx / d, -dz / d], null); C.sim(1); } lockedProbe = { stillInRoom: D.layout.cellRoom[Math.floor(P.pos.z / D.layout.cellSize) * D.layout.width + Math.floor(P.pos.x / D.layout.cellSize)] === room, distToDoor: +Math.hypot(door.pos[0] - P.pos.x, door.pos[1] - P.pos.z).toFixed(2) }; } }
      let dashes = 0, attacks = 0, stuckF = 0; const hpTrace = [];
      const maxF = secs * 60; let f = 0; let lastAtk = -99; let bossSeen = null;
      for (f = 0; f < maxF; f++) {
        const st = D.roomStates()[room].state; if (st === 'clear' && !sys.list.some((e) => e.alive)) break; if (!P.alive) break;
        const live = sys.list.filter((e) => e.alive && e.state !== 'spawn'); const boss = sys.boss && sys.boss.alive ? sys.boss : null; if (boss) bossSeen = boss;
        // threat detection: telegraphs containing the player
        let threat = null, tleft = 9;
        if (bot === 'dodge') {
          for (const tg of sys.telegraphs) { if (tg.attackId === 'spawn' || tg.t < react) continue; if (SH.shapeContains(tg.shape, P.pos.x, P.pos.z, 0.6 + 0.3)) { const left = tg.duration - tg.t; if (left < tleft) { tleft = left; threat = tg; } } }
          for (const hz of sys.hazards) { if (hz.t < react) continue; if (SH.shapeContains(hz.shape, P.pos.x, P.pos.z, 0.9)) { const left = hz.delay - hz.t; if (left < tleft) { tleft = left; threat = { shape: hz.shape }; } } }
          for (const pr of sys.projectiles) { const dx = P.pos.x - pr.x, dz = P.pos.z - pr.z; const sp = Math.hypot(pr.vx, pr.vz) || 1; const along = (dx * pr.vx + dz * pr.vz) / sp; const perp = Math.abs((dx * pr.vz - dz * pr.vx) / sp); if ((pr.t || 0) >= react && along > 0 && along < 3.5 && perp < pr.radius + 0.8) { threat = { shape: { type: 'line', x: pr.x, z: pr.z, facing: Math.atan2(pr.vx, pr.vz) } }; tleft = along / sp; } }
        }
        let move = [0, 0], aim = null, press = null;
        const tgt = boss || live.sort((a, b) => a.dist2(P) - b.dist2(P))[0];
        if (threat) {
          const s = threat.shape; let ax, az;
          if (s.type === 'line') { const fx = Math.sin(s.facing), fz = Math.cos(s.facing); const dx = P.pos.x - s.x, dz = P.pos.z - s.z; const side = dx * fz - dz * fx >= 0 ? 1 : -1; ax = fz * side; az = -fx * side; }
          else if (s.type === 'ring') { const dx = P.pos.x - s.x, dz = P.pos.z - s.z, d = Math.hypot(dx, dz) || 1; ax = -dx / d; az = -dz / d; }
          else { const dx = P.pos.x - s.x, dz = P.pos.z - s.z, d = Math.hypot(dx, dz) || 1; ax = dx / d; az = dz / d; }
          move = [ax, -az]; if (tleft < 0.3 && P.dashCharges > 0 && P.state !== 'dash') { press = 'dash'; dashes++; }
        } else if (tgt) {
          const dx = tgt.pos.x - P.pos.x, dz = tgt.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1; aim = [tgt.pos.x, tgt.pos.z];
          const reach = (tgt.radius || 0.5) + 2.2;
          if (d > reach) move = [dx / d, -dz / d]; else if (f - lastAtk >= 8) { press = (bot === 'dodge' && P.specialCd[P.weaponId] <= 0 && f % 3 === 0) ? 'special' : 'attack'; lastAtk = f; attacks++; }
          if (P.hp < P.maxHp * 0.45 && P.flasks > 0 && f % 30 === 0 && !threat) press = 'heal';
        } else { const c = r.center; const dx = c[0] - P.pos.x, dz = c[1] - P.pos.z, d = Math.hypot(dx, dz) || 1; if (d > 1) move = [dx / d, -dz / d]; }
        C.ctl(move, aim); if (press) g.press(press);
        const px = P.pos.x, pz = P.pos.z; C.sim(1); g.ctx.engine.hitstop = 0;
        if ((move[0] || move[1]) && Math.hypot(P.pos.x - px, P.pos.z - pz) < 0.01 && P.state === 'move') stuckF++;
        if (f % 60 === 0) hpTrace.push(P.hp);
      }
      offs.forEach((o) => o());
      const b = bossSeen;
      return { hitBy, room, type: r.type, bot, god, lockedProbe, fightFrames: f, startF, timeline: tl, dmgBy, hpEnd: P.hp, maxHp: P.maxHp, alive: P.alive, flasksLeft: P.flasks, dashes, attacks, playerStuckFrames: stuckF, hpTrace,
        boss: b ? { hp: Math.round(b.hp), maxHp: b.maxHp, phase: b.phase, alive: b.alive, arena: b.arena } : null, enemiesLeft: sys.list.filter((e) => e.alive).map((e) => e.id + '@' + e.pos.x.toFixed(1) + ',' + e.pos.z.toFixed(1) + ':' + e.state), state: D.roomStates()[room].state };
    }, { room, bot, god, secs, react });
    results.push(res);
    if (shots) { await page.evaluate(() => window.__game.step(1)); await page.screenshot({ path: `${process.env.CG_OUT || 'captures/tmp/critic_g'}/dun_${tag}_room${room}_end.png` }); }
    console.log(JSON.stringify(res).slice(0, 1800));
  }
  fs.writeFileSync(`${process.env.CG_OUT || 'captures/tmp/critic_g'}/dun_fight_${tag}.json`, JSON.stringify(results, null, 1));
}
