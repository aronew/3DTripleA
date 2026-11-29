// Fog-of-war minimap state for the UI (pure, no THREE). The scene calls visit(x,z) every few frames.
//   getMapState() → { width, height, cellSize, tiles, seen, rooms:[{id,type,explored,cleared,current,bounds,center,onMain}],
//                     player:{x,z,facing}, currentRoom, markers:[{kind,pos,room}], bossDefeated, revealed }
import { CELL, T, isWalkableTile } from './tiles.js';

export const SIGHT_RADIUS = 9; // metres of corridor/cell reveal around the player

export class MapState {
  constructor(layout) {
    this.layout = layout; this.W = layout.width; this.H = layout.height;
    this.seen = new Uint8Array(this.W * this.H);
    this.explored = new Uint8Array(layout.rooms.length); this.cleared = new Uint8Array(layout.rooms.length);
    this.currentRoom = -1; this.player = { x: 0, z: 0, facing: 0 }; this.revealed = false; this.bossDefeated = false; this.version = 0;
    for (const r of layout.rooms) if (!r.encounter) this.cleared[r.id] = 1;
  }
  /** Room id containing the world point (walkable cells only), or -1. */
  roomAt(x, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); if (cx < 0 || cz < 0 || cx >= this.W || cz >= this.H) return -1;
    return this.layout.cellRoom[cz * this.W + cx];
  }
  revealRoom(id) {
    if (id < 0 || this.explored[id]) return false; this.explored[id] = 1;
    const r = this.layout.rooms[id], { W } = this;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (this.layout.cellRoom[y * W + x] === id) this.seen[y * W + x] = 1;
    this.version++; return true;
  }
  /** Mark around the player; returns the entered room id if it changed, else null. */
  visit(x, z, facing = 0) {
    this.player.x = x; this.player.z = z; this.player.facing = facing;
    const { W, H } = this; const rc = Math.ceil(SIGHT_RADIUS / CELL); const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let y = Math.max(0, cz - rc); y <= Math.min(H - 1, cz + rc); y++) for (let xx = Math.max(0, cx - rc); xx <= Math.min(W - 1, cx + rc); xx++) {
      const i = y * W + xx; if (this.seen[i]) continue;
      const dx = (xx + 0.5) * CELL - x, dz = (y + 0.5) * CELL - z; if (dx * dx + dz * dz <= SIGHT_RADIUS * SIGHT_RADIUS) { this.seen[i] = 1; this.version++; }
    }
    const id = this.roomAt(x, z); if (id === this.currentRoom) return null;
    this.currentRoom = id; this.revealRoom(id); this.version++; return id;
  }
  setCleared(id) { if (id >= 0 && !this.cleared[id]) { this.cleared[id] = 1; this.version++; } }
  revealAll() { this.seen.fill(1); this.explored.fill(1); this.revealed = true; this.version++; }
  exploredFraction() { let n = 0; for (const e of this.explored) n += e; return n / this.explored.length; }
  getMapState() {
    const L = this.layout;
    const knownRoom = (id) => this.explored[id] === 1;
    return {
      version: this.version, width: this.W, height: this.H, cellSize: CELL, tiles: L.tiles, seen: this.seen, planet: L.planet,
      rooms: L.rooms.map((r) => ({ id: r.id, type: r.type, name: r.name, onMain: r.onMain, explored: knownRoom(r.id), cleared: !!this.cleared[r.id], current: r.id === this.currentRoom, bounds: r.bounds, center: r.center })),
      player: { ...this.player }, currentRoom: this.currentRoom, bossRoom: L.bossRoom, exitRoom: L.exitRoom, bossDefeated: this.bossDefeated, revealed: this.revealed,
      markers: [
        ...L.rewards.filter((w) => knownRoom(w.room)).map((w) => ({ kind: w.kind, pos: w.pos, room: w.room })),
        ...(knownRoom(L.exitRoom) && L.rooms[L.exitRoom].portal ? [{ kind: 'portal', pos: L.rooms[L.exitRoom].portal.pos, room: L.exitRoom }] : []),
      ],
    };
  }
}
/** Tile classes for a simple map renderer: 0 hidden, 1 floor, 2 wall, 3 pit, 4 hazard, 5 door. */
export function mapCellClass(state, i) {
  if (!state.seen[i]) return 0; const t = state.tiles[i];
  if (t === T.WALL || t === T.PILLAR || t === T.BREAKABLE) return 2; if (t === T.PIT) return 3; if (t === T.HAZARD) return 4; if (t === T.DOOR) return 5;
  return isWalkableTile(t) ? 1 : 0;
}
