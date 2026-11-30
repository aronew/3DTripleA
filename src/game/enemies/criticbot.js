// Headless replica of tools/scripts/critic_g_dun_fight.mjs "dodge" bot (for fast boss tuning in vitest).
// Same decisions: threat = soonest telegraph/hazard/projectile containing the player (pad 0.9) once older than `react`;
// escape radially (circle/sector), sideways (line), inward (ring); dash when < 0.3 s left (along move, else facing);
// otherwise walk to melee reach of the target and attack; heal under 45 % HP. Player kinematics follow A's tuning.js
// (7 m/s, dash 5.5 m / 0.22 s, i-frames 0.04–0.18 s, 2 charges, 0.35 s recharge, flask 40 HP over 0.8 s at 35 % speed).
import { shapeContains } from './shapes.js';

/** planner:true → instead of the greedy rule, pick the nearest point outside ALL seen pending decals (a "reader"). */
export function runCriticBot(h, { react = 0.3, secs = 150, dps = 45, hp = 126, flasks = 3, onFrame = null, planner = false } = {}) {
  const P = h.player, sys = h.sys; P.maxHp = hp; P.hp = hp; P.godMode = false;
  let charges = 2, recharge = 0, dashT = 0, dashDir = null, heal = 0, fl = flasks, atkCd = 0, facing = 0; const by = {}; let taken = 0;
  const off = h.events.on('hit', (p) => { if (p.target !== P || p.result?.evaded) return; const k = (p.attacker?.type || '?') + ':' + (p.hit?.tags?.[2] || (p.hit?.tags || []).join('/')); by[k] = (by[k] || 0) + (p.result?.damage || 0); taken += p.result?.damage || 0; });
  const DT = 1 / 60; let f = 0;
  for (; f < secs * 60; f++) {
    const boss = sys.boss && sys.boss.alive ? sys.boss : null; const live = sys.list.filter((e) => e.alive && e.state !== 'spawn');
    if (!boss && !live.length && !sys.pending.length) break; if (P.hp <= 0) break;
    let threat = null, tleft = 9;
    for (const tg of sys.telegraphs) { if (tg.attackId === 'spawn' || tg.t < react) continue; if (shapeContains(tg.shape, P.pos.x, P.pos.z, 0.9)) { const left = tg.duration - tg.t; if (left < tleft) { tleft = left; threat = tg; } } }
    for (const hz of sys.hazards) { if (hz.t < react) continue; if (shapeContains(hz.shape, P.pos.x, P.pos.z, 0.9)) { const left = hz.delay - hz.t; if (left < tleft) { tleft = left; threat = { shape: hz.shape }; } } }
    for (const pr of sys.projectiles) { const dx = P.pos.x - pr.x, dz = P.pos.z - pr.z; const sp = Math.hypot(pr.vx, pr.vz) || 1; const along = (dx * pr.vx + dz * pr.vz) / sp; const perp = Math.abs((dx * pr.vz - dz * pr.vx) / sp); if ((pr.t || 0) >= react && along > 0 && along < 3.5 && perp < pr.radius + 0.8) { threat = { shape: { type: 'line', x: pr.x, z: pr.z, facing: Math.atan2(pr.vx, pr.vz) } }; tleft = along / sp; } }
    let mx = 0, mz = 0; let wantDash = false;
    if (planner && threat) { // read every seen decal (+ hazards) and go to the nearest safe spot
      const seen = []; for (const tg of sys.telegraphs) if (tg.attackId !== 'spawn' && tg.t >= react) seen.push([tg.shape, tg.duration - tg.t]);
      for (const hz of sys.hazards) if (hz.t >= react) seen.push([hz.shape, hz.delay - hz.t]);
      const col = sys.col; let best = null, bd = 1e9;
      for (let k = 0; k < 32; k++) for (const r of [1.5, 3, 4.5, 6, 7.5, 9]) {
        const a = (k / 32) * Math.PI * 2; const x = P.pos.x + Math.sin(a) * r, z = P.pos.z + Math.cos(a) * r;
        if (col && col.overlaps(x, z, 0.45)) continue; if (seen.some(([sh]) => shapeContains(sh, x, z, 0.75))) continue;
        if (r < bd) { bd = r; best = { x, z }; }
      }
      if (best) { const dx = best.x - P.pos.x, dz = best.z - P.pos.z, d = Math.hypot(dx, dz) || 1; threat = { plan: true }; mx = dx / d; mz = dz / d; if (d > 7 * Math.max(0, tleft - 0.12) && charges > 0 && dashT <= 0 && heal <= 0) wantDash = true; }
    }
    const tgt = boss || live.sort((a, b) => a.dist2(P) - b.dist2(P))[0];
    if (tgt) facing = Math.atan2(tgt.pos.x - P.pos.x, tgt.pos.z - P.pos.z);
    if (threat?.plan) { /* planned above */ }
    else if (threat) {
      const s = threat.shape;
      if (s.type === 'line') { const fx = Math.sin(s.facing), fz = Math.cos(s.facing); const dx = P.pos.x - s.x, dz = P.pos.z - s.z; const side = dx * fz - dz * fx >= 0 ? 1 : -1; mx = fz * side; mz = -fx * side; }
      else if (s.type === 'ring') { const dx = P.pos.x - s.x, dz = P.pos.z - s.z, d = Math.hypot(dx, dz) || 1; mx = -dx / d; mz = -dz / d; }
      else { const dx = P.pos.x - s.x, dz = P.pos.z - s.z, d = Math.hypot(dx, dz) || 1; mx = dx / d; mz = dz / d; }
      if (tleft < 0.3 && charges > 0 && dashT <= 0 && heal <= 0) wantDash = true;
    } else if (tgt) {
      const dx = tgt.pos.x - P.pos.x, dz = tgt.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1; const reach = (tgt.radius || 0.5) + 2.2;
      if (d > reach) { mx = dx / d; mz = dz / d; } else if ((atkCd -= DT) <= 0) { atkCd = 0.5; tgt.takeHit({ attacker: P, damage: dps * 0.5, element: 'physical', poiseDamage: 12, dir: { x: dx / d, z: dz / d }, tags: ['light'] }); }
      if (P.hp < hp * 0.45 && fl > 0 && f % 30 === 0 && heal <= 0) { heal = 0.8; fl--; h.events.emit('heal:start', { entity: P }); }
    }
    if (wantDash) { const l = Math.hypot(mx, mz); dashDir = l > 0.05 ? { x: mx / l, z: mz / l } : { x: Math.sin(facing), z: Math.cos(facing) }; dashT = 0.22; charges--; if (recharge <= 0) recharge = 0.35; }
    let vx = mx * 7, vz = mz * 7;
    if (heal > 0) { heal -= DT; vx *= 0.35; vz *= 0.35; P.state = 'heal'; if (heal <= 0.38 && heal + DT > 0.38) P.hp = Math.min(hp, P.hp + 40); } else P.state = 'move';
    if (dashT > 0) { const el = 0.22 - dashT; P.invulnerable = el >= 0.04 && el < 0.18; vx = dashDir.x * 25; vz = dashDir.z * 25; dashT -= DT; P.state = 'dash'; } else P.invulnerable = false;
    if (recharge > 0) { recharge -= DT; if (recharge <= 0 && charges < 2) { charges++; if (charges < 2) recharge = 0.35; } }
    P.vel.set(vx, 0, vz); onFrame?.(f); h.step();
  }
  off(); return { taken, by, secs: f / 60, alive: P.hp > 0, bossHp: sys.boss?.hp ?? 0, flasks: fl };
}
