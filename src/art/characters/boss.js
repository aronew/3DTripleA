// The Anvil Sovereign — colossal forge-priest automaton, Planet 1 boss (~6 m) (owner: B).
// Furnace chest with molten grille, anvil mitre crown, robed skirt on spring chains, right arm ends in an anvil maul,
// left arm a censer-claw. Clips: idle, walk, slam, sweep, summon, phase_transition, stagger, death.
import * as THREE from 'three';
import { humanoidDefs, chainDefs } from './rig/skeleton.js';
import { bbox, limb, lathe, ellipsoid, extrude, strip, xf, cyl, cone, torus, segment } from './rig/geometry.js';
import { HumanoidRig } from './rig/humanoid.js';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pick = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };
const POSE_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clav_r', 'clav_l', 'upperarm_r', 'upperarm_l', 'forearm_r', 'forearm_l', 'hand_r', 'hand_l'];

function createAnvilSovereign() {
  const P = { ankleY: 0.3, shin: 1.05, thigh: 1.0, hipW: 0.45, spine: 0.5, chest: 1.0, neck: 0.15, head: 0.25, shoulderW: 1.05, shoulderDrop: 0.2, upperArm: 1.05, foreArm: 1.0, headZ: 0.15, neckZ: 0.1 };
  const { defs } = humanoidDefs(P); // hip ~2.4, shoulders ~4.2, head ~4.45
  const skirtY = 2.5;
  chainDefs(defs, 'skF', 'hips', [0, skirtY, 0.6], [0, -0.75, 0.06], 3);
  chainDefs(defs, 'skB', 'hips', [0, skirtY, -0.6], [0, -0.75, -0.06], 3);
  chainDefs(defs, 'skL', 'hips', [0.6, skirtY, 0], [0.06, -0.75, 0], 3);
  chainDefs(defs, 'skR', 'hips', [-0.6, skirtY, 0], [-0.06, -0.75, 0], 3);
  chainDefs(defs, 'ch', 'hand_l', [1.12, 1.95, 0.2], [0, -0.35, 0], 2); // censer chain
  const build = (sb, skel) => {
    const B = skel.bindPos; const bl = (bone, n, dir, len) => ({ bone, at: B[n].toArray(), dir, len });
    // legs: thick columns mostly hidden by the robe, heavy feet
    for (const s of ['l', 'r']) {
      const th = B['thigh_' + s], sh = B['shin_' + s], ft = B['foot_' + s];
      sb.add(segment([th.x, th.y + 0.1, th.z], sh.toArray(), 0.32, 0.26, { radial: 10, rings: 3, bulge: 0.08 }), 'ironDark', 'thigh_' + s, { blend: [bl('hips', 'thigh_' + s, [0, -1, 0], 0.15), bl('shin_' + s, 'shin_' + s, [0, 1, 0], 0.12)] });
      sb.add(segment(sh.toArray(), [ft.x, ft.y + 0.05, ft.z], 0.27, 0.22, { radial: 10, rings: 2 }), 'obsidian', 'shin_' + s, { blend: [bl('thigh_' + s, 'shin_' + s, [0, -1, 0], 0.12)] });
      sb.add(xf(bbox(0.55, 0.32, 0.85, 0.08), [ft.x, 0.16, ft.z + 0.15]), 'obsidian', 'foot_' + s);
      sb.add(xf(bbox(0.58, 0.08, 0.2, 0.02), [ft.x, 0.3, ft.z + 0.5]), 'bronze', 'foot_' + s);
    }
    // pelvis + furnace torso
    sb.add(xf(limb(0.7, [0.75, 0.55], [0.7, 0.5], { radial: 14, rings: 2 }), [0, 3.0, 0]), 'ironDark', 'hips', { blend: [bl('spine', 'spine', [0, 1, 0], 0.15)] });
    sb.add(xf(limb(1.45, [1.05, 0.72], [0.72, 0.56], { radial: 16, rings: 4, bulge: 0.08 }), [0, 4.45, 0.0]), 'obsidian', 'chest', { blend: [bl('spine', 'chest', [0, 1, 0], 0.2)] });
    // molten furnace grille (chest)
    sb.add(xf(extrude([[-0.38, 0.4], [0.38, 0.4], [0.44, -0.2], [0, -0.55], [-0.44, -0.2]], 0.08, 0.02), [0, 3.72, 0.68], [-8, 0, 0]), 'glowThreat', 'chest');
    for (let i = -2; i <= 2; i++) sb.add(xf(bbox(0.07, 0.95, 0.1, 0.02), [i * 0.17, 3.68, 0.74], [-8, 0, 0]), 'bronzeDark', 'chest');
    sb.add(xf(torus(0.6, 0.07, 6, 18, Math.PI), [0, 3.85, 0.62], [0, 0, 0], [1, 0.9, 1]), 'bronze', 'chest');
    // shoulders: massive bronze pauldrons with crimson runes, chimneys on the back
    for (const s of ['l', 'r']) {
      const sx = s === 'l' ? 1 : -1; const ua = B['upperarm_' + s];
      for (let i = 0; i < 3; i++) sb.add(xf(ellipsoid(0.62 - i * 0.06, 0.38, 0.58 - i * 0.05, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.52), [ua.x + sx * (0.05 + i * 0.04), ua.y + 0.25 - i * 0.24, ua.z], [0, 0, sx * -(12 + i * 8)]), i === 0 ? 'bronze' : 'bronzeDark', 'upperarm_' + s, { blend: [{ bone: 'chest', at: [ua.x, ua.y + 0.35, 0], dir: [0, -1, 0], len: 0.2 }] });
      sb.add(xf(strip([[ua.x + sx * 0.55, ua.y + 0.25, -0.3], [ua.x + sx * 0.62, ua.y + 0.15, 0], [ua.x + sx * 0.55, ua.y + 0.25, 0.3]], 0.06, 0.04)), 'glowCrimson', 'upperarm_' + s, { uv: false });
      sb.add(xf(cyl(0.14, 0.18, 1.1, 8), [sx * 0.42, 4.9, -0.55], [-12, 0, sx * -8]), 'ironDark', 'chest');
      sb.add(xf(cyl(0.12, 0.12, 0.04, 8), [sx * 0.46, 5.45, -0.67], [-12, 0, sx * -8]), 'glowThreat', 'chest');
      // arms
      const fa = B['forearm_' + s], hd = B['hand_' + s];
      sb.add(segment([ua.x, ua.y + 0.05, ua.z], fa.toArray(), 0.3, 0.26, { radial: 10, rings: 3, bulge: 0.1 }), 'ironDark', 'upperarm_' + s, { blend: [bl('forearm_' + s, 'forearm_' + s, [0, 1, 0], 0.12)] });
      sb.add(segment(fa.toArray(), hd.toArray(), 0.3, 0.26, { radial: 10, rings: 2, bulge: 0.12 }), 'obsidian', 'forearm_' + s, { blend: [bl('upperarm_' + s, 'forearm_' + s, [0, -1, 0], 0.12)] });
      sb.add(xf(limb(0.2, 0.34, 0.34, { radial: 10, rings: 1 }), [fa.x, fa.y - 0.55, fa.z]), 'bronze', 'forearm_' + s);
    }
    // right: anvil maul fist
    const hr = B.hand_r;
    sb.add(xf(bbox(0.6, 0.5, 0.95, 0.07, 2), [hr.x, hr.y - 0.4, hr.z + 0.1]), 'iron', 'hand_r');
    sb.add(xf(extrude([[-0.3, 0.25], [0.3, 0.25], [0.55, 0.05], [0.3, -0.25], [-0.3, -0.25]], 0.55, 0.03), [hr.x, hr.y - 0.75, hr.z + 0.15], [0, 90, 0]), 'obsidian', 'hand_r');
    sb.add(xf(bbox(0.64, 0.1, 0.97, 0.02), [hr.x, hr.y - 0.25, hr.z + 0.1]), 'bronze', 'hand_r');
    sb.add(xf(bbox(0.62, 0.05, 0.5, 0.01), [hr.x, hr.y - 1.0, hr.z + 0.15]), 'glowThreat', 'hand_r');
    // left: claw + censer on a chain
    const hl = B.hand_l;
    sb.add(xf(bbox(0.42, 0.36, 0.42, 0.08), [hl.x, hl.y - 0.15, hl.z]), 'obsidian', 'hand_l');
    for (let i = -1; i <= 1; i++) sb.add(segment([hl.x + 0.05, hl.y - 0.3, hl.z + i * 0.13], [hl.x + 0.15, hl.y - 0.75, hl.z + 0.15 + i * 0.18], 0.07, 0.015, { radial: 5, rings: 2 }), 'bronze', 'hand_l');
    for (let i = 0; i < 4; i++) sb.add(xf(torus(0.05, 0.015, 4, 8), [1.12, 1.9 - i * 0.18, 0.2], [0, i % 2 ? 90 : 0, 0]), 'bronzeDark', 'hand_l', { weights: (p) => { const h = (1.95 - p.y) / 0.35; return h < 1 ? [['ch0', 1]] : [['ch0', Math.max(0, 2 - h)], ['ch1', Math.min(1, h - 1)]]; } });
    sb.add(xf(lathe([[0.02, 1.25], [0.2, 1.3], [0.24, 1.42], [0.18, 1.52], [0.06, 1.56]], 10), [1.12, 0, 0.2]), 'bronze', 'hand_l', { weights: () => [['ch1', 1]] });
    sb.add(xf(ellipsoid(0.15, 0.06, 0.15, 8, 4), [1.12, 1.42, 0.2]), 'glowThreat', 'hand_l', { weights: () => [['ch1', 1]] });
    // head: anvil mitre crown, crimson eye slit
    const H = B.head;
    sb.add(xf(bbox(0.55, 0.5, 0.5, 0.1, 2), [0, H.y + 0.2, H.z]), 'iron', 'head');
    sb.add(xf(bbox(0.42, 0.06, 0.05, 0.015), [0, H.y + 0.2, H.z + 0.25]), 'glowCrimson', 'head');
    sb.add(xf(extrude([[-0.55, 0], [0.55, 0], [0.85, 0.25], [0.5, 0.45], [-0.5, 0.45], [-0.85, 0.25]], 0.5, 0.04), [0, H.y + 0.45, H.z - 0.02]), 'obsidian', 'head');
    sb.add(xf(bbox(1.2, 0.08, 0.52, 0.02), [0, H.y + 0.9, H.z - 0.02]), 'bronze', 'head');
    sb.add(xf(cone(0.18, 0.55, 4), [0, H.y + 1.2, H.z - 0.02], [0, 45, 0]), 'bronze', 'head');
    sb.add(xf(bbox(0.08, 0.3, 0.52, 0.02), [0, H.y + 0.62, H.z + 0.0]), 'glowThreat', 'head');
    sb.add(xf(limb(0.35, 0.3, 0.38, { radial: 10, rings: 1 }), [0, B.neck.y + 0.2, B.neck.z]), 'ironDark', 'neck', { blend: [bl('chest', 'neck', [0, 1, 0], 0.08)] });
    // priest robe skirt (cloth, crimson trim), weighted to 4 chains by angle and height
    const skirt = lathe([[0.82, 2.95], [0.95, 2.4], [1.12, 1.6], [1.3, 0.85], [1.4, 0.3]], 20);
    const kp = skirt.attributes.position; for (let i = 0; i < kp.count; i++) { const y = kp.getY(i); if (y < 0.4) { const a = Math.atan2(kp.getX(i), kp.getZ(i)); kp.setY(i, y + 0.12 * Math.sin(a * 7) * Math.sin(a * 3 + 0.5) + 0.08); } }
    skirt.computeVertexNormals();
    const skW = (q) => {
      let a = Math.atan2(q.x, q.z); const chains = [['skF', 0], ['skL', Math.PI / 2], ['skB', Math.PI], ['skR', -Math.PI / 2]];
      const ws = chains.map(([n, c]) => { let d = Math.abs(a - c); if (d > Math.PI) d = Math.PI * 2 - d; return [n, Math.max(0, 1 - d / (Math.PI / 2))]; }).filter((x) => x[1] > 0.01);
      const h = (skirtY - q.y) / 0.75; const out = [];
      for (const [n, w] of ws) {
        if (h < 0.3) { out.push(['hips', w * (1 - Math.max(0, h) / 0.3)], [n + '0', w * Math.max(0, h) / 0.3]); continue; }
        const k = Math.min(2, Math.floor(h)), f = h - k; if (k < 2 && f > 0.6) out.push([n + k, w * (1 - (f - 0.6) / 0.8)], [n + (k + 1), w * (f - 0.6) / 0.8]); else out.push([n + k, w]);
      }
      return out;
    };
    sb.add(skirt, 'cloth', 'hips', { weights: skW });
    const hem = []; for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2; hem.push([Math.sin(a) * 1.33, 0.75, Math.cos(a) * 1.33]); }
    sb.add(strip(hem, 0.1, 0.02), 'crimson', 'hips', { uv: false, weights: skW });
    sb.add(xf(extrude([[-0.3, 0], [0.3, 0], [0.26, -2.4], [0, -2.6], [-0.26, -2.4]], 0.03, 0.01), [0, 2.95, 0.95], [-7, 0, 0]), 'crimson', 'hips', { weights: skW });
    sb.add(xf(strip([[0, 2.85, 1.0], [0, 0.6, 1.3]], 0.06, 0.05)), 'glowThreat', 'hips', { uv: false, weights: skW });
    sb.add(xf(limb(0.2, [0.86, 0.6], [0.86, 0.6], { radial: 16, rings: 1 }), [0, 3.05, 0]), 'bronzeDark', 'hips');
  };
  const STANCE = { hips: [4, 0, 0], spine: [8, 0, 0], chest: [8, 0, 0], neck: [-8, 0, 0], head: [-6, 0, 0], upperarm_l: [-8, 0, 16], forearm_l: [-26, 0, 0], upperarm_r: [-10, 0, -14], forearm_r: [-20, 0, 0], hand_l: [0, 0, 0], hand_r: [0, 0, 0], pelvis: [0, -0.15, 0], fl: [0.55, 0, 0.18], fr: [-0.55, 0, -0.12] };
  const back = pick(STANCE, ['hips', 'spine', 'chest', 'neck', 'head', 'upperarm_l', 'forearm_l', 'upperarm_r', 'forearm_r', 'pelvis']);
  const rig = new HumanoidRig({
    defs, poseBones: POSE_BONES, rimColor: 0xd89070, height: 6.2, radius: 1.8, build, stance: STANCE, run: { spine: [14, 0, 0] }, runSpeed: 4, armSwing: 0.3, deathDur: 3.0,
    gait: { lift: 0.35, stanceW: 0.55, cycle: [2.2, 1.5], bob: 0.1, maxContact: 0.8 },
    sockets: { hand_r: { bone: 'hand_r', pos: [0, -0.8, 0.15] }, hand_l: { bone: 'hand_l', pos: [0, -0.3, 0] }, back: { bone: 'chest', pos: [0, 0.6, -0.7] }, head: { bone: 'head', pos: [0, 1.4, 0] }, chest: { bone: 'chest', pos: [0, 0.3, 0.75] }, furnace: { bone: 'chest', pos: [0, 0.27, 0.8] }, muzzle: { bone: 'chest', pos: [0, 0.27, 0.9] } },
    chains: [
      { name: 'skF', bones: ['skF0', 'skF1', 'skF2'], out: [0, 1], k: 50, c: 7, drag: 0.05, flare: 0.02, wind: 0.02 },
      { name: 'skB', bones: ['skB0', 'skB1', 'skB2'], out: [0, -1], k: 50, c: 7, drag: 0.05, flare: 0.02, wind: 0.02, phase: 1 },
      { name: 'skL', bones: ['skL0', 'skL1', 'skL2'], out: [1, 0], k: 50, c: 7, drag: 0.05, flare: 0.02, wind: 0.02, phase: 2 },
      { name: 'skR', bones: ['skR0', 'skR1', 'skR2'], out: [-1, 0], k: 50, c: 7, drag: 0.05, flare: 0.02, wind: 0.02, phase: 3 },
      { name: 'ch', bones: ['ch0', 'ch1'], out: [0, 0], k: 25, c: 3, drag: 0.1, inertia: 0.1, wind: 0.04 },
    ],
    constrain(r) {
      // robe must clear the knees: push front/side panels out by thigh swing
      const kz = Math.max(r.kneeL.z, r.kneeR.z), kb = Math.min(r.kneeL.z, r.kneeR.z);
      const F = r.final, bi = r.layout.bi;
      r.chainByName.skF.maxX[0] = -Math.atan2(Math.max(0, kz - 0.35), 1.0) * 1.2 - F[bi.hips] * 0.9;
      r.chainByName.skB.minX[0] = Math.atan2(Math.max(0, -kb - 0.35), 1.0) * 1.2;
      for (const n of ['skF', 'skB', 'skL', 'skR']) r.chainByName[n].biasX = -F[bi.hips] * 0.9;
    },
    aliases: { walk: '__loco', attack: 'slam', wave: 'slam', wave5: 'slam', combo_slam1: 'slam', combo_slam2: 'slam', combo_sweep: 'sweep', vents: 'phase_transition', spawn: 'phase_transition', slam_attack: 'slam', sweep_attack: 'sweep', phase: 'phase_transition', transition: 'phase_transition', roar: 'phase_transition' },
    extraClipNames: ['walk'],
    clips: {
      slam: { phases: [0.6, 0.68], keys: [ // right anvil overhead slam
        { t: 0 },
        { t: 0.45, e: 'out', hips: [0, -14, 0], spine: [-12, -10, 0], chest: [-14, -14, 0], head: [-14, 10, 0], upperarm_r: [-170, 0, -20], forearm_r: [-50, 0, 0], upperarm_l: [-40, 0, 40], pelvis: [0, 0.0, -0.3], fl: [0.6, 0, 0.6], fr: [-0.55, 0, -0.45] },
        { t: 0.6, e: 'in', upperarm_r: [-182, 0, -16], chest: [-18, -14, 0], pelvis: [0, 0.05, -0.35] },
        { t: 0.68, e: 'snap', hips: [16, 6, 0], spine: [32, 4, 0], chest: [22, 6, 0], head: [-14, 0, 0], upperarm_r: [-55, 0, -6], forearm_r: [-10, 0, 0], upperarm_l: [10, 0, 40], pelvis: [0, -0.85, 0.7], fl: [0.6, 0, 1.2], fr: [-0.6, 0, -0.4] },
        { t: 0.82, e: 'out', spine: [30, 4, 0], pelvis: [0, -0.8, 0.65] },
        { t: 1, e: 'io', ...back, fl: [0.55, 0, 0.7], fr: [-0.55, 0, -0.2] },
      ] },
      sweep: { phases: [0.55, 0.7], keys: [ // anvil sweeps right-to-left at waist height
        { t: 0 },
        { t: 0.5, e: 'out', hips: [0, -26, 0], spine: [6, -20, 0], chest: [4, -36, 0], head: [0, 24, 0], upperarm_r: [-60, -50, -80], forearm_r: [-30, 0, 0], pelvis: [0, -0.3, -0.1], fl: [0.6, 0, 0.4], fr: [-0.6, 0, -0.3] },
        { t: 0.55, e: 'in', chest: [4, -42, 0] },
        { t: 0.7, e: 'back', hips: [0, 24, 0], spine: [12, 20, 0], chest: [8, 44, 0], head: [0, -20, 0], upperarm_r: [-80, 60, 10], forearm_r: [-10, 0, 0], pelvis: [0, -0.45, 0.35], fr: [-0.6, 0, 0.6] },
        { t: 1, e: 'io', ...back, fr: [-0.55, 0, 0.3] },
      ] },
      summon: { phases: [0.5, 0.7], keys: [ // arms raised wide, furnace flares (aux1 drives emissive)
        { t: 0 },
        { t: 0.4, e: 'out', spine: [-14, 0, 0], chest: [-18, 0, 0], head: [-24, 0, 0], upperarm_l: [-150, 0, 50], upperarm_r: [-150, 0, -50], forearm_l: [-30, 0, 0], forearm_r: [-30, 0, 0], pelvis: [0, 0.05, 0], aux: [0, 1, 0, 0] },
        { t: 0.7, e: 'io', spine: [-18, 0, 0], upperarm_l: [-160, 0, 60], upperarm_r: [-160, 0, -60], aux: [0, 1.6, 0, 0] },
        { t: 1, e: 'io', ...back, aux: [0, 0, 0, 0] },
      ] },
      phase_transition: { phases: [0.35, 0.8], keys: [ // hunch, then rear up roaring, vents blazing
        { t: 0 },
        { t: 0.3, e: 'out', hips: [20, 0, 0], spine: [40, 0, 0], chest: [26, 0, 0], head: [20, 0, 0], upperarm_l: [-30, 0, 20], upperarm_r: [-30, 0, -20], forearm_l: [-90, 0, 0], forearm_r: [-90, 0, 0], pelvis: [0, -0.7, 0], aux: [0, 0.3, 0, 0] },
        { t: 0.45, e: 'back', hips: [-6, 0, 0], spine: [-26, 0, 0], chest: [-24, 0, 0], head: [-34, 0, 0], upperarm_l: [-40, 0, 80], upperarm_r: [-40, 0, -80], forearm_l: [-20, 0, 0], forearm_r: [-20, 0, 0], pelvis: [0, 0.05, -0.1], aux: [0, 2, 0, 0] },
        { t: 0.8, e: 'io', spine: [-22, 0, 0], head: [-30, 0, 0], aux: [0, 2, 0, 0] },
        { t: 1, e: 'io', ...back, aux: [0, 0.4, 0, 0] },
      ] },
      stagger: { loop: true, dur: 1.6, keys: [
        { t: 0, spine: [-12, 8, 6], chest: [-10, 0, 0], head: [-20, 10, 0], upperarm_l: [-20, 0, 40], upperarm_r: [-20, 0, -40], pelvis: [0, -0.4, -0.2], fl: [0.6, 0, 0.1], fr: [-0.6, 0, -0.5] },
        { t: 0.5, e: 'io', spine: [-4, -6, -6], head: [-10, -10, 6], pelvis: [0, -0.5, -0.1] },
      ] },
      death: { keys: [ // knees, sag, topple backward; furnace dies
        { t: 0, spine: [-16, 0, 0], head: [-30, 0, 0], pelvis: [0, -0.2, -0.1], aux: [0, 1.5, 0, 0] },
        { t: 0.4, e: 'in', spine: [18, 0, 6], head: [20, 0, 0], hips: [6, 0, 0], pelvis: [0, -1.3, 0.1], fl: [0.6, 0, -0.7], fr: [-0.6, 0, -0.8], upperarm_l: [-10, 0, 30], upperarm_r: [-10, 0, -30], aux: [0, 0.6, 0, 0] },
        { t: 0.6, e: 'io', spine: [30, 0, 8], head: [30, 0, 0], pelvis: [0, -1.35, 0.15] },
        { t: 0.9, e: 'in3', hips: [72, 0, 0], spine: [16, 0, 10], head: [-10, 20, 0], pelvis: [0, -2.0, 0.3], fl: [0.6, 0, -2.3], fr: [-0.6, 0, -2.4], upperarm_l: [-150, 0, 40], upperarm_r: [-140, 0, -40], aux: [0, 0, 0, 0] },
        { t: 0.95, e: 'out', hips: [78, 0, 0], pelvis: [0, -2.05, 0.32] },
        { t: 1, e: 'io' },
      ] },
    },
    init(r) { r.furnace = r.mats.get('glowThreat'); r.furnaceBase = r.furnace.emissiveIntensity; r.eye = r.mats.get('glowCrimson'); r.eyeBase = r.eye.emissiveIntensity; },
  });
  rig.onAfterPose = function (Pz, state) {
    const g = Pz[this.layout.AUX + 1]; const dead = state.dead ? Math.max(0, 1 - this.deathTimer / 2.5) : 1;
    this.furnace.emissiveIntensity = this.furnaceBase * (1 + g * 1.2 + 0.12 * Math.sin(this.time * 3.1)) * dead;
    this.eye.emissiveIntensity = this.eyeBase * (1 + g * 0.6) * dead;
  };
  // clip list for the contract
  rig.clips = ['idle', 'walk', 'slam', 'sweep', 'summon', 'phase_transition', 'stagger', 'death', 'hit'];
  return rig;
}

export const BOSS_TYPES = ['anvil_sovereign'];
/** @param {'anvil_sovereign'} type */
export function createBossModel(type = 'anvil_sovereign') {
  if (type !== 'anvil_sovereign') return null;
  const r = createAnvilSovereign(); r.type = type; r.root.name = 'boss_' + type; return r;
}
