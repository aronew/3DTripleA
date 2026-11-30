// Planets 2–3 roster (ids match src/world/planets.js enemyPool / bossId). First pass: re-elemented variants of the
// Planet-1 archetypes, each with one distinct mechanic, plus boss stubs built on the Anvil Sovereign framework.
//   Ilyth (2, arc/Shock): drowned_husk, tide_caster (riptide lanes), shell_brute (frontal shell), glass_mite; boss choir_leviathan
//   Varn  (3, void/Corrode): ink_husk, void_scribe (glyph ring around the target), tome_brute, glyph_mite; boss eclipsed_archivist
import { ENEMY_DEFS, PROJECTILE_DEFS, registerEnemyDef } from './defs.js';
import { BOSS_DEFS } from './boss.js';

const D = Math.PI / 180;
const STATUS_OF = { arc: { id: 'shock', stacks: 1, duration: 2.5 }, void: { id: 'corrode', stacks: 1, duration: 4 } };
const clone = (o) => JSON.parse(JSON.stringify(o));
/** Re-element an archetype: ember/physical hits → element, statuses swapped. */
function variant(baseId, o) {
  const b = clone(ENEMY_DEFS[baseId]); const el = o.element;
  for (const a of b.attacks) {
    if (a.element && (a.element === 'ember' || o.allElement)) a.element = el;
    if (a.status) a.status = { ...STATUS_OF[el] };
    if (a.projectile && o.projectile) { a.projectile = o.projectile; a.shape.width = Math.max(a.shape.width, PROJECTILE_DEFS[o.projectile].radius * 2 + 0.1); }
  }
  const d = { ...b, ...o.def, attacks: [...b.attacks.filter((a) => !(o.drop || []).includes(a.id)), ...(o.extra || [])] };
  d.resist = { ...b.resist, [el]: 0.5, ember: 0 };
  return registerEnemyDef(d);
}

PROJECTILE_DEFS.arc_orb = { id: 'arc_orb', speed: 7.5, radius: 0.34, life: 2.0, damage: 11, element: 'arc', poiseDamage: 5, knockback: 2, hitstop: 0.04, status: STATUS_OF.arc, color: 0x3fe3ff, hitWalls: true, pierce: false, visual: 'arc_bolt' };
PROJECTILE_DEFS.tide_wave = { id: 'tide_wave', speed: 9, radius: 0.6, life: 1.6, damage: 12, element: 'arc', poiseDamage: 10, knockback: 7, hitstop: 0.05, status: STATUS_OF.arc, color: 0x3fe3ff, hitWalls: true, pierce: true, visual: { color: '#3fe3ff', core: '#eaffff', size: 0.7, trail: 0.4, intensity: 3.0, particle: [0.3, 0.85, 1] } };
PROJECTILE_DEFS.void_orb = { id: 'void_orb', speed: 6.0, radius: 0.4, life: 2.6, damage: 11, element: 'void', poiseDamage: 6, knockback: 3, hitstop: 0.04, status: STATUS_OF.void, color: 0x9b4dff, hitWalls: true, pierce: false, visual: 'void_orb' };

const P2 = { planet: [2] }, P3 = { planet: [3] };
// ---- Ilyth
variant('husk', { element: 'arc', allElement: true, def: { ...P2, type: 'drowned_husk', name: 'Drowned Husk', color: 0x3c5a5e, speed: 4.2 } });
variant('warden_spitter', { element: 'arc', projectile: 'arc_orb', def: { ...P2, type: 'tide_caster', name: 'Tide Caster', color: 0x2e4a56 }, drop: ['fan'],
  extra: [{ id: 'riptide', kind: 'projectile', token: 'ranged', range: [3, 12], aim: 0.3, telegraph: 0.65, active: 0.1, recover: 0.8, cooldown: 3.5, needsLOS: true,
    projectile: 'tide_wave', count: 2, spread: 30 * D, shape: { type: 'line', width: 1.3, offset: 0.5 } }] });
variant('brute', { element: 'arc', def: { ...P2, type: 'shell_brute', name: 'Shell Brute', color: 0x2c4048, shield: { arc: 140 * D, damageMult: 0.35, poiseMult: 0.3 } } });
variant('swarmling', { element: 'arc', allElement: true, def: { ...P2, type: 'glass_mite', name: 'Glass Mite', color: 0x5ad0e0, speed: 6.6 } });
// ---- Varn
variant('husk', { element: 'void', allElement: true, def: { ...P3, type: 'ink_husk', name: 'Ink Husk', color: 0x2a1e34 } });
variant('warden_spitter', { element: 'void', projectile: 'void_orb', def: { ...P3, type: 'void_scribe', name: 'Void Scribe', color: 0x2c2040 }, drop: ['mortar'],
  extra: [{ id: 'glyph_ring', kind: 'mortar', ringAround: true, token: 'ranged', range: [4, 13], aim: 0.3, telegraph: 1.0, active: 0.2, recover: 0.7, cooldown: 4.5,
    shape: { type: 'ring', r: 3.4, inner: 1.6 }, damage: 12, element: 'void', poiseDamage: 10, knockback: 3, hitstop: 0.05, status: STATUS_OF.void }] });
variant('brute', { element: 'void', allElement: false, def: { ...P3, type: 'tome_brute', name: 'Tome Brute', color: 0x30243a } });
variant('swarmling', { element: 'void', allElement: true, def: { ...P3, type: 'glyph_mite', name: 'Glyph Mite', color: 0x6a3cff } });

// ---- boss stubs (Anvil Sovereign framework, re-themed elements/minions; bespoke patterns are M3 work)
function themedBoss(type, name, planet, el, minions, color) {
  const b = clone(BOSS_DEFS.anvil_sovereign);
  Object.assign(b, { type, name, planet: [planet], color });
  for (const a of b.attacks) { if (a.element === 'ember') a.element = el; if (a.status) a.status = { ...STATUS_OF[el] }; if (a.ventHit) { a.ventHit.element = el; a.ventHit.status = { ...STATUS_OF[el] }; } if (a.summons) a.summons = a.summons.map((s) => minions[s] || s); }
  b.ring.element = el; b.ring.status = { ...STATUS_OF[el] };
  BOSS_DEFS[type] = b; ENEMY_DEFS[type] = b; return b;
}
themedBoss('choir_leviathan', 'The Choir Leviathan', 2, 'arc', { husk: 'drowned_husk', swarmling: 'glass_mite', warden_spitter: 'tide_caster', mirror_acolyte: 'tide_caster' }, 0x24404a);
themedBoss('eclipsed_archivist', 'The Eclipsed Archivist', 3, 'void', { husk: 'ink_husk', swarmling: 'glyph_mite', warden_spitter: 'void_scribe', mirror_acolyte: 'void_scribe' }, 0x281c38);
