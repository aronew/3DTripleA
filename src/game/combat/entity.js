// Base entity factory implementing the Entity contract (docs/ARCHITECTURE.md). Enemies (owner C) may use
// this or provide their own object with the same fields; GameWorld only relies on the contract.
import * as THREE from 'three';
import { initCombatant, applyHit } from './damage.js';

let nextId = 1;
export function newEntityId() { return nextId++; }

/**
 * @param {object} o  { kind, team, x, z, radius, facing, mass, hp, maxPoise, armor, resist, rig, root }
 */
export function createEntity(o = {}) {
  const e = {
    id: newEntityId(), kind: o.kind || 'enemy', team: o.team || (o.kind === 'player' ? 'player' : 'enemy'), type: o.type || o.kind || 'entity',
    pos: new THREE.Vector3(o.x || 0, 0, o.z || 0), vel: new THREE.Vector3(), knock: new THREE.Vector3(),
    radius: o.radius ?? 0.45, facing: o.facing || 0, mass: o.mass ?? 1,
    alive: true, invulnerable: false, superArmor: false, rig: o.rig || null, root: o.root || o.rig?.root || null,
    hitReact: null, flashT: 0, worldManaged: true, ghost: false, pushable: o.pushable !== false, solidToChars: o.solidToChars !== false,
    staggerTime: o.staggerTime,
    takeHit(hit) { return applyHit(this, hit); },
  };
  initCombatant(e, { hp: o.hp ?? 100, maxPoise: o.maxPoise ?? 40, armor: o.armor ?? 0, resist: o.resist, mass: e.mass });
  return e;
}
