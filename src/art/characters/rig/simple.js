// SimpleRig: skinned CharacterRig with a custom procedural animate() — for non-biped enemies (owner: B).
// Provides: skeleton + skin build, sockets, root-motion measurement (local velocity / accel / yaw rate),
// action resolution with phase remap, cross-fade weights, additive hit flinch helper and spring chains.
import * as THREE from 'three';
import { buildSkeleton } from './skeleton.js';
import { SkinBuilder } from './geometry.js';
import { RigMaterials } from './materials.js';
import { CharacterRig, remapPhase } from './humanoid.js';
import { SpringChain } from './springs.js';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class SimpleRig extends CharacterRig {
  /** cfg: { defs, build(sb, skel, rig), sockets, chains, height, radius, clips:[names], aliases:{}, phases:{name:[w,a]}, animate(rig, dt, state, act), rimColor } */
  constructor(cfg) {
    super();
    this.cfg = cfg; this.height = cfg.height; this.radius = cfg.radius;
    if (cfg.rimColor) this.mats = new RigMaterials({ rimColor: cfg.rimColor });
    const skel = buildSkeleton(cfg.defs); this.skel = skel; this.bones = skel.map;
    this.model = new THREE.Group(); this.root.add(this.model); this.model.add(skel.root); this.model.updateMatrixWorld(true); skel.skeleton.calculateInverses();
    const sb = new SkinBuilder(skel); cfg.build(sb, skel, this); this.tris = sb.tris;
    for (const m of sb.build(this.mats)) { this.model.add(m); m.bind(skel.skeleton, new THREE.Matrix4()); }
    for (const [name, s] of Object.entries(cfg.sockets || {})) {
      const o = new THREE.Object3D(); o.name = 'socket_' + name; o.position.set(...(s.pos || [0, 0, 0])); this.bones[s.bone].add(o); this.sockets[name] = o;
    }
    this.chains = (cfg.chains || []).map((c) => new SpringChain(c.bones.map((n) => this.bones[n]), c));
    this.clips = ['idle', 'move', 'hit', 'stagger', 'death', ...(cfg.clips || [])];
    this.aliases = cfg.aliases || {}; this.phases = cfg.phases || {};
    this.time = 0; this.velL = new THREE.Vector3(); this.accL = new THREE.Vector3(); this.yawRate = 0; this.prev = null; this.prevYaw = 0;
    this.act = { name: null, t: 0, w: 0, fade: 1, prevName: null, prevT: 0 }; this.deathTimer = 0; this.staggerT = 0; this._memo = {};
    this.speedS = 0; this.phase = 0;
    cfg.init?.(this);
  }
  /** Canonical action name for a gameplay action name. */
  canon(name) { if (!name) return null; if (this.clips.includes(name)) return name; return this.aliases[name] || null; }
  update(dt, state = {}) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1); this.time += dt; if (this._flash) this._applyFlash();
    this.root.updateWorldMatrix(true, false);
    const m = this.root.matrixWorld; _p.setFromMatrixPosition(m); _q.setFromRotationMatrix(m); _e.setFromQuaternion(_q, 'YXZ');
    if (this.prev && dt > 0) {
      const dx = _p.x - this.prev.x, dz = _p.z - this.prev.z; const tele = dx * dx + dz * dz > 9;
      const c = Math.cos(-_e.y), s = Math.sin(-_e.y); const vx = tele ? 0 : dx / dt, vz = tele ? 0 : dz / dt;
      const lx = vx * c + vz * s, lz = -vx * s + vz * c;
      this.accL.x += (clamp((lx - this.velL.x) / dt, -50, 50) - this.accL.x) * Math.min(1, dt * 10); this.accL.z += (clamp((lz - this.velL.z) / dt, -50, 50) - this.accL.z) * Math.min(1, dt * 10);
      this.velL.set(lx, 0, lz); this.yawRate += (wrapPi(_e.y - this.prevYaw) / dt - this.yawRate) * Math.min(1, dt * 12);
    }
    this.prev = this.prev || new THREE.Vector3(); this.prev.copy(_p); this.prevYaw = _e.y;
    const speed = state.speed ?? Math.hypot(this.velL.x, this.velL.z); this.speedS += (speed - this.speedS) * Math.min(1, dt * 8);
    // action
    const A = this.act; let name = null, t = 0;
    if (state.dead) { this.deathTimer += dt; name = 'death'; t = state.deathT != null ? clamp(state.deathT, 0, 1) : clamp(this.deathTimer / (this.cfg.deathDur || 1.2), 0, 1); }
    else {
      this.deathTimer = 0;
      if (state.stagger) { this.staggerT += dt; name = 'stagger'; t = this.staggerT; }
      else { this.staggerT = 0; if (state.action) { name = this.canon(state.action.name); if (name) t = this.phases[name] ? remapPhase({ phases: this.phases[name] }, state.action, this._memo) : clamp(state.action.t ?? 0, 0, 1); } }
    }
    if (name !== A.name || (name && name !== 'stagger' && t < A.t - 0.25)) { A.prevName = A.name; A.prevT = A.t; A.fade = 0; A.name = name; }
    A.t = t; A.fade = Math.min(1, A.fade + dt / 0.1); A.w = A.name ? A.fade : 0; A.pw = A.prevName ? 1 - A.fade : 0;
    this.cfg.animate(this, dt, state, A);
    if (this.chains.length && dt > 0) {
      const inp = this._sin || (this._sin = { vx: 0, vz: 0, axl: 0, azl: 0, yawRate: 0, time: 0 });
      inp.vx = this.velL.x; inp.vz = this.velL.z; inp.axl = this.accL.x; inp.azl = this.accL.z; inp.yawRate = this.yawRate; inp.time = this.time;
      this.cfg.constrain?.(this, inp); for (const c of this.chains) c.update(dt, inp);
    }
  }
  /** Additive directional flinch on a list of bones: returns envelope amount (0..). */
  flinch(state, bones, k = 0.3) {
    const h = state.hitReact; if (!h || !(h.strength > 0) || state.dead) return 0;
    const ht = clamp(h.t ?? 0, 0, 1); const env = ht < 0.12 ? ht / 0.12 : (1 - (ht - 0.12) / 0.88) ** 2; const a = clamp(h.strength, 0, 1.5) * env * k;
    const dx = h.dirLocal?.x ?? 0, dz = h.dirLocal?.z ?? -1;
    for (const [n, f] of bones) { const b = this.bones[n]; b.rotation.x += dz * a * f; b.rotation.z += -dx * a * f; }
    return a;
  }
}

/** Piecewise keyed scalar track: keys [[t, v], ...] with smoothstep easing. */
export function track(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; let x = (t - t0) / (t1 - t0 || 1); x = x * x * (3 - 2 * x); return v0 + (v1 - v0) * x; }
  return keys[keys.length - 1][1];
}
