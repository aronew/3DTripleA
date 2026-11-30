// CharacterRig base + procedural humanoid animator (owner: B).
// Pipeline per update(dt, state):
//   1. measure root motion (world) -> local velocity / accel / yaw rate (drives springs, lean)
//   2. locomotion pose (stance<->run blend + gait oscillators), gait feet world-locked during contact
//   3. action clip (sampled at gameplay-normalized t) -> full-body or upper-body layer
//   4. cross-fade on source change (snapshot of last final pose), additive hit flinch + breathing
//   5. FK, pelvis; leg 2-bone IK to (gait|authored) foot targets with ground clamp; weapon-driven arm IK
//      (right hand to grip, free wrist roll around the haft), left hand IK onto the haft; socket = exact grip
//   6. spring chains (cloak / tabard / sash) with leg-collision constraints
import * as THREE from 'three';
import { buildSkeleton } from './skeleton.js';
import { SkinBuilder } from './geometry.js';
import { RigMaterials } from './materials.js';
import { PoseLayout, compileClip, sampleClip, blendInto, lerpInto, EASE } from './clips.js';
import { SpringChain } from './springs.js';

const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V(), _d = V(), _k = V(), _pole = V(), _t = V(), _u = V(), _w = V(), _x = V(), _y = V(), _z = V();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0), AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrapPi = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

// ---- IK helpers -------------------------------------------------------------------------------
function setWorldQuat(bone, qWorld, w = 1) {
  bone.parent.getWorldQuaternion(_q3).invert();
  _q4.copy(qWorld).premultiply(_q3);
  if (w >= 1) bone.quaternion.copy(_q4); else bone.quaternion.slerp(_q4, w);
}
function rotateBoneTo(bone, from, to, w) {
  _q1.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_q2); _q2.premultiply(_q1);
  setWorldQuat(bone, _q2, w);
  bone.updateMatrixWorld(true);
}
/** Analytic two-bone IK in world space. Returns reach ratio (dist / maxReach, unclamped). */
export function solveTwoBone(upper, lower, end, target, pole, l1, l2, w = 1) {
  upper.getWorldPosition(_a);
  _d.subVectors(target, _a); const raw = _d.length();
  const dist = clamp(raw, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995); _d.normalize();
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  _pole.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_pole.lengthSq() < 1e-8) _pole.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _pole.normalize();
  _k.copy(_a).addScaledVector(_d, cosA * l1).addScaledVector(_pole, sinA * l1);
  lower.getWorldPosition(_b);
  _u.subVectors(_b, _a); _w.subVectors(_k, _a); rotateBoneTo(upper, _u, _w, w);
  lower.getWorldPosition(_b); end.getWorldPosition(_c);
  _t.copy(_a).addScaledVector(_d, dist);
  _u.subVectors(_c, _b); _w.subVectors(_t, _b); rotateBoneTo(lower, _u, _w, w);
  return raw / (l1 + l2);
}

/**
 * Map gameplay-normalized action time onto a clip's authored phase windows (clip.phases = [windupEnd, activeEnd]).
 * Uses action.bounds = [windupEnd, activeEnd] when gameplay supplies them; otherwise learns the boundaries from the
 * observed phase transitions per action name (first occurrence falls back to identity timing).
 */
export function remapPhase(clip, action, memo) {
  const t = clamp(action.t ?? 0, 0, 1); const ph = clip.phases; if (!ph) return t;
  let b0, b1;
  if (action.bounds && action.bounds[1] > action.bounds[0]) { b0 = action.bounds[0]; b1 = action.bounds[1]; }
  else {
    const key = action.name; const m = memo[key] || (memo[key] = { b0: ph[0], b1: ph[1], last: null, lt: 0 });
    if (m.last === 'windup' && action.phase === 'active') m.b0 = m.lt * 0.5 + t * 0.5;
    if (m.last === 'active' && action.phase === 'recover') m.b1 = Math.max(m.b0 + 0.01, m.lt * 0.5 + t * 0.5);
    m.last = action.phase; m.lt = t; b0 = m.b0; b1 = Math.max(m.b1, b0 + 0.01);
    if (action.phase === 'windup') return ph[0] * clamp(t / Math.max(b0, 0.01), 0, 0.999);
    if (action.phase === 'active') return ph[0] + (ph[1] - ph[0]) * clamp((t - b0) / (b1 - b0), 0, 1);
    if (action.phase === 'recover') return ph[1] + (1 - ph[1]) * clamp((t - b1) / Math.max(1 - b1, 0.01), 0, 1);
  }
  if (t < b0) return ph[0] * t / Math.max(b0, 1e-3);
  if (t < b1) return ph[0] + (ph[1] - ph[0]) * (t - b0) / (b1 - b0);
  return ph[1] + (1 - ph[1]) * (t - b1) / Math.max(1 - b1, 1e-3);
}

const FLASH_MS = 80;
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---- base rig ---------------------------------------------------------------------------------
export class CharacterRig {
  constructor() {
    this.root = new THREE.Group(); this.root.name = 'CharacterRig';
    this.sockets = {}; this.clips = []; this.height = 1.8; this.radius = 0.4;
    this.mats = new RigMaterials(); this.tris = 0; this._geos = [];
  }
  attach(obj, socketName) {
    const s = this.sockets[socketName]; if (!s) { console.warn('[rig] unknown socket', socketName); return false; }
    s.add(obj); this.onAttach?.(obj, socketName); return true;
  }
  detach(obj) { this.onDetach?.(obj); obj.parent?.remove(obj); }
  /**
   * Hit flash: additive, fresnel-weighted, white-hot emissive (never replaces albedo). A call with a higher amount than the
   * previous request triggers a flash that decays to 0 within FLASH_MS (80 ms, real time) — repeated calls with the same or
   * lower amount (e.g. a gameplay-side fade) do not extend it. amount 0 clears.
   */
  setTint(color, amount) {
    const a = clamp(amount || 0, 0, 1); const now = nowMs();
    if (a <= 0) { this._flash = null; this._flashReq = 0; this.mats.setTint(color, 0); return; }
    if (a > (this._flashReq || 0) + 0.04 || !this._flash) this._flash = { color, peak: a, t0: now };
    this._flashReq = a; this._applyFlash(now);
  }
  _applyFlash(now = nowMs()) {
    const f = this._flash; if (!f) return;
    const k = 1 - (now - f.t0) / FLASH_MS;
    if (k <= 0) { this._flash = null; this._flashReq = 0; this.mats.setTint(f.color, 0); return; }
    this.mats.setTint(f.color, f.peak * k * k);
  }
  setDissolve(a) { this.mats.setDissolve(clamp(a, 0, 1)); }
  update() {}
  dispose() { this.root.traverse((o) => { if (o.isSkinnedMesh) { o.geometry.dispose(); o.skeleton?.boneTexture?.dispose(); } }); this.mats.dispose(); this.root.removeFromParent(); }
}

/**
 * HumanoidRig config:
 *  P            proportions (for info), defs: bone defs (see skeleton.js), height, radius
 *  build(sb, skel, rig)  add skinned parts to SkinBuilder
 *  poseBones    bone names driven by FK pose channels
 *  upperBones   bones taken from upper-body clips
 *  stance, run  authoring pose objects (locomotion endpoints), runSpeed (m/s at which run pose is full)
 *  clips        {name: clipDef}, aliases {name: target}
 *  chains       [{bones:[names], ...SpringChain cfg}]
 *  sockets      {name: {bone, pos:[x,y,z], rot:[deg]}}
 *  gait         {legLen, lift, stanceW, maxContact, cycle:[slow, fast], bob}
 *  weapon       {gripOffset, lhGrip} (enables weapon-driven right arm when pose ww>0)
 *  constrain(rig)  optional per-frame spring constraint hook
 */
export class HumanoidRig extends CharacterRig {
  constructor(cfg) {
    super();
    this.cfg = cfg; this.height = cfg.height; this.radius = cfg.radius;
    if (cfg.rimColor) this.mats = new RigMaterials({ rimColor: cfg.rimColor });
    const skel = buildSkeleton(cfg.defs); this.skel = skel; this.bones = skel.map;
    this.model = new THREE.Group(); this.model.name = 'model'; this.root.add(this.model);
    this.model.add(skel.root); this.model.updateMatrixWorld(true); skel.skeleton.calculateInverses();
    const sb = new SkinBuilder(skel); cfg.build(sb, skel, this);
    this.tris = sb.tris;
    for (const mesh of sb.build(this.mats)) { this.model.add(mesh); mesh.bind(skel.skeleton, new THREE.Matrix4()); }
    // sockets
    for (const [name, s] of Object.entries(cfg.sockets || {})) {
      const o = new THREE.Object3D(); o.name = 'socket_' + name; o.position.set(...(s.pos || [0, 0, 0]));
      if (s.rot) o.rotation.set(...s.rot.map((d) => d * Math.PI / 180));
      this.bones[s.bone].add(o); this.sockets[name] = o; o.userData.restQuat = o.quaternion.clone();
    }
    // pose system
    this.layout = new PoseLayout(cfg.poseBones);
    this.stanceData = this.layout.write(this.layout.create(), cfg.stance);
    this.runData = this.layout.write(Float32Array.from(this.stanceData), cfg.run || {});
    this.kindData = {};
    for (const [k, v] of Object.entries(cfg.kindPoses || {})) { const st = this.layout.write(Float32Array.from(this.stanceData), v.stance || {}); this.kindData[k] = { stance: st, run: this.layout.write(Float32Array.from(st), Object.assign({}, cfg.run, v.run || {})) }; }
    this.clipMap = {};
    for (const [name, def] of Object.entries(cfg.clips || {})) this.clipMap[name] = compileClip(this.layout, name, def, cfg.stance);
    this.aliases = cfg.aliases || {};
    this.clips = [...Object.keys(this.clipMap), ...Object.keys(this.aliases), 'idle', 'run', 'hit', ...(cfg.extraClipNames || [])];
    this.upperBones = cfg.upperBones || ['spine', 'chest', 'neck', 'head', 'clav_r', 'clav_l', 'upperarm_r', 'upperarm_l', 'forearm_r', 'forearm_l', 'hand_r', 'hand_l'];
    const L = this.layout;
    this.loco = L.create(); this.act = L.create(); this.target = L.create(); this.final = L.create(); this.fadeFrom = L.create(); this.tmp = L.create();
    this.fade = 1; this.fadeDur = 0.1; this.source = null; this.firstFrame = true;
    // gait
    const g = this.gait = Object.assign({ lift: 0.14, stanceW: 0.12, maxContact: 0.95, cycle: [1.2, 0.62], bob: 0.035, footPitch: 0.5 }, cfg.gait || {});
    const bp = skel.bindPos;
    this.thighLen = bp.thigh_l.distanceTo(bp.shin_l); this.shinLen = bp.shin_l.distanceTo(bp.foot_l);
    this.armLen1 = bp.upperarm_l.distanceTo(bp.forearm_l); this.armLen2 = bp.forearm_l.distanceTo(bp.hand_l);
    g.legLen = this.thighLen + this.shinLen; this.ankleY = bp.foot_l.y; this.hipBindY = bp.hips.y;
    this.phase = 0; this.locoW = 0; this.speedS = 0;
    this.feet = [0, 1].map((i) => ({ side: i === 0 ? 'l' : 'r', sx: i === 0 ? 1 : -1, planted: true, lock: V(), from: V(), cur: V(), yaw: 0, fromYaw: 0, swingT: 1, stepping: false, init: false }));
    // motion measurement
    this.prevPos = V(); this.velW = V(); this.velL = V(); this.accL = V(); this.yaw = 0; this.prevYaw = 0; this.yawRate = 0; this.time = 0; this.hasPrev = false;
    // chains
    this.chains = (cfg.chains || []).map((c) => new SpringChain(c.bones.map((n) => this.bones[n]), c));
    this.chainByName = {}; (cfg.chains || []).forEach((c, i) => (this.chainByName[c.name || 'c' + i] = this.chains[i]));
    this.weaponKind = null; this.deathTimer = 0; this.staggerTime = 0; this.metrics = { reachL: 0, reachR: 0 };
    this._phaseMemo = {}; this.kneeL = V(); this.kneeR = V(); this.footLocal = [V(), V()];
    this.debugFootContact = [false, false];
    cfg.init?.(this);
  }

  // ---------------------------------------------------------------------------------------------
  resolveClip(name) {
    if (!name) return null;
    if (this.weaponKind && this.clipMap[this.weaponKind + '_' + name]) return this.clipMap[this.weaponKind + '_' + name];
    if (this.clipMap[name]) return this.clipMap[name];
    const al = this.aliases[name]; if (al && this.clipMap[al]) return this.clipMap[al];
    return null;
  }

  update(dt, state = {}) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1); this.time += dt; if (this._flash) this._applyFlash();
    const L = this.layout, cfg = this.cfg;
    this.root.updateWorldMatrix(true, false);
    this._measure(dt);

    // --- 1. pick action source
    let clip = null, ct = 0, src = null;
    if (state.dead) {
      this.deathTimer += dt; clip = this.clipMap.death;
      ct = state.deathT != null ? clamp(state.deathT, 0, 1) : clamp(this.deathTimer / (cfg.deathDur || 1.3), 0, 1); src = 'death';
    } else {
      this.deathTimer = 0;
      if (state.stagger) { this.staggerTime += dt; clip = this.clipMap.stagger; ct = this.staggerTime / (clip?.dur || 1); src = 'stagger'; }
      else {
        this.staggerTime = 0;
        if (state.dash && this.clipMap.dash) { clip = this.clipMap.dash; ct = clamp(state.dash.t ?? 0.5, 0, 1); src = 'dash'; }
        else if (state.action) { clip = this.resolveClip(state.action.name); ct = clip ? remapPhase(clip, state.action, this._phaseMemo) : 0; src = clip ? clip.name : null; if (state.action.charge != null) this.charge = state.action.charge; }
      }
    }
    if (!clip) src = null;

    // --- 2. locomotion
    const speed = Math.max(0, state.speed ?? Math.hypot(this.velL.x, this.velL.z));
    const lockLegs = state.dead || state.stagger || (clip && clip.feet);
    // Effective locomotion dt: when the render dt and the sim step disagree (manual stepping: n fixed steps then one
    // render with dt=1/60), infer elapsed time from the root's actual displacement so stride/phase stay distance-matched.
    const moved = Math.hypot(this.velL.x, this.velL.z) * dt;
    const locoDt = speed > 0.5 && moved > 0 ? clamp(moved / speed, dt, 0.25) : dt; this.locoDt = locoDt;
    this._locomotion(locoDt, speed, state, clip && clip.feet ? 0 : 1);

    // --- 3. target pose
    this.target.set(this.loco);
    if (clip) { sampleClip(clip, ct, this.act); this._wrapAngles(this.act); this.onClipSampled?.(clip, ct, this.act, state); blendInto(this.target, this.act, 1, L, clip.upper, this.upperBones); }
    if (!clip || clip.upper) this.target[L.FEETW] = 0;

    // --- 4. cross-fade on source change
    const restart = src && src === this.source && src !== 'stagger' && ct < (this._lastCt ?? 0) - 0.25; this._lastCt = ct;
    if (src !== this.source || restart) {
      const prev = this.source; this.source = src;
      if (!this.firstFrame) {
        this.fadeFrom.set(this.final); this.fade = 0;
        this.fadeDur = src === null ? (prev === 'dash' ? 0.12 : 0.2) : (clip.fadeIn ?? (src === 'death' || src === 'stagger' ? 0.1 : 0.07));
      }
    }
    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / this.fadeDur); const e = EASE.io(this.fade);
      lerpInto(this.final, this.fadeFrom, this.target, e);
      for (const i of this.angCh) this.final[i] = this.fadeFrom[i] + wrapPi(this.target[i] - this.fadeFrom[i]) * e;
    }
    else this.final.set(this.target);
    this.firstFrame = false;
    const P = this.final;
    // additive layers: breathing, hit flinch, charge tremble
    this._additive(P, state, clip);

    // --- 5. apply FK
    const bi = L.bi;
    for (const name of L.bones) { const o = bi[name]; const b = this.bones[name]; _e.set(P[o], P[o + 1], P[o + 2], 'YXZ'); b.quaternion.setFromEuler(_e); }
    const hips = this.bones.hips; const hb = this.skel.bindPos.hips;
    hips.position.set(hb.x + P[L.PELVIS], hb.y + P[L.PELVIS + 1], hb.z + P[L.PELVIS + 2]);
    for (const s of ['l', 'r']) { this.bones['thigh_' + s].quaternion.identity(); this.bones['shin_' + s].quaternion.identity(); }
    this.model.updateMatrixWorld(true);

    // --- legs
    this._legs(P, lockLegs);
    // --- arms / weapon
    this._arms(P, state);
    this.onAfterPose?.(P, state, clip, ct);
    // --- springs
    this._springs(this.locoDt ?? dt);
  }

  // yaw-like channels that may spin past 360 inside a clip are wrapped so cross-fades never unwind a spin
  get angCh() { return this._angCh || (this._angCh = [this.layout.bi.hips + 1, this.layout.W].filter((x) => x >= 0)); }
  _wrapAngles(P) { for (const i of this.angCh) P[i] = wrapPi(P[i]); }

  // ---------------------------------------------------------------------------------------------
  _measure(dt) {
    const m = this.root.matrixWorld; _a.setFromMatrixPosition(m);
    _q1.setFromRotationMatrix(_m.extractRotation(m)); _e.setFromQuaternion(_q1, 'YXZ'); const yaw = _e.y;
    if (!this.hasPrev || dt <= 0) { if (!this.hasPrev) { this.prevPos.copy(_a); this.prevYaw = yaw; this.hasPrev = true; } this.yaw = yaw; return; }
    const dx = _a.x - this.prevPos.x, dz = _a.z - this.prevPos.z;
    if (dx * dx + dz * dz > 9) { this._resetFeet = true; this.velW.set(0, 0, 0); }
    else this.velW.set(dx / dt, 0, dz / dt);
    this.prevPos.copy(_a);
    const yr = wrapPi(yaw - this.prevYaw) / dt; this.prevYaw = yaw; this.yaw = yaw;
    this.yawRate += (yr - this.yawRate) * Math.min(1, dt * 12);
    const c = Math.cos(-yaw), s = Math.sin(-yaw);
    const lx = this.velW.x * c + this.velW.z * s, lz = -this.velW.x * s + this.velW.z * c;
    const ax = (lx - this.velL.x) / dt, az = (lz - this.velL.z) / dt;
    this.accL.x += (clamp(ax, -60, 60) - this.accL.x) * Math.min(1, dt * 10); this.accL.z += (clamp(az, -60, 60) - this.accL.z) * Math.min(1, dt * 10);
    this.velL.set(lx, 0, lz);
  }

  _locomotion(dt, speed, state, gaitOn) {
    const g = this.gait, L = this.layout, out = this.loco;
    this.speedS += (speed - this.speedS) * Math.min(1, dt * 10);
    const runW = clamp(this.speedS / (this.cfg.runSpeed || 6), 0, 1);
    this.locoW = EASE.io(runW);
    const kd = this.kindData[this.weaponKind]; lerpInto(out, kd ? kd.stance : this.stanceData, kd ? kd.run : this.runData, this.locoW);
    // gait timing
    const s = speed; const moving = s > 0.35;
    const T = g.cycle[0] + (g.cycle[1] - g.cycle[0]) * clamp((s - 1) / 6, 0, 1);
    const duty = clamp(g.maxContact * g.legLen / Math.max(s * T, 1e-3), 0.2, 0.62);
    if (moving) this.phase = (this.phase + dt / T) % 1;
    this.cycleT = T; this.duty = duty; this.contactLen = s * duty * T;
    const ph = this.phase, f = this.locoW;
    // procedural gait layer
    const sw = Math.cos(TAU * ph) * f; // +1 when left foot forward (landing)
    const bi = L.bi, mv = this._moveDir(state);
    const fwdness = Math.max(0, mv.z);
    const ang = (name, ax, v) => { const o = bi[name]; if (o !== undefined) out[o + ax] += v; };
    const A = this.cfg.armSwing ?? 0.55;
    ang('upperarm_l', 0, sw * A); ang('forearm_l', 0, -0.35 * f - Math.max(0, -sw) * 0.4 * f);
    ang('upperarm_r', 0, -sw * A * (this.cfg.rightArmSwing ?? 1)); ang('forearm_r', 0, -0.35 * f - Math.max(0, sw) * 0.4 * f);
    const tw = this.cfg.twist ?? 1; ang('chest', 1, -sw * 0.16 * tw * fwdness); ang('hips', 1, sw * 0.14 * tw * fwdness); ang('spine', 1, -sw * 0.04);
    // lean into motion + acceleration, roll into turns
    const lean = clamp(0.045 * this.speedS + 0.02 * this.accL.z, -0.25, 0.5) * (this.cfg.leanScale ?? 1);
    const latLean = clamp(-0.02 * this.accL.x - this.yawRate * this.speedS * 0.025, -0.35, 0.35);
    ang('spine', 0, lean * mv.z * 0.6 + lean * 0.2); ang('chest', 0, lean * 0.35);
    ang('hips', 2, latLean * 0.6); ang('spine', 2, latLean * 0.5 + (-mv.x) * lean * 0.5);
    // pelvis bob (two dips per cycle at mid-stance), sway over stance foot
    const P = L.PELVIS;
    const bob = g.bob * f * (0.5 + 0.5 * Math.cos(TAU * 2 * (ph - duty / 2)));
    out[P + 1] -= bob;
    out[P] += Math.sin(TAU * (ph - duty / 2)) * 0.025 * f;
    // reach limit: ensure contact feet can reach (pelvis low enough for the stride)
    const half = this.contactLen / 2 + 0.02;
    const reach = 0.985 * g.legLen; const maxH = Math.sqrt(Math.max(0.01, reach * reach - half * half)) + this.ankleY + 0.05;
    const hipY = this.hipBindY + out[P + 1]; if (hipY > maxH) out[P + 1] -= hipY - maxH;
    // feet state machine (world locked)
    this._gaitFeet(dt, s, moving, gaitOn, mv);
  }

  _moveDir(state) {
    const m = state.moveLocal; const d = this._mv || (this._mv = V());
    if (m && (m.x * m.x + m.z * m.z) > 1e-4) { const l = Math.hypot(m.x, m.z); d.set(m.x / l, 0, m.z / l); }
    else if (this.velL.lengthSq() > 0.04) d.copy(this.velL).normalize();
    else d.set(0, 0, 1);
    return d;
  }

  _footLocalToWorld(out, x, y, z) { out.set(x, y, z); return this.root.localToWorld(out); }

  _gaitFeet(dt, s, moving, gaitOn, mv) {
    const g = this.gait; const root = this.root; const gy = root.matrixWorld.elements[13];
    if (this._resetFeet) { this._resetFeet = false; for (const ft of this.feet) ft.init = false; }
    const half = this.contactLen / 2;
    for (let i = 0; i < 2; i++) {
      const ft = this.feet[i];
      const stx = ft.sx * g.stanceW;
      if (!ft.init) { this._footLocalToWorld(ft.lock, stx, 0, 0); ft.lock.y = gy; ft.cur.copy(ft.lock); ft.yaw = this.yaw; ft.planted = true; ft.init = true; }
      if (!gaitOn) { ft.planted = true; ft.stepping = false; continue; } // authored feet drive; lock synced in _legs
      if (moving) {
        const lp = (this.phase + i * 0.5) % 1; const contact = lp < this.duty;
        if (contact) {
          if (!ft.planted) { ft.planted = true; ft.lock.copy(ft.cur); ft.lock.y = gy; ft.yaw = this.yaw; }
          ft.cur.copy(ft.lock);
        } else {
          if (ft.planted || ft.stepping) { ft.planted = false; ft.stepping = false; ft.from.copy(ft.cur); ft.fromYaw = ft.yaw; }
          const u = (lp - this.duty) / (1 - this.duty);
          this._footLocalToWorld(_t, stx * 0.9 + mv.x * (half + 0.02), 0, mv.z * (half + 0.02));
          const e = EASE.io(u);
          ft.cur.lerpVectors(ft.from, _t, e); ft.cur.y = gy + g.lift * Math.sin(Math.PI * u) * clamp(s / 3, 0.35, 1);
          ft.yaw = ft.fromYaw + wrapPi(this.yaw - ft.fromYaw) * e; ft.swingU = u;
        }
      } else {
        // idle: step to stance when displaced (turn in place / stop)
        this._footLocalToWorld(_t, stx, 0, 0); _t.y = gy;
        if (ft.planted) {
          const other = this.feet[1 - i];
          const off = Math.hypot(ft.lock.x - _t.x, ft.lock.z - _t.z) + Math.abs(wrapPi(ft.yaw - this.yaw)) * 0.15;
          if (off > 0.12 && other.planted && !other.stepping && (this._stepCool || 0) <= 0) { ft.planted = false; ft.stepping = true; ft.swingT = 0; ft.from.copy(ft.lock); ft.fromYaw = ft.yaw; this._stepCool = 0.12; }
          ft.cur.copy(ft.lock);
        } else {
          if (!ft.stepping) { ft.stepping = true; ft.swingT = ft.swingU ?? 0; ft.from.copy(ft.cur); ft.fromYaw = ft.yaw; }
          ft.swingT = Math.min(1, ft.swingT + dt / 0.22); const e = EASE.io(ft.swingT);
          ft.cur.lerpVectors(ft.from, _t, e); ft.cur.y = gy + 0.07 * Math.sin(Math.PI * ft.swingT); ft.yaw = ft.fromYaw + wrapPi(this.yaw - ft.fromYaw) * e;
          if (ft.swingT >= 1) { ft.planted = true; ft.stepping = false; ft.lock.copy(_t); ft.cur.copy(_t); ft.yaw = this.yaw; }
        }
      }
    }
    this._stepCool = (this._stepCool || 0) - dt;
  }

  _legs(P, lockLegs) {
    const L = this.layout, gy = this.root.matrixWorld.elements[13]; const fw = P[L.FEETW];
    this.root.getWorldQuaternion(_q2);
    for (let i = 0; i < 2; i++) {
      const ft = this.feet[i], s = ft.side;
      // authored target (root space -> world)
      const o = i === 0 ? L.FL : L.FR;
      let ty;
      if (fw > 0.001) {
        this._footLocalToWorld(_c, P[o], 0, P[o + 2]);
        _t.lerpVectors(ft.cur, _c, fw); ty = (ft.cur.y - gy) * (1 - fw) + P[o + 1] * fw;
        if (fw > 0.5) { ft.lock.copy(_c); ft.lock.y = gy; ft.cur.copy(ft.lock); ft.yaw = this.yaw; ft.planted = true; ft.stepping = false; }
      } else { _t.copy(ft.cur); ty = ft.cur.y - gy; }
      _t.y = gy + this.ankleY + Math.max(0, ty); // ground clamp
      // pole: knee forward along foot yaw, slightly outward
      const yaw = fw > 0.5 ? this.yaw + P[L.bi.hips + 1] * fw : ft.yaw;
      _pole.set(Math.sin(yaw) + Math.cos(yaw) * 0.12 * ft.sx, 0, Math.cos(yaw) - Math.sin(yaw) * 0.12 * ft.sx);
      const thigh = this.bones['thigh_' + s], shin = this.bones['shin_' + s], foot = this.bones['foot_' + s];
      const r = solveTwoBone(thigh, shin, foot, _t, _pole, this.thighLen, this.shinLen, 1);
      if (i === 0) this.metrics.reachL = r; else this.metrics.reachR = r;
      // foot orientation: flat on planted yaw, toe pitch during swing
      const lift = Math.max(0, ty); const pitch = (!ft.planted && fw < 0.5 ? -Math.sin(Math.PI * (ft.swingU ?? 0)) * 0.35 : 0) + (fw > 0.5 ? 0 : 0) - clamp(lift * 2, 0, 0.5) * (fw > 0.5 ? 1 : 0);
      _e.set(pitch, yaw, 0, 'YXZ'); _q1.setFromEuler(_e); setWorldQuat(foot, _q1);
      foot.updateMatrixWorld(true);
      // record for constraints / metrics
      shin.getWorldPosition(i === 0 ? this.kneeL : this.kneeR); this.root.worldToLocal(i === 0 ? this.kneeL : this.kneeR);
      foot.getWorldPosition(this.footLocal[i]); this.root.worldToLocal(this.footLocal[i]);
      this.debugFootContact[i] = ft.planted && fw < 0.5;
    }
  }

  /** Weapon grip pose (root space) from pose channels -> world position + orientation. */
  weaponWorld(P, outPos, outQuat) {
    const L = this.layout, W = L.W; const ang = P[W], rad = P[W + 1], h = P[W + 2];
    outPos.set(Math.sin(ang) * rad, h, Math.cos(ang) * rad);
    _q1.setFromAxisAngle(AX_Y, ang + P[W + 3]); _q2.setFromAxisAngle(AX_X, P[W + 4]); _q3.setFromAxisAngle(AX_Y, P[W + 5]);
    outQuat.copy(_q1).multiply(_q2).multiply(_q3);
    this.root.localToWorld(outPos); this.root.getWorldQuaternion(_q4); outQuat.premultiply(_q4);
  }

  _handOrient(hand, gripPos, haftDir, shoulderPos, off, outWrist, outQuat) {
    // hand +Z = haft dir, hand +Y = toward forearm (perpendicular to haft, toward shoulder)
    _y.subVectors(shoulderPos, gripPos); _y.addScaledVector(haftDir, -_y.dot(haftDir));
    if (_y.lengthSq() < 1e-6) _y.set(0, 1, 0); _y.normalize();
    _z.copy(haftDir); _x.crossVectors(_y, _z).normalize(); _y.crossVectors(_z, _x);
    _m.makeBasis(_x, _y, _z); outQuat.setFromRotationMatrix(_m);
    outWrist.copy(gripPos).addScaledVector(_y, off);
  }

  _arms(P, state) {
    const L = this.layout, ww = P[L.WW]; const W = this.cfg.weapon; if (!W) return;
    this.weaponPos = this.weaponPos || V(); this.weaponQuat = this.weaponQuat || new THREE.Quaternion();
    const wp = this.weaponPos, wq = this.weaponQuat; const sock = this.sockets.hand_r;
    const hand = this.bones.hand_r;
    if (ww > 0.001) {
      this.weaponWorld(P, wp, wq);
      // clamp grip into reach of the shoulder so the hand never detaches
      this.bones.upperarm_r.getWorldPosition(_b);
      const reach = (this.armLen1 + this.armLen2 + W.gripOffset) * 0.995; _d.subVectors(wp, _b); if (_d.length() > reach) wp.copy(_b).addScaledVector(_d.normalize(), reach);
      const haft = _c.set(0, 1, 0).applyQuaternion(wq);
      const wrist = this._wrist || (this._wrist = V()); const hq = this._hq || (this._hq = new THREE.Quaternion());
      this._handOrient(hand, wp, haft, _b, W.gripOffset, wrist, hq);
      const pole = _pole.set(-0.5, -0.6, -0.6).applyQuaternion(_q4.copy(this.root.getWorldQuaternion(_q4)));
      const poleR = this._poleR || (this._poleR = V()); poleR.copy(pole);
      solveTwoBone(this.bones.upperarm_r, this.bones.forearm_r, hand, wrist, poleR, this.armLen1, this.armLen2, ww);
      setWorldQuat(hand, hq, ww); hand.updateMatrixWorld(true);
      // socket: exact grip, orientation = weapon
      hand.getWorldQuaternion(_q1).invert(); _q2.copy(wq).premultiply(_q1);
      sock.quaternion.copy(sock.userData.restQuat).slerp(_q2, ww);
    } else sock.quaternion.copy(sock.userData.restQuat);
    sock.position.set(0, -W.gripOffset, 0); sock.updateMatrixWorld(true);
    // left hand on haft
    const lh = P[L.LH];
    if (lh > 0.001) {
      const g2 = this._g2 || (this._g2 = V()); const ud = this.meleeModel?.userData; if (ud?.grip2v) g2.set(...ud.grip2v); else g2.set(0, ud?.grip2 ?? W.lhGrip, 0); sock.localToWorld(g2);
      sock.getWorldQuaternion(_q1); const haft = this._haft || (this._haft = V()); haft.set(0, 1, 0).applyQuaternion(_q1);
      this.bones.upperarm_l.getWorldPosition(_b);
      const dist = _b.distanceTo(g2); const reach = this.armLen1 + this.armLen2 + W.gripOffset;
      const wgt = lh * clamp((reach * 1.08 - dist) / (reach * 0.1), 0, 1);
      if (wgt > 0.001) {
        const wrist = this._wristL || (this._wristL = V()); const hq = this._hqL || (this._hqL = new THREE.Quaternion());
        this._handOrient(this.bones.hand_l, g2, haft, _b, W.gripOffset, wrist, hq);
        this.root.getWorldQuaternion(_q4); const poleL = this._poleL || (this._poleL = V()); poleL.set(0.6, -0.6, -0.4).applyQuaternion(_q4);
        solveTwoBone(this.bones.upperarm_l, this.bones.forearm_l, this.bones.hand_l, wrist, poleL, this.armLen1, this.armLen2, wgt);
        setWorldQuat(this.bones.hand_l, hq, wgt); this.bones.hand_l.updateMatrixWorld(true);
      }
    }
  }

  _additive(P, state, clip) {
    const L = this.layout, bi = L.bi; const t = this.time;
    const br = Math.sin(t * TAU / 3.6) * (1 - this.locoW) * (state.dead ? 0 : 1);
    if (bi.chest !== undefined) P[bi.chest] += br * 0.025;
    if (bi.clav_l !== undefined) { P[bi.clav_l + 2] += br * 0.03; P[bi.clav_r + 2] -= br * 0.03; }
    if (bi.head !== undefined) P[bi.head] -= br * 0.02;
    P[L.PELVIS + 1] += br * 0.004;
    const h = state.hitReact;
    if (h && h.strength > 0 && !state.dead) {
      const ht = clamp(h.t ?? 0, 0, 1); const env = ht < 0.12 ? EASE.out(ht / 0.12) : (1 - (ht - 0.12) / 0.88) ** 2;
      const amp = clamp(h.strength, 0, 1.5) * env * 0.32; const dx = h.dirLocal?.x ?? 0, dz = h.dirLocal?.z ?? -1;
      const add = (n, k, kz = k) => { const o = bi[n]; if (o === undefined) return; P[o] += dz * amp * k; P[o + 2] += -dx * amp * kz; };
      add('spine', 0.55); add('chest', 0.7); add('neck', 0.5); add('head', 0.9);
      if (bi.clav_l !== undefined) { P[bi.clav_l + 2] += amp * 0.5; P[bi.clav_r + 2] -= amp * 0.5; }
      P[L.PELVIS] += dx * amp * 0.15; P[L.PELVIS + 2] += dz * amp * 0.15; P[L.PELVIS + 1] -= amp * 0.06;
    }
    if (this.weaponKind === 'gun' && state.aimLocal && !state.dead && !state.stagger) {
      const ax = state.aimLocal.x ?? 0, az = state.aimLocal.z ?? 1;
      if (ax * ax + az * az > 1e-4) { const ay = clamp(Math.atan2(ax, az), -1.2, 1.2); this.aimYaw = (this.aimYaw ?? 0) + (ay - (this.aimYaw ?? 0)) * 0.5;
        if (bi.chest !== undefined) { P[bi.chest + 1] += this.aimYaw * 0.55; P[bi.spine + 1] += this.aimYaw * 0.3; P[bi.head + 1] += this.aimYaw * 0.15; }
        P[L.W] += this.aimYaw; }
    }
    if (clip && (clip.name.includes('heavy') || clip.name === 'charge') && state.action?.phase === 'windup') {
      const tr = Math.sin(t * 70) * 0.012 * (0.5 + 0.5 * (this.charge ?? 1));
      if (bi.chest !== undefined) { P[bi.chest + 1] += tr; P[bi.chest + 2] += tr * 0.6; }
    }
  }

  _springs(dt) {
    if (!this.chains.length || dt <= 0) return;
    const inp = this._sin || (this._sin = { vx: 0, vz: 0, axl: 0, azl: 0, yawRate: 0, time: 0, extraX: 0, extraZ: 0 });
    inp.vx = this.velL.x; inp.vz = this.velL.z; inp.axl = this.accL.x; inp.azl = this.accL.z; inp.yawRate = this.yawRate; inp.time = this.time;
    this.cfg.constrain?.(this, inp);
    for (const ch of this.chains) ch.update(dt, inp);
  }

  // -------- loadout helpers (weapons) -----------------------------------------------------------
  onAttach(obj, socketName) {
    if (socketName === 'hand_r' && obj.userData.weaponKind) { const k = obj.userData.weaponKind; this.weaponKind = k === 'glaive' ? null : k; }
  }
  /** Gameplay hook (A): attach a melee weapon model to the right hand and select its clip set. id: glaive|hammer|... */
  setWeapon(model, id) {
    if (this.meleeModel && this.meleeModel !== model) this.detach(this.meleeModel);
    this.meleeModel = model || null;
    const sid = String(id || ''); const mk = model?.userData?.weaponKind;
    const kind = mk === 'gun' || /rifle|cannon|scatter|beam|gun/.test(sid) ? 'gun' : (mk === 'hammer' || sid.includes('hammer') ? 'hammer' : 'glaive');
    if (model) { model.userData.weaponKind = model.userData.weaponKind || kind; this.attach(model, 'hand_r'); }
    this.weaponKind = kind === 'glaive' ? null : kind;
    // muzzle socket follows the primary gun when one is held, else the sidearm
    const gm = kind === 'gun' ? model?.userData?.sockets?.muzzle : null;
    this.sockets.muzzle = gm || this.pistol?.userData?.sockets?.muzzle || this.sockets.muzzle;
  }
  onDetach(obj) { if (obj.parent === this.sockets.hand_r && obj.userData.weaponKind) this.weaponKind = null; }
}
