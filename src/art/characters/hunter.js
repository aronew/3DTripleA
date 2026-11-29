// The Warden (player hunter) — procedural model, rig, clips (owner: B).
import * as THREE from 'three';
import { humanoidDefs, chainDefs } from './rig/skeleton.js';
import { bbox, limb, lathe, ellipsoid, extrude, strip, xf, cyl, cone, torus } from './rig/geometry.js';
import { HumanoidRig } from './rig/humanoid.js';
import { createWeaponModel } from './weapons.js';

const D2R = Math.PI / 180;
// back V-split of the cloak hem (angle a from +Z; back centre = +-PI) so the stride reads below it
const hemNotch = (a) => { const d = Math.PI - Math.abs(a); const k = Math.max(0, 1 - d / 0.38); return 0.15 * k * k * (3 - 2 * k); };
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const HUNTER_P = { ankleY: 0.085, shin: 0.42, thigh: 0.43, hipW: 0.1, spine: 0.15, chest: 0.22, neck: 0.09, head: 0.1, shoulderW: 0.2, shoulderDrop: 0.05, upperArm: 0.29, foreArm: 0.26 };

function hunterDefs() {
  const { defs, y } = humanoidDefs(HUNTER_P);
  // cloak chains hang from the chest (back + two back-sides), tabard + sash chains from the hips
  chainDefs(defs, 'cloakB', 'chest', [0, 1.38, -0.2], [0, -0.31, -0.06], 3);
  chainDefs(defs, 'cloakL', 'chest', [0.2, 1.36, -0.13], [0.04, -0.31, -0.05], 3);
  chainDefs(defs, 'cloakR', 'chest', [-0.2, 1.36, -0.13], [-0.04, -0.31, -0.05], 3);
  chainDefs(defs, 'tabF', 'hips', [0, 0.97, 0.15], [0, -0.22, 0.01], 2);
  chainDefs(defs, 'tabB', 'hips', [0, 0.97, -0.14], [0, -0.22, -0.01], 2);
  chainDefs(defs, 'sash', 'cloakB0', [0.12, 1.4, -0.3], [0.015, -0.21, -0.05], 3);
  return { defs, y };
}

// ---------------------------------------------------------------------------------------------------
function buildHunter(sb, skel) {
  const B = skel.bindPos; const y = (n) => B[n].y;
  const blendAt = (bone, n, dir, len = 0.05) => ({ bone, at: B[n].toArray(), dir, len });
  // --- legs
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1; const th = B['thigh_' + s], sh = B['shin_' + s], ft = B['foot_' + s];
    sb.add(xf(limb(0.45, [0.078, 0.084], [0.056, 0.06], { radial: 9, rings: 4, bulge: 0.08 }), [th.x, th.y + 0.02, th.z]), 'cloth', 'thigh_' + s,
      { blend: [blendAt('hips', 'thigh_' + s, [0, -1, 0], 0.06), blendAt('shin_' + s, 'shin_' + s, [0, 1, 0], 0.05)] });
    sb.add(xf(limb(0.36, [0.058, 0.064], [0.048, 0.052], { radial: 9, rings: 3, bulge: 0.06 }), [sh.x, sh.y - 0.02, sh.z]), 'leather', 'shin_' + s,
      { blend: [blendAt('thigh_' + s, 'shin_' + s, [0, -1, 0], 0.05)] });
    sb.add(xf(bbox(0.08, 0.1, 0.05, 0.015), [sh.x, sh.y - 0.04, sh.z + 0.055], [-8, 0, 0]), 'bronze', 'shin_' + s); // knee guard
    sb.add(xf(limb(0.1, [0.06, 0.066], [0.056, 0.06], { radial: 9, rings: 1 }), [sh.x, sh.y - 0.3, sh.z]), 'leatherDark', 'shin_' + s); // boot cuff
    sb.add(xf(bbox(0.1, 0.075, 0.25, 0.025), [ft.x, 0.04, ft.z + 0.05]), 'leatherDark', 'foot_' + s);
    sb.add(xf(bbox(0.104, 0.022, 0.26, 0.008), [ft.x, 0.011, ft.z + 0.05]), 'ironDark', 'foot_' + s);
    sb.add(xf(bbox(0.106, 0.05, 0.07, 0.015), [ft.x, 0.045, ft.z + 0.15]), 'bronze', 'foot_' + s);
    sb.add(xf(bbox(0.08, 0.05, 0.06, 0.015), [ft.x + sx * 0.0, 0.07, ft.z - 0.06]), 'leatherDark', 'foot_' + s);
  }
  // --- pelvis / waist / belt / sash
  sb.add(xf(limb(0.2, [0.15, 0.11], [0.165, 0.115], { radial: 12, rings: 2 }), [0, 1.08, 0]), 'leather', 'hips', { blend: [blendAt('spine', 'spine', [0, 1, 0], 0.04)] });
  sb.add(xf(limb(0.18, [0.16, 0.112], [0.15, 0.11], { radial: 12, rings: 2, capTop: false }), [0, 1.24, 0.005]), 'leather', 'spine',
    { blend: [blendAt('hips', 'spine', [0, 1, 0], 0.04), blendAt('chest', 'chest', [0, -1, 0], 0.04)] });
  sb.add(xf(limb(0.055, [0.168, 0.122], [0.168, 0.122], { radial: 14, rings: 1 }), [0, 1.02, 0]), 'leatherDark', 'hips');
  sb.add(xf(bbox(0.08, 0.06, 0.03, 0.01), [0, 0.995, 0.122]), 'bronze', 'hips');
  sb.add(xf(limb(0.075, [0.172, 0.13], [0.176, 0.13], { radial: 14, rings: 1 }), [0, 1.11, 0], [0, 0, -9]), 'sash', 'spine', { blend: [blendAt('hips', 'spine', [0, 1, 0], 0.05)] });
  // --- tabard (front & back layered panels on chains)
  const tabW = (pre) => (p) => { const h = (0.97 - p.y) / 0.22; return h < 0 ? [['hips', 1]] : h < 1 ? [['hips', Math.max(0, 1 - h * 1.5)], [pre + '0', Math.min(1, h * 1.5)]] : h < 2 ? [[pre + '0', 2 - h], [pre + '1', h - 1]] : [[pre + '1', 1]]; };
  const panel = (w0, w1, len, notch) => extrude([[-w0 / 2, 0], [w0 / 2, 0], [w1 / 2, -len], [0, -len - notch], [-w1 / 2, -len]], 0.012, 0.004);
  sb.add(xf(panel(0.24, 0.2, 0.5, 0.06), [0, 1.0, 0.145], [-4, 0, 0]), 'cloth', 'hips', { weights: tabW('tabF') });
  sb.add(xf(panel(0.3, 0.26, 0.24, 0.05), [0, 1.03, 0.16], [-6, 0, 0]), 'leather', 'hips', { weights: tabW('tabF') });
  sb.add(xf(panel(0.26, 0.22, 0.46, 0.05), [0, 1.0, -0.135], [4, 0, 0]), 'cloth', 'hips', { weights: tabW('tabB') });
  sb.add(xf(strip([[0, 0.97, 0.155], [0, 0.55, 0.13]], 0.022, 0.016), [0, 0, 0]), 'runeCyan', 'hips', { uv: false, weights: tabW('tabF') });
  // --- chest: armour + upper tabard
  sb.add(xf(limb(0.3, [0.175, 0.125], [0.16, 0.115], { radial: 14, rings: 3, bulge: 0.06 }), [0, 1.44, 0.0]), 'leather', 'chest', { blend: [blendAt('spine', 'chest', [0, 1, 0], 0.05)] });
  sb.add(xf(extrude([[-0.13, 0.17], [0.13, 0.17], [0.12, -0.1], [0, -0.16], [-0.12, -0.1]], 0.02, 0.006), [0, 1.27, 0.12], [-6, 0, 0]), 'cloth', 'chest');
  sb.add(xf(strip([[0, 1.43, 0.138], [0, 1.14, 0.146]], 0.016, 0.014)), 'runeCyan', 'chest', { uv: false });
  sb.add(xf(strip([[-0.12, 1.42, 0.12], [-0.11, 1.18, 0.135]], 0.01, 0.012)), 'runeCyan', 'chest', { uv: false });
  sb.add(xf(strip([[0.12, 1.42, 0.12], [0.11, 1.18, 0.135]], 0.01, 0.012)), 'runeCyan', 'chest', { uv: false });
  // diagonal crimson sash across the chest (left shoulder -> right hip)
  sb.add(xf(bbox(0.07, 0.5, 0.03, 0.01), [0.0, 1.27, 0.125], [-6, 0, -32]), 'sash', 'chest', { blend: [blendAt('spine', 'chest', [0, 1, 0], 0.06)] });
  // neck
  sb.add(xf(limb(0.12, 0.055, 0.065, { radial: 8, rings: 1 }), [0, 1.55, 0]), 'leatherDark', 'neck', { blend: [blendAt('chest', 'neck', [0, 1, 0], 0.03)] });
  // --- mantle (short capelet over shoulders)
  sb.add(xf(lathe([[0.07, 1.56], [0.16, 1.53], [0.28, 1.45], [0.35, 1.35], [0.37, 1.27]], 16), [0, 0, -0.01], [0, 0, 0], [1, 1, 0.72]), 'cloak', 'chest',
    { weights: (p) => { const ax = Math.abs(p.x); const w = 0.45 * sm(0.13, 0.27, ax) * sm(1.46, 1.3, p.y); const arm = p.x > 0 ? 'upperarm_l' : 'upperarm_r'; return [['chest', 1 - w], [arm, w]]; } });
  // --- crimson scarf wrapped at the collar (reads from above)
  sb.add(xf(torus(0.175, 0.045, 6, 18), [0, 1.49, -0.005], [90, 0, 0], [1, 0.8, 1]), 'sash', 'chest', { weights: (p) => [['chest', 0.7], ['neck', 0.3]] });
  // --- head: void face, eye slit, hood
  sb.add(xf(ellipsoid(0.085, 0.105, 0.095, 10, 8), [0, 1.63, 0.02]), 'void', 'head');
  sb.add(xf(bbox(0.1, 0.014, 0.02, 0.006), [0, 1.645, 0.1], [0, 0, 0]), 'glowCyan', 'head');
  {
    const open = 52 * D2R;
    const g = new THREE.SphereGeometry(1, 18, 12, Math.PI / 2 + open, Math.PI * 2 - open * 2, 0, Math.PI * 0.82);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
      // pointed peak (top-back), brim forward, flare at the bottom into the mantle
      const peak = sm(0.35, 1, yy) * sm(0.4, -0.6, z); yy += peak * 0.5; z -= peak * 0.4;
      if (yy < -0.2) { const f = sm(-0.2, -0.9, yy); x *= 1 + f * 0.55; z *= 1 + f * 0.35; }
      z += sm(0.2, 0.9, z) * 0.12 * sm(-0.6, 0.4, yy);
      p.setXYZ(i, x * 0.148, yy * 0.165, z * 0.16);
    }
    g.computeVertexNormals();
    sb.add(xf(g, [0, 1.655, 0.0]), 'cloak', 'head', { weights: (q) => { const w = sm(1.56, 1.46, q.y); return [['head', 1 - w], ['chest', w]]; } });
  }
  // thick cyan trim around the hood opening
  { const pts = []; for (let k = 0; k <= 12; k++) { const th = -2.35 + (k / 12) * 4.7; pts.push([Math.sin(th) * 0.088, 1.63 + Math.cos(th) * 0.09, 0.13 - (1 - Math.cos(th)) * 0.01]); }
    sb.add(strip(pts, 0.026, 0.012), 'runeCyan', 'head', { uv: false }); }
  // --- arms
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1; const ua = B['upperarm_' + s], fa = B['forearm_' + s], hd = B['hand_' + s];
    sb.add(xf(limb(0.31, [0.062, 0.066], [0.05, 0.054], { radial: 9, rings: 3, bulge: 0.08 }), [ua.x, ua.y + 0.02, ua.z]), 'cloth', 'upperarm_' + s,
      { blend: [blendAt('chest', 'upperarm_' + s, [0, -1, 0], 0.045), blendAt('forearm_' + s, 'forearm_' + s, [0, 1, 0], 0.04)] });
    sb.add(xf(limb(0.25, [0.052, 0.054], [0.044, 0.046], { radial: 9, rings: 2, bulge: 0.1 }), [fa.x, fa.y - 0.005, fa.z]), 'leather', 'forearm_' + s,
      { blend: [blendAt('upperarm_' + s, 'forearm_' + s, [0, -1, 0], 0.04)] });
    sb.add(xf(limb(0.04, 0.056, 0.05, { radial: 9, rings: 1 }), [fa.x, fa.y - 0.17, fa.z]), 'bronzeDark', 'forearm_' + s);
    sb.add(xf(strip([[fa.x + sx * 0.0, fa.y - 0.04, fa.z + 0.052], [fa.x, fa.y - 0.16, fa.z + 0.047]], 0.012, 0.01)), 'runeCyan', 'forearm_' + s, { uv: false });
    // fist (glove)
    sb.add(xf(bbox(0.07, 0.11, 0.1, 0.03), [hd.x, hd.y - 0.065, hd.z + 0.005]), 'leatherDark', 'hand_' + s);
    sb.add(xf(bbox(0.035, 0.05, 0.035, 0.012), [hd.x - sx * 0.035, hd.y - 0.055, hd.z + 0.05]), 'leatherDark', 'hand_' + s);
  }
  // --- bronze pauldron (right), three layered plates + rune trim
  {
    const ua = B.upperarm_r;
    for (let i = 0; i < 3; i++) {
      const g = ellipsoid(0.18 - i * 0.015, 0.11, 0.165 - i * 0.012, 12, 5, 0, Math.PI * 2, 0, Math.PI * 0.5);
      xf(g, [ua.x - 0.06 - i * 0.02, ua.y + 0.07 - i * 0.075, ua.z], [0, 0, 18 + i * 9]);
      sb.add(g, i === 0 ? 'bronze' : 'bronzeDark', 'upperarm_r', { blend: [{ bone: 'clav_r', at: [ua.x, ua.y + 0.06, ua.z], dir: [0, -1, 0], len: 0.05 }] });
    }
    const ring = [];
    for (let k = 0; k <= 10; k++) { const a = -Math.PI * 0.55 + (k / 10) * Math.PI * 1.1; ring.push([ua.x - 0.05 - Math.abs(Math.sin(a)) * 0.0 + Math.cos(a) * 0.0 - 0.07, ua.y - 0.04 + 0, ua.z + Math.sin(a) * 0.1]); }
    sb.add(strip([[ua.x - 0.19, ua.y + 0.0, ua.z - 0.13], [ua.x - 0.225, ua.y - 0.05, ua.z], [ua.x - 0.19, ua.y + 0.0, ua.z + 0.13]], 0.035, 0.02), 'runeCyan', 'upperarm_r', { uv: false });
    sb.add(xf(cone(0.045, 0.16, 5), [ua.x - 0.12, ua.y + 0.2, ua.z], [0, 0, 30]), 'bronze', 'upperarm_r'); // finial
  }
  // left shoulder: smaller leather guard
  sb.add(xf(ellipsoid(0.13, 0.08, 0.12, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), [B.upperarm_l.x + 0.04, B.upperarm_l.y + 0.04, 0], [0, 0, -18]), 'leather', 'upperarm_l',
    { blend: [{ bone: 'clav_l', at: [B.upperarm_l.x, B.upperarm_l.y + 0.05, 0], dir: [0, -1, 0], len: 0.05 }] });
  // --- cloak (back drape) on chains, ragged hem + cyan rune hem line
  {
    const prof = [[0.16, 1.5], [0.27, 1.4], [0.33, 1.22], [0.4, 0.98], [0.47, 0.78], [0.55, 0.6]];
    const phi0 = 103 * D2R, phiL = 154 * D2R;
    const g = lathe(prof, 16, phi0, phiL); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
      let ny = yy; if (yy < 0.62) { const a = Math.atan2(x, z); ny += 0.05 * Math.sin(a * 9) * Math.sin(a * 4 + 1) + hemNotch(a); }
      p.setXYZ(i, x, ny, z * 0.78 - 0.04);
    }
    g.computeVertexNormals();
    const cloakW = (q) => {
      let a = Math.atan2(q.x, -q.z) / D2R; // 0 = back centre, + = left
      const chains = [['cloakR', -62], ['cloakB', 0], ['cloakL', 62]];
      let c0 = chains[0], c1 = chains[1], f = 0;
      if (a <= -62) { c0 = c1 = chains[0]; } else if (a >= 62) { c0 = c1 = chains[2]; }
      else if (a < 0) { c0 = chains[0]; c1 = chains[1]; f = (a + 62) / 62; } else { c0 = chains[1]; c1 = chains[2]; f = a / 62; }
      f = sm(0, 1, f);
      const h = (1.38 - q.y) / 0.31; const out = [];
      const segW = (pre, wA) => {
        if (h < 0.35) { const w = Math.max(0, h) / 0.35; out.push(['chest', wA * (1 - w)], [pre + '0', wA * w]); return; }
        const k = Math.min(2, Math.floor(h)); const fr = h - k;
        if (k < 2 && fr > 0.7) { const w = (fr - 0.7) / 0.6; out.push([pre + k, wA * (1 - w)], [pre + (k + 1), wA * w]); }
        else if (k > 0 && fr < 0.3) { const w = (0.3 - fr) / 0.6; out.push([pre + k, wA * (1 - w)], [pre + (k - 1), wA * w]); }
        else out.push([pre + k, wA]);
      };
      segW(c0[0], 1 - f); if (c1 !== c0) segW(c1[0], f);
      const m = new Map(); for (const [n, w] of out) m.set(n, (m.get(n) || 0) + w);
      return [...m.entries()];
    };
    sb.add(g, 'cloak', 'chest', { weights: cloakW });
    const hem = [];
    for (let k = 0; k <= 48; k++) { const a = phi0 + (k / 48) * phiL; const r = 0.545, yy = 0.66 + hemNotch(Math.atan2(Math.sin(a), Math.cos(a))); hem.push([Math.sin(a) * (r + 0.006), yy, Math.cos(a) * (r + 0.006) * 0.78 - 0.04]); }
    sb.add(strip(hem, 0.07, 0.01), 'runeCyan', 'chest', { uv: false, weights: cloakW });
    const hem2 = hem.filter((_, i) => i % 2 === 0).map(([x, yy, z]) => [x * 0.745, 0.95, (z + 0.04) * 0.745 - 0.04]);
    sb.add(strip(hem2, 0.03, 0.008), 'runeCyan', 'chest', { uv: false, weights: cloakW });
    // back rune: vertical glyph line + chevron down the cloak centre (reads from behind at gameplay distance)
    const backZ = (y) => { const r = y > 1.22 ? 0.33 : y > 0.98 ? 0.4 - (y - 0.98) * 0.29 : 0.47 - (y - 0.78) * 0.35; return -r * 0.78 - 0.04 - 0.008; };
    const pts = []; for (let k = 0; k <= 5; k++) { const yy = 1.32 - k * 0.11; pts.push([0, yy, backZ(yy)]); }
    sb.add(strip(pts, 0.06, 0.01), 'runeCyan', 'chest', { uv: false, weights: cloakW });
    sb.add(strip([[-0.15, 1.12, backZ(1.12)], [0, 1.0, backZ(1.0)], [0.15, 1.12, backZ(1.12)]], 0.05, 0.01), 'runeCyan', 'chest', { uv: false, weights: cloakW });
    // crimson sash tail riding the back cloak (chain parented to cloakB0)
    {
      const y0 = 1.4, len = 0.66; const tail = extrude([[-0.06, 0], [0.06, 0], [0.055, -len], [0, -len - 0.08], [-0.055, -len]], 0.012, 0.004);
      const tp = tail.attributes.position; for (let i = 0; i < tp.count; i++) { const yy = y0 + tp.getY(i); tp.setXYZ(i, 0.12 + tp.getX(i) + (y0 - yy) * 0.07, yy, backZ(Math.max(0.62, yy)) - 0.012 + tp.getZ(i)); }
      tail.computeVertexNormals();
      sb.add(tail, 'sash', 'chest', { weights: (p) => { const h = (1.4 - p.y) / 0.21; return h < 0.2 ? [['cloakB0', 1]] : h < 1 ? [['cloakB0', 1 - h], ['sash0', h]] : h < 2 ? [['sash0', 2 - h], ['sash1', h - 1]] : h < 3 ? [['sash1', 3 - h], ['sash2', h - 2]] : [['sash2', 1]]; } });
    }
    // clasp
    sb.add(xf(bbox(0.06, 0.06, 0.03, 0.012), [0.16, 1.43, 0.08], [0, 30, 45]), 'bronze', 'chest');
  }
}

// ---------------------------------------------------------------------------------------------------
// Poses (degrees). w = [angle, radius, height, yawRel, pitch, roll]; fl/fr = foot targets (root space, y = lift).
const STANCE = {
  hips: [0, -12, 0], spine: [6, 8, 0], chest: [4, 8, 0], neck: [-2, -4, 0], head: [-4, -6, 0],
  clav_r: [0, 0, 0], clav_l: [0, 0, 0],
  upperarm_l: [-20, 0, 12], forearm_l: [-40, 0, 0], hand_l: [0, 0, 0], upperarm_r: [-10, 0, -10], forearm_r: [-30, 0, 0], hand_r: [0, 0, 0],
  pelvis: [0, -0.06, 0], fl: [0.15, 0, 0.12], fr: [-0.14, 0, -0.1],
  w: [-20, 0.32, 0.95, 42, 50, 20], lh: 1, ww: 1, aux: [0, 0, 0, 0],
};
const RUN = { hips: [0, 0, 0], spine: [10, 0, 0], chest: [6, 0, 0], neck: [-8, 0, 0], head: [-6, 0, 0], upperarm_l: [0, 0, 12], forearm_l: [-40, 0, 0], pelvis: [0, -0.07, 0], w: [-78, 0.3, 1.24, 60, -55, 0], lh: 0 };

// two-handed gun poses (weapon frame: barrel +Z; pitch>0 dips the muzzle)
const GUN_READY = { w: [-28, 0.3, 1.08, 28, 22, 0], lh: 1, chest: [4, 10, 0], spine: [4, 4, 0], hips: [0, -8, 0], head: [-2, -6, 0] };
const GUN_AIM = { w: [-14, 0.36, 1.33, 14, 0, 0], lh: 1, chest: [-2, 18, 0], spine: [2, 6, 0], neck: [4, -10, 0], head: [6, -10, 6] };
const GUN_BASE = Object.assign({}, STANCE, GUN_READY);
const GL = 'glaive';
const CLIPS = {
  // ---------------- glaive light 1: right-to-left sweep
  light1: {
    phases: [0.3, 0.5], keys: [
      { t: 0 },
      { t: 0.3, e: 'out', hips: [0, -22, 0], spine: [8, -18, 0], chest: [6, -30, 0], head: [0, 20, 0], pelvis: [0, -0.1, -0.02], fl: [0.17, 0, 0.18], fr: [-0.17, 0, -0.14], w: [-115, 0.44, 1.18, 10, 98, 90], lh: 0, upperarm_l: [-40, 0, 40], forearm_l: [-50, 0, 0] },
      { t: 0.38, e: 'in', chest: [6, -4, 0], hips: [0, -6, 0], spine: [8, -4, 0], w: [-45, 0.58, 1.12, 5, 96, 90] },
      { t: 0.5, e: 'back', hips: [0, 22, 0], spine: [12, 18, 0], chest: [8, 34, 0], head: [0, -18, 0], pelvis: [0, -0.13, 0.16], fl: [0.18, 0, -0.06], fr: [-0.15, 0, 0.42], w: [92, 0.4, 1.08, 15, 96, 90], upperarm_l: [10, 0, 50], forearm_l: [-20, 0, 0] },
      { t: 0.72, e: 'out', hips: [0, 14, 0], spine: [10, 10, 0], chest: [6, 22, 0], head: [0, -8, 0], pelvis: [0, -0.1, 0.12], w: [70, 0.38, 1.02, 20, 88, 70] },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'pelvis', 'w', 'lh', 'upperarm_l', 'forearm_l']), fl: [0.15, 0, 0.12], fr: [-0.15, 0, 0.18] },
    ],
  },
  // ---------------- glaive light 2: back sweep (left-to-right backhand)
  light2: {
    phases: [0.28, 0.5], keys: [
      { t: 0, hips: [0, 16, 0], spine: [10, 10, 0], chest: [6, 22, 0], pelvis: [0, -0.1, 0.1], fl: [0.15, 0, 0.12], fr: [-0.15, 0, 0.18], w: [70, 0.38, 1.02, 20, 88, 70], lh: 0 },
      { t: 0.28, e: 'out', hips: [0, 30, 0], spine: [6, 22, 0], chest: [2, 44, 0], head: [0, -24, 0], pelvis: [0, -0.08, 0.04], w: [118, 0.4, 1.28, -15, 100, -90], upperarm_l: [-20, 0, 30], forearm_l: [-80, 0, 0] },
      { t: 0.36, e: 'in', hips: [0, 10, 0], chest: [6, 14, 0], w: [40, 0.56, 1.18, -5, 96, -90] },
      { t: 0.5, e: 'back', hips: [0, -26, 0], spine: [12, -20, 0], chest: [8, -40, 0], head: [0, 22, 0], pelvis: [0, -0.14, 0.18], fl: [0.16, 0, 0.42], fr: [-0.16, 0, -0.1], w: [-118, 0.42, 1.05, -10, 96, -90], upperarm_l: [-30, 0, 55], forearm_l: [-30, 0, 0] },
      { t: 0.74, e: 'out', hips: [0, -16, 0], spine: [10, -12, 0], chest: [6, -24, 0], head: [0, 10, 0], pelvis: [0, -0.1, 0.14], w: [-100, 0.36, 1.0, 0, 80, -60] },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'pelvis', 'w', 'lh', 'upperarm_l', 'forearm_l']) },
    ],
  },
  // ---------------- glaive light 3: two-handed thrust into a spinning sweep
  light3: {
    phases: [0.25, 0.7], keys: [
      { t: 0, hips: [0, -14, 0], spine: [10, -10, 0], chest: [6, -20, 0], pelvis: [0, -0.1, 0.12], fl: [0.16, 0, 0.4], fr: [-0.16, 0, -0.1], w: [-100, 0.36, 1.0, 0, 80, -60], lh: 0 },
      { t: 0.25, e: 'out', hips: [0, -40, 0], spine: [2, -20, 0], chest: [-4, -26, 0], head: [0, 30, 0], pelvis: [0, -0.08, -0.08], fl: [0.18, 0, 0.22], fr: [-0.14, 0, -0.22], w: [-50, 0.16, 1.14, 50, 93, 0], lh: 1 },
      { t: 0.34, e: 'snap', hips: [0, -10, 0], spine: [14, -6, 0], chest: [8, -8, 0], head: [0, 8, 0], pelvis: [0, -0.16, 0.3], fl: [0.17, 0, 0.62], fr: [-0.15, 0, -0.08], w: [-14, 0.62, 1.2, 14, 92, 0], lh: 1 },
      { t: 0.44, e: 'io', w: [-14, 0.6, 1.2, 14, 92, 0] },
      { t: 0.5, e: 'in', hips: [0, -110, 0], chest: [4, -10, 0], pelvis: [0, -0.08, 0.3], fl: [0.06, 0.12, 0.34], fr: [-0.06, 0.06, 0.22], w: [-130, 0.5, 1.1, 0, 95, -90], lh: 0 },
      { t: 0.62, e: 'lin', hips: [0, -300, 0], chest: [6, -12, 0], pelvis: [0, -0.05, 0.3], w: [-320, 0.52, 1.05, 0, 96, -90] },
      { t: 0.7, e: 'out', hips: [0, -372, 0], spine: [12, -8, 0], chest: [8, -14, 0], pelvis: [0, -0.16, 0.3], fl: [0.18, 0, 0.5], fr: [-0.18, 0, 0.0], w: [-392, 0.46, 1.0, 0, 92, -90] },
      { t: 1, e: 'io', ...pick(STANCE, ['spine', 'chest', 'head', 'w', 'lh']), hips: [0, -372, 0], pelvis: [0, -0.06, 0.2], fl: [0.15, 0, 0.32], fr: [-0.14, 0, 0.1] },
    ],
  },
  // ---------------- heavy: charge (coil, t 0..0.38) + release overhead cleave (active ~0.5..0.6)
  heavy: {
    keys: [
      { t: 0 },
      { t: 0.2, e: 'out', hips: [0, -30, 0], spine: [-4, -16, 0], chest: [-10, -22, 0], head: [10, 24, 0], pelvis: [0, -0.16, -0.1], fl: [0.2, 0, 0.3], fr: [-0.16, 0, -0.26], w: [-150, 0.24, 1.55, 30, 150, -90], lh: 1, upperarm_l: [-120, 0, 0] },
      { t: 0.38, e: 'io', hips: [0, -34, 0], spine: [-6, -18, 0], chest: [-14, -24, 0], pelvis: [0, -0.2, -0.12], w: [-158, 0.24, 1.62, 30, 158, -90] },
      { t: 0.47, e: 'in', hips: [0, -26, 0], chest: [-16, -18, 0], pelvis: [0, -0.15, -0.08], w: [-170, 0.18, 1.7, 20, 172, -90] },
      { t: 0.56, e: 'snap', hips: [0, -4, 0], spine: [26, -2, 0], chest: [18, 0, 0], head: [10, 0, 0], pelvis: [0, -0.3, 0.32], fl: [0.2, 0, 0.66], fr: [-0.16, 0, -0.28], w: [-8, 0.52, 0.72, 8, 60, -90], lh: 1 },
      { t: 0.64, e: 'back', spine: [30, 0, 0], chest: [20, 2, 0], pelvis: [0, -0.33, 0.34], w: [-6, 0.6, 0.56, 6, 48, -90] },
      { t: 0.82, e: 'out', spine: [20, 0, 0], chest: [10, 4, 0], pelvis: [0, -0.22, 0.28], w: [-10, 0.5, 0.7, 10, 56, -90] },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'w', 'lh', 'upperarm_l']), pelvis: [0, -0.06, 0.2], fl: [0.15, 0, 0.42], fr: [-0.15, 0, 0.0] },
    ],
  },
  // ---------------- special: spinning cast (1.5 turns rising, glaive overhead), slam
  special: {
    phases: [0.25, 0.75], keys: [
      { t: 0 },
      { t: 0.22, e: 'out', hips: [0, 30, 0], chest: [-8, 20, 0], head: [-14, 0, 0], pelvis: [0, -0.2, 0], fl: [0.2, 0, 0.05], fr: [-0.2, 0, -0.05], w: [90, 0.35, 1.3, 0, 110, 90], lh: 0, upperarm_l: [-30, 0, 70], forearm_l: [-10, 0, 0], aux: [0, 1, 0, 0] },
      { t: 0.45, e: 'in', hips: [0, -240, 0], chest: [-6, -10, 0], pelvis: [0, -0.04, 0], fl: [0.08, 0.12, 0.0], fr: [-0.08, 0.16, 0.0], w: [-250, 0.62, 1.4, 0, 100, 90], aux: [0, 1, 0, 0] },
      { t: 0.62, e: 'lin', hips: [0, -540, 0], chest: [-4, -10, 0], pelvis: [0, 0.02, 0], w: [-550, 0.62, 1.45, 0, 100, 90] },
      { t: 0.72, e: 'snap', hips: [0, -560, 0], spine: [30, 0, 0], chest: [20, 0, 0], pelvis: [0, -0.32, 0.12], fl: [0.24, 0, 0.32], fr: [-0.22, 0, -0.18], w: [-560 + 0, 0.5, 0.45, 0, 40, -90], lh: 1, aux: [0, 0.6, 0, 0] },
      { t: 1, e: 'io', ...pick(STANCE, ['spine', 'chest', 'head', 'w', 'lh', 'upperarm_l', 'forearm_l']), hips: [0, -372, 0], pelvis: [0, -0.06, 0.1], fl: [0.15, 0, 0.2], fr: [-0.14, 0, 0.0], aux: [0, 0, 0, 0] },
    ],
  },
  // ---------------- ranged: left-hand pistol draw / fire / holster (upper body layer)
  ranged: {
    upper: true, phases: [0.4, 0.55], keys: [
      { t: 0 },
      { t: 0.16, e: 'out', upperarm_l: [10, 0, 25], forearm_l: [-30, 0, 0], chest: [2, -6, 0], aux: [0, 0, 0, 0] },
      { t: 0.22, e: 'hold', aux: [1, 0, 0, 0] },
      { t: 0.4, e: 'out', chest: [2, 28, 0], spine: [4, 12, 0], neck: [0, -16, 0], head: [-2, -22, 0], upperarm_l: [-84, -10, 10], forearm_l: [-4, 0, 0], hand_l: [0, 0, 0], w: [-84, 0.28, 0.92, 84, -48, 0], lh: 0, aux: [1, 0, 0, 0] },
      { t: 0.47, e: 'snap', upperarm_l: [-102, -10, 10], forearm_l: [-24, 0, 0], chest: [-4, 24, 0] },
      { t: 0.62, e: 'out', upperarm_l: [-86, -10, 10], forearm_l: [-6, 0, 0], chest: [2, 28, 0] },
      { t: 0.85, e: 'io', upperarm_l: [10, 0, 25], forearm_l: [-30, 0, 0], chest: [4, 6, 0], spine: [6, 4, 0], neck: [0, 0, 0], head: [0, 0, 0], aux: [1, 0, 0, 0] },
      { t: 0.9, e: 'hold', aux: [0, 0, 0, 0] },
      { t: 1, e: 'io', ...pick(STANCE, ['upperarm_l', 'forearm_l', 'chest', 'spine', 'neck', 'head', 'w', 'lh']) },
    ],
  },
  // ---------------- dash: low lunge, weapon trailing
  dash: {
    fadeIn: 0.04, keys: [
      { t: 0, spine: [30, 0, 0], chest: [16, 0, 0], head: [-24, 0, 0], hips: [8, 0, 0], pelvis: [0, -0.24, 0.12], fl: [0.14, 0.06, 0.48], fr: [-0.14, 0.14, -0.42], w: [-100, 0.3, 0.8, 100, -100, 0], lh: 0, upperarm_l: [40, 0, 20], forearm_l: [-40, 0, 0] },
      { t: 0.5, e: 'io', spine: [34, 0, 0], pelvis: [0, -0.28, 0.14], fl: [0.14, 0.02, 0.52], fr: [-0.14, 0.18, -0.48] },
      { t: 1, e: 'out', spine: [16, 0, 0], chest: [8, 0, 0], head: [-6, 0, 0], hips: [0, 0, 0], pelvis: [0, -0.14, 0.04], fl: [0.15, 0, 0.3], fr: [-0.14, 0, -0.22], w: [-90, 0.3, 0.9, 90, -70, 0] },
    ],
  },
  // ---------------- stagger (loops on real time while state.stagger)
  stagger: {
    loop: true, dur: 1.1, keys: [
      { t: 0, spine: [-16, 10, 6], chest: [-14, 6, 0], head: [-26, 10, 0], neck: [-10, 0, 0], pelvis: [0, -0.12, -0.12], fl: [0.18, 0, 0.0], fr: [-0.18, 0, -0.3], w: [-90, 0.36, 0.9, 60, 40, 0], lh: 0, upperarm_l: [-10, 0, 50], forearm_l: [-20, 0, 0] },
      { t: 0.5, e: 'io', spine: [-6, -8, -6], chest: [-8, -6, 0], head: [-10, -10, 8], pelvis: [0, -0.16, -0.08] },
    ],
  },
  // ---------------- death: knees buckle, collapse forward
  death: {
    keys: [
      { t: 0, spine: [-14, 0, 0], chest: [-14, 0, 0], head: [-20, 0, 0], pelvis: [0, -0.1, -0.06], w: [-80, 0.34, 0.95, 60, 40, 0], lh: 0, fl: [0.15, 0, 0.1], fr: [-0.15, 0, -0.1] },
      { t: 0.35, e: 'in', spine: [20, 0, 6], chest: [20, 0, 0], head: [30, 0, 0], hips: [10, 0, 0], pelvis: [0, -0.48, 0.06], fl: [0.16, 0, -0.18], fr: [-0.16, 0, -0.28], w: [-60, 0.5, 0.35, 40, 70, 0], upperarm_l: [-30, 0, 20], forearm_l: [-10, 0, 0] },
      { t: 0.55, e: 'io', spine: [24, 0, 6], chest: [18, 0, 0], head: [20, 0, 0], hips: [24, 0, 0], pelvis: [0, -0.56, 0.02], fl: [0.16, 0, -0.38], fr: [-0.16, 0, -0.48] },
      { t: 0.82, e: 'in3', spine: [20, 0, 10], chest: [10, 0, 0], head: [-10, 30, 0], hips: [78, 0, 0], pelvis: [0, -0.8, 0.12], fl: [0.18, 0, -0.9], fr: [-0.2, 0, -0.95], w: [-50, 0.9, 0.08, 30, 90, 90], upperarm_l: [-150, 0, 20], forearm_l: [0, 0, 0] },
      { t: 0.9, e: 'out', hips: [84, 0, 0], pelvis: [0, -0.83, 0.12], head: [-14, 30, 0] },
      { t: 1, e: 'io', hips: [82, 0, 0], pelvis: [0, -0.82, 0.12] },
    ],
  },
  interact: {
    upper: true, phases: [0.4, 0.6], keys: [
      { t: 0 },
      { t: 0.35, e: 'out', chest: [10, 12, 0], head: [16, 0, 0], upperarm_l: [-70, 0, 0], forearm_l: [-20, 0, 0], hand_l: [-40, 0, 0], lh: 0 },
      { t: 0.65, e: 'io', upperarm_l: [-76, 0, -4], forearm_l: [-10, 0, 0] },
      { t: 1, e: 'io', ...pick(STANCE, ['chest', 'head', 'upperarm_l', 'forearm_l', 'hand_l', 'lh']) },
    ],
  },
  heal: {
    upper: true, phases: [0.5, 0.65], keys: [
      { t: 0 },
      { t: 0.3, e: 'out', chest: [16, 0, 0], neck: [14, 0, 0], head: [20, 0, 0], upperarm_l: [-30, -20, 36], forearm_l: [-125, 0, 0], hand_l: [0, 0, 0], lh: 0, aux: [0, 0.4, 0, 0], w: [-70, 0.3, 0.9, 70, -40, 0] },
      { t: 0.55, e: 'io', chest: [-8, 0, 0], neck: [-10, 0, 0], head: [-18, 0, 0], upperarm_l: [-20, -20, 40], aux: [0, 1, 0, 0] },
      { t: 0.75, e: 'out', chest: [4, 0, 0], head: [0, 0, 0], aux: [0, 0.5, 0, 0] },
      { t: 1, e: 'io', ...pick(STANCE, ['chest', 'neck', 'head', 'upperarm_l', 'forearm_l', 'hand_l', 'lh', 'w']), aux: [0, 0, 0, 0] },
    ],
  },
  // ---------------- primary guns (upper-body layers so legs keep running); aim twist from state.aimLocal
  gun_aim: { upper: true, base: GUN_BASE, fadeIn: 0.06, keys: [{ t: 0, ...GUN_AIM }, { t: 1, ...GUN_AIM }] },
  gun_fire: { upper: true, base: GUN_BASE, phases: [0.1, 0.25], fadeIn: 0.04, keys: [
    { t: 0, ...GUN_AIM },
    { t: 0.1, e: 'io', ...GUN_AIM },
    { t: 0.16, e: 'snap', w: [-14, 0.28, 1.38, 14, -14, 0], chest: [-8, 18, 0], head: [0, -10, 6], clav_r: [0, 0, 6] },
    { t: 0.45, e: 'out', ...GUN_AIM, clav_r: [0, 0, 0] },
    { t: 1, e: 'io', ...GUN_AIM },
  ] },
  gun_reload: { upper: true, base: GUN_BASE, phases: [0.55, 0.65], keys: [
    { t: 0, ...GUN_READY },
    { t: 0.18, e: 'out', w: [-30, 0.3, 1.18, 30, 30, 50], lh: 0, upperarm_l: [10, 0, 30], forearm_l: [-70, 0, 0], chest: [8, 14, 0], head: [16, -14, 0] },
    { t: 0.38, e: 'io', upperarm_l: [24, 0, 26], forearm_l: [-40, 0, 0] },
    { t: 0.55, e: 'in', w: [-30, 0.3, 1.2, 30, 26, 50], lh: 0.6, upperarm_l: [-30, 0, 20], forearm_l: [-90, 0, 0] },
    { t: 0.62, e: 'snap', w: [-30, 0.31, 1.24, 30, 18, 40], lh: 1 },
    { t: 0.85, e: 'out', ...GUN_READY },
    { t: 1, e: 'io', ...GUN_READY },
  ] },
  // ---------------- hammer set (auto-selected when the melee weapon is a hammer)
  hammer_light1: { // diagonal overhead smash
    phases: [0.35, 0.52], keys: [
      { t: 0 },
      { t: 0.35, e: 'out', hips: [0, -26, 0], spine: [-6, -16, 0], chest: [-12, -24, 0], head: [6, 20, 0], pelvis: [0, -0.1, -0.06], fl: [0.17, 0, 0.2], fr: [-0.16, 0, -0.2], w: [-120, 0.24, 1.5, 0, 150, 0], lh: 1 },
      { t: 0.52, e: 'snap', hips: [0, 4, 0], spine: [24, 6, 0], chest: [18, 10, 0], head: [10, -6, 0], pelvis: [0, -0.24, 0.22], fl: [0.18, 0, 0.5], fr: [-0.16, 0, -0.18], w: [-10, 0.55, 0.45, 0, 55, 0], lh: 1 },
      { t: 0.6, e: 'back', spine: [28, 6, 0], pelvis: [0, -0.27, 0.24], w: [-6, 0.6, 0.32, 0, 45, 0] },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'w', 'lh']), pelvis: [0, -0.06, 0.16], fl: [0.15, 0, 0.36], fr: [-0.15, 0, 0.0] },
    ],
  },
  hammer_light2: { // horizontal backhand sweep
    phases: [0.32, 0.52], keys: [
      { t: 0, pelvis: [0, -0.1, 0.14], fl: [0.15, 0, 0.36], fr: [-0.15, 0, 0.0], w: [-10, 0.5, 0.5, 0, 60, 0], lh: 1 },
      { t: 0.32, e: 'out', hips: [0, 34, 0], spine: [4, 22, 0], chest: [0, 40, 0], head: [0, -26, 0], pelvis: [0, -0.1, 0.04], w: [110, 0.4, 1.2, 10, 96, 90], lh: 0.4 },
      { t: 0.52, e: 'back', hips: [0, -28, 0], spine: [12, -22, 0], chest: [8, -42, 0], head: [0, 22, 0], pelvis: [0, -0.16, 0.2], fl: [0.17, 0, 0.12], fr: [-0.16, 0, 0.46], w: [-115, 0.48, 1.0, 0, 98, 90], lh: 0 },
      { t: 0.75, e: 'out', chest: [6, -26, 0], w: [-100, 0.4, 0.95, 0, 80, 60] },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'pelvis', 'w', 'lh']) },
    ],
  },
  hammer_light3: { // rising uppercut
    phases: [0.3, 0.5], keys: [
      { t: 0 },
      { t: 0.3, e: 'out', hips: [0, -20, 0], spine: [24, -10, 0], chest: [14, -16, 0], pelvis: [0, -0.28, 0.0], fl: [0.18, 0, 0.24], fr: [-0.17, 0, -0.2], w: [-70, 0.45, 0.35, 10, 120, 180], lh: 1 },
      { t: 0.5, e: 'snap', hips: [0, 10, 0], spine: [-14, 6, 0], chest: [-18, 8, 0], head: [-16, 0, 0], pelvis: [0, -0.04, 0.24], fl: [0.17, 0.0, 0.5], fr: [-0.15, 0.0, -0.06], w: [-6, 0.4, 1.7, 0, 20, 180], lh: 1 },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'w', 'lh']), pelvis: [0, -0.06, 0.16], fl: [0.15, 0, 0.36], fr: [-0.15, 0, 0.0] },
    ],
  },
  hammer_heavy: { // charge: hammer dragged back & up; release: leaping overhead slam
    keys: [
      { t: 0 },
      { t: 0.25, e: 'out', hips: [0, -40, 0], spine: [-2, -20, 0], chest: [-6, -28, 0], head: [6, 30, 0], pelvis: [0, -0.2, -0.12], fl: [0.2, 0, 0.3], fr: [-0.16, 0, -0.3], w: [-160, 0.3, 1.4, 10, 140, 0], lh: 1 },
      { t: 0.4, e: 'io', pelvis: [0, -0.24, -0.14], w: [-168, 0.26, 1.55, 10, 150, 0] },
      { t: 0.5, e: 'in', hips: [0, -20, 0], spine: [-20, -6, 0], chest: [-22, -6, 0], pelvis: [0, 0.02, 0.0], fl: [0.16, 0.18, 0.2], fr: [-0.16, 0.24, -0.1], w: [-178, 0.15, 1.85, 0, 178, 0] },
      { t: 0.6, e: 'snap', hips: [0, 0, 0], spine: [32, 0, 0], chest: [22, 0, 0], head: [16, 0, 0], pelvis: [0, -0.36, 0.34], fl: [0.2, 0, 0.62], fr: [-0.18, 0, -0.26], w: [0, 0.62, 0.36, 0, 50, 0] },
      { t: 0.7, e: 'back', spine: [36, 0, 0], pelvis: [0, -0.38, 0.36], w: [0, 0.66, 0.28, 0, 42, 0] },
      { t: 1, e: 'io', ...pick(STANCE, ['hips', 'spine', 'chest', 'head', 'w', 'lh']), pelvis: [0, -0.06, 0.2], fl: [0.15, 0, 0.42], fr: [-0.15, 0, 0.0] },
    ],
  },
};
function pick(o, keys) { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; }

const POSE_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clav_r', 'clav_l', 'upperarm_r', 'upperarm_l', 'forearm_r', 'forearm_l', 'hand_r', 'hand_l'];

/**
 * Create the Warden.
 * @param {{weapon?: string|null, sidearm?: boolean}} opts weapon: 'ember_glaive' (default) | 'riftbreaker_hammer' | null
 * @returns {HumanoidRig} CharacterRig (see README)
 */
export function createHunter(opts = {}) {
  const { defs } = hunterDefs();
  const rig = new HumanoidRig({
    defs, height: 1.8, radius: 0.4, build: buildHunter, poseBones: POSE_BONES, stance: STANCE, run: RUN, runSpeed: 6.5,
    clips: CLIPS, aliases: { fire: 'gun_fire', shoot: 'gun_fire', aim: 'gun_aim', reload: 'gun_reload', heavy_charge: 'heavy', heavy_release: 'heavy', charge: 'heavy', hammer_special: 'special', glaive_light1: 'light1', glaive_light2: 'light2', glaive_light3: 'light3', glaive_heavy: 'heavy' },
    extraClipNames: ['turn', 'start', 'stop', 'strafe'],
    kindPoses: { gun: { stance: GUN_READY, run: { w: [-36, 0.28, 1.1, 36, 30, 0], lh: 1, chest: [4, 6, 0] } } },
    gait: { lift: 0.24, stanceW: 0.13, maxContact: 0.8, cycle: [1.1, 0.62], bob: 0.06 },
    armSwing: 0.95, twist: 2.0,
    weapon: { gripOffset: 0.085, lhGrip: 0.34 },
    sockets: {
      hand_r: { bone: 'hand_r', pos: [0, -0.085, 0], rot: [90, 0, 0] },
      hand_l: { bone: 'hand_l', pos: [0, -0.085, 0], rot: [90, 0, 0] },
      back: { bone: 'chest', pos: [0, 0.1, -0.26], rot: [0, 0, 40] },
      head: { bone: 'head', pos: [0, 0.18, 0] },
      chest: { bone: 'chest', pos: [0, 0.08, 0.17] },
      holster: { bone: 'hips', pos: [0.19, -0.06, 0.03], rot: [100, 0, 0] },
      muzzle: { bone: 'hand_l', pos: [0, -0.16, 0.08] },
    },
    chains: [
      { name: 'cloakB', bones: ['cloakB0', 'cloakB1', 'cloakB2'], out: [0, -1], k: 70, c: 9, drag: 0.06, inertia: 0.05, flare: 0.05, wind: 0.035, phase: 0 },
      { name: 'cloakL', bones: ['cloakL0', 'cloakL1', 'cloakL2'], out: [0.8, -0.6], k: 75, c: 9, drag: 0.05, inertia: 0.05, flare: 0.06, flareTurn: 0.1, wind: 0.04, phase: 1.3 },
      { name: 'cloakR', bones: ['cloakR0', 'cloakR1', 'cloakR2'], out: [-0.8, -0.6], k: 75, c: 9, drag: 0.05, inertia: 0.05, flare: 0.06, flareTurn: 0.1, wind: 0.04, phase: 2.1 },
      { name: 'tabF', bones: ['tabF0', 'tabF1'], out: [0, 1], k: 110, c: 12, drag: 0.05, inertia: 0.03, flare: 0, wind: 0.02, phase: 0.7, max: [0.8, 0.5] },
      { name: 'tabB', bones: ['tabB0', 'tabB1'], out: [0, -1], k: 110, c: 12, drag: 0.06, inertia: 0.03, flare: 0, wind: 0.02, phase: 1.9 },
      { name: 'sash', bones: ['sash0', 'sash1', 'sash2'], out: [0, -1], k: 90, c: 9, drag: 0.015, inertia: 0.03, flare: 0.0, wind: 0.05, phase: 2.7, min: [0, -0.4], max: [0.35, 0.4] },
    ],
    constrain: constrainCloth,
    init(r) {
      r.runeMat = r.mats.get('runeCyan'); r.runeBase = r.runeMat.emissiveIntensity;
      r.eyeMat = r.mats.get('glowCyan'); r.eyeBase = r.eyeMat.emissiveIntensity;
    },
  });
  rig.onAfterPose = hunterAfterPose;
  rig.name = 'warden';
  // loadout
  const w = opts.weapon === undefined ? 'ember_glaive' : opts.weapon;
  if (w) rig.setWeapon(createWeaponModel(w), w);
  if (opts.sidearm !== false) {
    rig.pistol = createWeaponModel('arc_pistol'); rig.attach(rig.pistol, 'holster');
    if (rig.weaponKind !== 'gun') rig.sockets.muzzle = rig.pistol.userData.sockets.muzzle;
  }
  return rig;
}

// Legs vs. tabard/cloak: push the front tabard ahead of the knees, the back drape behind the heels.
function constrainCloth(rig) {
  const F = rig.final, bi = rig.layout.bi;
  const pitch = F[bi.hips] + F[bi.spine] + F[bi.chest], roll = F[bi.hips + 2] + F[bi.spine + 2] + F[bi.chest + 2];
  for (const n of ['cloakB', 'cloakL', 'cloakR']) { const c = rig.chainByName[n]; c.biasX = -pitch * 0.85; c.biasZ = -roll * 0.7; }
  for (const n of ['tabF', 'tabB']) { const c = rig.chainByName[n]; c.biasX = -F[bi.hips] * 0.9; c.biasZ = -F[bi.hips + 2] * 0.8; }
  const kz = Math.max(rig.kneeL.z, rig.kneeR.z), kzb = Math.min(rig.kneeL.z, rig.kneeR.z, rig.footLocal[0].z, rig.footLocal[1].z);
  const hipsPitch = rig.final[rig.layout.bi.hips];
  const tf = rig.chainByName.tabF; if (tf) { const need = Math.atan2(Math.max(0, kz + 0.1 - 0.15), 0.4) + Math.max(0, hipsPitch); tf.minX[0] = -10; tf.maxX[0] = Math.min(10, -need * 0.9); }
  const tb = rig.chainByName.tabB; if (tb) { const need = Math.atan2(Math.max(0, -kzb + 0.08 - 0.14), 0.45); tb.minX[0] = need; }
  const cb = rig.chainByName.cloakB; if (cb) { const need = Math.atan2(Math.max(0, -kzb + 0.1 - 0.3), 0.9); cb.minX[0] = need * 0.8; }
}

function hunterAfterPose(P, state) {
  const L = this.layout; const draw = P[L.AUX], glow = P[L.AUX + 1];
  if (this.pistol) {
    const want = draw >= 0.5 ? this.sockets.hand_l : this.sockets.holster;
    if (this.pistol.parent !== want) want.add(this.pistol);
  }
  this.runeMat.emissiveIntensity = this.runeBase * (1 + glow * 1.6);
  this.eyeMat.emissiveIntensity = state.dead ? this.eyeBase * Math.max(0, 1 - this.deathTimer * 1.5) : this.eyeBase * (1 + glow * 0.5);
}
