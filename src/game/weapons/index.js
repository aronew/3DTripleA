// Weapons public API.
export { WEAPONS, SIDEARM, DEFAULT_LOADOUT, attackFrames, firstLight } from './defs.js';
export { createWeaponModel, disposeObject } from './models.js';
export { GUNS, GUN_BASH } from './guns.js';
import { WEAPONS } from './defs.js';
/** Look up any attack def by id across all weapons (lights, heavy variants, specials). */
export function findAttack(id) {
  for (const w of Object.values(WEAPONS)) {
    if (w.attacks[id]) return w.attacks[id];
    for (const v of w.heavy.variants) if (v.id === id) return v;
    if (w.special.attack.id === id) return w.special.attack;
  }
  return null;
}
