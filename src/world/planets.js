// Planet configuration for the dungeon generator + scene. Pure data.
// enemyPool ids are consumed by the EncounterDirector (owner C); palette/theme ids by the env kit (owner D).
export const PLANETS = {
  kharon: {
    id: 'kharon', index: 1, name: 'Cinder Vault of Kharon-7', theme: 'kharon', palette: 'kharon',
    // template-id weight multipliers on top of the template's base weight
    templateWeights: { arena_square: 1.2, hall_pillared: 1.4, arena_long: 1.3, arena_ring: 1.0, arena_octagon: 1.0, arena_split: 0.8, arena_cross: 1.0, arena_lshape: 1.0, bridge_chasm: 1.2, corridor_straight: 1.0, corridor_bend: 1.0, junction: 0.8 },
    size: { mainBase: 6, mainPerDepth: 1.5, mainMax: 12, branchBase: 2, corridorChance: 0.3 },
    tileHazard: { id: 'lava_vent', element: 'ember', dps: 12, status: { id: 'burn', stacks: 1, duration: 2 }, chance: 0.75, color: 0xff6a12 },
    pointHazards: [{ id: 'forge_hammer', element: 'physical', radius: 1.6, period: 3.2, damage: 28, perRoom: [0, 2] }],
    pitColor: 0xff5a10,
    encounter: { baseBudget: 6, perDepth: 0.35, perRoom: 0.12 },
    // ids match C's ENEMY_DEFS (src/game/enemies/defs.js)
    enemyPool: [
      { id: 'husk', weight: 5, cost: 1, minDepth: 1 },
      { id: 'warden_spitter', weight: 3, cost: 2, minDepth: 1 },
      { id: 'swarmling', weight: 3, cost: 0.5, minDepth: 1 },
      { id: 'sentinel', weight: 2, cost: 3, minDepth: 1 },
      { id: 'brute', weight: 1.2, cost: 5, minDepth: 2 },
    ],
    eliteIds: ['brute', 'sentinel'], bossId: 'anvil_sovereign', bossName: 'The Anvil Sovereign',
    props: ['forge_priest_shrine', 'anvil_altar', 'slag_heap', 'chain_brazier', 'broken_hammer', 'ingot_stack'],
    landmarks: ['forge_idol', 'magma_conduit_column'],
    light: { color: 0xff8a3a, intensity: 3.2, distance: 9 },
    fog: { color: 0x120806, density: 0.018 },
  },
  ilyth: {
    id: 'ilyth', index: 2, name: 'Glasswater Necropolis of Ilyth', theme: 'ilyth', palette: 'ilyth',
    templateWeights: { arena_ring: 1.5, arena_split: 1.4, bridge_chasm: 1.6, arena_octagon: 1.2, arena_cross: 1.1, hall_pillared: 0.8, arena_long: 0.9, arena_square: 1.0, arena_lshape: 0.9, corridor_straight: 1.0, corridor_bend: 1.0, junction: 1.0 },
    size: { mainBase: 6, mainPerDepth: 1.5, mainMax: 12, branchBase: 2, corridorChance: 0.3 },
    tileHazard: { id: 'shock_pool', element: 'arc', dps: 9, status: { id: 'shock', stacks: 1, duration: 1.5 }, chance: 0.8, color: 0x3fe3ff },
    pointHazards: [{ id: 'arc_pylon', element: 'arc', radius: 3.0, period: 4.0, damage: 18, perRoom: [0, 2] }],
    pitColor: 0x2fd0ff,
    encounter: { baseBudget: 6, perDepth: 0.35, perRoom: 0.12 },
    enemyPool: [
      { id: 'drowned_husk', weight: 4, cost: 1, minDepth: 1 },
      { id: 'tide_caster', weight: 2, cost: 2, minDepth: 1 },
      { id: 'shell_brute', weight: 1, cost: 4, minDepth: 1 },
      { id: 'glass_mite', weight: 3, cost: 0.5, minDepth: 1 },
    ],
    eliteIds: ['shell_brute'], bossId: 'choir_leviathan', bossName: 'The Choir Leviathan',
    props: ['drowned_choir_statue', 'crystal_cluster', 'bone_reliquary', 'tide_lantern', 'cracked_sarcophagus', 'coral_censer'],
    landmarks: ['choir_monolith', 'crystal_spire'],
    light: { color: 0x4fe6ff, intensity: 2.8, distance: 9 },
    fog: { color: 0x04101a, density: 0.02 },
  },
  varn: {
    id: 'varn', index: 3, name: 'Hollow Sun Archive of Varn', theme: 'varn', palette: 'varn',
    templateWeights: { hall_pillared: 1.6, arena_long: 1.4, arena_lshape: 1.3, arena_cross: 1.2, arena_square: 1.0, arena_octagon: 1.0, arena_ring: 0.8, arena_split: 0.9, bridge_chasm: 0.8, corridor_straight: 1.2, corridor_bend: 1.2, junction: 1.0 },
    size: { mainBase: 6, mainPerDepth: 1.5, mainMax: 12, branchBase: 3, corridorChance: 0.3 },
    tileHazard: { id: 'corrosion_fog', element: 'void', dps: 7, status: { id: 'corrode', stacks: 1, duration: 3 }, chance: 0.7, color: 0x9a3cff },
    pointHazards: [{ id: 'gravity_well', element: 'void', radius: 3.5, period: 5.0, damage: 10, pull: 4, perRoom: [0, 1] }],
    pitColor: 0xb048ff,
    encounter: { baseBudget: 6, perDepth: 0.35, perRoom: 0.12 },
    enemyPool: [
      { id: 'ink_husk', weight: 4, cost: 1, minDepth: 1 },
      { id: 'void_scribe', weight: 2, cost: 2, minDepth: 1 },
      { id: 'tome_brute', weight: 1, cost: 4, minDepth: 1 },
      { id: 'glyph_mite', weight: 3, cost: 0.5, minDepth: 1 },
    ],
    eliteIds: ['tome_brute'], bossId: 'eclipsed_archivist', bossName: 'The Eclipsed Archivist',
    props: ['burnt_archive_stack', 'gilded_lectern', 'eclipse_orrery', 'scroll_drift', 'toppled_bookcase', 'void_censer'],
    landmarks: ['hollow_sun_orrery', 'archive_obelisk'],
    light: { color: 0xffc46a, intensity: 2.8, distance: 9 },
    fog: { color: 0x0a0612, density: 0.02 },
  },
};
export const PLANET_IDS = Object.keys(PLANETS);
export function getPlanet(id) { return PLANETS[id] || PLANETS.kharon; }
