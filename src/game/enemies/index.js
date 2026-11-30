// ASH CIRCUIT — enemies, bosses & encounters (owner C). Public API.
//   ENEMY_DEFS, BOSS_DEFS, PROJECTILE_DEFS, TELEGRAPH_MIN
//   spawnEnemy(world, type, x, z, opts) / spawnBoss(world, type, x, z, opts)
//   new EncounterDirector(world, {planet, depth, intensity, waves, area, room}).start()
//   getEnemySystem(world)  → tokens, telegraphs, hitboxes, projectiles, list, boss, killAll(), setAI(on)
// Scenes: create the GameWorld, then call getEnemySystem(world) once (auto-drives via ctx.events 'fixedTick' when
// ctx.engine exists; otherwise call sys.fixedUpdate(dt) after world.fixedUpdate(dt)). Optionally `await preloadEnemyModels()`.
import { getEnemySystem, EnemySystem } from './system.js';
import { ENEMY_DEFS, PROJECTILE_DEFS, TELEGRAPH_MIN, COLORS, registerEnemyDef, defsFor, scaling } from './defs.js';
import { BOSS_DEFS, AnvilSovereign } from './boss.js';
import './planets.js'; // planets 2–3 roster + boss stubs
import { EncounterDirector, DIRECTOR_DEFAULTS } from './director.js';
import { AttackTokens, TOKEN_CAPS } from './tokens.js';
import { loadModelFactories } from './rig.js';
import { shapeContains } from './shapes.js';

export { ENEMY_DEFS, BOSS_DEFS, PROJECTILE_DEFS, TELEGRAPH_MIN, COLORS, registerEnemyDef, defsFor, scaling };
export { EncounterDirector, DIRECTOR_DEFAULTS, EnemySystem, getEnemySystem, AttackTokens, TOKEN_CAPS, AnvilSovereign, shapeContains };

/** Spawn an enemy immediately (opts.telegraph:true → spawn through a ground telegraph instead; returns the pending record). */
export function spawnEnemy(world, type, x, z, opts = {}) {
  const sys = getEnemySystem(world);
  if (opts.telegraph) return sys.queueSpawn(type, x, z, opts.delay ?? 0.9, opts);
  return sys.spawn(type, x, z, opts);
}
export function spawnBoss(world, type = 'anvil_sovereign', x = 0, z = 0, opts = {}) { return getEnemySystem(world).spawnBoss(type, x, z, opts); }
/** Boss UI snapshot {name,hp,maxHp,phase,stagger,staggered,enraged} or null. */
export function getBossInfo(world) { return world.enemySystem?.boss?.ui?.() ?? null; }
/** Resolve when B's character models are loaded (enemies spawned before are upgraded in place). */
export function preloadEnemyModels() { return loadModelFactories(); }
export function enemyTypes(planet = 1) { return defsFor(planet, 99).map((d) => d.type); }
