// Colossal background set pieces (owner D). Builders (theme, rng, opts) => Object3D, origin on the set piece's axis at
// platform level (y=0). They are designed to rise out of a pit north of the play space: the steep gameplay camera sees
// them from above when the player approaches the north edge; most of their mass sits below y=0.
import * as THREE from 'three';
import { getThemeMaterials } from '../materials/index.js';
import { chamferBox, taperBox, lathe, put, mergeStatic } from './geo.js';
import { beam, lightMarker, chain } from './kit.js';

const PI = Math.PI;

/** Kharon: dormant forge-priest colossus, hooded, hands clasped on a planted hammer, furnace glowing in its chest. */
export function forgeStatue(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  // torso widening to the shoulders
  put(g, taperBox(8, 5, 12, 6.5, 13, 0.25), M.carved, 0, -15, 0);
  put(g, taperBox(12.4, 6.9, 11.6, 6.4, 0.8, 0.15), M.coping, 0, -2.4, 0);
  // furnace chest: glow behind a bronze grille + frame
  put(g, chamferBox(4.6, 5.2, 0.3, 0.05), M.glow, 0, -7.2, 3.05, 0, { cast: false });
  for (let i = -2; i <= 2; i++) put(g, chamferBox(0.38, 5.4, 0.55, 0.06), M.metal, i * 0.95, -7.2, 3.25);
  for (const y of [-9.9, -4.5]) put(g, chamferBox(5.6, 0.6, 0.8, 0.08), M.metal, 0, y, 3.2);
  for (const s of [-1, 1]) put(g, chamferBox(0.6, 6, 0.8, 0.08), M.metal, s * 2.75, -7.2, 3.2);
  // collar + shoulders (bronze pauldrons with ridges)
  put(g, chamferBox(4.6, 1.6, 4.2, 0.15), M.metalDark, 0, -1.8, 0.2);
  for (const s of [-1, 1]) {
    put(g, taperBox(5.0, 5.4, 3.4, 4.0, 2.6, 0.2), M.metal, s * 6.4, -4.0, 0, 0, { rz: -s * 0.32 });
    put(g, chamferBox(4.0, 0.35, 0.5, 0.06), M.metalDark, s * 6.0, -1.55, 1.9, 0, { rz: -s * 0.32 });
    // arms: shoulder -> elbow -> clasped hands at the hammer pommel
    const sh = [s * 6.8, -4.5, 0.5], el = [s * 7.2, -8.5, 4.6], hd = [s * 1.5, 1.0, 6.4];
    beam(g, M.carved, sh, el, 2.6, 2.6, 0.2);
    beam(g, M.metal, el, hd, 2.0, 2.2, 0.18);
    put(g, chamferBox(2.0, 1.7, 2.2, 0.2), M.metal, s * 1.3, 1.25, 6.4);
    for (let f = 0; f < 3; f++) put(g, chamferBox(0.42, 0.42, 1.6, 0.07), M.metalDark, s * (0.55 + f * 0.48), 2.05, 6.9, 0, { rx: 0.25 });
  }
  // hammer haft + pommel
  put(g, chamferBox(1.0, 15, 1.0, 0.1), M.metalDark, 0, -6.5, 6.4);
  put(g, chamferBox(1.7, 1.2, 1.7, 0.15), M.metal, 0, 2.6, 6.4);
  put(g, lathe([[0.0, 0], [0.5, 0], [0.5, 0.06]], 8), M.glow, 0, 3.2, 6.4, 0, { cast: false });
  // hooded head, bowed toward the arena
  const head = new THREE.Group(); head.position.set(0, -1.6, 0.6); head.rotation.x = 0.42; g.add(head);
  put(head, lathe([[0.0, 0], [2.2, 0.1], [2.5, 1.6], [2.0, 3.3], [0.9, 4.2], [0.0, 4.4]], 8), M.carved, 0, 0, 0);
  put(head, chamferBox(2.6, 2.2, 0.4, 0.1), M.grout, 0, 1.9, 2.05, 0, { cast: false });
  for (const s of [-1, 1]) put(head, chamferBox(0.6, 0.14, 0.2, 0.03), M.glow, s * 0.55, 2.2, 2.25, 0, { cast: false, rz: s * 0.15 });
  // halo of iron spikes behind the head (strong silhouette from above)
  for (let i = 0; i < 7; i++) { const a = -PI * 0.42 + (i / 6) * PI * 0.84; beam(g, M.metalDark, [Math.sin(a) * 2.2, -0.5, -1.8], [Math.sin(a) * 6.5, 3.5 + Math.cos(a) * 3.2, -4.2], 0.5, 0.5, 0.08); }
  put(g, lathe([[5.4, -0.25], [6.0, -0.25], [6.0, 0.25], [5.4, 0.25]], 16, 0, true), M.metal, 0, 1.0, -3.0, 0, { rx: PI / 2 - 0.5 });
  lightMarker(g, 0, -5.5, 6.5, { color: theme.palette.glow, intensity: 14, distance: 22, decay: 1.2, priority: 4, minSpacing: 0 });
  // chains hanging from the dark above, framing the statue
  for (const s of [-1, 1]) { const c = chain(theme, rng, { length: 9, top: 9, link: 0.42 }); c.position.set(s * 9.5, -2, 4); g.add(c); }
  const out = mergeStatic(g); out.name = 'landmark:forgeStatue'; return out;
}

/** Ilyth: colossal crystal growth rising out of the tide pit, ringed by bone ribs. */
export function crystalSpire(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  put(g, taperBox(10, 8, 6, 5, 6, 0.3), M.bone, 0, -12, 0);
  const specs = [[0, 0, 15, 2.0, 0], [-3.2, 1.0, 11, 1.4, 0.35], [3.4, 0.6, 12, 1.5, -0.3], [-1.6, 3.0, 9, 1.1, 0.25], [2.0, 3.2, 8.5, 1.0, -0.35], [-5, -1, 8, 1.1, 0.5], [5.2, -1.4, 7.5, 1.0, -0.55]];
  for (const [x, z, h, r, t] of specs) {
    const c = put(g, lathe([[r * 0.9, 0], [r, h * 0.06], [r, h * 0.74], [0, h]], 6, rng.range(0, 1)), M.crystal, x, -11, z, 0);
    c.rotation.set(t * 0.35 + 0.12, rng.range(0, PI), t, 'YXZ');
  }
  for (let i = 0; i < 6; i++) { // bone ribs arching over
    const z = -3 + i * 1.6, w = 8 + i * 0.5; let prev = null;
    for (let k = 0; k <= 6; k++) { const a = PI * (k / 6); const p = [Math.cos(a) * w, -8 + Math.sin(a) * (9 - i * 0.7), z]; if (prev) beam(g, M.bone, prev, p, 0.7, 0.7, 0.12); prev = p; }
  }
  lightMarker(g, 0, -2, 4, { color: theme.palette.crystal, intensity: 12, distance: 22, decay: 1.2, priority: 4, minSpacing: 0, flicker: false });
  const out = mergeStatic(g); out.name = 'landmark:crystalSpire'; return out;
}

/** Varn: eclipse ring — a colossal gold-leaf ring framing a black sun with a crimson corona. */
export function eclipseRing(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const R = 9;
  const ring = new THREE.Group(); ring.position.set(0, -3, 0); ring.rotation.x = -0.55; g.add(ring);
  put(ring, lathe([[R, -0.9], [R + 1.4, -0.9], [R + 1.4, 0.9], [R, 0.9]], 40, 0, true), M.gold, 0, 0, 0, 0, { rx: PI / 2 });
  put(ring, lathe([[R - 0.6, -0.3], [R, -0.3], [R, 0.3], [R - 0.6, 0.3]], 40, 0, true), M.rim, 0, 0, 0.2, 0, { rx: PI / 2, cast: false });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(R - 0.6, 40), M.abyss); disc.position.z = -0.1; ring.add(disc);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; put(ring, chamferBox(0.9, 2.6, 2.2, 0.08), M.voidStone, Math.cos(a) * (R + 1.9), Math.sin(a) * (R + 1.9), 0, 0, { rz: a - PI / 2 }); }
  for (let i = 0; i < 9; i++) { const a = rng.range(0, PI * 2), d = rng.range(11, 15); put(g, taperBox(1.4, 0.8, 1.0, 0.6, rng.range(3, 7), 0.06), M.carved, Math.cos(a) * d, rng.range(-9, -3), Math.sin(a) * d * 0.4 - 2, 0, { rz: rng.range(-0.4, 0.4), rx: rng.range(-0.3, 0.3) }); }
  put(g, taperBox(16, 6, 10, 5, 8, 0.3), M.voidStone, 0, -16, 0);
  lightMarker(g, 0, -1, 5, { color: theme.palette.rim, intensity: 12, distance: 22, decay: 1.2, priority: 4, minSpacing: 0, flicker: false });
  const out = mergeStatic(g); out.name = 'landmark:eclipseRing'; return out;
}

/** The Last Ember: reactor heart — banded core with glowing seams, clamp arms and cyan conduits. */
export function reactor(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  put(g, lathe([[4.2, 0], [4.2, 12], [3.4, 13.2], [2.2, 13.6]], 12, 0), M.metalDark, 0, -12, 0);
  for (let i = 0; i < 5; i++) put(g, lathe([[4.25, 0], [4.25, 0.4]], 12, 0), M.glow, 0, -11 + i * 2.4, 0, 0, { cast: false });
  for (let i = 0; i < 4; i++) put(g, lathe([[4.5, 0], [4.5, 0.9]], 12, 0), M.metal, 0, -10 + i * 2.4 + 0.6, 0);
  put(g, lathe([[0, 0], [2.0, 0], [2.0, 0.1]], 12), M.glow, 0, 1.65, 0, 0, { cast: false });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2 + 0.3; beam(g, M.metal, [Math.cos(a) * 4.3, -1, Math.sin(a) * 4.3], [Math.cos(a) * 10, -4, Math.sin(a) * 10], 1.0, 1.4, 0.1); beam(g, M.energyFlow, [Math.cos(a) * 4.4, -3, Math.sin(a) * 4.4], [Math.cos(a) * 10, -6, Math.sin(a) * 10], 0.25, 0.25, 0.03); }
  lightMarker(g, 0, 3, 3, { color: theme.palette.glow, intensity: 14, distance: 22, decay: 1.2, priority: 4, minSpacing: 0 });
  const out = mergeStatic(g); out.name = 'landmark:reactor'; return out;
}

export const LANDMARKS = { forgeStatue, crystalSpire, eclipseRing, reactor };
