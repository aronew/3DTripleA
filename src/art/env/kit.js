// Modular environment kit on a 2 m grid (owner D). Every builder: (theme, rng, opts) => THREE.Object3D
//  - origin = footprint centre at floor level (y=0) unless noted; pieces run along local +X, "front" faces +Z.
//  - pieces are merged per material (mergeStatic) => 1 draw call per material per piece; arena re-merges globally.
//  - tall pieces set userData.occluder = true (camera fading: see fadeOccluder()).
//  - light-emitting props add marker children with userData.lightSpec = {color,intensity,distance,priority,flicker};
//    lighting.js turns the best ≤8 into real (shadowless) point lights.
//  - props sit on y=0 and carry a soft contact-shadow blob + shader contact darkening (material contactAO).
import * as THREE from 'three';
import { getThemeMaterials } from '../materials/index.js';
import { chamferBox, taperBox, lathe, hull, put, mergeStatic, boxUV } from './geo.js';

export const GRID = 2;
const PI = Math.PI;

// ---------- small shared helpers ----------
export function lightMarker(parent, x, y, z, spec) {
  const o = new THREE.Object3D(); o.position.set(x, y, z); o.userData.lightSpec = { intensity: 6, distance: 9, decay: 1.6, priority: 1, flicker: true, ...spec }; parent.add(o); return o;
}
export function blob(parent, M, x, z, r, opacity) {
  const g = blobGeo(); const m = put(parent, g, M.blob, x, 0.015, z, 0, { cast: false, receive: false, s: [r * 2, 1, r * 2] }); m.renderOrder = 1;
  if (opacity !== undefined) m.userData.blobOpacity = opacity; return m;
}
let _blobGeo; function blobGeo() { if (!_blobGeo) { _blobGeo = new THREE.PlaneGeometry(1, 1); _blobGeo.rotateX(-PI / 2); _blobGeo.userData.shared = true; } return _blobGeo; }
let _fireGeo; export function fireGeo() {
  if (_fireGeo) return _fireGeo;
  const parts = []; for (let i = 0; i < 3; i++) { const p = new THREE.PlaneGeometry(1, 1); p.translate(0, 0.5, 0); p.rotateY((i * PI) / 3); parts.push(p); }
  const p = new THREE.PlaneGeometry(0.7, 0.8); p.translate(0, 0.4, 0); p.rotateY(PI / 6); parts.push(p);
  _fireGeo = mergeGeo(parts); _fireGeo.userData.shared = true; return _fireGeo;
}
function mergeGeo(list) { // tiny local merge for simple same-attribute geometries
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; geos.forEach((g) => (n += g.attributes.position.count));
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const g of geos) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
/** Box beam between two points (for arms, struts, chains). */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
export function beam(parent, mat, from, to, w, d, c = 0.05, opt = {}) {
  _a.set(...from); _b.set(...to); const len = _a.distanceTo(_b);
  const m = put(parent, chamferBox(w, len, d, c), mat, (_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.z + _b.z) / 2, 0, opt);
  _q.setFromUnitVectors(_up, _b.sub(_a).normalize()); m.quaternion.premultiply(_q); if (opt.roll) m.rotateY(opt.roll); return m;
}
function finish(g, name, opts = {}) { g.name = name; const out = mergeStatic(g); out.name = name; if (opts.occluder) out.userData.occluder = true; out.userData.kit = name; return out; }

/** Fade (or restore) an occluder group for camera see-through. Clones its materials once (shared mats untouched). */
export function fadeOccluder(obj, alpha) {
  obj.traverse((m) => {
    if (!m.isMesh || m.material.blending === THREE.AdditiveBlending) return;
    if (!m.userData.fadeMat) { m.userData.baseMat = m.material; m.userData.fadeMat = m.material.clone(); m.userData.fadeMat.transparent = true; m.userData.fadeMat.depthWrite = false; if (m.material.onBeforeCompile) { m.userData.fadeMat.onBeforeCompile = m.material.onBeforeCompile; m.userData.fadeMat.customProgramCacheKey = m.material.customProgramCacheKey; } }
    if (alpha >= 0.999) { m.material = m.userData.baseMat; } else { m.material = m.userData.fadeMat; m.material.opacity = alpha; }
  });
}

// ====================================================================================================
// FLOOR
// ====================================================================================================
const SLAB = { size: 1.94, thick: 0.3, c: 0.05 };
function slabGeo(size = GRID) { const g = chamferBox(size - 0.06, SLAB.thick, size - 0.06, SLAB.c); return g; }

/** Single 2x2 floor slab. opts.variant: 'plain'|'alt'|'cracked'|'carved' */
export function floorTile(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  const mat = { plain: M.floor, alt: M.floorAlt, cracked: M.floorCracked, carved: M.carved }[opts.variant || 'plain'] || M.floor;
  put(g, slabGeo(), mat, 0, -SLAB.thick / 2, 0, 0, { cast: false });
  put(g, new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2), M.grout, 0, -0.12, 0, 0, { cast: false });
  return finish(g, 'floorTile');
}

/**
 * Instanced slab field. cells: [{x,z,variant}] (slab centres). One InstancedMesh per variant + one grout plane.
 * Slabs get tiny deterministic sink/tilt jitter so the field reads as hand-laid stone.
 */
export function floorField(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); g.name = 'floorField';
  const by = new Map(); for (const c of opts.cells || []) { const v = c.variant || 'plain'; if (!by.has(v)) by.set(v, []); by.get(v).push(c); }
  const dummy = new THREE.Object3D(); const mats = { plain: M.floor, alt: M.floorAlt, cracked: M.floorCracked, carved: M.carved };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [v, cells] of by) {
    const im = new THREE.InstancedMesh(slabGeo(opts.size), mats[v] || M.floor, cells.length); im.receiveShadow = true; im.castShadow = false; im.name = 'slabs:' + v;
    cells.forEach((c, i) => {
      const j = opts.jitter ?? 1; dummy.position.set(c.x, -SLAB.thick / 2 - rng.range(0, 0.018) * j, c.z);
      dummy.rotation.set(rng.range(-0.006, 0.006) * j, (rng.int(0, 3) * PI) / 2, rng.range(-0.006, 0.006) * j); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
      minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); minZ = Math.min(minZ, c.z); maxZ = Math.max(maxZ, c.z);
    });
    im.computeBoundingSphere(); g.add(im);
  }
  if (isFinite(minX)) { const gw = maxX - minX + GRID, gd = maxZ - minZ + GRID; put(g, new THREE.PlaneGeometry(gw, gd).rotateX(-PI / 2), M.grout, (minX + maxX) / 2, -0.12, (minZ + maxZ) / 2, 0, { cast: false }); }
  return g;
}

// ====================================================================================================
// WALLS
// ====================================================================================================
/** Wall segment along X. opts: length=2, height=1.2 (1.2 low / 3 / 5), thickness=0.8, panel (carved inset), runes (glowing) */
export function wall(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  const L = opts.length ?? 2, H = opts.height ?? 1.2, T = opts.thickness ?? 0.8;
  put(g, chamferBox(L, 0.28, T + 0.2, 0.05), M.wall, 0, 0.14, 0);
  const body = H - 0.28 - 0.22; const n = Math.max(1, Math.round(body / 0.75)); const ch = body / n;
  for (let i = 0; i < n; i++) {
    const k = L >= 2 ? (rng.chance(0.5) ? 2 : 1) : 1; const off = (i % 2) * 0.5 * (L / k);
    let x0 = -L / 2; const cuts = [];
    for (let j = 0; j < k; j++) cuts.push(L / k);
    if (k === 2 && off) { cuts[0] = L / 2 - off * 0.6; cuts[1] = L - cuts[0]; }
    for (const len of cuts) {
      put(g, chamferBox(len - 0.02, ch - 0.02, T + rng.range(-0.03, 0.01), 0.045), M.wall, x0 + len / 2, 0.28 + ch * (i + 0.5), rng.range(-0.012, 0.012));
      x0 += len;
    }
  }
  put(g, chamferBox(L + 0.02, 0.22, T + 0.16, 0.06), M.coping, 0, H - 0.11, 0);
  if (opts.panel || H >= 3) {
    const pm = opts.runes ? M.runeGlow : M.carved;
    put(g, chamferBox(L * 0.72, Math.min(H * 0.42, 2.2), 0.12, 0.03), pm, 0, H * 0.55, T / 2 + 0.03);
  }
  return finish(g, 'wall', { occluder: H > 2.5 });
}

/** Corner / junction post. */
export function corner(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const H = (opts.height ?? 1.2) + 0.35, W = opts.width ?? 1.1;
  put(g, chamferBox(W + 0.2, 0.3, W + 0.2, 0.05), M.wall, 0, 0.15, 0);
  put(g, chamferBox(W, H - 0.55, W, 0.06), M.wall, 0, 0.3 + (H - 0.55) / 2, 0);
  put(g, taperBox(W + 0.1, W + 0.1, W - 0.2, W - 0.2, 0.25, 0.04), M.coping, 0, H - 0.25, 0);
  if (opts.metal !== false) put(g, chamferBox(W + 0.04, 0.12, W + 0.04, 0.02), M.metal, 0, H - 0.42, 0);
  return finish(g, 'corner', { occluder: H > 2.5 });
}

// ====================================================================================================
// PILLARS / ARCHES / STAIRS
// ====================================================================================================
/** Octagonal pillar with plinth, bronze bands, rune band, capital. opts: height=4, fire (basin on top), broken, width */
export function pillar(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const H = opts.height ?? 4; const W = opts.width ?? 1.7; const r = W * 0.32;
  put(g, chamferBox(W, 0.35, W, 0.06), M.wall, 0, 0.175, 0);
  put(g, taperBox(W - 0.2, W - 0.2, W - 0.42, W - 0.42, 0.3, 0.04), M.coping, 0, 0.35, 0);
  const top = opts.broken ? H * rng.range(0.45, 0.7) : H - 0.6;
  const shaftH = top - 0.65;
  put(g, lathe([[r * 1.04, 0], [r, 0.12], [r * 0.95, shaftH]], 8), M.wall, 0, 0.65, 0);
  put(g, lathe([[r * 1.12, 0], [r * 1.12, 0.16]], 8), M.metal, 0, 0.72, 0);
  if (shaftH > 1.6) put(g, lathe([[r * 1.03, 0], [r * 1.03, 0.36]], 8), opts.runes === false ? M.carved : M.runeGlow, 0, Math.min(1.5, 0.65 + shaftH * 0.45), 0);
  if (!opts.broken) {
    put(g, lathe([[r * 1.1, 0], [r * 1.1, 0.14]], 8), M.metal, 0, top - 0.2, 0);
    put(g, taperBox(W - 0.5, W - 0.5, W - 0.15, W - 0.15, 0.35, 0.04), M.coping, 0, top, 0);
    put(g, chamferBox(W, 0.25, W, 0.06), M.coping, 0, top + 0.475, 0);
    if (opts.fire) {
      const y = top + 0.6;
      put(g, lathe([[0.25, 0], [0.62, 0.22], [0.72, 0.42], [0.66, 0.46]], 8), M.metal, 0, y, 0);
      put(g, lathe([[0.0, 0], [0.6, 0], [0.6, 0.04]], 8), M.embers, 0, y + 0.34, 0, 0, { cast: false });
      const f = put(g, fireGeo(), M.fire, 0, y + 0.36, 0, rng.range(0, PI), { cast: false, receive: false, s: [1.1, 1.5, 1.1] });
      f.renderOrder = 2;
      lightMarker(g, 0, y + 3.4, 0, { color: theme.fire?.outer || theme.palette.glow, intensity: 6.5, distance: 13, decay: 1.3, priority: 3 });
    }
  } else {
    // jagged break + fallen drums
    const pts = []; for (let i = 0; i < 14; i++) { const a = rng.range(0, PI * 2), rr = r * rng.range(0.6, 0.98); pts.push(new THREE.Vector3(Math.cos(a) * rr, rng.range(0, 0.55) * (i % 2 ? 1 : 0.3), Math.sin(a) * rr)); }
    put(g, hull(pts), M.wall, 0, top, 0);
    for (let i = 0; i < 2; i++) { const a = rng.range(0, PI * 2), d = W * 0.8 + i * 0.7; put(g, lathe([[r * 0.95, 0], [r * 0.95, 0.7]], 8), M.wall, Math.cos(a) * d, r * 0.95, Math.sin(a) * d, rng.range(0, PI), { rz: PI / 2 }); }
    g.add(rubble(theme, rng, { radius: W * 0.9, count: 7, size: 0.35, noBlob: true }));
  }
  blob(g, M, 0, 0, W * 0.85);
  const out = finish(g, 'pillar', { occluder: H > 2.5 && !opts.broken });
  out.userData.collider = { x: 0, z: 0, r: W * 0.55 };
  return out;
}

/** Arch: two posts + extruded round arch with keystone. opts: width (opening)=3, height (spring)=3.4, depth=1 */
export function arch(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  const W = opts.width ?? 3, Hs = opts.height ?? 3.4, D = opts.depth ?? 1, P = 0.9, R = W / 2;
  for (const s of [-1, 1]) {
    const x = s * (R + P / 2);
    put(g, chamferBox(P + 0.25, 0.35, D + 0.25, 0.05), M.wall, x, 0.175, 0);
    put(g, chamferBox(P, Hs - 0.35, D, 0.06), M.wall, x, 0.35 + (Hs - 0.35) / 2, 0);
    put(g, chamferBox(P + 0.14, 0.2, D + 0.14, 0.04), M.coping, x, Hs + 0.1, 0);
  }
  const shape = new THREE.Shape(); const ow = R + P, th = R + 0.9;
  shape.moveTo(-ow, 0); shape.lineTo(-R, 0); shape.absarc(0, 0, R, PI, 0, true); shape.lineTo(ow, 0); shape.lineTo(ow, th); shape.lineTo(-ow, th); shape.lineTo(-ow, 0);
  const eg = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1, curveSegments: 12 });
  eg.translate(0, 0, -D / 2); const ag = boxUV(eg.toNonIndexed ? (eg.index ? eg.toNonIndexed() : eg) : eg);
  put(g, ag, M.wall, 0, Hs + 0.2, 0);
  put(g, chamferBox(2 * ow + 0.3, 0.3, D + 0.2, 0.06), M.coping, 0, Hs + 0.2 + th + 0.15, 0);
  put(g, taperBox(0.5, D + 0.1, 0.8, D + 0.1, 0.9, 0.04), M.runeGlow, 0, Hs + 0.2 + R - 0.1, 0);
  const out = finish(g, 'arch', { occluder: true });
  out.userData.colliders = [{ minX: -ow, maxX: -R, minZ: -D / 2, maxZ: D / 2 }, { minX: R, maxX: ow, minZ: -D / 2, maxZ: D / 2 }];
  return out;
}

/** Stairs ascending toward -Z. opts: width=4, steps=4, rise=0.25, run=0.55 */
export function stairs(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const W = opts.width ?? 4, n = opts.steps ?? 4, rise = opts.rise ?? 0.25, run = opts.run ?? 0.55;
  for (let i = 0; i < n; i++) { const h = rise * (i + 1); put(g, chamferBox(W, h, run + 0.02, 0.04), i === n - 1 ? M.floor : M.coping, 0, h / 2, -run * (i + 0.5)); }
  for (const s of [-1, 1]) put(g, taperBox(0.6, run * n + 0.2, 0.5, 0.3, rise * n + 0.35, 0.05), M.wall, s * (W / 2 + 0.3), 0, -run * n / 2);
  return finish(g, 'stairs');
}

// ====================================================================================================
// PIT EDGE / GATE
// ====================================================================================================
/** Pit / channel edge along X. Walkable side +Z, drop on -Z. opts: length=2, depth=1.2, rim=true */
export function pitEdge(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const L = opts.length ?? 2, D = opts.depth ?? 1.2;
  put(g, chamferBox(L, 0.3, 0.7, 0.05), M.coping, 0, -0.13, -0.35);
  put(g, chamferBox(L, D, 0.5, 0.03), M.wallDeep, 0, -0.28 - D / 2, -0.32, 0, { cast: false });
  if (opts.rim !== false) put(g, chamferBox(L, 0.06, 0.06, 0.01), M.rim, 0, -0.33, -0.7, 0, { cast: false });
  return finish(g, 'pitEdge');
}

/** Gate: posts + lintel + sliding door leaves. opts: width=4, height=4, open=false. userData.setOpen(t 0..1) */
export function gate(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const W = opts.width ?? 4, H = opts.height ?? 4;
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.55);
    put(g, chamferBox(1.35, 0.35, 1.5, 0.05), M.wall, x, 0.175, 0);
    put(g, chamferBox(1.1, H + 0.1, 1.3, 0.06), M.wall, x, 0.35 + (H + 0.1) / 2, 0);
    put(g, chamferBox(0.16, H * 0.7, 0.08, 0.02), M.runeGlow, x, H * 0.45, 0.66);
  }
  put(g, chamferBox(W + 2.6, 0.9, 1.6, 0.07), M.wall, 0, H + 0.9, 0);
  put(g, chamferBox(W + 2.8, 0.25, 1.75, 0.05), M.coping, 0, H + 1.45, 0);
  put(g, chamferBox(W * 0.5, 0.45, 0.12, 0.03), M.carved, 0, H + 0.9, 0.82);
  put(g, chamferBox(W + 0.4, 0.12, 1.36, 0.02), M.metal, 0, 0.06, 0, 0, { cast: false });
  const base = mergeStatic(g); base.name = 'gateFrame';
  const doors = new THREE.Group(); doors.name = 'gateDoors'; doors.userData.noMerge = true;
  const leaves = [];
  for (const s of [-1, 1]) {
    const leaf = new THREE.Group(); const lw = W / 2;
    put(leaf, chamferBox(lw - 0.03, H, 0.28, 0.04), M.metalDark, -s * lw / 2, H / 2 + 0.12, 0);
    for (const y of [0.5, H * 0.5, H - 0.4]) put(leaf, chamferBox(lw - 0.1, 0.18, 0.36, 0.03), M.metal, -s * lw / 2, y + 0.12, 0);
    for (let i = 0; i < 3; i++) put(leaf, chamferBox(0.1, H * 0.8, 0.34, 0.02), M.metal, -s * (0.25 + i * (lw - 0.5) / 2), H / 2 + 0.12, 0);
    put(leaf, chamferBox(0.06, H - 0.3, 0.3, 0.01), M.glow, -s * 0.03, H / 2 + 0.12, 0, 0, { cast: false });
    leaf.position.x = s * W / 2; leaves.push({ leaf, s }); doors.add(mergeStatic(leaf));
  }
  const out = new THREE.Group(); out.add(base, doors); out.userData.occluder = true; out.userData.kit = 'gate';
  out.userData.setOpen = (t) => { doors.children.forEach((c, i) => { const s = i === 0 ? -1 : 1; c.position.x = s * W / 2 + s * (W / 2 - 0.1) * t; }); out.userData.isOpen = t > 0.5; };
  // leaves are merged groups positioned at ±W/2; initialise
  doors.children.forEach((c, i) => { c.position.x = (i === 0 ? -1 : 1) * W / 2; });
  out.userData.setOpen(opts.open ? 1 : 0);
  out.userData.colliders = [{ minX: -W / 2 - 1.1, maxX: W / 2 + 1.1, minZ: -0.75, maxZ: 0.75 }];
  return out;
}

// ====================================================================================================
// PROPS
// ====================================================================================================
/** Free-standing brazier with animated fire + practical light marker. opts: height=1.1, light=true */
export function brazier(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const k = (opts.height ?? 1.1) / 1.1;
  put(g, taperBox(0.95, 0.95, 0.62, 0.62, 0.28, 0.05), M.wall, 0, 0, 0);
  put(g, lathe([[0.2, 0], [0.13, 0.1], [0.11, 0.55 * k], [0.18, 0.62 * k]], 8), M.metalDark, 0, 0.28, 0);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2 + 0.3; beam(g, M.metal, [Math.cos(a) * 0.42, 0.28, Math.sin(a) * 0.42], [Math.cos(a) * 0.2, 0.28 + 0.62 * k, Math.sin(a) * 0.2], 0.07, 0.07, 0.015); }
  const y = 0.28 + 0.62 * k;
  put(g, lathe([[0.18, 0], [0.5, 0.18], [0.58, 0.34], [0.53, 0.37]], 8), M.metal, 0, y, 0);
  put(g, lathe([[0, 0], [0.48, 0], [0.48, 0.04]], 8), M.embers, 0, y + 0.27, 0, 0, { cast: false });
  const f = put(g, fireGeo(), M.fire, 0, y + 0.3, 0, rng.range(0, PI), { cast: false, receive: false, s: [0.85, 1.15, 0.85] }); f.renderOrder = 2;
  if (opts.light !== false) lightMarker(g, 0, y + 0.9, 0, { color: theme.fire?.outer || theme.palette.glow, intensity: 6, distance: 8, priority: opts.priority ?? 2 });
  blob(g, M, 0, 0, 0.8);
  const out = finish(g, 'brazier'); out.userData.collider = { x: 0, z: 0, r: 0.5 }; return out;
}

/** Ember conduit: armoured pipe with glowing flow slit, collars and supports, along X. opts: length=4, y=0.5 */
export function emberConduit(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const L = opts.length ?? 4, y = opts.y ?? 0.5, r = opts.radius ?? 0.22;
  put(g, lathe([[r, -L / 2], [r, L / 2]], 8, PI / 8), M.metalDark, 0, y, 0, 0, { rz: PI / 2 });
  put(g, chamferBox(L - 0.2, 0.06, 0.12, 0.01), M.glowFlow, 0, y + r * 0.93, 0, 0, { cast: false });
  const n = Math.max(2, Math.round(L / 1.6));
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + 0.4 + (i * (L - 0.8)) / (n - 1);
    put(g, lathe([[r * 1.3, -0.12], [r * 1.3, 0.12]], 8, PI / 8), M.metal, x, y, 0, 0, { rz: PI / 2 });
    if (opts.supports !== false && y > 0.3) put(g, taperBox(0.5, 0.5, 0.3, 0.3, y - r, 0.03), M.metalDark, x, 0, 0);
  }
  return finish(g, 'emberConduit');
}

/** Broken machinery: cracked housing, leaning gear, bent pipes, exposed glowing core. */
export function machinery(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const s = opts.scale ?? 1;
  const h = put(g, chamferBox(1.7 * s, 1.1 * s, 1.2 * s, 0.06), M.metalDark, 0, 0.55 * s, 0, rng.range(-0.2, 0.2), { rz: 0.04 });
  put(g, chamferBox(1.2 * s, 0.25 * s, 1.3 * s, 0.04), M.metal, 0.05, 1.15 * s, 0, h.rotation.y);
  put(g, chamferBox(0.5 * s, 0.4 * s, 0.05, 0.01), M.glow, 0.2 * s, 0.6 * s, 0.6 * s, h.rotation.y, { cast: false });
  // gear leaning on housing
  const gear = new THREE.Group(); const R = 0.85 * s;
  put(gear, lathe([[R * 0.3, -0.12], [R, -0.12], [R, 0.12], [R * 0.3, 0.12]], 12, 0), M.metal, 0, 0, 0);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; put(gear, chamferBox(0.22 * s, 0.26, 0.24 * s, 0.03), M.metal, Math.cos(a) * (R + 0.08), 0, Math.sin(a) * (R + 0.08), -a); }
  put(gear, lathe([[R * 0.18, -0.2], [R * 0.28, -0.2], [R * 0.28, 0.2], [R * 0.18, 0.2]], 8), M.metalDark, 0, 0, 0);
  gear.rotation.set(PI / 2 - 0.35, 0, 0); gear.position.set(-1.05 * s, R + 0.05, 0.2 * s); g.add(gear);
  // pipes
  beam(g, M.metalDark, [0.7 * s, 0.9 * s, -0.4 * s], [1.6 * s, 0.12, -0.9 * s], 0.22, 0.22, 0.04);
  beam(g, M.metal, [0.5 * s, 1.1 * s, 0.3 * s], [0.9 * s, 1.9 * s, 0.1 * s], 0.14, 0.14, 0.03);
  lightMarker(g, 0.2 * s, 0.8 * s, 0.9 * s, { color: theme.palette.glow, intensity: 2.5, distance: 4, priority: 0 });
  g.add(rubble(theme, rng, { radius: 1.6 * s, count: 6, size: 0.25, noBlob: true, metal: true }));
  blob(g, M, -0.2, 0, 1.6 * s);
  const out = finish(g, 'machinery'); out.userData.collider = { x: 0, z: 0, r: 1.2 * s }; return out;
}

/** Hooded warden statue holding a planted greatsword. opts: height=4.5 */
export function statue(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const H = opts.height ?? 4.5, k = H / 4.5;
  put(g, chamferBox(2.2 * k, 0.45 * k, 2.2 * k, 0.06), M.wall, 0, 0.225 * k, 0);
  put(g, chamferBox(1.9 * k, 0.4 * k, 1.9 * k, 0.05), M.carved, 0, 0.65 * k, 0);
  put(g, chamferBox(2.0 * k, 0.12 * k, 2.0 * k, 0.03), M.coping, 0, 0.9 * k, 0);
  const y0 = 0.96 * k;
  put(g, lathe([[0.85 * k, 0], [0.78 * k, 0.3 * k], [0.55 * k, 1.6 * k], [0.5 * k, 2.3 * k], [0.62 * k, 2.55 * k], [0.3 * k, 2.75 * k]], 10), M.coping, 0, y0, 0);
  for (const s of [-1, 1]) put(g, taperBox(0.55 * k, 0.6 * k, 0.4 * k, 0.5 * k, 0.4 * k, 0.05), M.metal, s * 0.55 * k, y0 + 2.35 * k, 0, 0, { rz: -s * 0.35 });
  const hood = put(g, lathe([[0.0, 0], [0.38 * k, 0.04 * k], [0.42 * k, 0.4 * k], [0.3 * k, 0.72 * k], [0.0, 0.88 * k]], 8), M.coping, 0, y0 + 2.6 * k, -0.05 * k, 0, { rx: 0.15 });
  put(g, chamferBox(0.42 * k, 0.4 * k, 0.1, 0.02), M.grout, 0, y0 + 2.95 * k, 0.33 * k, 0, { cast: false, rx: 0.15 });
  put(g, chamferBox(0.3 * k, 0.04 * k, 0.04, 0.005), M.glow, 0, y0 + 3.0 * k, 0.38 * k, 0, { cast: false, rx: 0.15 });
  void hood;
  // greatsword planted in front, hands on pommel
  const sx = 0, sz = 0.85 * k;
  put(g, chamferBox(0.3 * k, 2.0 * k, 0.08 * k, 0.02), M.metal, sx, y0 + 0.95 * k, sz);
  put(g, chamferBox(0.9 * k, 0.12 * k, 0.16 * k, 0.03), M.metal, sx, y0 + 2.0 * k, sz);
  put(g, chamferBox(0.1 * k, 0.4 * k, 0.1 * k, 0.02), M.metalDark, sx, y0 + 2.25 * k, sz);
  put(g, chamferBox(0.42 * k, 0.24 * k, 0.26 * k, 0.04), M.coping, sx, y0 + 2.45 * k, sz - 0.05);
  for (const s of [-1, 1]) beam(g, M.coping, [s * 0.6 * k, y0 + 2.25 * k, 0.1 * k], [s * 0.12 * k, y0 + 2.42 * k, sz - 0.1 * k], 0.24 * k, 0.24 * k, 0.04);
  blob(g, M, 0, 0, 1.6 * k);
  const out = finish(g, 'statue', { occluder: true }); out.userData.collider = { x: 0, z: 0, r: 1.15 * k }; return out;
}

/** Monolith: tapered rune slab with glowing inscription. opts: height=3.5 */
export function monolith(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const H = opts.height ?? 3.5;
  put(g, chamferBox(1.8, 0.3, 1.2, 0.05), M.wall, 0, 0.15, 0);
  put(g, taperBox(1.3, 0.75, 0.95, 0.55, H, 0.06), M.carved, 0, 0.3, 0, 0, { rz: rng.range(-0.03, 0.03) });
  put(g, taperBox(0.3, 0.06, 0.22, 0.06, H * 0.7, 0.01), M.runeGlow, 0, 0.6, 0.34, 0, { rx: -0.03 });
  put(g, taperBox(1.0, 0.6, 0.7, 0.45, 0.25, 0.04), M.coping, 0, 0.3 + H, 0);
  blob(g, M, 0, 0, 1.3);
  const out = finish(g, 'monolith', { occluder: H > 2.5 }); out.userData.collider = { x: 0, z: 0, r: 0.8 }; return out;
}

/** Rubble cluster (irregular hull chunks sunk into the floor). opts: radius=1, count=8, size=0.4, metal */
export function rubble(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const R = opts.radius ?? 1, n = opts.count ?? 8, S = opts.size ?? 0.4;
  for (let i = 0; i < n; i++) {
    const s = S * rng.range(0.4, 1.0) * (i === 0 ? 1.4 : 1); const pts = [];
    for (let j = 0; j < 9; j++) pts.push(new THREE.Vector3(rng.range(-1, 1) * s, rng.range(-0.6, 0.6) * s * 0.8, rng.range(-1, 1) * s));
    const a = rng.range(0, PI * 2), d = Math.sqrt(rng.next()) * R;
    const mat = opts.metal && rng.chance(0.35) ? M.metalDark : (rng.chance(0.7) ? M.wall : M.coping);
    put(g, hull(pts), mat, Math.cos(a) * d, s * 0.25, Math.sin(a) * d, rng.range(0, PI));
  }
  if (!opts.noBlob) blob(g, M, 0, 0, R * 1.1, 0.4);
  return finish(g, 'rubble');
}

/** Console / lectern terminal with animated screen. */
export function consoleProp(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group();
  put(g, taperBox(1.2, 0.8, 0.9, 0.55, 0.9, 0.05), M.metalDark, 0, 0, 0);
  const top = put(g, chamferBox(1.3, 0.12, 0.85, 0.03), M.metal, 0, 1.0, 0.08, 0, { rx: 0.45 });
  const sc = new THREE.PlaneGeometry(1.05, 0.62); const scr = put(g, sc, M.screen, 0, 1.075, 0.09, 0, { rx: -PI / 2 + 0.45, cast: false });
  void top; void scr;
  for (let i = 0; i < 4; i++) put(g, chamferBox(0.08, 0.05, 0.08, 0.01), M.energy, -0.3 + i * 0.2, 0.85, 0.42, 0, { cast: false });
  put(g, chamferBox(0.1, 1.6, 0.1, 0.02), M.metal, 0.55, 0.8, -0.3);
  lightMarker(g, 0, 1.4, 0.6, { color: theme.palette.energy, intensity: 2.0, distance: 4, priority: 0, flicker: false });
  blob(g, M, 0, 0, 0.9);
  const out = finish(g, 'console'); out.userData.collider = { x: 0, z: 0, r: 0.6 }; return out;
}

/** Crystal cluster (Planet 2): pointed hex prisms fanning out of a rock base. opts: radius=0.9, height=1.8, count=7 */
export function crystalCluster(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const R = opts.radius ?? 0.9, Hh = opts.height ?? 1.8, n = opts.count ?? 7;
  g.add(rubble(theme, rng, { radius: R * 0.6, count: 4, size: R * 0.45, noBlob: true }));
  for (let i = 0; i < n; i++) {
    const h = Hh * (i === 0 ? 1 : rng.range(0.35, 0.8)), r = h * rng.range(0.1, 0.14);
    const a = rng.range(0, PI * 2), d = i === 0 ? 0 : rng.range(0.15, R * 0.75);
    const c = put(g, lathe([[r * 0.8, 0], [r, h * 0.08], [r, h * 0.72], [0, h]], 6, rng.range(0, 1), true), M.crystal, Math.cos(a) * d, -0.05, Math.sin(a) * d, 0);
    const tilt = i === 0 ? rng.range(-0.08, 0.08) : rng.range(0.2, 0.6); c.rotation.set(Math.sin(a) * tilt, rng.range(0, PI), -Math.cos(a) * tilt, 'YXZ');
    c.rotation.x = Math.sin(a) * tilt; c.rotation.z = -Math.cos(a) * tilt;
  }
  if (opts.light !== false) lightMarker(g, 0, Hh * 0.6, 0, { color: theme.palette.crystal || theme.palette.energy, intensity: 3, distance: 6, priority: 1, flicker: false });
  blob(g, M, 0, 0, R * 1.2);
  const out = finish(g, 'crystalCluster', { occluder: Hh > 2.5 }); out.userData.collider = { x: 0, z: 0, r: R * 0.7 }; return out;
}

/** Hanging chain from (0,top,0) down `length`. opts: length=4, top=6, link=0.17 */
export function chain(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const L = opts.length ?? 4, top = opts.top ?? 6, ls = opts.link ?? 0.17;
  const lg = boxUV(new THREE.TorusGeometry(ls * 0.62, ls * 0.17, 4, 8).toNonIndexed()); lg.scale(1, 1.35, 1);
  const n = Math.floor(L / ls);
  for (let i = 0; i < n; i++) put(g, lg, M.metalDark, 0, top - i * ls, 0, (i % 2) * PI / 2, { rz: 0, rx: 0, cast: true });
  g.children.forEach((c) => { c.rotation.x = 0; c.rotation.z = PI / 2; c.rotation.order = 'YXZ'; });
  if (opts.weight !== false) put(g, chamferBox(0.35, 0.45, 0.35, 0.05), M.metal, 0, top - n * ls - 0.2, 0);
  return finish(g, 'chain');
}

/** Hanging banner with pole, trim and swallow-tail. opts: height=3.2, width=1.2, top=5 (pole height) */
export function banner(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const H = opts.height ?? 3.2, W = opts.width ?? 1.2, top = opts.top ?? 5;
  put(g, lathe([[0.05, -W / 2 - 0.15], [0.05, W / 2 + 0.15]], 6), M.metal, 0, top, 0.05, 0, { rz: PI / 2 });
  for (const s of [-1, 1]) put(g, chamferBox(0.12, 0.12, 0.12, 0.02), M.metal, s * (W / 2 + 0.18), top, 0.05);
  const cg = new THREE.PlaneGeometry(W, H, 4, 10); const p = cg.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i); const t = (H / 2 - y) / H; // 0 top .. 1 bottom
    let yy = y; if (t > 0.98) yy += (1 - Math.abs(x) / (W / 2)) * H * 0.14; // swallow tail notch
    p.setXYZ(i, x * (1 - t * 0.05), yy, Math.sin(t * 3.0 + x * 1.5) * 0.06 * t + 0.08 * t);
  }
  cg.translate(0, top - H / 2 - 0.05, 0.12); cg.computeVertexNormals();
  const cl = put(g, cg, M.cloth, 0, 0, 0, 0, { cast: true }); void cl;
  put(g, chamferBox(W * 0.9, 0.06, 0.03, 0.005), M.metal, 0, top - 0.35, 0.16, 0, { cast: false });
  put(g, chamferBox(0.08, H * 0.55, 0.02, 0.005), M.metal, 0, top - H * 0.5, 0.2, 0, { cast: false, rx: 0.03 });
  return finish(g, 'banner');
}

// ====================================================================================================
// WALL-FACE DETAIL (for generated rooms). Origin = wall face at floor level; detail projects toward +Z (into the room).
// Rotate so +Z faces the walkable side. All merged per material; none are occluders (they hug the wall).
// ====================================================================================================
/** Framed carved panel. opts: width=1.6, height=1.7, y=0.45 (bottom), runes=false (glowing inscription), guide=true */
export function wallPanel(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const W = opts.width ?? 1.6, H = opts.height ?? 1.7, y0 = opts.y ?? 0.45, D = 0.12;
  put(g, chamferBox(W - 0.2, H - 0.2, 0.08, 0.02), opts.runes ? M.runeGlow : M.wallPanel, 0, y0 + H / 2, 0.04);
  put(g, chamferBox(W, 0.14, D + 0.04, 0.03), M.pilaster, 0, y0 + H - 0.07, D / 2);
  put(g, chamferBox(W + 0.1, 0.16, D + 0.08, 0.03), M.pilaster, 0, y0 + 0.08, D / 2 + 0.02);
  for (const s of [-1, 1]) put(g, chamferBox(0.14, H, D + 0.04, 0.03), M.pilaster, s * (W / 2 - 0.07), y0 + H / 2, D / 2);
  put(g, chamferBox(W - 0.3, 0.05, 0.05, 0.01), M.trim, 0, y0 + H - 0.2, 0.1, 0, { cast: false });
  if (opts.guide !== false) put(g, chamferBox(W - 0.4, 0.035, 0.03, 0.005), M.guide, 0, y0 + 0.2, D + 0.03, 0, { cast: false });
  return finish(g, 'wallPanel');
}

/** Projecting pilaster with base, trim band and capital. opts: height=2.6, width=0.6, depth=0.28 */
export function pilaster(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const H = opts.height ?? 2.6, W = opts.width ?? 0.6, D = opts.depth ?? 0.28;
  put(g, chamferBox(W + 0.16, 0.35, D + 0.14, 0.04), M.pilaster, 0, 0.175, (D + 0.14) / 2);
  put(g, chamferBox(W, H - 0.6, D, 0.05), M.pilaster, 0, 0.35 + (H - 0.6) / 2, D / 2);
  put(g, chamferBox(W + 0.04, 0.1, D + 0.04, 0.015), M.trim, 0, 0.55, D / 2 + 0.02);
  put(g, chamferBox(0.05, (H - 0.6) * 0.55, 0.03, 0.008), M.guide, 0, 0.75 + (H - 0.6) * 0.275, D + 0.015, 0, { cast: false });
  put(g, taperBox(W, D, W + 0.2, D + 0.14, 0.25, 0.03), M.pilaster, 0, H - 0.25, D / 2);
  return finish(g, 'pilaster');
}

/** Shallow niche (blind alcove) with dark back, sill, lintel and an offering (urn or ember bowl). opts: width=1.3, height=2.0, light */
export function alcove(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const W = opts.width ?? 1.3, H = opts.height ?? 2.0, D = 0.4;
  put(g, chamferBox(W, H, 0.04, 0.01), M.grout, 0, 0.3 + H / 2, 0.02, 0, { cast: false });
  for (const s of [-1, 1]) put(g, chamferBox(0.26, H + 0.3, D, 0.04), M.pilaster, s * (W / 2 + 0.13), (H + 0.3) / 2, D / 2);
  put(g, chamferBox(W + 0.72, 0.3, D + 0.08, 0.05), M.pilaster, 0, H + 0.45, D / 2 + 0.02);
  put(g, chamferBox(W + 0.2, 0.3, D + 0.1, 0.04), M.wall, 0, 0.15, D / 2 + 0.05);
  put(g, chamferBox(W + 0.3, 0.06, 0.06, 0.01), M.trim, 0, H + 0.28, D + 0.04, 0, { cast: false });
  const y = 0.3;
  if (opts.offering === 'urn' || (opts.offering === undefined && rng.chance(0.5))) {
    put(g, lathe([[0.12, 0], [0.24, 0.12], [0.26, 0.38], [0.14, 0.58], [0.18, 0.66]], 8), M.metal, 0, y, D * 0.45);
  } else {
    put(g, lathe([[0.1, 0], [0.32, 0.12], [0.36, 0.2]], 8), M.metal, 0, y, D * 0.45);
    put(g, lathe([[0, 0], [0.3, 0], [0.3, 0.03]], 8), M.embers, 0, y + 0.16, D * 0.45, 0, { cast: false });
    if (opts.light) lightMarker(g, 0, y + 0.8, D + 0.4, { color: theme.fire?.outer || theme.palette.glow, intensity: 2.5, distance: 5, priority: 0.5 });
  }
  return finish(g, 'alcove');
}

/** Decorative blind arch surround on a wall face with glowing keystone. opts: width=1.8 (opening), height=2.2 (spring), depth=0.3 */
export function archFrame(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const W = opts.width ?? 1.8, Hs = opts.height ?? 2.2, D = opts.depth ?? 0.3, R = W / 2, P = 0.32;
  put(g, chamferBox(W, Hs + R, 0.04, 0.01), M.grout, 0, (Hs + R) / 2, 0.02, 0, { cast: false });
  for (const s of [-1, 1]) { put(g, chamferBox(P, Hs, D, 0.04), M.pilaster, s * (R + P / 2), Hs / 2, D / 2); put(g, chamferBox(P + 0.08, 0.12, D + 0.06, 0.02), M.trim, s * (R + P / 2), Hs - 0.06, D / 2); }
  const shape = new THREE.Shape(); shape.absarc(0, 0, R + P, 0, PI, false); shape.lineTo(-R, 0); shape.absarc(0, 0, R, PI, 0, true); shape.lineTo(R + P, 0);
  const eg = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: false, curveSegments: 10 }); const ag = boxUV(eg.index ? eg.toNonIndexed() : eg);
  put(g, ag, M.pilaster, 0, Hs, 0);
  put(g, taperBox(0.26, D + 0.04, 0.4, D + 0.04, 0.42, 0.03), M.runeGlow, 0, Hs + R - 0.08, D / 2);
  return finish(g, 'archFrame');
}

/** Wall base trim with an emissive guide line (reads as a route/edge cue). Runs along X. opts: length=2, y=0.18, glow=true */
export function trimStrip(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const L = opts.length ?? 2, y = opts.y ?? 0.18;
  put(g, chamferBox(L, 0.16, 0.08, 0.02), M.trim, 0, y, 0.04, 0, { cast: false });
  if (opts.glow !== false) put(g, chamferBox(L - 0.04, 0.035, 0.03, 0.005), M.guide, 0, y, 0.085, 0, { cast: false });
  return finish(g, 'trimStrip');
}

/** Flush floor sigil inlay (metal rings, spokes, lozenges; optional faint guide ring). opts: radius=1.6, spokes=6, glow=false */
export function floorInlay(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const R = opts.radius ?? 1.6, n = opts.spokes ?? 6;
  const ring = (r0, r1, mat, h = 0.016) => put(g, lathe([[r0, 0], [r1, 0], [r1, h], [r0, h]], 48, 0, false), mat, 0, 0.012 - h, 0, 0, { cast: false });
  ring(R - 0.12, R, M.inlay); ring(R * 0.55 - 0.07, R * 0.55, M.inlay); ring(R * 0.55, R - 0.12, M.carved, 0.008);
  if (opts.glow) ring(R * 0.55 + 0.05, R * 0.55 + 0.09, M.guide, 0.006);
  for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2; put(g, chamferBox(0.08, 0.014, R * 0.45, 0.004), M.inlay, Math.sin(a) * R * 0.775, 0.004, Math.cos(a) * R * 0.775, a, { cast: false }); }
  put(g, chamferBox(R * 0.35, 0.016, R * 0.35, 0.004), M.inlay, 0, 0.004, 0, PI / 4, { cast: false });
  return finish(g, 'floorInlay');
}

/** Flush floor border band along X (metal edge + studs) — frames room edges / walkways. opts: length=2, width=0.3 */
export function border(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const g = new THREE.Group(); const L = opts.length ?? 2, W = opts.width ?? 0.3;
  put(g, chamferBox(L, 0.014, W, 0.004), M.carved, 0, 0.002, 0, 0, { cast: false });
  for (const s of [-1, 1]) put(g, chamferBox(L, 0.018, 0.05, 0.005), M.inlay, 0, 0.004, s * (W / 2 - 0.025), 0, { cast: false });
  for (let x = -L / 2 + 0.5; x < L / 2; x += 1) put(g, chamferBox(0.09, 0.022, 0.09, 0.008), M.inlay, x, 0.006, 0, PI / 4, { cast: false });
  return finish(g, 'border');
}

/**
 * One-call wall-face dressing for a straight wall run along X (face at z=0, room on +Z). opts: length (m, multiple of 2),
 * height (wall height, default 2.6). Places pilasters every 4 m and a panel / alcove / arch between them, plus base trim.
 */
export function wallFace(theme, rng, opts = {}) {
  const L = opts.length ?? 4, H = opts.height ?? 2.6; const g = new THREE.Group(); g.name = 'wallFace';
  const bays = Math.max(1, Math.round(L / 4)); const bw = L / bays;
  for (let i = 0; i <= bays; i++) { const p = pilaster(theme, rng, { height: Math.min(H, 3.2) }); p.position.x = -L / 2 + i * bw; g.add(p); }
  for (let i = 0; i < bays; i++) {
    const x = -L / 2 + (i + 0.5) * bw; const r = rng.next(); let o;
    if (bw < 2.6) o = wallPanel(theme, rng, { width: bw - 0.9, height: Math.min(H - 0.9, 1.5) });
    else if (r < 0.4) o = wallPanel(theme, rng, { width: Math.min(bw - 1.0, 2.0), height: Math.min(H - 0.8, 1.7), runes: rng.chance(0.35) });
    else if (r < 0.7) o = alcove(theme, rng, { width: Math.min(bw - 1.6, 1.3), height: Math.min(H - 0.9, 1.6) });
    else o = archFrame(theme, rng, { width: Math.min(bw - 1.8, 1.6), height: Math.min(H - 1.3, 1.6) });
    o.position.x = x; g.add(o);
  }
  if (opts.trim !== false) { const t = trimStrip(theme, rng, { length: L }); g.add(t); }
  const out = mergeStatic(g); out.name = 'wallFace'; out.userData.kit = 'wallFace'; return out;
}

/** Registry used by the viewer showcase. */
export const KIT = { floorTile, floorField, wall, corner, pillar, arch, stairs, pitEdge, gate, brazier, emberConduit, machinery, statue, monolith, rubble, consoleProp, crystalCluster, chain, banner, wallPanel, pilaster, alcove, archFrame, trimStrip, floorInlay, border, wallFace };
