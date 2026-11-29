// Character material library (owner: B).
// - Palette-driven specs (ART_SPEC tokens), procedural surface textures shared via textures.js cache.
// - One onBeforeCompile hook (shared function => shared GPU programs) adds:
//     * fresnel rim term (uRim rgb + strength, uRimPow) for silhouette separation on dark floors,
//     * per-rig hit tint (uTint rgb + amount) applied to the final colour,
//     * dissolve (uDissolve 0..1) with a hot edge, used by death.
// Each rig owns a RigMaterials instance (material objects are per-rig so tint/dissolve are per-character,
// while textures and compiled programs are shared).
import * as THREE from 'three';
import { getSurfaceTextures, getRuneTexture } from './textures.js';

export const PALETTE = {
  obsidian: 0x1c1e24, obsidianHi: 0x2a2d34, bronze: 0x9a7348, bronzeDark: 0x5b4a3a, iron: 0x3c3f44,
  cyan: 0x3fe3ff, orange: 0xff7a1a, crimson: 0xd2243a,
};

/** Material specs. tex = surface texture kind, uv = texture tiles per metre multiplier. */
export const MAT_SPECS = {
  cloth: { color: 0x5a5f6c, rough: 0.92, metal: 0, tex: 'cloth', side: THREE.DoubleSide },
  // Warden cloak: cool slate-blue, a full value step above the warm dark floors (player identity = cool hues)
  cloak: { color: 0x6a86a3, rough: 0.88, metal: 0, tex: 'cloth', side: THREE.DoubleSide },
  clothLight: { color: 0x55524c, rough: 0.9, metal: 0, tex: 'cloth', side: THREE.DoubleSide },
  crimson: { color: 0x8e1b2a, rough: 0.85, metal: 0, tex: 'cloth', side: THREE.DoubleSide },
  sash: { color: 0xa81f31, rough: 0.8, metal: 0, tex: 'cloth', side: THREE.DoubleSide, emissive: PALETTE.crimson, ei: 1.6, emissiveMapFromAlbedo: true },
  leather: { color: 0x6e5240, rough: 0.6, metal: 0, tex: 'leather' },
  leatherDark: { color: 0x3a2f28, rough: 0.65, metal: 0, tex: 'leather' },
  bronze: { color: 0xc09058, rough: 0.38, metal: 0.45, tex: 'metal' },
  bronzeDark: { color: 0x8a6a48, rough: 0.45, metal: 0.45, tex: 'metal' },
  iron: { color: 0x5c6068, rough: 0.42, metal: 0.45, tex: 'metal' },
  ironDark: { color: 0x3a3d44, rough: 0.5, metal: 0.4, tex: 'metal' },
  obsidian: { color: 0x1f2128, rough: 0.32, metal: 0.15, tex: 'stone' },
  stone: { color: 0x3a3a3e, rough: 0.85, metal: 0, tex: 'stone' },
  chitin: { color: 0x2a2224, rough: 0.45, metal: 0.1, tex: 'chitin' },
  flesh: { color: 0x4a2a2a, rough: 0.55, metal: 0, tex: 'chitin' },
  void: { color: 0x040406, rough: 1, metal: 0, rim: 0 },
  // emissives (colour = black base, emissive drives bloom)
  runeCyan: { color: 0x0a2a33, emissive: PALETTE.cyan, ei: 4.0, rough: 0.4, metal: 0, rune: true, rim: 0 },
  glowCyan: { color: 0x000000, emissive: PALETTE.cyan, ei: 4.0, rough: 0.5, metal: 0, rim: 0 },
  glowOrange: { color: 0x1a0800, emissive: PALETTE.orange, ei: 4, rough: 0.5, metal: 0, rim: 0 },
  glowCrimson: { color: 0x1a0204, emissive: 0xff1a30, ei: 5, rough: 0.5, metal: 0, rim: 0 },
  // enemy threat family: hot red / crimson-magenta, distinct from hazard orange (lava, braziers) and player cyan
  glowThreat: { color: 0x200004, emissive: 0xff2a3c, ei: 4.2, rough: 0.5, metal: 0, rim: 0 },
  glowThreatHot: { color: 0x200008, emissive: 0xff3a5a, ei: 5.5, rough: 0.4, metal: 0, rim: 0 },
  glowVoid: { color: 0x0a0418, emissive: 0x9b5cff, ei: 4, rough: 0.4, metal: 0, rim: 0 },
  moltenEdge: { color: 0x2a0c00, emissive: 0xff8a2a, ei: 3.5, rough: 0.3, metal: 0.2, rim: 0 },
  crystal: { color: 0x3a0610, emissive: 0xff2244, ei: 2.5, rough: 0.15, metal: 0.1, rim: 0.6 },
};

const RIM_COOL = new THREE.Color(0x8fb8d8);
const WHITE = new THREE.Color(0xffffff);

// One shared hook => identical customProgramCacheKey => one compiled program per material variant.
function charOnBeforeCompile(shader) {
  const u = this.userData;
  shader.uniforms.uRim = u.uRim; shader.uniforms.uRimPow = u.uRimPow; shader.uniforms.uTint = u.uTint; shader.uniforms.uDissolve = u.uDissolve;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCharPos;')
    .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvCharPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
uniform vec4 uRim; uniform float uRimPow; uniform vec4 uTint; uniform float uDissolve; varying vec3 vCharPos;
float chHash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float chNoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(chHash(i),chHash(i+vec3(1,0,0)),f.x),mix(chHash(i+vec3(0,1,0)),chHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(chHash(i+vec3(0,0,1)),chHash(i+vec3(1,0,1)),f.x),mix(chHash(i+vec3(0,1,1)),chHash(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float chDis = 0.0;
if (uDissolve > 0.0) { float n = chNoise(vCharPos*9.0)*0.7 + chNoise(vCharPos*23.0)*0.3; chDis = n - uDissolve*1.1 + 0.05; if (chDis < 0.0) discard; }`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 chV = normalize(vViewPosition); float chF = pow(1.0 - clamp(abs(dot(normal, chV)), 0.0, 1.0), uRimPow);
  totalEmissiveRadiance += uRim.rgb * (chF * uRim.a);
  if (uDissolve > 0.0) totalEmissiveRadiance += vec3(4.0,1.4,0.3) * (1.0 - smoothstep(0.0, 0.06, chDis)); }`)
    .replace('#include <opaque_fragment>', `{ vec3 chV2 = normalize(vViewPosition); float chF2 = 1.0 - clamp(abs(dot(normal, chV2)), 0.0, 1.0);
  outgoingLight += uTint.rgb * uTint.a * (0.03 + 2.2 * chF2 * chF2 * chF2); }
#include <opaque_fragment>`);
}

/** Install rim/tint/dissolve hook on any MeshStandard/Physical material. */
export function applyCharacterShading(mat, { rim = 0.35, rimColor = RIM_COOL, rimPow = 3.0 } = {}) {
  const c = new THREE.Color(rimColor);
  mat.userData.uRim = { value: new THREE.Vector4(c.r, c.g, c.b, rim) };
  mat.userData.uRimPow = { value: rimPow };
  mat.userData.uTint = { value: new THREE.Vector4(1, 1, 1, 0) };
  mat.userData.uDissolve = { value: 0 };
  mat.onBeforeCompile = charOnBeforeCompile;
  return mat;
}

export function makeMaterial(spec, opts = {}) {
  const s = typeof spec === 'string' ? MAT_SPECS[spec] : spec;
  const m = new THREE.MeshStandardMaterial({ color: s.color, roughness: s.rough ?? 0.7, metalness: s.metal ?? 0, side: s.side ?? THREE.FrontSide });
  if (s.emissive !== undefined) { m.emissive = new THREE.Color(s.emissive); m.emissiveIntensity = s.ei ?? 1; }
  const t = s.tex ? getSurfaceTextures(s.tex) : null;
  if (t) { m.map = t.map; m.roughnessMap = t.roughnessMap; m.normalMap = t.normalMap; m.normalScale.set(0.8, 0.8); }
  if (s.rune) { const r = getRuneTexture(); if (r) m.emissiveMap = r; }
  if (s.emissiveMapFromAlbedo && t) m.emissiveMap = t.map;
  applyCharacterShading(m, { rim: s.rim ?? opts.rim ?? 0.5, rimColor: opts.rimColor ?? RIM_COOL, rimPow: opts.rimPow ?? 2.6 });
  m.name = 'char_' + (typeof spec === 'string' ? spec : 'custom');
  return m;
}

/** Per-rig material set. get(key) creates lazily; tint/dissolve apply to all. */
export class RigMaterials {
  constructor(opts = {}) { this.opts = opts; this.mats = new Map(); this._tint = new THREE.Color(); }
  get(key) { let m = this.mats.get(key); if (!m) { m = makeMaterial(key, this.opts); this.mats.set(key, m); } return m; }
  /** Write the flash uniform (rgb premultiplied white-hot, amount 0..1). */
  setTint(color, amount) { this._tint.set(color).lerp(WHITE, 0.6); for (const m of this.mats.values()) m.userData.uTint.value.set(this._tint.r, this._tint.g, this._tint.b, amount); }
  setDissolve(a) { for (const m of this.mats.values()) m.userData.uDissolve.value = a; }
  setRim(color, strength) { const c = new THREE.Color(color); for (const [k, m] of this.mats) if ((MAT_SPECS[k]?.rim ?? 1) > 0) m.userData.uRim.value.set(c.r, c.g, c.b, strength); }
  dispose() { for (const m of this.mats.values()) m.dispose(); this.mats.clear(); }
}

// Shared (non-tinted) materials for static props such as weapons: one instance per key for the page.
const shared = new Map();
export function sharedMaterial(key) { let m = shared.get(key); if (!m) { m = makeMaterial(key); shared.set(key, m); } return m; }
