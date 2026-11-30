// Environment material library (owner D). Materials are built per theme from palette + surface recipes and cached:
// every kit piece of a theme shares the same handful of materials (=> merge/instancing friendly, few programs).
//
//   import { getThemeMaterials, tickMaterials } from '../materials/index.js';
//   const M = getThemeMaterials(THEMES.kharon); M.floor, M.wall, M.metal, M.hazard ...
//
// Roles: floor, floorAlt, floorCracked, floorTrim, wall, wallDeep, coping, carved, runeGlow, wallPanel, pilaster, trim, inlay,
//        guide, metal, metalDark, accent, cloth, energy, glow, rim, embers, energyFlow, glowFlow, hazard, crystal, gold,
//        voidStone, bone, fire, screen, haze, shaft, grout, abyss, blob
import * as THREE from 'three';
import { getSurfaceTextures, getRadialTexture, TILE_M } from './textures.js';
import { patchSurface } from './surface.js';
import { moltenMaterial, fireMaterial, energyFlowMaterial, screenMaterial, hazeMaterial, shaftMaterial, MAT_TIME, tickMaterials } from './shaders.js';

export { MAT_TIME, tickMaterials, moltenMaterial, fireMaterial, energyFlowMaterial, screenMaterial, hazeMaterial, shaftMaterial, patchSurface, getSurfaceTextures };

/**
 * Generic textured PBR surface.
 * spec: { recipe, color, roughness=1, metalness=0, normalScale=1, emissive, emissiveIntensity, emissiveMask (use recipe's
 *         emissive mask), macro, contactAO, topLight, worldUV, envMapIntensity, physical, clearcoat, flatShading }
 */
export function surfaceMaterial(spec) {
  const s = { roughness: 1, metalness: 0, normalScale: 1, macro: 0.18, worldUV: true, ...spec };
  const tex = s.recipe ? getSurfaceTextures(s.recipe) : null;
  const params = {
    color: new THREE.Color(s.color ?? '#ffffff'), roughness: s.roughness, metalness: s.metalness,
    map: tex?.map ?? null, normalMap: tex?.normalMap ?? null, roughnessMap: tex?.ormMap ?? null, metalnessMap: s.metalMap === false ? null : (tex?.ormMap ?? null),
    normalScale: new THREE.Vector2(s.normalScale, s.normalScale), envMapIntensity: s.envMapIntensity ?? 1, flatShading: !!s.flatShading,
  };
  if (s.emissive) { params.emissive = new THREE.Color(s.emissive); params.emissiveIntensity = s.emissiveIntensity ?? 1; if (s.emissiveMask && tex?.emissiveMap) params.emissiveMap = tex.emissiveMap; }
  let m;
  if (s.physical) { m = new THREE.MeshPhysicalMaterial({ ...params, clearcoat: s.clearcoat ?? 0, clearcoatRoughness: s.clearcoatRoughness ?? 0.2, sheen: s.sheen ?? 0, sheenColor: s.sheenColor ? new THREE.Color(s.sheenColor) : undefined }); }
  else m = new THREE.MeshStandardMaterial(params);
  if (tex || s.contactAO || s.macro > 0) patchSurface(m, { worldUV: s.worldUV && !!tex, tile: s.tile ?? TILE_M, macro: s.macro, contactAO: !!s.contactAO, contactHeight: s.contactHeight ?? 0.6, contactMin: s.contactMin ?? 0.45, topLight: s.topLight ?? 0, macroScale: s.macroScale ?? 0.09 });
  m.name = s.name || s.recipe || 'surface';
  return m;
}

const themeCache = new Map();

/** Returns the cached material set for a theme (see roles above). */
export function getThemeMaterials(theme) {
  if (themeCache.has(theme.id)) return themeCache.get(theme.id);
  const P = theme.palette, S = { floor: 'stone', wall: 'stone', carved: 'runes', metal: 'metal', ...theme.surfaces };
  const H = theme.hazard || {};
  const M = {};
  M.floor = surfaceMaterial({ name: 'floor', recipe: S.floor, color: P.floor, normalScale: 0.9, macro: 0.22, envMapIntensity: 0.6 });
  M.floorAlt = surfaceMaterial({ name: 'floorAlt', recipe: S.floor, color: P.floorAlt || P.floor, normalScale: 0.9, macro: 0.22, envMapIntensity: 0.6 });
  M.floorCracked = surfaceMaterial({ name: 'floorCracked', recipe: S.floorCracked || 'stoneCracked', color: P.floor, normalScale: 1.1, macro: 0.22, envMapIntensity: 0.6,
    emissive: theme.crackGlow > 0 ? P.glow : null, emissiveIntensity: theme.crackGlow || 0, emissiveMask: true });
  M.floorTrim = surfaceMaterial({ name: 'floorTrim', recipe: S.trim || S.carved, color: P.trim, normalScale: 1.0, macro: 0.12, envMapIntensity: 0.8, metalness: S.trimMetal ? 1 : 0, roughness: S.trimMetal ? 1 : 0.9 });
  M.wall = surfaceMaterial({ name: 'wall', recipe: S.wall, color: P.wall, normalScale: 1.0, macro: 0.25, contactAO: true, contactMin: 0.5, envMapIntensity: 0.5 });
  M.wallDeep = surfaceMaterial({ name: 'wallDeep', recipe: S.wall, color: P.wall, normalScale: 1.0, macro: 0.25, envMapIntensity: 0.4 }); // below-grade (trenches)
  M.coping = surfaceMaterial({ name: 'coping', recipe: S.coping || S.wall, color: P.coping, normalScale: 0.8, macro: 0.15, topLight: 0.5, envMapIntensity: 0.8 });
  M.carved = surfaceMaterial({ name: 'carved', recipe: S.carved, color: P.carved || P.wall, normalScale: 1.2, macro: 0.2, contactAO: true, contactMin: 0.5, envMapIntensity: 0.5 });
  M.runeGlow = surfaceMaterial({ name: 'runeGlow', recipe: S.carved, color: P.carved || P.wall, normalScale: 1.2, macro: 0.2, contactAO: true, emissive: P.rune || P.glow, emissiveIntensity: theme.runeGlow ?? 2.2, emissiveMask: true, envMapIntensity: 0.5 });
  M.metal = surfaceMaterial({ name: 'metal', recipe: 'metal', color: P.metal, metalness: 1, roughness: 1, normalScale: 0.7, macro: 0.12, contactAO: true, contactMin: 0.55, envMapIntensity: 1.2 });
  M.metalDark = surfaceMaterial({ name: 'metalDark', recipe: S.metalDark || 'metal', color: P.iron, metalness: 1, roughness: 1, normalScale: 0.7, macro: 0.12, contactAO: true, contactMin: 0.55, envMapIntensity: 1.0 });
  M.accent = surfaceMaterial({ name: 'accent', recipe: 'bone', color: P.accent, roughness: 0.85, normalScale: 0.3, macro: 0.1, metalMap: false });
  M.cloth = surfaceMaterial({ name: 'cloth', recipe: 'bone', color: P.cloth || P.accent, roughness: 1, normalScale: 0.4, macro: 0.1, metalMap: false, worldUV: false, physical: true, sheen: 0.6, sheenColor: P.cloth || P.accent });
  M.cloth.side = THREE.DoubleSide;
  M.energy = new THREE.MeshStandardMaterial({ name: 'energy', color: 0x000000, emissive: new THREE.Color(P.energy), emissiveIntensity: theme.energyIntensity ?? 3.0, roughness: 0.4 });
  M.glow = new THREE.MeshStandardMaterial({ name: 'glow', color: 0x000000, emissive: new THREE.Color(P.glow), emissiveIntensity: theme.glowIntensity ?? 3.2, roughness: 0.5 });
  M.rim = new THREE.MeshStandardMaterial({ name: 'rim', color: 0x000000, emissive: new THREE.Color(P.rim || P.glow), emissiveIntensity: theme.rimIntensity ?? 2.4, roughness: 0.5 });
  M.energyFlow = energyFlowMaterial({ color: P.energy, base: 1.2, pulse: 2.4 });
  M.glowFlow = energyFlowMaterial({ color: P.glow, base: 1.6, pulse: 2.2, speed: 1.2, spacing: 2.0 });
  M.hazard = moltenMaterial({ hot: H.hot || '#ffa828', mid: H.mid || P.glow, crust: H.crust || '#120806', intensity: H.intensity ?? 3.2, crustAmount: H.crustAmount ?? 0.52, speed: H.speed ?? 0.22, scale: H.scale ?? 0.55, mode: H.mode || 'lava' });
  // wall-face detailing roles (kit: wallPanel, alcove, archFrame, pilaster, trimStrip, floorInlay, border)
  M.wallPanel = surfaceMaterial({ name: 'wallPanel', recipe: S.panel || 'runes', color: P.panel || P.carved || P.wall, normalScale: 1.3, macro: 0.15, contactAO: true, contactMin: 0.55, envMapIntensity: 0.6 });
  M.pilaster = surfaceMaterial({ name: 'pilaster', recipe: S.pilaster || S.wall, color: P.pilaster || P.coping, normalScale: 1.0, macro: 0.2, contactAO: true, contactMin: 0.5, topLight: 0.35, envMapIntensity: 0.7 });
  M.trim = S.trim === 'gold' ? surfaceMaterial({ name: 'trim', recipe: 'gold', color: '#ffffff', metalness: 1, roughness: 0.8, normalScale: 0.5, macro: 0.08, envMapIntensity: 1.6 })
    : surfaceMaterial({ name: 'trim', recipe: 'metal', color: P.trimMetal || P.metal, metalness: 1, roughness: 0.85, normalScale: 0.5, macro: 0.08, envMapIntensity: 1.5 });
  M.inlay = M.trim;
  // non-emissive, low-value engraved floor inlays (room sigils/circles that must not read as telegraphs)
  M.engraved = surfaceMaterial({ name: 'engraved', recipe: 'runes', color: P.engraved || P.floorAlt || P.floor, normalScale: 1.4, macro: 0.15, envMapIntensity: 0.5 });
  M.inlayDark = surfaceMaterial({ name: 'inlayDark', recipe: 'metal', color: P.iron, metalness: 1, roughness: 0.9, normalScale: 0.5, macro: 0.08, envMapIntensity: 0.8 });
  M.guide = new THREE.MeshStandardMaterial({ name: 'guide', color: 0x000000, emissive: new THREE.Color(P.guide || P.rune || P.glow), emissiveIntensity: theme.guideIntensity ?? 1.3, roughness: 0.5 });
  M.embers = new THREE.MeshStandardMaterial({ name: 'embers', color: 0x000000, emissive: new THREE.Color(theme.fire?.outer || P.glow), emissiveIntensity: 1.4, roughness: 0.9 });
  M.crystal = new THREE.MeshPhysicalMaterial({ name: 'crystal', color: new THREE.Color(P.crystal || P.energy).multiplyScalar(0.35), roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05,
    emissive: new THREE.Color(P.crystal || P.energy), emissiveIntensity: theme.crystalGlow ?? 0.55, flatShading: true, envMapIntensity: 2.0, iridescence: 0.4 });
  M.gold = surfaceMaterial({ name: 'gold', recipe: 'gold', color: '#ffffff', metalness: 1, roughness: 1, normalScale: 0.8, macro: 0.1, contactAO: true, envMapIntensity: 1.4 });
  M.voidStone = surfaceMaterial({ name: 'voidStone', recipe: 'stone', color: P.void || '#120f18', roughness: 0.55, normalScale: 0.6, macro: 0.2, contactAO: true, envMapIntensity: 1.2 });
  M.bone = surfaceMaterial({ name: 'bone', recipe: 'bone', color: P.bone || '#a49a88', normalScale: 1.0, macro: 0.2, contactAO: true });
  M.fire = fireMaterial({ core: theme.fire?.core || '#fff1c4', outer: theme.fire?.outer || P.glow, intensity: theme.fire?.intensity ?? 3.0 });
  M.screen = screenMaterial({ color: P.energy });
  M.haze = hazeMaterial({ color: P.haze || P.glow, intensity: theme.hazeIntensity ?? 0.35 });
  M.shaft = shaftMaterial({ color: P.shaft || P.glow, intensity: theme.shaftIntensity ?? 0.1 });
  M.grout = new THREE.MeshStandardMaterial({ name: 'grout', color: new THREE.Color(P.grout || '#060608'), roughness: 1 });
  M.abyss = new THREE.MeshBasicMaterial({ name: 'abyss', color: new THREE.Color(P.abyss || '#020203') });
  M.blob = new THREE.MeshBasicMaterial({ name: 'blob', color: 0x000000, map: getRadialTexture(), transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
  for (const [k, m] of Object.entries(M)) { m.userData.role = k; m.userData.theme = theme.id; }
  themeCache.set(theme.id, M);
  return M;
}

/** Dispose cached theme materials (textures are shared and kept unless disposeAll). */
export function disposeThemeMaterials(themeId) {
  const ids = themeId ? [themeId] : [...themeCache.keys()];
  for (const id of ids) { const M = themeCache.get(id); if (!M) continue; Object.values(M).forEach((m) => m.dispose()); themeCache.delete(id); }
}
