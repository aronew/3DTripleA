// Layout validation — pure. Used by the generator (re-roll on failure) and by tests.
import { T, CELL, DIRS, isWalkableTile } from './tiles.js';
import { TEMPLATE_BY_ID, variantsOf } from './rooms/index.js';

export const MIN_SPAWN_DIST = 6; // metres
export const PLAYER_SPEED = 6.5; // m/s estimate for traversal time
export const SECONDS_PER_BUDGET = 2.2; // combat time estimate per budget point

/** BFS over walkable tiles. Returns Int32Array of step distance (-1 = unreached). */
export function floodFrom(L, sx, sy, { breakables = false } = {}) {
  const { width: W, height: H, tiles } = L; const dist = new Int32Array(W * H).fill(-1);
  const pass = (t) => isWalkableTile(t) || (breakables && t === T.BREAKABLE);
  const q = new Int32Array(W * H); let qh = 0, qt = 0; const s = sy * W + sx;
  if (!pass(tiles[s])) return dist;
  dist[s] = 0; q[qt++] = s;
  while (qh < qt) {
    const i = q[qh++]; const x = i % W, y = (i / W) | 0; const d = dist[i] + 1;
    if (x > 0 && dist[i - 1] < 0 && pass(tiles[i - 1])) { dist[i - 1] = d; q[qt++] = i - 1; }
    if (x < W - 1 && dist[i + 1] < 0 && pass(tiles[i + 1])) { dist[i + 1] = d; q[qt++] = i + 1; }
    if (y > 0 && dist[i - W] < 0 && pass(tiles[i - W])) { dist[i - W] = d; q[qt++] = i - W; }
    if (y < H - 1 && dist[i + W] < 0 && pass(tiles[i + W])) { dist[i + W] = d; q[qt++] = i + W; }
  }
  return dist;
}

export function findVariant(room) {
  const tpl = TEMPLATE_BY_ID[room.template]; if (!tpl) return null;
  return variantsOf(tpl).find((v) => v.key === room.variant) || null;
}

/** @returns {{ok:boolean, errors:string[], stats:object}} */
export function validateLayout(L, { maxErrors = 20 } = {}) {
  const errors = []; const err = (m) => { if (errors.length < maxErrors) errors.push(m); };
  const { width: W, height: H, tiles, cellRoom, rooms } = L; const at = (x, y) => y * W + x;
  const stats = {};

  // 1. unique start
  const starts = rooms.filter((r) => r.type === 'start');
  if (starts.length !== 1) err(`expected 1 start room, got ${starts.length}`);
  const [sx, sy] = L.start.cell;
  if (!isWalkableTile(tiles[at(sx, sy)]) || cellRoom[at(sx, sy)] !== L.startRoom) err('start cell not walkable / not in start room');

  // 2. no overlaps (re-stamp footprints + corridors)
  const occ = new Int16Array(W * H).fill(-1); let overlaps = 0;
  for (const r of rooms) {
    const v = findVariant(r); if (!v) { err(`room ${r.id}: unknown variant ${r.variant}`); continue; }
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
      if (v.chars[y * v.w + x] === ' ') continue; const X = r.x + x, Y = r.y + y;
      if (X < 0 || Y < 0 || X >= W || Y >= H) { err(`room ${r.id} out of bounds`); continue; }
      if (occ[at(X, Y)] !== -1) overlaps++; occ[at(X, Y)] = r.id;
    }
  }
  for (const c of L.connections) for (const [x, y] of c.corridor) { if (occ[at(x, y)] !== -1) overlaps++; occ[at(x, y)] = c.b; }
  if (overlaps) err(`${overlaps} overlapping cells`);

  // 3. door sockets align & corridors walkable
  for (const c of L.connections) {
    const [dx, dy] = DIRS[c.dir]; const n = c.gap + 1;
    for (let i = 0; i < 2; i++) {
      const a = c.aCells[i], b = c.bCells[i];
      if (b[0] !== a[0] + dx * n || b[1] !== a[1] + dy * n) err(`conn ${c.id}: sockets misaligned`);
    }
    const aT = tiles[at(...c.aCells[0])], bT = tiles[at(...c.bCells[0])];
    if (c.kind === 'secret') { if (aT !== T.BREAKABLE) err(`conn ${c.id}: secret wall not breakable`); }
    else if (aT !== T.DOOR || bT !== T.DOOR) err(`conn ${c.id}: door tiles missing`);
    for (const [x, y, k] of c.corridor) if (k === 'floor' && !isWalkableTile(tiles[at(x, y)])) err(`conn ${c.id}: corridor blocked`);
  }

  // 4. connectivity
  const closed = floodFrom(L, sx, sy, { breakables: false });
  const open = floodFrom(L, sx, sy, { breakables: true });
  const reachedRoom = new Uint8Array(rooms.length), reachedOpen = new Uint8Array(rooms.length);
  let islands = 0, walkable = 0;
  for (let i = 0; i < W * H; i++) {
    if (!isWalkableTile(tiles[i])) continue; walkable++;
    const r = cellRoom[i];
    if (closed[i] >= 0 && r >= 0) reachedRoom[r] = 1;
    if (open[i] >= 0 && r >= 0) reachedOpen[r] = 1;
    if (open[i] < 0) islands++;
  }
  if (islands) err(`${islands} walkable cells unreachable (floor islands)`);
  for (const r of rooms) {
    if (r.type === 'secret') { if (reachedRoom[r.id]) err(`secret room ${r.id} reachable without breaking wall`); if (!reachedOpen[r.id]) err(`secret room ${r.id} unreachable`); }
    else if (!reachedRoom[r.id]) err(`room ${r.id} (${r.type}) unreachable`);
  }

  // 5. rewards reachable
  for (const rw of L.rewards) {
    const i = at(rw.cell[0], rw.cell[1]); const inSecret = rooms[rw.room]?.type === 'secret';
    if (!isWalkableTile(tiles[i])) err(`reward ${rw.kind} on non-walkable cell`);
    else if ((inSecret ? open[i] : closed[i]) < 0) err(`reward ${rw.kind} in room ${rw.room} unreachable`);
  }

  // 6. boss last on main path; exit annex only behind boss
  const mp = L.mainPath; if (mp[mp.length - 1] !== L.bossRoom || rooms[L.bossRoom]?.type !== 'boss') err('boss room is not last on main path');
  if (mp[0] !== L.startRoom) err('main path does not begin at start');
  if (rooms.filter((r) => r.type === 'boss').length !== 1) err('expected exactly one boss room');
  for (let i = 1; i < mp.length; i++) if (!L.connections.some((c) => (c.a === mp[i - 1] && c.b === mp[i]) || (c.b === mp[i - 1] && c.a === mp[i]))) err(`main path gap ${mp[i - 1]}→${mp[i]}`);
  const exit = rooms[L.exitRoom]; if (!exit || exit.type !== 'exit' || exit.neighbors.length !== 1 || exit.neighbors[0] !== L.bossRoom) err('exit annex must connect only to the boss room');

  // 7. spawn points walkable & ≥ 6 m from every entrance
  for (const r of rooms) for (const sp of r.spawnPoints || []) {
    const cx = Math.floor(sp[0] / CELL), cy = Math.floor(sp[1] / CELL);
    if (!isWalkableTile(tiles[at(cx, cy)]) || cellRoom[at(cx, cy)] !== r.id) err(`room ${r.id}: spawn point not walkable`);
    for (const d of r.doors) if (Math.hypot(d.pos[0] - sp[0], d.pos[1] - sp[1]) < MIN_SPAWN_DIST - 1e-6) { err(`room ${r.id}: spawn point ${sp} within ${MIN_SPAWN_DIST} m of entrance`); break; }
  }
  for (const r of rooms) if (r.encounter && !(r.spawnPoints?.length) && r.encounter.tier !== 'boss') err(`room ${r.id}: encounter without spawn points`);

  // 8. template reuse caps & no identical neighbours on main path
  const uses = {}; for (const r of rooms) uses[r.template] = (uses[r.template] || 0) + 1;
  for (const [id, n] of Object.entries(uses)) { const cap = TEMPLATE_BY_ID[id]?.maxUses ?? 3; if (n > cap) err(`template ${id} used ${n} > cap ${cap}`); }
  for (let i = 1; i < mp.length; i++) if (rooms[mp[i]].template === rooms[mp[i - 1]].template) err(`same template adjacent on main path: ${rooms[mp[i]].template}`);

  // 9. traversal-time estimate (walk start→boss centre + combat time on the main path)
  const boss = rooms[L.bossRoom]; let bossDist = -1;
  if (boss) { const bx = Math.floor(boss.bossSpawn[0] / CELL), by = Math.floor(boss.bossSpawn[1] / CELL); bossDist = closed[at(bx, by)]; }
  if (bossDist < 0) err('boss spawn unreachable');
  const combat = mp.reduce((s, id) => s + (rooms[id].encounter?.budget || 0), 0);
  stats.walkMeters = bossDist * CELL; stats.traversalSec = Math.round(bossDist * CELL / PLAYER_SPEED + combat * SECONDS_PER_BUDGET);
  stats.walkableCells = walkable; stats.templateUses = uses;
  return { ok: errors.length === 0, errors, stats };
}
