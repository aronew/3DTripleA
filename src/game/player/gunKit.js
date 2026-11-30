// Gun runtime for the player controller: magazines / heat, active reload with a perfect window, shots
// (bolts, bursts, pellets with falloff, rails, slugs, grenades, gravity wells) and the sustained Void Lance beam.
// Functions take the Player instance; all timing is in sim frames.
import * as THREE from 'three';

const _m = new THREE.Vector3();
// E's gun:fire vocabulary (src/fx/README.md)
const FX_KIND = { bolt: 'rifle', burst: 'rifle', shot: 'rifle', rail: 'rifle', pellets: 'scatter', slug: 'cannon', grenade: 'launcher', well: 'launcher', beam: 'beam', blast: 'scatter', lance: 'beam' };
export const fxKind = (k) => FX_KIND[k] || 'rifle';
const VISUAL = { bolt: 'player_bolt', burst: 'player_bolt', shot: 'player_bolt', rail: 'player_ember_bolt', pellets: 'player_slug', slug: 'player_slug', grenade: 'player_ember_bolt', well: 'void_orb' };

/** Lazily created per-weapon gun state. */
export function gunState(p, w) {
  let g = p.gunStates[w.id];
  if (!g) { g = p.gunStates[w.id] = { mag: w.ammo?.size ?? 0, heat: 0, overheated: false, empowered: null }; }
  return g;
}

/** Can the current gun fire a shot costing `cost` ammo / heat? */
export function hasAmmo(p, w, cost = 1) {
  const g = gunState(p, w);
  if (w.heat) return !g.overheated;
  return g.mag >= Math.max(1, cost) || cost === 0;
}

/** Muzzle position: weapon model socket when available, else an estimate in front of the chest. */
export function muzzle(p, fwd = 0.8, y = 1.25, out = {}) {
  const s = p.weaponModel?.userData?.sockets?.muzzle;
  if (s && s.getWorldPosition && p.rig?.isFallback !== true) {
    s.getWorldPosition(_m);
    // trust the socket only when it is near the character (rig may not be posed yet in headless tests)
    if (Math.hypot(_m.x - p.pos.x, _m.z - p.pos.z) < 2.5 && _m.y > 0.3) { out.x = _m.x; out.y = _m.y; out.z = _m.z; return out; }
  }
  out.x = p.pos.x + Math.sin(p.facing) * fwd; out.y = y; out.z = p.pos.z + Math.cos(p.facing) * fwd; return out;
}

/** Fire one shot spec (frame event). Returns false if dry. */
export function fireShot(p, def, a, shot) {
  const w = p.weaponDef(a.weapon); const g = w?.gun ? gunState(p, w) : null;
  const cost = shot.ammo ?? 1;
  if (g && w.ammo && cost > 0) {
    if (g.mag <= 0) { p.events?.emit('gun:dry', { entity: p, weapon: w.id }); a.dry = true; return false; }
    g.mag = Math.max(0, g.mag - cost);
  }
  const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
  const mz = muzzle(p, shot.fwd ?? 0.8, shot.y ?? 1.25, {});
  const base = p._buildHit(shot.hit, def, a);
  if (g?.empowered) { base.damage = Math.round(base.damage * (1 + g.empowered.damagePct / 100)); base.tags.push('empowered'); if (g.empowered.shots !== undefined && --g.empowered.shots <= 0) g.empowered = null; }
  const n = shot.pellets || 1, spread = shot.spread || 0;
  const onHit = p._onHitCb || (p._onHitCb = (t, r, box) => p._onHitConfirm(t, r, box));
  let range = shot.range;
  if (shot.toAim) range = Math.max(shot.minRange ?? 2, Math.min(shot.range, p.aimDist));
  for (let i = 0; i < n; i++) {
    let ang = p.facing;
    if (n > 1) ang += -spread / 2 + (spread * i) / (n - 1) + (p.world.rng.next() - 0.5) * (spread / n) * 0.5;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const pr = p.world.spawnProjectile({
      owner: p, team: 'player', kind: shot.kind, x: mz.x, z: mz.z, y: mz.y, dirX: dx, dirZ: dz, speed: shot.speed, radius: shot.radius,
      range, pierce: shot.pierce ?? 0, wallRadius: shot.wallRadius, hit: n > 1 ? { ...base, tags: base.tags } : base, falloff: shot.falloff,
      arc: shot.arc, explodeAtEnd: shot.explodeAtEnd, visual: VISUAL[shot.kind], onImpact: shot.explode || shot.well ? (proj, world) => impact(p, def, a, shot, proj, world) : null,
    });
    pr.attackId = def.id; pr.onHitEntity = onHit;
  }
  if (def.kind === 'light' || def.kind === 'heavy') p.procs.trigger('ranged_shot', { hit: base, pos: p.pos });
  const free = p.world.collision.raycast ? p.world.collision.raycast(p.pos.x, p.pos.z, fx, fz, range) : range;
  p.events?.emit('gun:fire', { entity: p, weapon: a.weapon, muzzle: mz, dir: { x: fx, y: 0, z: fz }, kind: fxKind(shot.kind), shot: shot.kind, element: base.element, attackId: def.id,
    pellets: n > 1 ? n : undefined, spread: n > 1 ? spread : undefined, range, to: { x: p.pos.x + fx * free, y: mz.y, z: p.pos.z + fz * free }, hit: base, empowered: !!g?.empowered });
  const rk = def.recoil ?? 0.05; if (rk) p.events?.emit('camera:kick', { dir: { x: -fx, z: -fz }, strength: rk });
  return true;
}

/** Grenade explosion / gravity well spawned where a special projectile lands. */
function impact(p, def, a, shot, proj, world) {
  const x = proj.x, z = proj.z, onHit = p._onHitCb;
  if (shot.explode) {
    const E = shot.explode;
    world.spawnHitbox({ owner: p, team: 'player', follow: false, x, z, facing: 0, duration: 3 / 60, shape: { type: 'circle', r: E.r }, attackId: def.id + ':blast', hit: p._buildHit(E.hit, def, a), onHit, persistOnDeath: true });
    for (let i = 1; i <= (E.pulses || 0); i++) world.spawnHitbox({ owner: p, team: 'player', follow: false, x, z, facing: 0, start: world.time + (i * E.every) / 60, duration: 2 / 60, shape: { type: 'circle', r: E.r * 0.85 }, attackId: def.id + ':fire', hit: p._buildHit(E.pulseHit, def, a), onHit, persistOnDeath: true });
    p.events?.emit('gun:explode', { entity: p, weapon: a.weapon, pos: { x, z }, radius: E.r, element: E.hit.element, duration: ((E.pulses || 0) * E.every) / 60 });
    p.events?.emit('camera:shake', { strength: 0.22, duration: 0.2 });
  }
  if (shot.well) {
    const W = shot.well; const n = Math.floor(W.frames / W.every);
    for (let i = 0; i < n; i++) world.spawnHitbox({ owner: p, team: 'player', follow: false, x, z, facing: 0, start: world.time + (i * W.every) / 60, duration: 1 / 60, shape: { type: 'circle', r: W.r }, attackId: def.id + ':pull', hit: p._buildHit(W.hit, def, a), onHit, persistOnDeath: true });
    world.spawnHitbox({ owner: p, team: 'player', follow: false, x, z, facing: 0, start: world.time + W.frames / 60, duration: 3 / 60, shape: { type: 'circle', r: W.r * 0.8 }, attackId: def.id + ':collapse', hit: p._buildHit(W.endHit, def, a), onHit, persistOnDeath: true });
    p.events?.emit('gun:well', { entity: p, pos: { x, z }, radius: W.r, duration: W.frames / 60 });
  }
}

/** One frame of a sustained beam. Returns true while the beam keeps the timeline held. */
export function beamFrame(p, def, a) {
  const S = def.sustain, w = p.weaponDef(a.weapon), g = gunState(p, w);
  a.sustainF = (a.sustainF || 0) + 1;
  const holding = a.sustainF <= S.minFrames || p.input.held('attack');
  if (!holding || g.overheated || a.sustainF > S.maxFrames) { endBeam(p, a); return false; }
  g.heat += S.heat; g.coolDelay = 0.35;
  const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
  const free = p.world.collision.raycast ? p.world.collision.raycast(p.pos.x, p.pos.z, fx, fz, S.len + 0.6) : S.len + 0.6;
  const len = Math.max(0.5, Math.min(S.len, free - 0.6));
  const mz = muzzle(p, 0.6, 1.2, a._mz || (a._mz = {}));
  const to = a._bt || (a._bt = {}); to.x = p.pos.x + fx * (0.6 + len); to.y = 1.2; to.z = p.pos.z + fz * (0.6 + len);
  p.events?.emit('gun:beam', { entity: p, weapon: a.weapon, from: mz, to, t: a.sustainF / 60, heat: g.heat / w.heat.max, ramp: rampMult(S, a) });
  if ((a.sustainF - 1) % S.tick === 0) {
    a.beamTicks = (a.beamTicks || 0) + 1;
    const hit = p._buildHit(S.hit, def, a);
    hit.damage = Math.max(1, Math.round(hit.damage * rampMult(S, a)));
    if (g.empowered) hit.damage = Math.round(hit.damage * (1 + g.empowered.damagePct / 100));
    if (S.corrodeEvery && a.beamTicks % S.corrodeEvery === 0) hit.status = { id: 'corrode', stacks: 1 };
    p.world.spawnHitbox({ owner: p, team: 'player', shape: { type: 'capsule', len, radius: S.radius, fwd: 0.6 }, duration: 1 / 60, attackId: def.id, weapon: a.weapon, hit, onHit: p._onHitCb || (p._onHitCb = (t, r, box) => p._onHitConfirm(t, r, box)) });
    p.events?.emit('gun:fire', { entity: p, weapon: a.weapon, muzzle: mz, dir: { x: fx, y: 0, z: fz }, kind: 'beam', element: 'void', attackId: def.id, range: len, to: { x: to.x, y: to.y, z: to.z }, hit });
  }
  if (g.heat >= w.heat.max) { g.heat = w.heat.max; overheat(p, w, g); endBeam(p, a); return false; }
  return true;
}
function rampMult(S, a) { return 1 + (S.ramp.mult - 1) * Math.min(1, (a.sustainF || 0) / 60 / S.ramp.time); }
function endBeam(p, a) { if (!a.beamEnded) { a.beamEnded = true; p.events?.emit('gun:beam:stop', { entity: p, weapon: a.weapon }); } }

export function overheat(p, w, g) {
  g.overheated = true; p.events?.emit('gun:overheat', { entity: p, weapon: w.id });
  p.events?.emit('ui:toast', { text: 'Void Lance overheated' });
}

/** Per-tick passive: heat cooling (only when not firing). */
export function coolGuns(p, dt) {
  for (const id in p.gunStates) {
    const w = p.weaponDef(id), g = p.gunStates[id]; if (!w?.heat) continue;
    if (g.coolDelay > 0) { g.coolDelay -= dt; continue; }
    if (!g.overheated && g.heat > 0) g.heat = Math.max(0, g.heat - w.heat.coolPerSec * dt);
    if (g.empowered?.until !== undefined && p.world.time >= g.empowered.until) g.empowered = null;
  }
}

// ───────────────────────────────────────────── active reload / vent
export function needsReload(p, w) { const g = gunState(p, w); return w.heat ? g.overheated || g.heat > 0 : g.mag < w.ammo.size; }

export function startReload(p, w, forced = false) {
  const g = gunState(p, w);
  const R = w.heat ? w.heat.vent : w.ammo;
  const frames = w.heat ? (forced ? w.heat.overheatFrames : R.frames) : R.reloadFrames;
  const perfect = w.heat ? R.perfect : R.perfect;
  p.reload = { f: 0, frames, perfect, jammed: false, weapon: w.id, kind: w.heat ? 'vent' : 'mag', forced };
  p.atk = null; p.charge = null; p._setState('reload');
  p.events?.emit('reload:start', { entity: p, weapon: w.id, frames, perfect, kind: p.reload.kind, mag: g.mag });
  p.events?.emit('gun:reload', { entity: p, weapon: w.id, kind: p.reload.kind, frames });
}

/** Active-reload input: returns 'perfect' | 'jam' | null. */
export function reloadPress(p) {
  const r = p.reload; if (!r || r.jammed) return null;
  if (r.f >= r.perfect[0] && r.f <= r.perfect[1]) { finishReload(p, true); return 'perfect'; }
  if (r.f < r.perfect[0]) { r.jammed = true; const w = p.weaponDef(r.weapon); r.frames += w.ammo?.jamFrames ?? 20; p.events?.emit('reload:jam', { entity: p, weapon: r.weapon }); return 'jam'; }
  return null;
}

export function finishReload(p, perfect) {
  const r = p.reload; const w = p.weaponDef(r.weapon), g = gunState(p, w);
  if (w.heat) { g.heat = 0; g.overheated = false; } else g.mag = w.ammo.size;
  if (perfect) {
    const B = w.ammo?.perfectBonus || w.heat?.perfectBonus || { damagePct: 20 };
    g.empowered = w.heat ? { damagePct: B.damagePct, until: p.world.time + (B.frames || 300) / 60 } : { damagePct: B.damagePct, shots: w.ammo.size };
    p.events?.emit('reload:perfect', { entity: p, weapon: w.id });
    p.events?.emit('camera:shake', { strength: 0.08, duration: 0.1 });
  }
  p.events?.emit('reload:end', { entity: p, weapon: w.id, perfect: !!perfect });
  p.reload = null; p._setState('move');
}
