// Procedural weapon models (owner: B).
// Weapon frame (same convention as src/game/weapons/models.js): origin = main grip, haft along local +Y,
// blade edge / striking face toward local +Z. Pistol: barrel along +Z, top = +Y, origin at the grip.
// userData: { weaponKind, length, grip2 (secondary grip y), sockets: { tip, base, muzzle? } } — tip/base are
// Object3D children usable for slash trails (E) and projectile spawn (A).
import * as THREE from 'three';
import { bbox, cyl, cone, lathe, extrude, torus, xf, buildStatic } from './rig/geometry.js';
import { sharedMaterial } from './rig/materials.js';

const geoCache = new Map();

function curve(n, f) { const pts = []; for (let i = 0; i <= n; i++) pts.push(f(i / n)); return pts; }

function glaiveParts() {
  const P = { bronze: [], bronzeDark: [], leatherDark: [], iron: [], moltenEdge: [], glowOrange: [] };
  // haft: bronze, slightly tapered, from butt (-0.78) to collar (1.12)
  P.bronze.push(xf(cyl(0.022, 0.026, 1.9, 8), [0, 0.17, 0]));
  // leather grips at main (0) and secondary (-0.42) hand positions
  P.leatherDark.push(xf(cyl(0.029, 0.029, 0.2, 8), [0, 0, 0]), xf(cyl(0.029, 0.029, 0.2, 8), [0, 0.34, 0]));
  for (const y of [-0.12, 0.12, 0.22, 0.46, -0.5, 0.9]) P.bronzeDark.push(xf(cyl(0.034, 0.034, 0.025, 8), [0, y, 0]));
  // butt counterweight spike
  P.bronze.push(xf(lathe([[0.0, -0.98], [0.03, -0.9], [0.045, -0.82], [0.04, -0.76], [0.028, -0.74]], 8)));
  P.glowOrange.push(xf(cyl(0.047, 0.047, 0.012, 8), [0, -0.83, 0]));
  // collar / socket
  P.bronze.push(xf(lathe([[0.026, 1.08], [0.05, 1.1], [0.056, 1.16], [0.045, 1.22], [0.035, 1.26]], 8)));
  P.bronzeDark.push(xf(bbox(0.05, 0.12, 0.08, 0.01), [0, 1.17, -0.06], [-20, 0, 0])); // back hook
  P.bronzeDark.push(xf(cone(0.022, 0.16, 5), [0, 1.2, -0.15], [-70, 0, 0]));
  P.glowOrange.push(xf(bbox(0.062, 0.02, 0.03, 0.004), [0, 1.16, 0.03]));
  // blade (shape x -> weapon +Z edge direction, y up the haft)
  const edge = curve(10, (s) => [0.05 + 0.2 * Math.sin(Math.PI * Math.min(1, s * 1.25)) * (1 - s * 0.6) + 0.0, 0.02 + 0.78 * s]);
  edge[edge.length - 1] = [-0.04, 0.84];
  const spine = curve(6, (s) => [-0.045 + 0.03 * Math.sin(Math.PI * s), 0.8 - 0.8 * s]);
  const body = [...edge, ...spine];
  P.iron.push(xf(extrude(body, 0.016, 0.006, 1), [0, 1.2, 0], [0, -90, 0]));
  // molten edge band: edge offset inward by 0.028
  const inner = edge.map(([x, y], i) => { const a = edge[Math.max(0, i - 1)], b = edge[Math.min(edge.length - 1, i + 1)]; const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; return [x + (ty / l) * -0.03, y - (tx / l) * -0.03]; }).reverse();
  P.moltenEdge.push(xf(extrude([...edge.map(([x, y]) => [x + 0.006, y]), ...inner], 0.024, 0, 1), [0, 1.2, 0], [0, -90, 0]));
  return P;
}

function hammerParts() {
  const P = { bronze: [], bronzeDark: [], leatherDark: [], obsidian: [], glowOrange: [], iron: [] };
  P.bronzeDark.push(xf(cyl(0.028, 0.032, 1.55, 8), [0, 0.26, 0]));
  P.leatherDark.push(xf(cyl(0.035, 0.035, 0.26, 8), [0, 0, 0]), xf(cyl(0.035, 0.035, 0.18, 8), [0, 0.4, 0]));
  P.bronze.push(xf(lathe([[0, -0.6], [0.05, -0.56], [0.055, -0.5], [0.035, -0.47]], 8)));
  // head: obsidian block with chamfers, striking faces along +-Z
  const hy = 1.2;
  P.obsidian.push(xf(bbox(0.3, 0.32, 0.6, 0.05, 2), [0, hy, 0]));
  P.obsidian.push(xf(bbox(0.36, 0.38, 0.12, 0.03), [0, hy, 0.3]), xf(bbox(0.36, 0.38, 0.12, 0.03), [0, hy, -0.3]));
  for (const z of [-0.17, 0.17]) P.bronze.push(xf(bbox(0.33, 0.35, 0.04, 0.01), [0, hy, z]));
  // orange core: glowing slits on the sides + face rune
  for (const x of [-0.152, 0.152]) { P.glowOrange.push(xf(bbox(0.012, 0.06, 0.26, 0.004), [x, hy, 0])); P.glowOrange.push(xf(bbox(0.012, 0.18, 0.03, 0.004), [x, hy, 0])); }
  P.glowOrange.push(xf(bbox(0.16, 0.035, 0.012, 0.004), [0, hy, 0.362]));
  P.bronze.push(xf(cone(0.06, 0.22, 6), [0, hy + 0.27, 0]));
  P.bronze.push(xf(lathe([[0.03, 0.95], [0.06, 1.0], [0.07, 1.04]], 8)));
  return P;
}

function pistolParts() {
  const P = { iron: [], ironDark: [], leatherDark: [], bronze: [], glowCyan: [] };
  P.leatherDark.push(xf(bbox(0.035, 0.12, 0.05, 0.012), [0, -0.03, -0.01], [-14, 0, 0]));
  P.ironDark.push(xf(bbox(0.05, 0.07, 0.24, 0.015), [0, 0.065, 0.06]));
  P.iron.push(xf(bbox(0.044, 0.03, 0.2, 0.008), [0, 0.112, 0.07]));
  P.iron.push(xf(cyl(0.017, 0.02, 0.16, 8), [0, 0.07, 0.22], [90, 0, 0]));
  P.bronze.push(xf(bbox(0.056, 0.02, 0.05, 0.006), [0, 0.03, -0.03]));
  P.bronze.push(xf(bbox(0.012, 0.03, 0.05, 0.004), [0, 0.01, 0.03])); // trigger guard
  for (const z of [0.16, 0.2, 0.24]) P.glowCyan.push(xf(torus(0.024, 0.006, 4, 10), [0, 0.07, z]));
  for (const x of [-0.026, 0.026]) P.glowCyan.push(xf(bbox(0.004, 0.012, 0.14, 0.002), [x, 0.07, 0.04]));
  P.glowCyan.push(xf(cyl(0.012, 0.012, 0.006, 8), [0, 0.07, 0.301], [90, 0, 0]));
  return P;
}

// ---- primary guns (two-handed). Frame: origin = pistol grip, barrel +Z, top +Y; vertical foregrip at grip2v.
function rifleParts() {
  const P = { ironDark: [], iron: [], bronze: [], bronzeDark: [], leatherDark: [], glowOrange: [], obsidian: [] };
  P.leatherDark.push(xf(bbox(0.04, 0.13, 0.055, 0.014), [0, -0.04, -0.01], [-16, 0, 0]));
  P.ironDark.push(xf(bbox(0.07, 0.1, 0.46, 0.02), [0, 0.07, 0.08]));                       // receiver
  P.bronzeDark.push(xf(bbox(0.05, 0.11, 0.3, 0.02), [0, 0.04, -0.3], [6, 0, 0]));          // stock
  P.bronze.push(xf(bbox(0.06, 0.13, 0.04, 0.012), [0, 0.03, -0.46], [6, 0, 0]));           // butt plate
  P.iron.push(xf(cyl(0.022, 0.026, 0.62, 8), [0, 0.09, 0.6], [90, 0, 0]));                 // barrel
  P.bronze.push(xf(cyl(0.034, 0.034, 0.06, 8), [0, 0.09, 0.9], [90, 0, 0]));               // muzzle brake
  P.obsidian.push(xf(bbox(0.052, 0.03, 0.5, 0.01), [0, 0.135, 0.45]));                     // top rail
  P.ironDark.push(xf(bbox(0.03, 0.05, 0.1, 0.01), [0, 0.165, 0.02]));                      // sight
  for (const z of [0.12, 0.2, 0.28]) P.glowOrange.push(xf(bbox(0.074, 0.03, 0.035, 0.006), [0, 0.07, z])); // molten core slots
  P.glowOrange.push(xf(cyl(0.028, 0.028, 0.32, 8), [0, 0.09, 0.62], [90, 0, 0], [1.05, 1, 0.2]));  // core line under barrel shroud
  P.ironDark.push(xf(bbox(0.05, 0.05, 0.36, 0.012), [0, 0.06, 0.5]));                      // shroud
  P.leatherDark.push(xf(bbox(0.035, 0.12, 0.045, 0.012), [0, -0.02, 0.4]));                // vertical foregrip
  P.bronze.push(xf(bbox(0.012, 0.03, 0.06, 0.004), [0, 0.0, 0.04]));
  return P;
}
function cannonParts() {
  const P = { ironDark: [], iron: [], bronze: [], bronzeDark: [], leatherDark: [], glowOrange: [], obsidian: [] };
  P.leatherDark.push(xf(bbox(0.045, 0.13, 0.06, 0.015), [0, -0.04, -0.01], [-16, 0, 0]));
  P.obsidian.push(xf(bbox(0.12, 0.14, 0.34, 0.03), [0, 0.09, 0.07]));                      // heavy body
  P.bronze.push(xf(cyl(0.085, 0.085, 0.16, 10), [0, 0.1, 0.06], [0, 0, 90]));              // drum (axis X)
  P.glowOrange.push(xf(cyl(0.05, 0.05, 0.17, 10), [0, 0.1, 0.06], [0, 0, 90]));
  P.iron.push(xf(cyl(0.06, 0.055, 0.3, 10), [0, 0.1, 0.36], [90, 0, 0]));                  // stubby wide barrel
  P.bronzeDark.push(xf(cyl(0.075, 0.075, 0.05, 10), [0, 0.1, 0.5], [90, 0, 0]));
  P.glowOrange.push(xf(cyl(0.042, 0.042, 0.01, 10), [0, 0.1, 0.526], [90, 0, 0]));
  P.bronzeDark.push(xf(bbox(0.06, 0.06, 0.12, 0.015), [0, 0.0, 0.3]));                     // pump slide
  P.leatherDark.push(xf(bbox(0.04, 0.1, 0.05, 0.012), [0, -0.045, 0.3]));                  // pump grip
  P.bronzeDark.push(xf(bbox(0.06, 0.1, 0.18, 0.02), [0, 0.04, -0.18], [8, 0, 0]));         // short stock
  for (const x of [-0.062, 0.062]) P.glowOrange.push(xf(bbox(0.006, 0.02, 0.18, 0.004), [x, 0.12, 0.08]));
  return P;
}
function beamParts() {
  const P = { ironDark: [], iron: [], bronze: [], obsidian: [], leatherDark: [], glowVoid: [] };
  P.leatherDark.push(xf(bbox(0.04, 0.13, 0.055, 0.014), [0, -0.04, -0.01], [-16, 0, 0]));
  P.obsidian.push(xf(bbox(0.09, 0.12, 0.4, 0.025), [0, 0.08, 0.05]));
  P.glowVoid.push(xf(cyl(0.045, 0.045, 0.22, 8), [0, 0.09, 0.08], [90, 0, 0]));           // void cell (visible through slots)
  for (const z of [-0.02, 0.06, 0.14]) P.iron.push(xf(bbox(0.1, 0.13, 0.025, 0.008), [0, 0.08, z]));
  for (const x of [-0.04, 0.04]) { P.bronze.push(xf(bbox(0.02, 0.03, 0.55, 0.008), [x, 0.1, 0.48])); P.glowVoid.push(xf(bbox(0.006, 0.01, 0.45, 0.002), [x * 0.7, 0.1, 0.5])); } // twin rails
  P.glowVoid.push(xf(new THREE.OctahedronGeometry(0.035, 0), [0, 0.1, 0.76], [0, 0, 0], [1, 1, 1.6]));
  P.iron.push(xf(torus(0.05, 0.01, 4, 12), [0, 0.1, 0.7]));
  P.leatherDark.push(xf(bbox(0.035, 0.11, 0.045, 0.012), [0, -0.02, 0.3]));
  P.obsidian.push(xf(bbox(0.05, 0.09, 0.2, 0.02), [0, 0.05, -0.22], [6, 0, 0]));
  return P;
}

const DEFS = {
  ember_glaive: { kind: 'glaive', parts: glaiveParts, length: 2.0, grip2: 0.34, tip: [0, 1.98, 0.02], base: [0, 1.25, 0.05] },
  riftbreaker_hammer: { kind: 'hammer', parts: hammerParts, length: 1.6, grip2: 0.4, tip: [0, 1.2, 0.36], base: [0, 1.2, -0.36] },
  ember_rifle: { kind: 'gun', parts: rifleParts, length: 1.0, grip2v: [0, -0.02, 0.4], tip: [0, 0.09, 0.93], base: [0, 0.09, 0.1], muzzle: [0, 0.09, 0.95] },
  scatter_cannon: { kind: 'gun', parts: cannonParts, length: 0.75, grip2v: [0, -0.045, 0.3], tip: [0, 0.1, 0.53], base: [0, 0.1, 0.1], muzzle: [0, 0.1, 0.55] },
  void_lance_beam: { kind: 'gun', parts: beamParts, length: 0.95, grip2v: [0, -0.02, 0.3], tip: [0, 0.1, 0.8], base: [0, 0.1, 0.1], muzzle: [0, 0.1, 0.82] },
  arc_pistol: { kind: 'pistol', parts: pistolParts, length: 0.3, grip2: 0, tip: [0, 0.07, 0.31], base: [0, 0.07, 0], muzzle: [0, 0.07, 0.31] },
};
const ALIAS = { glaive: 'ember_glaive', hammer: 'riftbreaker_hammer', pistol: 'arc_pistol', rifle: 'ember_rifle', scatter: 'scatter_cannon', cannon: 'scatter_cannon', shotgun: 'scatter_cannon', beam: 'void_lance_beam', void_beam: 'void_lance_beam', lance_beam: 'void_lance_beam' };

/**
 * @param {'ember_glaive'|'riftbreaker_hammer'|'arc_pistol'|'glaive'|'hammer'|'pistol'} id
 * @returns {THREE.Group} weapon with userData {weaponKind, length, grip2, sockets:{tip, base, muzzle?}, tris}
 */
export function createWeaponModel(id = 'ember_glaive') {
  const key = DEFS[id] ? id : ALIAS[id] || 'ember_glaive'; const d = DEFS[key];
  let proto = geoCache.get(key);
  if (!proto) { proto = buildStatic(d.parts(), sharedMaterial); geoCache.set(key, proto); }
  const g = new THREE.Group(); g.name = 'weapon_' + key;
  for (const m of proto.children) { const c = new THREE.Mesh(m.geometry, m.material); c.name = m.name; c.castShadow = true; g.add(c); }
  const sockets = {};
  for (const s of ['tip', 'base', 'muzzle']) if (d[s]) { const o = new THREE.Object3D(); o.name = 'wsock_' + s; o.position.set(...d[s]); g.add(o); sockets[s] = o; }
  Object.assign(g.userData, { weaponKind: d.kind, weaponId: key, length: d.length, grip2: d.grip2, grip2v: d.grip2v, sockets, tris: proto.userData.tris, sharedGeometry: true });
  return g;
}
export const WEAPON_IDS = Object.keys(DEFS);
