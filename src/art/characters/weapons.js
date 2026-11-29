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
  P.leatherDark.push(xf(cyl(0.029, 0.029, 0.2, 8), [0, 0, 0]), xf(cyl(0.029, 0.029, 0.2, 8), [0, -0.42, 0]));
  for (const y of [-0.12, 0.12, -0.3, -0.54, 0.6]) P.bronzeDark.push(xf(cyl(0.034, 0.034, 0.025, 8), [0, y, 0]));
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
  P.leatherDark.push(xf(cyl(0.035, 0.035, 0.26, 8), [0, 0, 0]), xf(cyl(0.035, 0.035, 0.18, 8), [0, -0.38, 0]));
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

const DEFS = {
  ember_glaive: { kind: 'glaive', parts: glaiveParts, length: 2.0, grip2: -0.42, tip: [0, 1.98, 0.02], base: [0, 1.25, 0.05] },
  riftbreaker_hammer: { kind: 'hammer', parts: hammerParts, length: 1.6, grip2: -0.38, tip: [0, 1.2, 0.36], base: [0, 1.2, -0.36] },
  arc_pistol: { kind: 'pistol', parts: pistolParts, length: 0.3, grip2: 0, tip: [0, 0.07, 0.31], base: [0, 0.07, 0], muzzle: [0, 0.07, 0.31] },
};
const ALIAS = { glaive: 'ember_glaive', hammer: 'riftbreaker_hammer', pistol: 'arc_pistol' };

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
  Object.assign(g.userData, { weaponKind: d.kind, weaponId: key, length: d.length, grip2: d.grip2, sockets, tris: proto.userData.tris, sharedGeometry: true });
  return g;
}
export const WEAPON_IDS = Object.keys(DEFS);
