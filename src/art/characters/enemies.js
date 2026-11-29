// Enemy models for Planet 1 (owner: B). All implement the CharacterRig contract.
//   husk            corrupted hunched worker-drone, long claws          (HumanoidRig)
//   warden_spitter  floating ranged caster with a crystal core          (SimpleRig)
//   brute           heavy armoured charger, 2.6 m                       (HumanoidRig)
//   swarmling       small fast exploder                                  (SimpleRig)
//   sentinel        tower-shield lancer, 2.1 m                          (HumanoidRig)
// Action names per enemy: see README.md (gameplay attack ids from src/game/enemies/defs.js are aliased).
import * as THREE from 'three';
import { humanoidDefs, chainDefs } from './rig/skeleton.js';
import { bbox, limb, lathe, ellipsoid, extrude, strip, xf, cyl, cone, torus, segment } from './rig/geometry.js';
import { HumanoidRig } from './rig/humanoid.js';
import { SimpleRig, track } from './rig/simple.js';

const ENEMY_RIM = 0xc89080;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const POSE_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clav_r', 'clav_l', 'upperarm_r', 'upperarm_l', 'forearm_r', 'forearm_l', 'hand_r', 'hand_l'];
const pick = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };

/** Standard humanoid limb set (legs + arms) with joint blending. */
function limbs(sb, B, o) {
  const bl = (bone, n, dir, len) => ({ bone, at: B[n].toArray(), dir, len });
  for (const s of ['l', 'r']) {
    const th = B['thigh_' + s], sh = B['shin_' + s], ft = B['foot_' + s], ua = B['upperarm_' + s], fa = B['forearm_' + s], hd = B['hand_' + s];
    sb.add(segment([th.x, th.y + 0.03, th.z], sh.toArray(), o.thigh[0], o.thigh[1], { radial: 8, rings: 3, bulge: 0.1 }), o.legMat, 'thigh_' + s, { blend: [bl('hips', 'thigh_' + s, [0, -1, 0], o.j), bl('shin_' + s, 'shin_' + s, [0, 1, 0], o.j)] });
    sb.add(segment(sh.toArray(), [ft.x, ft.y + 0.01, ft.z], o.shin[0], o.shin[1], { radial: 8, rings: 2, bulge: 0.08 }), o.shinMat || o.legMat, 'shin_' + s, { blend: [bl('thigh_' + s, 'shin_' + s, [0, -1, 0], o.j)] });
    sb.add(xf(bbox(o.foot[0], o.foot[1], o.foot[2], o.foot[1] * 0.3), [ft.x, o.foot[1] / 2, ft.z + o.foot[2] * 0.2]), o.footMat || o.legMat, 'foot_' + s);
    sb.add(segment([ua.x, ua.y + 0.02, ua.z], fa.toArray(), o.uarm[0], o.uarm[1], { radial: 8, rings: 2, bulge: 0.1 }), o.armMat, 'upperarm_' + s, { blend: [bl('chest', 'upperarm_' + s, [0, -1, 0], o.j), bl('forearm_' + s, 'forearm_' + s, [0, 1, 0], o.j)] });
    sb.add(segment(fa.toArray(), hd.toArray(), o.farm[0], o.farm[1], { radial: 8, rings: 2, bulge: 0.1 }), o.farmMat || o.armMat, 'forearm_' + s, { blend: [bl('upperarm_' + s, 'forearm_' + s, [0, -1, 0], o.j)] });
  }
}

function baseRig(cfg) { return new HumanoidRig(Object.assign({ poseBones: POSE_BONES, rimColor: ENEMY_RIM }, cfg)); }

// =====================================================================================================
// HUSK — hunched worker drone: machinery hump with orange vents, crimson eye cluster, long claw arms
// =====================================================================================================
function createHusk() {
  const P = { ankleY: 0.08, shin: 0.38, thigh: 0.38, hipW: 0.12, spine: 0.14, chest: 0.2, neck: 0.08, head: 0.08, shoulderW: 0.22, shoulderDrop: 0.03, upperArm: 0.3, foreArm: 0.32, headZ: 0.04 };
  const { defs } = humanoidDefs(P);
  chainDefs(defs, 'rag', 'hips', [0, 0.85, 0.13], [0, -0.18, 0.0], 2);
  const build = (sb, skel) => {
    const B = skel.bindPos;
    limbs(sb, B, { thigh: [0.075, 0.055], shin: [0.055, 0.04], foot: [0.1, 0.07, 0.2], uarm: [0.055, 0.045], farm: [0.05, 0.06], legMat: 'ironDark', shinMat: 'iron', armMat: 'ironDark', farmMat: 'iron', j: 0.05 });
    // pelvis + torso barrel
    sb.add(xf(limb(0.2, [0.15, 0.12], [0.14, 0.11], { radial: 10, rings: 2 }), [0, 1.0, 0]), 'ironDark', 'hips');
    sb.add(xf(limb(0.36, [0.19, 0.15], [0.15, 0.12], { radial: 10, rings: 3, bulge: 0.12 }), [0, 1.33, 0.0]), 'iron', 'chest', { blend: [{ bone: 'spine', at: [0, 1.06, 0], dir: [0, 1, 0], len: 0.08 }] });
    // machinery hump on the back with vents
    sb.add(xf(ellipsoid(0.2, 0.17, 0.16, 10, 7), [0, 1.3, -0.15]), 'obsidian', 'chest');
    for (const x of [-0.07, 0, 0.07]) sb.add(xf(bbox(0.025, 0.03, 0.18, 0.008), [x, 1.46, -0.15], [20, 0, 0]), 'glowThreat', 'chest');
    sb.add(xf(cyl(0.035, 0.045, 0.22, 6), [0.1, 1.46, -0.24], [-30, 0, 15]), 'ironDark', 'chest');
    sb.add(xf(cyl(0.035, 0.045, 0.18, 6), [-0.1, 1.44, -0.25], [-36, 0, -15]), 'ironDark', 'chest');
    // head: forward skull plate, mandibles, crimson eye cluster
    const H = B.head;
    sb.add(xf(bbox(0.16, 0.12, 0.2, 0.04), [0, H.y + 0.05, H.z + 0.05]), 'ironDark', 'head');
    sb.add(xf(bbox(0.18, 0.04, 0.12, 0.015), [0, H.y + 0.11, H.z + 0.02]), 'iron', 'head');
    for (const [x, y, r] of [[-0.04, 0.07, 0.022], [0.04, 0.07, 0.022], [0, 0.035, 0.016]]) sb.add(xf(ellipsoid(r, r, r * 0.6, 6, 4), [x, H.y + y, H.z + 0.15]), 'glowCrimson', 'head');
    for (const sx of [-1, 1]) sb.add(segment([sx * 0.05, H.y - 0.0, H.z + 0.12], [sx * 0.02, H.y - 0.07, H.z + 0.2], 0.018, 0.006, { radial: 5, rings: 1 }), 'bronzeDark', 'head');
    sb.add(xf(limb(0.1, 0.05, 0.05, { radial: 6, rings: 1 }), [0, B.neck.y + 0.06, B.neck.z]), 'ironDark', 'neck');
    // claws (3 blades per hand)
    for (const s of ['l', 'r']) {
      const hd = B['hand_' + s]; const sx = s === 'l' ? 1 : -1;
      sb.add(xf(bbox(0.08, 0.06, 0.09, 0.02), [hd.x, hd.y - 0.02, hd.z]), 'ironDark', 'hand_' + s);
      for (let i = -1; i <= 1; i++) sb.add(segment([hd.x + sx * 0.01, hd.y - 0.04, hd.z + i * 0.03], [hd.x + sx * 0.03, hd.y - 0.26, hd.z + 0.08 + i * 0.05], 0.014, 0.002, { radial: 4, rings: 1 }), 'bronze', 'hand_' + s);
      sb.add(xf(cone(0.03, 0.12, 5), [B['forearm_' + s].x + sx * 0.05, B['forearm_' + s].y - 0.05, -0.03], [0, 0, -sx * 70]), 'bronzeDark', 'forearm_' + s);
    }
    // rag apron on a chain + crimson corruption seam
    sb.add(xf(extrude([[-0.1, 0], [0.1, 0], [0.08, -0.36], [0.0, -0.3], [-0.08, -0.38]], 0.01, 0.003), [0, 0.88, 0.14]), 'clothLight', 'hips', { weights: (p) => { const h = (0.85 - p.y) / 0.18; return h < 0 ? [['hips', 1]] : h < 1 ? [['hips', 1 - h], ['rag0', h]] : [['rag0', Math.max(0, 2 - h)], ['rag1', Math.min(1, h - 1)]]; } });
    sb.add(strip([[0.12, 1.42, 0.1], [0.05, 1.3, 0.16], [0.08, 1.15, 0.15]], 0.014, 0.01), 'glowCrimson', 'chest', { uv: false });
  };
  const STANCE = { hips: [10, 0, 0], spine: [22, 0, 0], chest: [20, 0, 0], neck: [-24, 0, 0], head: [-22, 0, 0], upperarm_l: [-25, 0, 16], forearm_l: [-30, 0, 0], upperarm_r: [-25, 0, -16], forearm_r: [-30, 0, 0], hand_l: [0, 0, 0], hand_r: [0, 0, 0], pelvis: [0, -0.08, 0], fl: [0.15, 0, 0.1], fr: [-0.15, 0, -0.08] };
  const RUN = { spine: [32, 0, 0], chest: [22, 0, 0], neck: [-30, 0, 0], head: [-26, 0, 0], upperarm_l: [10, 0, 24], upperarm_r: [10, 0, -24], forearm_l: [-20, 0, 0], forearm_r: [-20, 0, 0] };
  const back = pick(STANCE, ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_l', 'forearm_l', 'upperarm_r', 'forearm_r', 'pelvis']);
  return baseRig({
    defs, height: 1.65, radius: 0.45, build, stance: STANCE, run: RUN, runSpeed: 4.5, armSwing: 0.7, deathDur: 1.0,
    gait: { lift: 0.12, stanceW: 0.13, cycle: [1.0, 0.6], bob: 0.05 },
    sockets: { hand_r: { bone: 'hand_r', pos: [0, -0.1, 0.05] }, hand_l: { bone: 'hand_l', pos: [0, -0.1, 0.05] }, back: { bone: 'chest', pos: [0, 0.15, -0.2] }, head: { bone: 'head', pos: [0, 0.12, 0.08] }, chest: { bone: 'chest', pos: [0, 0.08, 0.17] } },
    chains: [{ name: 'rag', bones: ['rag0', 'rag1'], out: [0, 1], k: 80, c: 9, drag: 0.08, flare: 0, wind: 0.03 }],
    aliases: { swipe: 'attack', swipe2: 'attack2', melee: 'attack' },
    clips: {
      attack: { phases: [0.6, 0.72], keys: [
        { t: 0 },
        { t: 0.45, e: 'out', chest: [6, -38, 0], spine: [16, -14, 0], head: [-14, 30, 0], upperarm_r: [-160, 0, -40], forearm_r: [-70, 0, 0], upperarm_l: [-40, 0, 30], pelvis: [0, -0.12, -0.08], fl: [0.17, 0, 0.18], fr: [-0.15, 0, -0.18] },
        { t: 0.6, e: 'in', upperarm_r: [-172, 0, -46], chest: [2, -44, 0] },
        { t: 0.7, e: 'back', chest: [30, 34, 0], spine: [30, 14, 0], head: [-30, -10, 0], upperarm_r: [-40, 0, 30], forearm_r: [-10, 0, 0], upperarm_l: [10, 0, 30], pelvis: [0, -0.18, 0.28], fl: [0.15, 0, 0.0], fr: [-0.15, 0, 0.42] },
        { t: 1, e: 'io', ...back, fl: [0.15, 0, 0.1], fr: [-0.15, 0, 0.3] },
      ] },
      attack2: { phases: [0.4, 0.52], keys: [
        { t: 0, chest: [30, 34, 0], spine: [30, 14, 0], upperarm_r: [-40, 0, 30], forearm_r: [-10, 0, 0], pelvis: [0, -0.18, 0.2], fl: [0.15, 0, 0.0], fr: [-0.15, 0, 0.4] },
        { t: 0.4, e: 'out', chest: [8, 40, 0], spine: [14, 16, 0], head: [-14, -30, 0], upperarm_l: [-165, 0, 44], forearm_l: [-70, 0, 0], upperarm_r: [-30, 0, -20], pelvis: [0, -0.12, 0.1] },
        { t: 0.52, e: 'back', chest: [32, -36, 0], spine: [30, -14, 0], head: [-30, 10, 0], upperarm_l: [-40, 0, -30], forearm_l: [-10, 0, 0], pelvis: [0, -0.2, 0.36], fl: [0.15, 0, 0.5], fr: [-0.15, 0, 0.0] },
        { t: 1, e: 'io', ...back, fl: [0.15, 0, 0.3], fr: [-0.15, 0, 0.05] },
      ] },
      spawn: { keys: [
        { t: 0, hips: [40, 0, 0], spine: [50, 0, 0], chest: [30, 0, 0], head: [-50, 0, 0], pelvis: [0, -0.5, 0], upperarm_l: [-60, 0, 40], upperarm_r: [-60, 0, -40], fl: [0.2, 0, 0.15], fr: [-0.2, 0, -0.1] },
        { t: 0.6, e: 'out', hips: [20, 0, 0], spine: [10, 0, 0], chest: [-10, 0, 0], head: [-30, 0, 0], pelvis: [0, -0.05, 0], upperarm_l: [-30, 0, 60], upperarm_r: [-30, 0, -60] },
        { t: 1, e: 'io', ...back, fl: [0.15, 0, 0.1], fr: [-0.15, 0, -0.08] },
      ] },
      stagger: { loop: true, dur: 0.9, keys: [
        { t: 0, spine: [-10, 14, 8], chest: [-10, 0, 0], head: [-30, 10, 0], upperarm_l: [-20, 0, 50], upperarm_r: [-20, 0, -50], pelvis: [0, -0.12, -0.1], fl: [0.2, 0, 0.05], fr: [-0.2, 0, -0.25] },
        { t: 0.5, e: 'io', spine: [0, -10, -8], head: [-12, -14, 6], pelvis: [0, -0.16, -0.06] },
      ] },
      death: { keys: [
        { t: 0, spine: [-20, 0, 0], chest: [-14, 0, 0], head: [-36, 0, 0], pelvis: [0, -0.08, -0.06], upperarm_l: [-30, 0, 50], upperarm_r: [-30, 0, -50] },
        { t: 0.4, e: 'in', spine: [10, 0, 10], head: [20, 0, 0], hips: [10, 0, 0], pelvis: [0, -0.42, 0.0], fl: [0.16, 0, -0.2], fr: [-0.18, 0, -0.3] },
        { t: 0.8, e: 'in3', hips: [75, 0, 0], spine: [20, 0, 14], head: [10, 20, 0], pelvis: [0, -0.7, 0.1], fl: [0.18, 0, -0.85], fr: [-0.2, 0, -0.9], upperarm_l: [-150, 0, 30], upperarm_r: [-120, 0, -50] },
        { t: 0.9, e: 'out', hips: [82, 0, 0], pelvis: [0, -0.73, 0.12] },
        { t: 1, e: 'io' },
      ] },
    },
  });
}

// =====================================================================================================
// BRUTE — 2.6 m armoured charger: obsidian slab armour with molten seams, huge fists, small sunk head
// =====================================================================================================
function createBrute() {
  const P = { ankleY: 0.12, shin: 0.5, thigh: 0.5, hipW: 0.22, spine: 0.2, chest: 0.42, neck: 0.06, head: 0.08, shoulderW: 0.48, shoulderDrop: 0.1, upperArm: 0.46, foreArm: 0.46, headZ: 0.12, neckZ: 0.06 };
  const { defs } = humanoidDefs(P);
  chainDefs(defs, 'loin', 'hips', [0, 1.18, 0.24], [0, -0.26, 0.0], 2);
  const build = (sb, skel) => {
    const B = skel.bindPos;
    limbs(sb, B, { thigh: [0.16, 0.12], shin: [0.13, 0.1], foot: [0.2, 0.12, 0.34], uarm: [0.13, 0.12], farm: [0.15, 0.13], legMat: 'ironDark', shinMat: 'obsidian', footMat: 'obsidian', armMat: 'ironDark', farmMat: 'obsidian', j: 0.08 });
    // pelvis & torso slab
    sb.add(xf(limb(0.36, [0.3, 0.22], [0.28, 0.2], { radial: 10, rings: 2 }), [0, 1.38, 0]), 'ironDark', 'hips', { blend: [{ bone: 'spine', at: [0, 1.4, 0], dir: [0, 1, 0], len: 0.08 }] });
    sb.add(xf(limb(0.62, [0.44, 0.3], [0.32, 0.24], { radial: 12, rings: 3, bulge: 0.1 }), [0, 2.08, 0.04]), 'obsidian', 'chest', { blend: [{ bone: 'spine', at: [0, 1.55, 0], dir: [0, 1, 0], len: 0.1 }] });
    // shoulder pads (huge), back plates, molten seams
    for (const s of ['l', 'r']) {
      const sx = s === 'l' ? 1 : -1; const ua = B['upperarm_' + s];
      sb.add(xf(ellipsoid(0.26, 0.2, 0.26, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), [ua.x + sx * 0.02, ua.y + 0.08, ua.z]), 'obsidian', 'upperarm_' + s, { blend: [{ bone: 'chest', at: [ua.x, ua.y + 0.15, 0], dir: [0, -1, 0], len: 0.1 }] });
      sb.add(xf(bbox(0.1, 0.24, 0.1, 0.03), [ua.x + sx * 0.12, ua.y + 0.24, ua.z - 0.05], [0, 0, sx * -20]), 'bronzeDark', 'upperarm_' + s);
      sb.add(xf(bbox(0.02, 0.18, 0.2, 0.006), [ua.x + sx * 0.25, ua.y + 0.02, ua.z]), 'glowThreat', 'upperarm_' + s);
      // fists: big block knuckles
      const hd = B['hand_' + s];
      sb.add(xf(bbox(0.24, 0.24, 0.26, 0.06), [hd.x, hd.y - 0.1, hd.z + 0.02]), 'obsidian', 'hand_' + s);
      sb.add(xf(bbox(0.25, 0.07, 0.27, 0.02), [hd.x, hd.y - 0.2, hd.z + 0.02]), 'bronze', 'hand_' + s);
      sb.add(xf(bbox(0.2, 0.3, 0.06, 0.02), [B['forearm_' + s].x, B['forearm_' + s].y - 0.26, 0.15]), 'bronzeDark', 'forearm_' + s);
    }
    sb.add(xf(bbox(0.5, 0.42, 0.22, 0.06), [0, 1.98, -0.24], [-10, 0, 0]), 'obsidian', 'chest');
    for (const x of [-0.12, 0.12]) sb.add(xf(cyl(0.06, 0.08, 0.34, 6), [x, 2.26, -0.34], [-25, 0, 0]), 'ironDark', 'chest');
    for (const x of [-0.12, 0.12]) sb.add(xf(cyl(0.05, 0.05, 0.02, 6), [x, 2.42, -0.42], [-25, 0, 0]), 'glowThreat', 'chest');
    sb.add(strip([[-0.3, 2.2, 0.27], [-0.12, 1.95, 0.33], [0.05, 2.05, 0.33], [0.25, 1.8, 0.27]], 0.03, 0.02), 'glowThreat', 'chest', { uv: false });
    sb.add(strip([[-0.22, 1.72, 0.28], [0.0, 1.62, 0.3], [0.2, 1.7, 0.28]], 0.025, 0.02), 'glowThreat', 'chest', { uv: false });
    // head: small helm sunk between shoulders, crimson visor
    const H = B.head;
    sb.add(xf(bbox(0.24, 0.22, 0.24, 0.06), [0, H.y + 0.06, H.z]), 'iron', 'head');
    sb.add(xf(bbox(0.18, 0.03, 0.02, 0.008), [0, H.y + 0.07, H.z + 0.125]), 'glowCrimson', 'head');
    sb.add(xf(cone(0.05, 0.18, 5), [0, H.y + 0.24, H.z - 0.04]), 'bronzeDark', 'head');
    // loincloth on chain, belt
    sb.add(xf(limb(0.1, [0.31, 0.23], [0.31, 0.23], { radial: 12, rings: 1 }), [0, 1.3, 0]), 'bronzeDark', 'hips');
    sb.add(xf(extrude([[-0.16, 0], [0.16, 0], [0.13, -0.55], [-0.13, -0.55]], 0.015, 0.004), [0, 1.2, 0.24]), 'leatherDark', 'hips', { weights: (p) => { const h = (1.18 - p.y) / 0.26; return h < 0 ? [['hips', 1]] : h < 1 ? [['hips', 1 - h], ['loin0', h]] : [['loin0', Math.max(0, 2 - h)], ['loin1', Math.min(1, h - 1)]]; } });
  };
  const STANCE = { hips: [4, 0, 0], spine: [12, 0, 0], chest: [10, 0, 0], neck: [-10, 0, 0], head: [-8, 0, 0], upperarm_l: [-12, 0, 20], forearm_l: [-30, 0, 0], upperarm_r: [-12, 0, -20], forearm_r: [-30, 0, 0], hand_l: [0, 0, 0], hand_r: [0, 0, 0], pelvis: [0, -0.1, 0], fl: [0.27, 0, 0.12], fr: [-0.27, 0, -0.1] };
  const RUN = { spine: [20, 0, 0], chest: [14, 0, 0], upperarm_l: [0, 0, 22], upperarm_r: [0, 0, -22] };
  const back = pick(STANCE, ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_l', 'forearm_l', 'upperarm_r', 'forearm_r', 'pelvis']);
  return baseRig({
    defs, height: 2.6, radius: 0.95, build, stance: STANCE, run: RUN, runSpeed: 9, armSwing: 0.45, deathDur: 1.5,
    gait: { lift: 0.16, stanceW: 0.25, cycle: [1.4, 0.75], bob: 0.06, maxContact: 0.9 },
    sockets: { hand_r: { bone: 'hand_r', pos: [0, -0.12, 0] }, hand_l: { bone: 'hand_l', pos: [0, -0.12, 0] }, back: { bone: 'chest', pos: [0, 0.3, -0.36] }, head: { bone: 'head', pos: [0, 0.2, 0] }, chest: { bone: 'chest', pos: [0, 0.3, 0.33] } },
    chains: [{ name: 'loin', bones: ['loin0', 'loin1'], out: [0, 1], k: 70, c: 8, drag: 0.06, flare: 0, wind: 0.02 }],
    aliases: { pound: 'attack', slam: 'attack', sweep: 'attack2' },
    clips: {
      attack: { phases: [0.62, 0.68], keys: [ // pound: both fists overhead, ground slam
        { t: 0 },
        { t: 0.45, e: 'out', spine: [-14, 0, 0], chest: [-16, 0, 0], head: [-16, 0, 0], upperarm_l: [-168, 0, 18], upperarm_r: [-168, 0, -18], forearm_l: [-50, 0, 0], forearm_r: [-50, 0, 0], pelvis: [0, -0.02, -0.12], fl: [0.32, 0, 0.18], fr: [-0.32, 0, -0.06] },
        { t: 0.62, e: 'in', spine: [-20, 0, 0], chest: [-18, 0, 0], upperarm_l: [-178, 0, 14], upperarm_r: [-178, 0, -14], pelvis: [0, 0.02, -0.14] },
        { t: 0.68, e: 'snap', hips: [20, 0, 0], spine: [40, 0, 0], chest: [26, 0, 0], head: [-20, 0, 0], upperarm_l: [-50, 0, 12], upperarm_r: [-50, 0, -12], forearm_l: [-10, 0, 0], forearm_r: [-10, 0, 0], pelvis: [0, -0.55, 0.28], fl: [0.36, 0, 0.3], fr: [-0.36, 0, -0.1] },
        { t: 0.8, e: 'out', spine: [36, 0, 0], pelvis: [0, -0.52, 0.26] },
        { t: 1, e: 'io', ...back, fl: [0.27, 0, 0.2], fr: [-0.27, 0, -0.05] },
      ] },
      attack2: { phases: [0.5, 0.62], keys: [ // backhand sweep
        { t: 0 },
        { t: 0.5, e: 'out', chest: [0, -40, 0], spine: [6, -20, 0], upperarm_r: [-60, -30, -80], forearm_r: [-40, 0, 0], pelvis: [0, -0.15, 0] },
        { t: 0.62, e: 'back', chest: [10, 50, 0], spine: [12, 20, 0], upperarm_r: [-80, 40, 20], forearm_r: [-10, 0, 0], pelvis: [0, -0.2, 0.18], fr: [-0.25, 0, 0.36] },
        { t: 1, e: 'io', ...back },
      ] },
      charge: { upper: true, phases: [0.3, 0.8], keys: [ // shoulder charge (legs from locomotion while moving)
        { t: 0 },
        { t: 0.25, e: 'out', spine: [30, -10, 0], chest: [22, -24, 0], head: [-30, 20, 0], upperarm_l: [20, 0, 30], upperarm_r: [-70, 0, -10], forearm_r: [-80, 0, 0], forearm_l: [-60, 0, 0] },
        { t: 0.32, e: 'io', spine: [40, -10, 0], chest: [26, -30, 0] },
        { t: 0.8, e: 'lin', spine: [42, -12, 0], chest: [26, -32, 0] },
        { t: 1, e: 'io', ...back },
      ] },
      stagger: { loop: true, dur: 1.2, keys: [
        { t: 0, spine: [-14, 10, 6], chest: [-10, 0, 0], head: [-24, 10, 0], upperarm_l: [-20, 0, 40], upperarm_r: [-20, 0, -40], pelvis: [0, -0.2, -0.12], fl: [0.3, 0, 0.05], fr: [-0.3, 0, -0.3] },
        { t: 0.5, e: 'io', spine: [-4, -8, -6], head: [-10, -10, 6], pelvis: [0, -0.26, -0.08] },
      ] },
      death: { keys: [
        { t: 0, spine: [-16, 0, 0], head: [-30, 0, 0], pelvis: [0, -0.1, -0.08] },
        { t: 0.45, e: 'in', spine: [16, 0, 0], head: [20, 0, 0], hips: [8, 0, 0], pelvis: [0, -0.62, 0.05], fl: [0.3, 0, -0.3], fr: [-0.3, 0, -0.4], upperarm_l: [-10, 0, 40], upperarm_r: [-10, 0, -40] },
        { t: 0.85, e: 'in3', hips: [80, 0, 0], spine: [16, 0, 8], head: [-10, 30, 0], pelvis: [0, -1.05, 0.2], fl: [0.3, 0, -1.2], fr: [-0.3, 0, -1.25], upperarm_l: [-150, 0, 40], upperarm_r: [-150, 0, -40] },
        { t: 0.93, e: 'out', hips: [86, 0, 0], pelvis: [0, -1.08, 0.22] },
        { t: 1, e: 'io' },
      ] },
    },
  });
}

// =====================================================================================================
// SENTINEL — tall basalt lancer: tower shield (left forearm), long lance (right hand), crested helm
// =====================================================================================================
function createSentinel() {
  const P = { ankleY: 0.1, shin: 0.48, thigh: 0.48, hipW: 0.13, spine: 0.17, chest: 0.27, neck: 0.08, head: 0.1, shoulderW: 0.27, shoulderDrop: 0.05, upperArm: 0.33, foreArm: 0.3 };
  const { defs } = humanoidDefs(P);
  chainDefs(defs, 'tab', 'hips', [0, 1.1, 0.17], [0, -0.24, 0.0], 2);
  chainDefs(defs, 'cape', 'chest', [0, 1.7, -0.2], [0, -0.36, -0.04], 3);
  const build = (sb, skel) => {
    const B = skel.bindPos;
    limbs(sb, B, { thigh: [0.095, 0.07], shin: [0.075, 0.06], foot: [0.12, 0.1, 0.28], uarm: [0.075, 0.06], farm: [0.065, 0.055], legMat: 'stone', shinMat: 'obsidian', footMat: 'obsidian', armMat: 'stone', farmMat: 'obsidian', j: 0.06 });
    sb.add(xf(limb(0.24, [0.18, 0.13], [0.17, 0.12], { radial: 10, rings: 2 }), [0, 1.24, 0]), 'obsidian', 'hips');
    sb.add(xf(limb(0.48, [0.27, 0.17], [0.19, 0.14], { radial: 12, rings: 3, bulge: 0.08 }), [0, 1.74, 0.02]), 'obsidian', 'chest', { blend: [{ bone: 'spine', at: [0, 1.3, 0], dir: [0, 1, 0], len: 0.08 }] });
    sb.add(strip([[0, 1.68, 0.2], [0, 1.36, 0.18]], 0.03, 0.02), 'glowCrimson', 'chest', { uv: false });
    for (const s of ['l', 'r']) { const sx = s === 'l' ? 1 : -1; const ua = B['upperarm_' + s]; sb.add(xf(ellipsoid(0.15, 0.1, 0.14, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5), [ua.x + sx * 0.02, ua.y + 0.04, ua.z], [0, 0, sx * -15]), 'bronzeDark', 'upperarm_' + s); }
    // helm with tall crest
    const H = B.head;
    sb.add(xf(bbox(0.17, 0.24, 0.2, 0.05), [0, H.y + 0.1, H.z]), 'obsidian', 'head');
    sb.add(xf(bbox(0.13, 0.025, 0.02, 0.006), [0, H.y + 0.1, H.z + 0.1]), 'glowCrimson', 'head');
    sb.add(xf(extrude([[0, 0], [0.04, 0.1], [0.0, 0.42], [-0.18, 0.3], [-0.06, 0.06]], 0.02, 0.005), [0, H.y + 0.18, H.z - 0.02], [0, -90, 0]), 'bronze', 'head');
    sb.add(xf(limb(0.1, 0.06, 0.06, { radial: 6, rings: 1 }), [0, B.neck.y + 0.06, 0]), 'stone', 'neck');
    // tower shield on left forearm (outside), crimson rune
    // shield in front of the left forearm, built tilted back 60 deg so it stands upright in the guard pose
    const fa = B.forearm_l; const sz = fa.z + 0.14, sy = fa.y - 0.12, sxs = fa.x + 0.02;
    const tilt = (g) => { g.translate(0, 0, 0); g.rotateX(60 * Math.PI / 180); g.translate(sxs, sy, sz); return g; };
    sb.add(tilt(extrude([[-0.3, 0.55], [0.3, 0.55], [0.33, -0.3], [0, -0.6], [-0.33, -0.3]], 0.06, 0.02)), 'obsidian', 'forearm_l');
    sb.add(tilt(xf(extrude([[-0.32, 0.57], [0.32, 0.57], [0.32, 0.5], [-0.32, 0.5]], 0.07, 0.004), [0, 0, 0])), 'bronze', 'forearm_l');
    sb.add(tilt(strip([[0, 0.45, 0.04], [0, -0.5, 0.04]], 0.04, 0.012)), 'glowCrimson', 'forearm_l', { uv: false });
    sb.add(tilt(strip([[-0.22, 0.1, 0.04], [0.22, 0.1, 0.04]], 0.035, 0.012)), 'glowCrimson', 'forearm_l', { uv: false });
    // lance in right hand along hand +Z (forward when the arm hangs)
    const hd = B.hand_r;
    sb.add(xf(bbox(0.08, 0.1, 0.1, 0.025), [hd.x, hd.y - 0.06, hd.z]), 'obsidian', 'hand_r');
    sb.add(xf(cyl(0.025, 0.03, 2.2, 6), [hd.x, hd.y - 0.07, hd.z + 0.5], [90, 0, 0]), 'bronzeDark', 'hand_r');
    sb.add(xf(cone(0.06, 0.6, 6), [hd.x, hd.y - 0.07, hd.z + 1.88], [90, 0, 0]), 'iron', 'hand_r');
    sb.add(xf(cyl(0.11, 0.03, 0.3, 8), [hd.x, hd.y - 0.07, hd.z + 0.2], [90, 0, 0]), 'bronze', 'hand_r'); // vamplate
    sb.add(xf(cyl(0.012, 0.012, 0.5, 4), [hd.x, hd.y - 0.07, hd.z + 1.75], [90, 0, 0]), 'glowCrimson', 'hand_r');
    sb.add(xf(bbox(0.08, 0.1, 0.1, 0.025), [B.hand_l.x, B.hand_l.y - 0.06, B.hand_l.z]), 'obsidian', 'hand_l');
    // tabard + short cape
    const ch = (pre, y0, seg) => (p) => { const h = (y0 - p.y) / seg; return h < 0 ? [[pre === 'cape' ? 'chest' : 'hips', 1]] : h < 1 ? [[pre === 'cape' ? 'chest' : 'hips', 1 - h], [pre + '0', h]] : h < 2 ? [[pre + '0', 2 - h], [pre + '1', h - 1]] : pre === 'cape' && h < 3 ? [[pre + '1', 3 - h], [pre + '2', h - 2]] : [[pre + (pre === 'cape' ? '2' : '1'), 1]]; };
    sb.add(xf(extrude([[-0.13, 0], [0.13, 0], [0.11, -0.55], [0, -0.62], [-0.11, -0.55]], 0.012, 0.004), [0, 1.13, 0.18]), 'crimson', 'hips', { weights: ch('tab', 1.1, 0.24) });
    sb.add(xf(lathe([[0.2, 1.72], [0.28, 1.5], [0.36, 1.0], [0.4, 0.75]], 10, Math.PI * 0.62, Math.PI * 0.76), [0, 0, -0.02], [0, 0, 0], [1, 1, 0.7]), 'crimson', 'chest', { weights: ch('cape', 1.7, 0.36) });
  };
  const STANCE = { hips: [0, -10, 0], spine: [4, 4, 0], chest: [2, 8, 0], neck: [0, -4, 0], head: [0, -4, 0], upperarm_l: [-30, 0, 8], forearm_l: [-30, 0, 0], hand_l: [0, 0, 0], upperarm_r: [-14, 0, -10], forearm_r: [-76, 0, 0], hand_r: [0, 0, 0], pelvis: [0, -0.06, 0], fl: [0.16, 0, 0.16], fr: [-0.16, 0, -0.12] };
  const back = pick(STANCE, ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_l', 'forearm_l', 'upperarm_r', 'forearm_r', 'hand_r', 'pelvis']);
  const couched = { upperarm_r: [-40, 0, -14], forearm_r: [-60, 0, 0], hand_r: [96, 0, 0] };
  return baseRig({
    defs, height: 2.1, radius: 0.6, build, stance: STANCE, run: { spine: [10, 0, 0], chest: [6, 0, 0] }, runSpeed: 4, armSwing: 0.2, rightArmSwing: 0.2, deathDur: 1.4,
    gait: { lift: 0.13, stanceW: 0.15, cycle: [1.25, 0.75], bob: 0.04 },
    sockets: { hand_r: { bone: 'hand_r', pos: [0, -0.07, 0.3] }, hand_l: { bone: 'hand_l', pos: [0, -0.08, 0] }, back: { bone: 'chest', pos: [0, 0.2, -0.24] }, head: { bone: 'head', pos: [0, 0.3, 0] }, chest: { bone: 'chest', pos: [0, 0.15, 0.22] }, lance_tip: { bone: 'hand_r', pos: [0, -0.07, 2.15] } },
    chains: [
      { name: 'tab', bones: ['tab0', 'tab1'], out: [0, 1], k: 90, c: 10, drag: 0.06, flare: 0, wind: 0.02 },
      { name: 'cape', bones: ['cape0', 'cape1', 'cape2'], out: [0, -1], k: 70, c: 9, drag: 0.08, flare: 0.04, wind: 0.03 },
    ],
    aliases: { lance: 'attack', thrust: 'attack', bash: 'attack2', shield: 'attack2', lance_charge: 'charge' },
    clips: {
      attack: { phases: [0.55, 0.64], keys: [ // lance thrust
        { t: 0 },
        { t: 0.25, e: 'io', ...couched },
        { t: 0.55, e: 'out', chest: [-4, -30, 0], spine: [0, -12, 0], hips: [0, -20, 0], upperarm_r: [24, 0, -20], forearm_r: [-110, 0, 0], hand_r: [86, 0, 0], pelvis: [0, -0.12, -0.12], fl: [0.18, 0, 0.26], fr: [-0.16, 0, -0.24] },
        { t: 0.64, e: 'snap', chest: [12, 18, 0], spine: [10, 8, 0], hips: [0, 6, 0], upperarm_r: [-86, 6, -6], forearm_r: [-4, 0, 0], hand_r: [90, 0, 0], pelvis: [0, -0.2, 0.36], fl: [0.18, 0, 0.62], fr: [-0.16, 0, -0.16] },
        { t: 0.8, e: 'out', upperarm_r: [-80, 6, -6], pelvis: [0, -0.18, 0.32] },
        { t: 1, e: 'io', ...back, fl: [0.16, 0, 0.5], fr: [-0.16, 0, 0.0] },
      ] },
      attack2: { phases: [0.45, 0.56], keys: [ // shield bash
        { t: 0 },
        { t: 0.45, e: 'out', chest: [0, 30, 0], hips: [0, 10, 0], upperarm_l: [-10, 20, 20], forearm_l: [-50, 0, 0], pelvis: [0, -0.1, -0.08] },
        { t: 0.56, e: 'snap', chest: [14, -26, 0], spine: [10, -10, 0], upperarm_l: [-62, 0, 0], forearm_l: [2, 0, 0], pelvis: [0, -0.16, 0.36], fl: [0.18, 0, 0.6], fr: [-0.16, 0, -0.1] },
        { t: 1, e: 'io', ...back, fl: [0.16, 0, 0.4], fr: [-0.16, 0, 0.0] },
      ] },
      charge: { upper: true, phases: [0.3, 0.8], keys: [
        { t: 0 }, { t: 0.3, e: 'out', chest: [10, 0, 0], spine: [14, 0, 0], ...couched, upperarm_l: [-36, 0, 6], forearm_l: [-26, 0, 0] },
        { t: 0.8, e: 'lin', chest: [12, 0, 0] }, { t: 1, e: 'io', ...back },
      ] },
      stagger: { loop: true, dur: 1.0, keys: [
        { t: 0, spine: [-12, 10, 6], chest: [-10, 0, 0], head: [-24, 10, 0], upperarm_l: [-20, 20, 40], forearm_l: [-40, 0, 0], upperarm_r: [-10, 0, -40], pelvis: [0, -0.14, -0.1], fl: [0.2, 0, 0.05], fr: [-0.2, 0, -0.3] },
        { t: 0.5, e: 'io', spine: [-4, -8, -6], head: [-10, -10, 6], pelvis: [0, -0.18, -0.06] },
      ] },
      death: { keys: [
        { t: 0, spine: [-14, 0, 0], head: [-26, 0, 0], pelvis: [0, -0.08, -0.06] },
        { t: 0.45, e: 'in', spine: [16, 0, 8], head: [20, 0, 0], hips: [8, 0, 0], pelvis: [0, -0.52, 0.04], fl: [0.18, 0, -0.24], fr: [-0.18, 0, -0.34], upperarm_l: [-20, 20, 40], upperarm_r: [-10, 0, -30], forearm_r: [-20, 0, 0] },
        { t: 0.85, e: 'in3', hips: [78, 0, 0], spine: [18, 0, 10], head: [-10, 30, 0], pelvis: [0, -0.88, 0.16], fl: [0.2, 0, -1.0], fr: [-0.22, 0, -1.05], upperarm_l: [-140, 0, 40], upperarm_r: [-120, 0, -50] },
        { t: 0.93, e: 'out', hips: [85, 0, 0], pelvis: [0, -0.9, 0.18] },
        { t: 1, e: 'io' },
      ] },
    },
  });
}

// =====================================================================================================
// WARDEN SPITTER — floating hooded caster, ribcage cage around a crimson crystal core, halo, robe tail
// =====================================================================================================
function createSpitter() {
  const defs = [
    { name: 'root', parent: null, pos: [0, 0, 0] },
    { name: 'body', parent: 'root', pos: [0, 1.15, 0] },
    { name: 'chest', parent: 'body', pos: [0, 1.38, 0] },
    { name: 'head', parent: 'chest', pos: [0, 1.66, 0.06] },
    { name: 'core', parent: 'chest', pos: [0, 1.4, 0.1] },
  ];
  for (const [s, sx] of [['l', 1], ['r', -1]]) defs.push(
    { name: 'arm_' + s, parent: 'chest', pos: [sx * 0.2, 1.55, 0] },
    { name: 'fore_' + s, parent: 'arm_' + s, pos: [sx * 0.3, 1.28, 0.06] },
    { name: 'hand_' + s, parent: 'fore_' + s, pos: [sx * 0.34, 1.02, 0.12] },
  );
  chainDefs(defs, 'tail', 'body', [0, 1.05, 0], [0, -0.22, -0.02], 3);
  chainDefs(defs, 'strL', 'body', [0.14, 1.0, 0.02], [0.02, -0.22, 0], 2);
  chainDefs(defs, 'strR', 'body', [-0.14, 1.0, 0.02], [-0.02, -0.22, 0], 2);
  const build = (sb, skel) => {
    const B = skel.bindPos;
    // robe torso + hood
    sb.add(lathe([[0.1, 1.62], [0.2, 1.55], [0.24, 1.4], [0.2, 1.2], [0.17, 1.05]], 12, 0.75, Math.PI * 2 - 1.5), 'cloth', 'chest', { weights: (p) => { const w = sm(1.3, 1.1, p.y); return [['chest', 1 - w], ['body', w]]; } });
    const hood = new THREE.SphereGeometry(1, 12, 8, Math.PI / 2 + 0.8, Math.PI * 2 - 1.6, 0, Math.PI * 0.75); hood.scale(0.13, 0.16, 0.15);
    const hp = hood.attributes.position; for (let i = 0; i < hp.count; i++) { const y = hp.getY(i), z = hp.getZ(i); if (y > 0.05) hp.setZ(i, z - y * 0.5); }
    hood.computeVertexNormals(); sb.add(xf(hood, [0, 1.72, 0.04]), 'cloth', 'head');
    sb.add(xf(ellipsoid(0.08, 0.1, 0.08, 8, 6), [0, 1.7, 0.08]), 'void', 'head');
    for (const x of [-0.035, 0.035]) sb.add(xf(ellipsoid(0.016, 0.012, 0.01, 6, 4), [x, 1.72, 0.155]), 'glowThreat', 'head');
    // crystal core + bronze ribcage
    const oct = new THREE.OctahedronGeometry(0.11, 0); oct.scale(0.8, 1.4, 0.8); sb.add(xf(oct, [0, 1.4, 0.12]), 'crystal', 'core');
    sb.add(xf(ellipsoid(0.15, 0.2, 0.08, 8, 6), [0, 1.38, -0.02]), 'void', 'chest');
    for (let i = 0; i < 4; i++) { const y = 1.28 + i * 0.07; const r = 0.15 - Math.abs(i - 1.5) * 0.02; sb.add(xf(torus(r, 0.012, 4, 12, Math.PI * 1.1), [0, y, 0.04], [90, 0, -18 + 0]), 'bronze', 'chest'); }
    sb.add(xf(bbox(0.03, 0.34, 0.03, 0.01), [0, 1.38, 0.24]), 'bronzeDark', 'chest');
    // halo
    sb.add(xf(torus(0.24, 0.018, 4, 20), [0, 1.76, -0.14], [12, 0, 0]), 'bronze', 'chest');
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; sb.add(xf(cone(0.025, 0.08, 4), [Math.cos(a) * 0.27, 1.76 + Math.sin(a) * 0.27, -0.14 - Math.sin(a) * 0.05], [0, 0, a / Math.PI * 180 - 90]), 'glowThreat', 'chest'); }
    // arms: thin, long claws
    for (const s of ['l', 'r']) {
      const sx = s === 'l' ? 1 : -1;
      sb.add(segment(B['arm_' + s].toArray(), B['fore_' + s].toArray(), 0.04, 0.03, { radial: 6, rings: 2 }), 'cloth', 'arm_' + s);
      sb.add(segment(B['fore_' + s].toArray(), B['hand_' + s].toArray(), 0.035, 0.025, { radial: 6, rings: 2 }), 'ironDark', 'fore_' + s, { blend: [{ bone: 'arm_' + s, at: B['fore_' + s].toArray(), dir: [0, -1, 0], len: 0.04 }] });
      for (let k = -1; k <= 1; k++) sb.add(segment(B['hand_' + s].toArray(), [B['hand_' + s].x + sx * 0.03 + k * 0.03, B['hand_' + s].y - 0.2, B['hand_' + s].z + 0.06], 0.012, 0.002, { radial: 4, rings: 1 }), 'bronze', 'hand_' + s);
      sb.add(xf(ellipsoid(0.11, 0.06, 0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), [B['arm_' + s].x, B['arm_' + s].y + 0.02, 0]), 'bronzeDark', 'chest');
    }
    // floating robe tail (tattered skirt) on chains
    const skirt = lathe([[0.17, 1.08], [0.2, 0.85], [0.17, 0.6], [0.08, 0.36]], 12, 0, Math.PI * 2);
    const sp = skirt.attributes.position; for (let i = 0; i < sp.count; i++) { const y = sp.getY(i); if (y < 0.4) { const a = Math.atan2(sp.getX(i), sp.getZ(i)); sp.setY(i, y + 0.08 * Math.sin(a * 5)); } }
    sb.add(skirt, 'cloth', 'body', { weights: (p) => { const h = (1.05 - p.y) / 0.22; return h < 0 ? [['body', 1]] : h < 1 ? [['body', 1 - h], ['tail0', h]] : h < 2 ? [['tail0', 2 - h], ['tail1', h - 1]] : h < 3 ? [['tail1', 3 - h], ['tail2', h - 2]] : [['tail2', 1]]; } });
    for (const [pre, sx] of [['strL', 1], ['strR', -1]]) sb.add(xf(extrude([[-0.04, 0], [0.04, 0], [0.02, -0.5], [-0.02, -0.46]], 0.008, 0.002), [sx * 0.2, 1.0, 0.06], [0, sx * 30, 0]), 'crimson', 'body', { weights: (p) => { const h = (1.0 - p.y) / 0.22; return h < 1 ? [['body', 1 - h], [pre + '0', h]] : [[pre + '0', Math.max(0, 2 - h)], [pre + '1', Math.min(1, h - 1)]]; } });
    sb.add(strip([[0, 1.07, 0.18], [0, 0.6, 0.18]], 0.02, 0.02), 'glowCrimson', 'body', { uv: false, weights: (p) => [['body', sm(0.6, 1.05, p.y)], ['tail1', 1 - sm(0.6, 1.05, p.y)]] });
  };
  const rig = new SimpleRig({
    defs, build, height: 1.85, radius: 0.42, rimColor: ENEMY_RIM, deathDur: 1.2,
    sockets: { hand_r: { bone: 'hand_r', pos: [0, -0.1, 0.05] }, hand_l: { bone: 'hand_l', pos: [0, -0.1, 0.05] }, back: { bone: 'chest', pos: [0, 0.1, -0.2] }, head: { bone: 'head', pos: [0, 0.15, 0] }, chest: { bone: 'core', pos: [0, 0, 0.1] }, muzzle: { bone: 'core', pos: [0, 0, 0.25] } },
    chains: [
      { bones: ['tail0', 'tail1', 'tail2'], out: [0, -1], k: 40, c: 5, drag: 0.12, inertia: 0.08, flare: 0.05, wind: 0.08 },
      { bones: ['strL0', 'strL1'], out: [1, -0.3], k: 40, c: 5, drag: 0.12, flare: 0.08, wind: 0.08, phase: 1.1 },
      { bones: ['strR0', 'strR1'], out: [-1, -0.3], k: 40, c: 5, drag: 0.12, flare: 0.08, wind: 0.08, phase: 2.3 },
    ],
    clips: ['cast', 'attack', 'attack2', 'spawn'], aliases: { orb: 'cast', fan: 'attack2', bolt: 'cast' },
    phases: { cast: [0.68, 0.75], attack: [0.68, 0.75], attack2: [0.7, 0.78] },
    init(r) { r.crystal = r.mats.get('crystal'); r.crystalBase = r.crystal.emissiveIntensity; },
    animate: animateSpitter,
  });
  return rig;
}

function animateSpitter(r, dt, st, A) {
  const b = r.bones, t = r.time, BP = r.skel.bindPos;
  const vz = r.velL.z, vx = r.velL.x;
  let bodyY = Math.sin(t * 2.1) * 0.06, lean = clamp(vz * 0.07, -0.3, 0.4), roll = clamp(-vx * 0.07, -0.3, 0.3);
  let chestX = Math.sin(t * 2.1 - 0.6) * 0.04, headX = 0;
  const arm = { l: [-0.3, 0, 0.25, -0.5], r: [-0.3, 0, -0.25, -0.5] }; // [armX, armY, armZ, foreX]
  let glow = 1 + 0.25 * Math.sin(t * 5);
  const w = A.w; const n = A.name, at = A.t;
  if ((n === 'cast' || n === 'attack') && w > 0) {
    const coil = track([[0, 0], [0.6, 1], [0.68, 1.1], [0.74, -0.6], [0.85, -0.4], [1, 0]], at);
    chestX += -coil * 0.35 * w; headX += -coil * 0.1 * w; lean += coil < 0 ? -coil * 0.25 * w : 0;
    const raise = track([[0, 0], [0.6, 1], [0.7, 1], [0.76, 0.6], [1, 0]], at) * w;
    arm.l = [arm.l[0] - raise * 1.3, 0.4 * raise, arm.l[2] + raise * 0.3, arm.l[3] - raise * 0.4]; arm.r = [arm.r[0] - raise * 1.3, -0.4 * raise, arm.r[2] - raise * 0.3, arm.r[3] - raise * 0.4];
    glow += track([[0, 0], [0.65, 2.5], [0.72, 4], [0.8, 0.5], [1, 0]], at) * w;
  } else if (n === 'attack2' && w > 0) {
    const spread = track([[0, 0], [0.65, 1], [0.72, 1.2], [0.8, -0.3], [1, 0]], at) * w;
    arm.l = [arm.l[0] - 0.9 * Math.max(0, spread), 0, arm.l[2] + spread * 0.9, arm.l[3]]; arm.r = [arm.r[0] - 0.9 * Math.max(0, spread), 0, arm.r[2] - spread * 0.9, arm.r[3]];
    chestX += -0.25 * Math.max(0, spread); glow += track([[0, 0], [0.7, 3], [0.78, 4], [0.9, 0], [1, 0]], at) * w;
  } else if (n === 'spawn' && w > 0) { bodyY += -0.8 * (1 - at) * w; glow *= at; }
  else if (n === 'stagger' && w > 0) { const k = Math.sin(t * 9); chestX += -0.3 * w; roll += k * 0.25 * w; bodyY -= 0.2 * w; glow *= 0.6; }
  else if (n === 'death' && w > 0) {
    const f = track([[0, 0], [0.5, 0.4], [0.85, 1], [1, 1]], at);
    bodyY -= (BP.body.y - 0.3) * f * w; lean += 1.2 * f * w; roll += 0.3 * f; chestX += 0.3 * f; glow *= 1 - f;
    arm.l = [0.8 * f, 0, 0.9 * f, -0.2]; arm.r = [0.8 * f, 0, -0.9 * f, -0.2];
  }
  b.body.position.y = BP.body.y + bodyY; b.body.rotation.set(lean, 0, roll);
  b.chest.rotation.set(chestX, 0, 0); b.head.rotation.set(headX - lean * 0.6, 0, 0); b.core.rotation.set(0, t * 1.5, 0);
  for (const s of ['l', 'r']) { const a = arm[s]; b['arm_' + s].rotation.set(a[0] + Math.sin(t * 2.1 + (s === 'l' ? 0 : 1)) * 0.05, a[1], a[2]); b['fore_' + s].rotation.set(a[3], 0, 0); }
  const sw = st.dead ? 0 : 1; b.core.scale.setScalar(1 + 0.04 * Math.sin(t * 6) * sw);
  r.flinch(st, [['body', 0.4], ['chest', 0.8], ['head', 0.6]], 0.35);
  r.crystal.emissiveIntensity = r.crystalBase * Math.max(0.05, glow);
}

// =====================================================================================================
// SWARMLING — small insectoid exploder: glowing ember sac abdomen, four legs, mandibles
// =====================================================================================================
function createSwarmling() {
  const defs = [
    { name: 'root', parent: null, pos: [0, 0, 0] },
    { name: 'body', parent: 'root', pos: [0, 0.32, 0] },
    { name: 'head', parent: 'body', pos: [0, 0.34, 0.16] },
    { name: 'sac', parent: 'body', pos: [0, 0.36, -0.1] },
  ];
  const LEGS = [['fl', 1, 0.08], ['fr', -1, 0.08], ['bl', 1, -0.08], ['br', -1, -0.08]];
  for (const [n, sx, z] of LEGS) defs.push(
    { name: 'leg_' + n, parent: 'body', pos: [sx * 0.09, 0.32, z] },
    { name: 'shin_' + n, parent: 'leg_' + n, pos: [sx * 0.26, 0.42, z * 2.2] },
  );
  const build = (sb, skel) => {
    const B = skel.bindPos;
    sb.add(xf(ellipsoid(0.13, 0.1, 0.16, 10, 7), [0, 0.33, 0.02]), 'chitin', 'body');
    sb.add(xf(ellipsoid(0.08, 0.07, 0.08, 8, 6), [0, 0.35, 0.2]), 'chitin', 'head');
    for (const sx of [-1, 1]) { sb.add(segment([sx * 0.04, 0.32, 0.25], [sx * 0.015, 0.27, 0.34], 0.02, 0.004, { radial: 4, rings: 1 }), 'bronze', 'head'); sb.add(xf(ellipsoid(0.018, 0.018, 0.012, 5, 4), [sx * 0.035, 0.38, 0.27]), 'glowCrimson', 'head'); }
    // ember sac with chitin bands
    sb.add(xf(ellipsoid(0.17, 0.15, 0.2, 12, 9), [0, 0.38, -0.16]), 'glowThreatHot', 'sac');
    for (let i = 0; i < 3; i++) sb.add(xf(torus(0.165 - Math.abs(i - 1) * 0.03, 0.02, 4, 14), [0, 0.38, -0.08 - i * 0.08], [0, 0, 0], [1, 0.9, 1]), 'chitin', 'sac');
    sb.add(xf(ellipsoid(0.14, 0.06, 0.18, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.45), [0, 0.43, -0.15]), 'chitin', 'sac');
    for (const [n, sx, z] of LEGS) {
      const a = B['leg_' + n], k = B['shin_' + n]; const tip = [k.x + sx * 0.08, 0.0, k.z + z * 0.6];
      sb.add(segment(a.toArray(), k.toArray(), 0.03, 0.022, { radial: 5, rings: 1 }), 'chitin', 'leg_' + n);
      sb.add(segment(k.toArray(), tip, 0.022, 0.006, { radial: 5, rings: 2 }), 'chitin', 'shin_' + n, { blend: [{ bone: 'leg_' + n, at: k.toArray(), dir: [sx * 0.3, -1, 0], len: 0.02 }] });
    }
  };
  return new SimpleRig({
    defs, build, height: 0.6, radius: 0.32, rimColor: ENEMY_RIM, deathDur: 0.6,
    sockets: { hand_r: { bone: 'head', pos: [0, -0.04, 0.1] }, hand_l: { bone: 'head', pos: [0, -0.04, 0.1] }, back: { bone: 'sac', pos: [0, 0.12, -0.05] }, head: { bone: 'head', pos: [0, 0.08, 0] }, chest: { bone: 'sac', pos: [0, 0, 0] } },
    clips: ['explode', 'attack', 'spawn'], aliases: { burn: 'explode', bite: 'attack', leap: 'attack' }, phases: { explode: [0.92, 0.99], attack: [0.5, 0.7] },
    init(r) { r.sacMat = r.mats.get('glowThreatHot'); r.sacBase = r.sacMat.emissiveIntensity; r.legPhase = 0; },
    animate(r, dt, st, A) {
      const b = r.bones, t = r.time, BP = r.skel.bindPos; const spd = r.speedS;
      r.legPhase += dt * (2 + spd * 2.6);
      const amp = clamp(spd / 4, 0, 1);
      let bodyY = Math.abs(Math.sin(r.legPhase * 2)) * 0.03 * amp + Math.sin(t * 3) * 0.006, pitch = clamp(r.accL.z * -0.01, -0.2, 0.2) + 0.05 * amp, sacS = 1 + 0.05 * Math.sin(t * 7), glow = 1 + 0.3 * Math.sin(t * 7);
      let legLift = 0, legCurl = 0, roll = clamp(-r.yawRate * spd * 0.02, -0.3, 0.3), headX = 0;
      const n = A.name, at = A.t, w = A.w;
      if (n === 'explode' && w > 0) { const sw = track([[0, 0], [0.9, 1], [1, 1.25]], at); sacS += sw * 0.7 * w; glow += sw * 5 * w; bodyY += Math.sin(t * 60) * 0.012 * sw - 0.06 * sw; legLift = 0.3 * sw; pitch -= 0.2 * sw; }
      else if (n === 'attack' && w > 0) { const k = track([[0, 0], [0.5, -1], [0.6, 1], [0.8, 0.6], [1, 0]], at); pitch += -k * 0.3 * w; bodyY += Math.max(0, k) * 0.15 * w; headX = -k * 0.4; }
      else if (n === 'spawn' && w > 0) { bodyY -= 0.3 * (1 - at); legCurl = (1 - at) * 1.2; }
      else if (n === 'stagger' && w > 0) { roll += Math.sin(t * 14) * 0.3 * w; }
      else if (n === 'death' && w > 0) { const f = track([[0, 0], [0.4, 1], [1, 1]], at); roll += Math.PI * 0.9 * f; bodyY += 0.1 * Math.sin(Math.PI * f) - 0.05 * f; legCurl = 1.2 * f; glow *= 1 - f; sacS *= 1 - 0.3 * f; }
      b.body.position.y = BP.body.y + bodyY; b.body.rotation.set(pitch, 0, roll); b.head.rotation.set(headX + Math.sin(t * 4) * 0.05, 0, 0);
      b.sac.scale.setScalar(sacS); b.sac.rotation.set(Math.sin(t * 2.5) * 0.05, 0, 0);
      const ph = r.legPhase;
      for (const [nm, sx, z] of [['fl', 1, 1], ['br', -1, -1], ['fr', -1, 1], ['bl', 1, -1]]) {
        const off = nm === 'fl' || nm === 'br' ? 0 : Math.PI; const s = Math.sin(ph * 2 + off), c = Math.cos(ph * 2 + off);
        const swing = s * 0.45 * amp, lift = Math.max(0, c) * 0.5 * amp + legLift;
        b['leg_' + nm].rotation.set(0, swing * sx, sx * lift + sx * legCurl * 0.8);
        b['shin_' + nm].rotation.set(0, 0, -sx * (lift * 0.6 + legCurl));
      }
      r.flinch(st, [['body', 0.6]], 0.3);
      r.sacMat.emissiveIntensity = r.sacBase * Math.max(0.05, glow);
    },
  });
}

const FACTORIES = { husk: createHusk, warden_spitter: createSpitter, spitter: createSpitter, brute: createBrute, swarmling: createSwarmling, sentinel: createSentinel };
export const ENEMY_TYPES = ['husk', 'warden_spitter', 'brute', 'swarmling', 'sentinel'];

/** @param {string} type @param {object} [opts] @returns {import('./rig/humanoid.js').CharacterRig|null} */
export function createEnemyModel(type, opts = {}) {
  const f = FACTORIES[type]; if (!f) return null;
  const r = f(opts); r.type = type; r.root.name = 'enemy_' + type; return r;
}
