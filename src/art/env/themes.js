// Planet / location themes (owner D). Pure data + THREE value types; materials are derived lazily by
// getThemeMaterials(theme) (src/art/materials). Lighting is applied by applyLighting(scene, theme) (lighting.js).
//
// Theme shape:
//  id, name, palette{floor,floorAlt,wall,coping,carved,trim,metal,iron,accent,cloth,energy,glow,rim,rune,crystal,haze,
//                    shaft,bg,grout,abyss,void,bone}
//  surfaces{floor,wall,carved,trim,trimMetal,coping}  texture recipes per role (src/art/materials/textures.js)
//  hazard{hot,mid,crust,intensity,crustAmount,speed,scale}   animated fluid in channels / pits
//  fog{color,density}  background
//  lights{key{color,intensity,dir}, rim{color,intensity,dir}, hemi{sky,ground,intensity}, env{...}, practical{...}}
//  exposure, grade{...uniforms for renderer GradeShader}, bloom{strength,radius,threshold}
//  particles{color,color2,count,size,rise,drift,area,height,opacity}
//  landmark: arena background set-piece id
import * as THREE from 'three';

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export const THEMES = {
  /** Cinder Vault of Kharon-7 — collapsed forge-cathedral: obsidian + molten orange, ember haze. */
  kharon: {
    id: 'kharon', name: 'Cinder Vault of Kharon-7',
    palette: {
      floor: '#424349', floorAlt: '#38393f', wall: '#2e2c2e', coping: '#4a4542', panel: '#34313a', pilaster: '#3e3b3c', guide: '#ff7a1a', carved: '#303037', trim: '#7a5f43',
      metal: '#6b5541', iron: '#3c3f44', accent: '#d2243a', cloth: '#7a1424', energy: '#3fe3ff', glow: '#ff7a1a',
      rim: '#ff6412', rune: '#ff6a14', crystal: '#ff9a4a', haze: '#ff4e0a', shaft: '#ffb070', bg: '#07060a', grout: '#050405', abyss: '#030203',
    },
    surfaces: { floor: 'stone', wall: 'masonry', coping: 'capstone', carved: 'runes', trim: 'metal', trimMetal: true },
    hazard: { hot: '#ffa020', mid: '#ff3c06', crust: '#140806', intensity: 2.2, crustAmount: 0.45, speed: 0.2, scale: 0.5 },
    crackGlow: 0.0, runeGlow: 2.4, glowIntensity: 3.4, rimIntensity: 2.6, hazeIntensity: 0.32, shaftIntensity: 0.07,
    fire: { core: '#ffd890', outer: '#ff5a10', intensity: 1.5 },
    background: '#07060a', fog: { color: '#0d0807', density: 0.016 },
    lights: {
      key: { color: '#f2e6d8', intensity: 2.6, dir: [-0.55, 1.0, 0.42] },
      rim: { color: '#7f9ad8', intensity: 1.1, dir: [0.35, 0.55, -1.0] },
      fill: { color: '#3a4a78', intensity: 0.35, dir: [0.8, 0.5, 0.2] },
      hemi: { sky: '#4c4e5c', ground: '#140a06', intensity: 0.5 },
      env: { intensity: 0.55, warm: '#ff7a2a', cool: '#5a7aa8', base: '#0b0a0c' },
      practical: { intensity: 1.0 },
    },
    exposure: 1.05,
    grade: { uVignette: 0.42, uLift: v3(0.012, 0.004, 0.0), uGain: v3(1.04, 0.99, 0.95), uSaturation: 1.06, uContrast: 1.08, uShadowTint: v3(0.02, 0.0, -0.01), uHighTint: v3(0.03, 0.01, -0.02), uGrain: 0.02 },
    bloom: { strength: 0.5, radius: 0.4, threshold: 1.0 },
    particles: { color: '#ff8a2a', color2: '#ffd08a', count: 520, size: 0.09, rise: 0.7, drift: 0.35, height: 9, opacity: 1.0 },
    landmark: 'forgeStatue',
  },
  /** Glasswater Necropolis of Ilyth — drowned crystalline necropolis: deep teal, cyan, pale bone. */
  ilyth: {
    id: 'ilyth', name: 'Glasswater Necropolis of Ilyth',
    palette: {
      floor: '#56625f', floorAlt: '#4a5754', wall: '#3c4a4c', coping: '#7c8078', panel: '#2e4044', pilaster: '#9a9482', guide: '#46e8ff', trimMetal: '#8a8a7a', carved: '#2b3a3e', trim: '#a59d88',
      metal: '#4c5a58', iron: '#2f3a3d', accent: '#2c8f95', cloth: '#5d6f6c', energy: '#3fe3ff', glow: '#2fd8e8',
      rim: '#38e6f0', rune: '#46e8ff', crystal: '#62f2ff', haze: '#1aa8b8', shaft: '#9fe8ff', bg: '#040b0e', grout: '#030708', abyss: '#01080a', bone: '#b0a88f',
    },
    surfaces: { floor: 'stone', wall: 'masonry', carved: 'runes', trim: 'bone', coping: 'capstone', pilaster: 'bone' },
    hazard: { mode: 'water', hot: '#7ff0ff', mid: '#16b4c8', crust: '#05262e', intensity: 1.6, crustAmount: 0.45, speed: 0.12, scale: 0.35 },
    crackGlow: 0.0, runeGlow: 2.0, glowIntensity: 2.8, rimIntensity: 2.4, hazeIntensity: 0.28, crystalGlow: 0.7, shaftIntensity: 0.09,
    fire: { core: '#e8ffff', outer: '#22c8e0', intensity: 1.5 },
    background: '#040b0e', fog: { color: '#05141a', density: 0.02 },
    lights: {
      key: { color: '#cdeaff', intensity: 1.45, dir: [-0.5, 1.0, 0.35] },
      rim: { color: '#7af6ea', intensity: 1.0, dir: [0.4, 0.5, -1.0] },
      fill: { color: '#1e4a5a', intensity: 0.35, dir: [0.8, 0.5, 0.2] },
      hemi: { sky: '#3a6a74', ground: '#06100f', intensity: 0.6 },
      env: { intensity: 0.6, warm: '#2ad8e8', cool: '#9ab8d0', base: '#061012' },
      practical: { intensity: 1.0 },
    },
    exposure: 1.0,
    grade: { uVignette: 0.4, uLift: v3(0.0, 0.008, 0.012), uGain: v3(0.96, 1.01, 1.04), uSaturation: 1.04, uContrast: 1.06, uShadowTint: v3(-0.01, 0.006, 0.014), uHighTint: v3(0.0, 0.01, 0.01), uGrain: 0.02 },
    bloom: { strength: 0.6, radius: 0.5, threshold: 1.0 },
    particles: { color: '#7ff6ff', color2: '#d0fff4', count: 420, size: 0.07, rise: 0.25, drift: 0.25, height: 8, opacity: 0.8 },
    landmark: 'crystalSpire',
  },
  /** Hollow Sun Archive of Varn — Dyson-ruin library in eclipse: black-violet, gold leaf, crimson accents. */
  varn: {
    id: 'varn', name: 'Hollow Sun Archive of Varn',
    palette: {
      floor: '#5a5064', floorAlt: '#4c4356', wall: '#2a2230', coping: '#3a3040', panel: '#221c2a', pilaster: '#3a3042', guide: '#ffc060', carved: '#2a2331', trim: '#ffffff',
      metal: '#8a6a3a', iron: '#2f2a36', accent: '#d2243a', cloth: '#8a1628', energy: '#3fe3ff', glow: '#e0304a',
      rim: '#ff3a5a', rune: '#ffc060', crystal: '#b070ff', haze: '#7a2aa8', shaft: '#ffd890', bg: '#06040a', grout: '#040306', abyss: '#020104', void: '#15101c',
    },
    surfaces: { floor: 'stone', wall: 'masonry', coping: 'capstone', carved: 'runes', trim: 'gold', trimMetal: true },
    hazard: { hot: '#ff4aa0', mid: '#7018c8', crust: '#07030c', intensity: 2.0, crustAmount: 0.45, speed: 0.1, scale: 0.4 },
    crackGlow: 0.0, runeGlow: 2.2, glowIntensity: 3.0, rimIntensity: 2.4, hazeIntensity: 0.3, crystalGlow: 0.6, shaftIntensity: 0.1,
    fire: { core: '#fff0d0', outer: '#ffa040', intensity: 1.5 },
    background: '#06040a', fog: { color: '#0a0610', density: 0.018 },
    lights: {
      key: { color: '#ffe6b8', intensity: 2.3, dir: [-0.55, 1.0, 0.4] },
      rim: { color: '#a684ff', intensity: 1.1, dir: [0.4, 0.5, -1.0] },
      fill: { color: '#5a46a0', intensity: 0.6, dir: [0.8, 0.5, 0.2] },
      hemi: { sky: '#6a5a86', ground: '#140c1a', intensity: 0.8 },
      env: { intensity: 0.65, warm: '#ffc070', cool: '#7a4ac0', base: '#09060c' },
      practical: { intensity: 1.0 },
    },
    exposure: 1.25,
    grade: { uVignette: 0.45, uLift: v3(0.014, 0.006, 0.022), uGain: v3(1.04, 1.0, 1.02), uSaturation: 1.05, uContrast: 1.02, uShadowTint: v3(0.006, -0.004, 0.016), uHighTint: v3(0.025, 0.012, -0.01), uGrain: 0.022 },
    bloom: { strength: 0.7, radius: 0.5, threshold: 1.0 },
    particles: { color: '#ffcf70', color2: '#b070ff', count: 420, size: 0.07, rise: 0.15, drift: 0.2, height: 9, opacity: 0.85 },
    landmark: 'eclipseRing',
  },
  /** The Last Ember — derelict hub station: dark metal, warm reactor glow, cyan screens. */
  ember: {
    id: 'ember', name: 'The Last Ember',
    palette: {
      floor: '#464b52', floorAlt: '#3a3f46', wall: '#24282e', coping: '#565b62', panel: '#2a2f36', pilaster: '#3a3f46', guide: '#3fe3ff', carved: '#2c3036', trim: '#7a6046',
      metal: '#6b5541', iron: '#3a3e44', accent: '#d2243a', cloth: '#6a2a20', energy: '#3fe3ff', glow: '#ff8a2a',
      rim: '#ffa040', rune: '#3fe3ff', crystal: '#ffb060', haze: '#ff7a2a', shaft: '#cfe4ff', bg: '#05070a', grout: '#040506', abyss: '#020304',
    },
    surfaces: { floor: 'plate', wall: 'plate', carved: 'runes', trim: 'metal', trimMetal: true, coping: 'metal' },
    hazard: { hot: '#ffa830', mid: '#ff5a10', crust: '#100806', intensity: 1.8, crustAmount: 0.45, speed: 0.3, scale: 0.6 },
    crackGlow: 0.0, runeGlow: 1.8, glowIntensity: 3.2, rimIntensity: 2.4, hazeIntensity: 0.25, shaftIntensity: 0.08,
    fire: { core: '#fff6d8', outer: '#ff7a20', intensity: 1.5 },
    background: '#05070a', fog: { color: '#070a0e', density: 0.016 },
    lights: {
      key: { color: '#dce8ff', intensity: 1.4, dir: [-0.5, 1.0, 0.45] },
      rim: { color: '#8fd8ff', intensity: 0.9, dir: [0.4, 0.6, -1.0] },
      fill: { color: '#2a3a58', intensity: 0.35, dir: [0.8, 0.5, 0.2] },
      hemi: { sky: '#46505e', ground: '#120c08', intensity: 0.6 },
      env: { intensity: 0.75, warm: '#ff8a2a', cool: '#3fe3ff', base: '#080a0d' },
      practical: { intensity: 1.0 },
    },
    exposure: 1.05,
    grade: { uVignette: 0.4, uLift: v3(0.004, 0.006, 0.012), uGain: v3(1.02, 1.0, 0.98), uSaturation: 1.03, uContrast: 1.06, uShadowTint: v3(-0.006, 0.0, 0.012), uHighTint: v3(0.025, 0.01, -0.01), uGrain: 0.02 },
    bloom: { strength: 0.6, radius: 0.45, threshold: 1.0 },
    particles: { color: '#ffc080', color2: '#9fe8ff', count: 300, size: 0.05, rise: 0.08, drift: 0.15, height: 7, opacity: 0.7 },
    landmark: 'reactor',
  },
};

/** Theme lookup with fallback (accepts planet ids used elsewhere, e.g. 'kharon-7'). */
export function getTheme(id) {
  if (!id) return THEMES.kharon;
  const k = String(id).toLowerCase();
  return THEMES[k] || Object.values(THEMES).find((t) => k.startsWith(t.id)) || THEMES.kharon;
}
