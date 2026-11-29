// Public API of the character art package (owner: B). See README.md in this folder.
export { createHunter } from './hunter.js';
export { createWeaponModel, WEAPON_IDS } from './weapons.js';
export { CharacterRig, HumanoidRig } from './rig/humanoid.js';
export { applyCharacterShading, makeMaterial, PALETTE } from './rig/materials.js';
export { createEnemyModel, ENEMY_TYPES } from './enemies.js';
export { createBossModel, BOSS_TYPES } from './boss.js';
