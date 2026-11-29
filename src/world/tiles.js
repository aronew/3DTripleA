// Tile codes for the dungeon layout grid (1 cell = 2 m, row index = +Z, col index = +X).
export const CELL = 2;
export const T = Object.freeze({
  VOID: 0,      // outside the dungeon
  FLOOR: 1,
  WALL: 2,
  PIT: 3,       // drop — solid for walking (blocks movement), not for projectiles/sight
  HAZARD: 4,    // walkable, damaging (planet tile hazard: lava vent / shock pool / corrosion fog)
  DOOR: 5,      // doorway (walkable when open; gates lock during combat)
  BREAKABLE: 6, // cracked wall hiding a secret (solid until broken)
  BRIDGE: 7,    // walkable span over a pit
  PILLAR: 8,    // solid column inside a room
});
export const TILE_NAMES = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k.toLowerCase()]));
/** Walkable for the player in normal state (doors open). */
export const isWalkableTile = (t) => t === T.FLOOR || t === T.HAZARD || t === T.DOOR || t === T.BRIDGE;
/** Blocks sight/projectiles. Pits do not. */
export const isOpaqueTile = (t) => t === T.WALL || t === T.BREAKABLE || t === T.PILLAR || t === T.VOID;
export const DIRS = Object.freeze({ N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] });
export const OPPOSITE = Object.freeze({ N: 'S', S: 'N', E: 'W', W: 'E' });
/** Cell centre in world metres (layout origin is world (0,0)). */
export const cellToWorld = (cx, cz) => [cx * CELL + CELL / 2, cz * CELL + CELL / 2];
export const worldToCell = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)];
