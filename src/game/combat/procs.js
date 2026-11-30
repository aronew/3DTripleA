// Proc runtime: executes meta-defined proc behaviours (src/meta README "Proc triggers") for the player.
// Procs arrive as plain objects from ctx.meta.playerStats().procs:
//   { id, trigger, effect, param, [param]:value, status?, element?, radius?, duration?, cooldown?, condition?, every?, threshold? }
// Triggers emitted by the player controller: light_hit, light_finisher, heavy_hit, heavy_release_full, dash, dash_end,
// perfect_dash, kill, crit, status_apply, ranged_shot, ranged_hit, flask, low_hp.
import { applyStatus, statusStacks, STATUS_DEFS } from './damage.js';

export class ProcRuntime {
  constructor(player, world, events) {
    this.player = player; this.world = world; this.events = events;
    this.procs = []; this.cd = new Map(); this.counts = new Map();
  }
  setProcs(list) { this.procs = Array.isArray(list) ? list : []; }
  has(effect) { return this.procs.some((p) => p.effect === effect); }
  value(p) { return p[p.param] ?? p.stacks ?? p.damage ?? 0; }
  sum(trigger, effect) { let v = 0; for (const p of this.procs) if (p.trigger === trigger && p.effect === effect) v += this.value(p); return v; }

  _condition(p, info) {
    const t = info.target;
    switch (p.condition) {
      case undefined: case null: case '': return true;
      case 'target_burning': return !!t && stacks(t, 'burn') > 0;
      case 'target_corroded': return !!t && stacks(t, 'corrode') > 0;
      case 'status_shock': return info.statusId === 'shock';
      case 'status_shock_on_corroded': return info.statusId === 'shock' && !!t && stacks(t, 'corrode') > 0;
      default: return true;
    }
  }
  /** Fire a trigger. info: { target?, pos?{x,z}, hit? (mutable hit template), statusId?, result? } */
  trigger(name, info = {}) {
    if (!this.procs.length) return;
    const now = this.world.time;
    for (const p of this.procs) {
      if (p.trigger !== name) continue;
      if (p.every) { const n = (this.counts.get(p.id) || 0) + 1; this.counts.set(p.id, n); if (n % p.every !== 0) continue; }
      if (p.threshold && name === 'low_hp' && !(this.player.hp / this.player.maxHp < p.threshold)) continue;
      if (!this._condition(p, info)) continue;
      const until = this.cd.get(p.id) || 0; if (now < until) continue;
      if (p.chancePct != null && p.effect !== 'apply_status' && this.world.rng.next() * 100 >= p.chancePct) continue;
      if (this._run(p, info)) {
        if (p.cooldown) this.cd.set(p.id, now + p.cooldown);
        this.events?.emit('proc', { id: p.id, trigger: name, effect: p.effect, pos: info.pos || this.player.pos, target: info.target || null, proc: p });
      }
    }
  }
  _run(p, info) {
    const pl = this.player, w = this.world, v = this.value(p), pos = info.pos || pl.pos;
    switch (p.effect) {
      case 'apply_status': {
        const st = { id: p.status, stacks: p.param === 'stacks' ? v : (p.stacks || 1) };
        if (p.chancePct != null && w.rng.next() * 100 >= (p.param === 'chancePct' ? v : p.chancePct)) return false;
        if (info.target) return giveStatus(info.target, st, pl, this.events);
        if (info.hit) { info.hit.status = st; return true; } // e.g. ranged_shot → next projectile carries it
        return false;
      }
      case 'spawn_mine': {
        const arm = p.armTime ?? 0.4, life = p.lifetime ?? 6;
        const hb = w.spawnHitbox({ owner: pl, team: 'player', follow: false, x: pos.x, z: pos.z, facing: 0, start: w.time + arm, end: w.time + arm + life,
          shape: { type: 'circle', r: p.radius ?? 2.2 }, attackId: 'proc:' + p.id, persistOnDeath: true,
          hit: { damage: p.param === 'damage' ? v : 15, element: p.element || 'arc', poiseDamage: 8, knockback: 3, hitstop: 0.03, status: p.status ? { id: p.status, stacks: 1 } : undefined, tags: ['proc', 'mine'] } });
        hb.onHit = () => { hb.dead = true; this.events?.emit('proc:detonate', { id: p.id, pos: { x: hb.x, z: hb.z }, radius: p.radius ?? 2.2, element: p.element }); };
        this.events?.emit('proc:mine', { id: p.id, pos: { x: pos.x, z: pos.z }, radius: p.radius ?? 2.2, arm, life });
        return true;
      }
      case 'shockwave': case 'nova': case 'explode': case 'implode': {
        w.spawnHitbox({ owner: pl, team: 'player', follow: false, x: pos.x, z: pos.z, facing: pl.facing, duration: 4 / 60, attackId: 'proc:' + p.id, shape: { type: 'circle', r: p.radius ?? 3 },
          hit: { damage: p.param === 'damage' ? v : 20, element: p.element || 'physical', poiseDamage: 20, knockback: p.effect === 'implode' ? -4 : 7, hitstop: 0.04, status: p.status ? { id: p.status, stacks: 1 } : undefined, tags: ['proc', p.effect] } });
        this.events?.emit('camera:shake', { strength: 0.25, duration: 0.2 });
        return true;
      }
      case 'spread_status': {
        const n = p.param === 'targets' ? v : 2, src = info.target; if (!src) return false;
        const list = w.enemies.filter((e) => e.alive && e !== src).map((e) => [e, Math.hypot(e.pos.x - src.pos.x, e.pos.z - src.pos.z)]).filter((a) => a[1] <= (p.radius ?? 4.5)).sort((a, b) => a[1] - b[1]).slice(0, n);
        for (const [e] of list) giveStatus(e, { id: p.status || 'burn', stacks: Math.max(1, stacks(src, p.status || 'burn')) }, pl, this.events);
        return list.length > 0;
      }
      case 'chain_extra': return true; // read passively via player.chainExtra()
      case 'buff': {
        const b = { until: w.time + (p.duration ?? 3), attackSpeedPct: p.attackSpeedPct || 0, damagePct: p.damagePct || 0, id: p.id };
        if (p.param === 'attackSpeedPct') b.attackSpeedPct = v; if (p.param === 'damagePct') b.damagePct = v;
        if (p.trigger === 'low_hp') b.until = w.time + 0.25; // refreshed while low
        pl.buffs = pl.buffs.filter((x) => x.id !== p.id); pl.buffs.push(b); if (p.status) b.status = p.status;
        return true;
      }
      case 'ward': pl.ward = { reductionPct: v, until: w.time + (p.duration ?? 4) }; return true;
      case 'shield': pl.shield = Math.max(pl.shield || 0, v); pl.shieldUntil = w.time + (p.duration ?? 5); return true;
      case 'refund_dash': if (pl.dashCharges >= pl.maxDashCharges) return false; pl.dashCharges++; return true;
      case 'empower_next': pl.empower = { damagePct: v, until: w.time + (p.duration ?? 2.5) }; return true;
      case 'extra_stacks': return true; // applied when hits are built (see Player._buildHit)
      case 'empower_status': { // perfect reload → every hit of the next magazine applies the status
        const w = pl.weapon; if (!w?.gun || !pl.gunStates) return false;
        const g = pl.gunStates[w.id]; if (!g) return false;
        g.empowerStatus = { id: p.status || 'burn', stacks: p.param === 'stacks' ? v : (p.stacks || 1) }; g.empowerStatusSpent = false; return true;
      }
      case 'empower_shot': { // last round of a magazine: bonus damage + poise (staggers)
        if (!info.hit) return false;
        const dp = p.param === 'damagePct' ? v : (p.damagePct || 0), pp = p.poiseDamagePct ?? 0;
        info.hit.damage = Math.max(1, Math.round(info.hit.damage * (1 + dp / 100)));
        info.hit.poiseDamage = (info.hit.poiseDamage || 0) * (1 + pp / 100) + (pp >= 100 ? 40 : 0);
        info.hit.tags = [...(info.hit.tags || []), 'lastRound', 'breaksArmor']; return true;
      }
      default: return true; // effects without gameplay hooks yet still announce themselves via the 'proc' event
    }
  }
}

function stacks(t, id) { return t.statuses ? statusStacks(t, id) : 0; }
/** Apply a status to any entity (world-managed via damage.js, or entities exposing applyStatus(id, stacks, duration)). */
export function giveStatus(target, st, source, events) {
  if (!target?.alive) return false;
  if (target.worldManaged) applyStatus(target, st, source); else if (target.applyStatus) target.applyStatus(st.id, st.stacks || 1, st.duration ?? STATUS_DEFS[st.id]?.duration ?? 3);
  else return false;
  events?.emit('status:apply', { target, id: st.id, stacks: stacks(target, st.id) });
  return true;
}
