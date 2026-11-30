// Maps ctx.meta.playerStats() (src/meta README) onto the player controller. Pure-ish: mutates the player only.
import { PLAYER_TUNING } from './tuning.js';

// Base (common, level-1) weapon damage/attackSpeed in the meta item table → our attack defs are authored at these values.
const META_BASE = { ember_glaive: { damage: 14, attackSpeed: 1.0 }, riftbreaker_hammer: { damage: 26, attackSpeed: 0.72 }, arc_pistol: { damage: 6, attackSpeed: 1.0 },
  // proposed gun bases (need F's item table entries; values = our authored per-shot baselines)
  ember_rifle: { damage: 10, attackSpeed: 1.0 }, scatter_cannon: { damage: 6, attackSpeed: 1.0 }, void_lance: { damage: 4, attackSpeed: 1.0 } };
const ARCHETYPE_TO_WEAPON = { glaive: 'glaive', hammer: 'hammer', rifle: 'rifle', scatter: 'scatter', lance: 'lance', beam: 'lance' };

export const GUN_IDENTITY = Object.freeze({ magSizeMult: 1, reloadSpeed: 1, perfectReloadDamagePct: 0, extraPierce: 0, extraPellets: 0, beamRampMult: 1, heatCapacityMult: 1 });
export function defaultCombatStats() {
  return {
    damageMult: 1, attackSpeed: 1, critChance: null, critDamage: null, poiseDamageMult: 1, heavyChargeSpeed: 1, rangedDamageMult: 1,
    statusDurationMult: 1, elementBonuses: null, vsStatus: null, lifeOnKill: 0, weaponDamage: {}, weaponSpeed: {}, sidearmDamage: 1, sidearmCrit: null, procs: [],
    gun: { ...GUN_IDENTITY },
  };
}

/** Apply a meta stats snapshot. Missing fields keep defaults so partial objects are safe. */
export function applyMetaStats(player, s) {
  if (!s || typeof s !== 'object') return;
  const T = PLAYER_TUNING, st = defaultCombatStats();
  const ratio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
  if (s.maxHp > 0) { player.maxHp = Math.round(s.maxHp); player.hp = Math.max(1, Math.min(player.maxHp, Math.round(player.maxHp * ratio))); }
  if (s.moveSpeed > 0) player.maxSpeed = T.maxSpeed * (s.moveSpeed / 6.0); // meta base 6.0 ↔ our tuned 7 m/s
  if (s.dashCharges > 0) { player.maxDashCharges = Math.max(1, Math.min(4, Math.round(s.dashCharges))); player.dashCharges = Math.min(player.dashCharges, player.maxDashCharges); }
  if (typeof s.armor === 'number') player.armor = s.armor;
  if (s.flaskCharges >= 0 && s.flaskCharges !== undefined) { const add = Math.round(s.flaskCharges) - player.flaskMax; player.flaskMax = Math.round(s.flaskCharges); if (add > 0) player.flasks += add; player.flasks = Math.min(player.flasks, player.flaskMax); }
  if (s.flaskHeal > 0) player.flaskHealFrac = s.flaskHeal;
  for (const k of ['damageMult', 'attackSpeed', 'poiseDamageMult', 'heavyChargeSpeed', 'rangedDamageMult', 'statusDurationMult', 'lifeOnKill']) if (typeof s[k] === 'number') st[k] = s[k];
  if (typeof s.critChance === 'number') st.critChance = s.critChance;
  if (typeof s.critDamage === 'number') st.critDamage = s.critDamage;
  if (s.elementBonuses) st.elementBonuses = s.elementBonuses;
  if (s.vsStatus) st.vsStatus = s.vsStatus;
  const w = s.weapon; if (w && META_BASE[w.baseId]) {
    const id = ARCHETYPE_TO_WEAPON[w.archetype] || null;
    if (id) { st.weaponDamage[id] = (w.damage || META_BASE[w.baseId].damage) / META_BASE[w.baseId].damage; st.weaponSpeed[id] = (w.attackSpeed || 1) / META_BASE[w.baseId].attackSpeed; if (!player._metaWeaponSet && !player.explicitLoadout && player.setWeapon) { player._metaWeaponSet = true; player.setWeapon(id); } }
  }
  const sa = s.sidearm; if (sa && META_BASE[sa.baseId]) { st.sidearmDamage = (sa.damage || 6) / META_BASE[sa.baseId].damage; if (typeof sa.critChance === 'number') st.sidearmCrit = sa.critChance; }
  if (s.gun && typeof s.gun === 'object') for (const k in GUN_IDENTITY) if (typeof s.gun[k] === 'number' && Number.isFinite(s.gun[k])) st.gun[k] = s.gun[k];
  st.procs = Array.isArray(s.procs) ? s.procs : [];
  player.stats = st; player.procs?.setProcs(st.procs);
}
