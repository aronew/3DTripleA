// Procedural dungeon generator — pure & deterministic (no THREE, no Math.random).
// generateDungeon({seed, planet, depth}) → layout (see docs in README section of src/world/build.js + report).
//
// Algorithm: authored modular room stamps (src/world/rooms) are assembled as a graph on a 2 m occupancy grid.
//  1. Plan a critical path (start → combat beats w/ rest shrine & elite → antechamber → boss), length scaled by depth.
//  2. Grow it room by room: each new room is attached to a free door socket of the previous room. Its own socket must
//     face the opposite direction and share the same 2-cell span → door alignment by construction. A straight
//     2-wide corridor of 0..3 cells joins the two sockets. Grid occupancy rejects any overlap.
//  3. Optional branches (vault / shrine / optional combat, sometimes through a corridor), secret caches behind breakable
//     walls, and the exit-portal annex behind the boss (locked until the boss falls).
//  4. Rasterise into a tile grid, derive encounters (escalating budget with rest dips), spawn points (≥ 6 m from
//     every entrance), rewards, props, landmarks, light anchors and planet hazards.
//  5. validate.js checks the result; on failure we re-roll deterministically with seed+attempt and log the seed.
import { RNG, hashString } from '../core/rng.js';
import { T, CELL, DIRS, OPPOSITE } from './tiles.js';
import { TEMPLATES, variantsOf } from './rooms/index.js';
import { getPlanet } from './planets.js';
import { validateLayout } from './validate.js';

export const GEN_VERSION = 1;
const GRID = 320; // working canvas (cells); cropped afterwards
const MIN_SPAWN_DIST = 6; // metres from any entrance

class GenFail extends Error {}

/** Derive the numeric seed for an attempt. */
export function attemptSeed(seed, planetId, depth, attempt) {
  return (hashString(`${seed}|${planetId}|${depth}`) + Math.imul(attempt, 0x9e3779b1)) >>> 0;
}

/**
 * @param {{seed?:number|string, planet?:string, depth?:number, maxAttempts?:number, log?:(msg:string)=>void|null}} opts
 */
export function generateDungeon({ seed = 1, planet = 'kharon', depth = 1, maxAttempts = 16, log = defaultLog } = {}) {
  const p = getPlanet(planet); depth = Math.max(1, Math.min(10, depth | 0 || 1));
  const rerolls = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const s = attemptSeed(seed, p.id, depth, attempt);
    let layout = null, reason = '';
    try { layout = assemble(s, p, depth); } catch (e) { if (!(e instanceof GenFail)) throw e; reason = e.message; }
    if (layout) {
      const v = validateLayout(layout);
      layout.stats = { ...layout.stats, ...v.stats };
      if (v.ok) {
        layout.seed = seed; layout.attempt = attempt; layout.attemptSeed = s; layout.rerolls = rerolls;
        layout.hash = hashLayout(layout);
        return layout;
      }
      reason = 'validation: ' + v.errors.slice(0, 4).join('; ');
    }
    rerolls.push({ attempt, seed: s, reason });
    log?.(`[dungeon] re-roll seed=${seed} planet=${p.id} depth=${depth} attempt=${attempt} (attemptSeed=${s}): ${reason}`);
  }
  throw new Error(`[dungeon] generation failed for seed=${seed} planet=${p.id} depth=${depth}: ${rerolls.map((r) => r.reason).join(' | ')}`);
}
function defaultLog(msg) { if (typeof console !== 'undefined') console.warn(msg); }

/** Stable FNV-1a hash of the layout's gameplay-relevant content. */
export function hashLayout(L) {
  let h = 2166136261 >>> 0;
  const mix = (v) => { h ^= v & 0xff; h = Math.imul(h, 16777619); h ^= (v >>> 8) & 0xff; h = Math.imul(h, 16777619); };
  mix(L.width); mix(L.height);
  for (let i = 0; i < L.tiles.length; i++) mix(L.tiles[i]);
  const s = JSON.stringify({ r: L.rooms.map((r) => [r.template, r.type, r.x, r.y, r.rot, r.mirror, r.encounter?.budget ?? 0, r.spawnPoints]), c: L.connections.map((c) => [c.a, c.b, c.kind]), rw: L.rewards.map((r) => [r.kind, r.cell]), hz: L.hazards.map((x) => [x.id, x.cell]), p: L.props.map((x) => [x.id, x.cell]) });
  for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function assemble(seed, planet, depth) {
  const rng = new RNG(seed);
  const occ = new Int16Array(GRID * GRID).fill(-1);
  const rooms = []; const connections = []; const corridorCells = []; // {x,y,kind:'floor'|'wall', conn}
  const uses = Object.create(null);

  const tplOf = (type) => TEMPLATES.filter((t) => t.type === type);
  const weightOf = (t) => t.weight * (planet.templateWeights[t.id] ?? 1);
  const canUse = (t) => (uses[t.id] || 0) < (t.maxUses ?? 3);

  function fits(v, ox, oy) {
    if (ox < 1 || oy < 1 || ox + v.w >= GRID - 1 || oy + v.h >= GRID - 1) return false;
    for (let y = 0; y < v.h; y++) { const row = (oy + y) * GRID + ox, vr = y * v.w; for (let x = 0; x < v.w; x++) if (v.chars[vr + x] !== ' ' && occ[row + x] !== -1) return false; }
    return true;
  }
  function placeRoom(v, ox, oy, meta) {
    const id = rooms.length;
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (v.chars[y * v.w + x] !== ' ') occ[(oy + y) * GRID + ox + x] = id;
    const room = { id, v, x: ox, y: oy, used: new Map(), ...meta };
    rooms.push(room); uses[v.id] = (uses[v.id] || 0) + 1;
    return room;
  }
  const socketGlobal = (room, s) => s.cells.map(([x, y]) => [x + room.x, y + room.y]);
  const centerOf = (room) => [room.x + room.v.w / 2, room.y + room.v.h / 2];

  /** corridor cells between parent socket and child for gap g (both floor run & side walls) */
  function corridorFor(pCells, dir, g) {
    const [dx, dy] = DIRS[dir]; const out = [];
    for (let t = 1; t <= g; t++) {
      for (const [x, y] of pCells) out.push([x + dx * t, y + dy * t, 'floor']);
      // side walls: perpendicular neighbours of the 2-cell run
      const [a, b] = pCells; const px = Math.sign(b[0] - a[0]), py = Math.sign(b[1] - a[1]);
      out.push([a[0] - px + dx * t, a[1] - py + dy * t, 'wall']); out.push([b[0] + px + dx * t, b[1] + py + dy * t, 'wall']);
    }
    return out;
  }

  /**
   * Attach a room from `templates` to `parent`. Returns the new room or null.
   * opts: { gaps, sortSockets(parent, sockets) , kind:'door'|'secret', locked, meta, avoidTemplate }
   */
  function attach(parent, templates, opts = {}) {
    const order = weightedOrder(rng, templates.filter(canUse).filter((t) => t.id !== opts.avoidTemplate), weightOf);
    let pSockets = parent.v.sockets.filter((s) => !parent.used.has(s.id));
    if (opts.sortSockets) pSockets = opts.sortSockets(parent, pSockets); else pSockets = rng.shuffle(pSockets.slice());
    const gaps = opts.gaps || [1, 2, 0, 3];
    for (const t of order) {
      const vars = rng.shuffle(variantsOf(t).slice());
      for (const ps of pSockets) {
        const pCells = socketGlobal(parent, ps); const want = OPPOSITE[ps.dir]; const [dx, dy] = DIRS[ps.dir];
        for (const v of vars) {
          const cands = v.sockets.filter((s) => s.dir === want);
          for (const cs of cands) {
            for (const g of gaps) {
              // child socket cells must equal parent socket cells shifted by (g+1) along dir
              const ox = pCells[0][0] + dx * (g + 1) - cs.cells[0][0];
              const oy = pCells[0][1] + dy * (g + 1) - cs.cells[0][1];
              if (!fits(v, ox, oy)) continue;
              const corr = corridorFor(pCells, ps.dir, g);
              if (corr.some(([x, y]) => occ[y * GRID + x] !== -1)) continue;
              const room = placeRoom(v, ox, oy, opts.meta || {});
              const conn = { id: connections.length, a: parent.id, b: room.id, kind: opts.kind || 'door', locked: opts.locked || null, dir: ps.dir, gap: g, aSocket: ps.id, bSocket: cs.id, aCells: pCells, bCells: socketGlobal(room, cs), corridor: [] };
              for (const [x, y, k] of corr) { occ[y * GRID + x] = room.id; conn.corridor.push([x, y, k]); corridorCells.push({ x, y, kind: k, room: room.id }); }
              connections.push(conn); parent.used.set(ps.id, conn.id); room.used.set(cs.id, conn.id);
              room.parent = parent.id;
              return room;
            }
          }
        }
      }
    }
    return null;
  }

  /** Remove the most recently placed room (and the connection that attached it). */
  function undoLast() {
    const room = rooms.pop(); const v = room.v;
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) { const i = (room.y + y) * GRID + room.x + x; if (occ[i] === room.id) occ[i] = -1; }
    const c = connections[connections.length - 1];
    if (c && c.b === room.id) {
      connections.pop();
      for (const [x, y] of c.corridor) occ[y * GRID + x] = -1;
      while (corridorCells.length && corridorCells[corridorCells.length - 1].room === room.id) corridorCells.pop();
      rooms[c.a].used.delete(c.aSocket);
    }
    uses[v.id]--;
  }

  // ── 1. plan the critical path ──
  const sz = planet.size;
  const keyCount = Math.min(sz.mainMax, sz.mainBase + Math.floor(sz.mainPerDepth * (depth - 1)));
  const middle = keyCount - 2; // between start and boss
  const plan = [];
  const restAt = middle >= 4 ? Math.round(middle * 0.45) : -1;
  const eliteAt = middle >= 3 ? Math.max(restAt + 2, Math.round(middle * 0.8)) : -1;
  for (let i = 0; i < middle; i++) plan.push(i === restAt ? 'shrine' : i === Math.min(eliteAt, middle - 1) ? 'elite' : 'combat');
  const seq = ['start'];
  for (const t of plan) { if (rng.chance(sz.corridorChance) && seq[seq.length - 1] !== 'corridor') seq.push('corridor'); seq.push(t); }
  seq.push('corridor'); // antechamber before the boss (breathing room + gives the arena space)
  seq.push('boss');

  // ── 2. grow the main path ──
  const startT = weightedOrder(rng, tplOf('start'), weightOf)[0];
  const sv = rng.pick(variantsOf(startT));
  const start = placeRoom(sv, (GRID >> 1) - (sv.w >> 1), (GRID >> 1) - (sv.h >> 1), { type: 'start', onMain: true, mainIndex: 0 });
  const startC = centerOf(start);
  // heading: a gently wandering preferred direction so the critical path reads as a journey instead of a knot
  let heading = rng.range(0, Math.PI * 2);
  const awaySort = (parent, socks) => {
    const [cx, cy] = centerOf(parent); let ax = cx - startC[0], ay = cy - startC[1]; const l = Math.hypot(ax, ay);
    if (l > 1e-3) { ax /= l; ay /= l; } else { ax = 0; ay = 0; }
    const hx = Math.cos(heading), hy = Math.sin(heading);
    return socks.map((s) => { const [dx, dy] = DIRS[s.dir]; return { s, k: (dx * ax + dy * ay) * 0.8 + (dx * hx + dy * hy) * 1.0 + rng.range(0, 0.9) }; }).sort((a, b) => b.k - a.k).map((o) => o.s);
  };
  const mainPath = [start.id];
  let prev = start, exit = null, backtracks = 0;
  for (let i = 1; i < seq.length;) {
    const type = seq[i];
    heading += rng.range(-0.6, 0.6);
    const templates = tplOf(type);
    const gaps = type === 'corridor' ? [0, 1] : type === 'boss' ? [1, 2, 0, 3, 4] : [1, 2, 0, 3];
    let room = attach(prev, templates, { sortSockets: awaySort, gaps, avoidTemplate: prev.v.id, meta: { type, onMain: true, mainIndex: i } });
    if (room && type === 'boss') {
      // exit annex behind the boss (locked until the boss is defeated)
      exit = attach(room, tplOf('exit'), { gaps: [0, 1, 2], kind: 'door', locked: 'boss', meta: { type: 'exit', onMain: false, branchOf: room.id } });
      if (!exit) { undoLast(); room = null; }
    }
    if (room) { mainPath.push(room.id); prev = room; i++; continue; }
    // dead end: backtrack one main-path room and try again with a different socket / template
    if (++backtracks > 8 || mainPath.length <= 1) throw new GenFail(`main path blocked at step ${i} (${type})`);
    undoLast(); mainPath.pop(); prev = rooms[mainPath[mainPath.length - 1]]; i--;
    heading += rng.range(-1.5, 1.5);
  }
  const boss = prev;

  // ── 3. optional branches ──
  const branchTarget = sz.branchBase + Math.floor((depth - 1) / 2) + (rng.chance(0.5) ? 1 : 0);
  const mainCandidates = mainPath.slice(0, -1).map((id) => rooms[id]);
  let shrineCount = rooms.filter((r) => r.type === 'shrine').length;
  let vaults = 0, branches = 0;
  for (let b = 0; b < branchTarget * 3 && branches < branchTarget; b++) {
    const parent = rng.pick(mainCandidates);
    if (parent.v.sockets.every((s) => parent.used.has(s.id))) continue;
    let kind = vaults === 0 ? 'vault' : rng.weighted([{ k: 'vault', weight: 2 }, { k: 'combat', weight: 3 }, { k: 'shrine', weight: shrineCount < 2 ? 1 : 0 }]).k;
    let attachTo = parent;
    if (rng.chance(0.45)) { // through a corridor
      const c = attach(parent, tplOf('corridor'), { gaps: [0, 1], meta: { type: 'corridor', onMain: false, branchOf: parent.id } });
      if (c) attachTo = c;
    }
    const room = attach(attachTo, tplOf(kind), { gaps: [0, 1, 2], meta: { type: kind, onMain: false, branchOf: parent.id } });
    if (!room) continue;
    branches++; if (kind === 'vault') vaults++; if (kind === 'shrine') shrineCount++;
  }

  // ── 4. secrets behind breakable walls ──
  const secretTarget = 1 + (depth >= 2 ? 1 : 0);
  let secrets = 0;
  const secretParents = rng.shuffle(rooms.filter((r) => r.type !== 'boss' && r.type !== 'exit' && r.type !== 'secret' && r.type !== 'start'));
  for (const parent of secretParents) {
    if (secrets >= secretTarget) break;
    const room = attach(parent, tplOf('secret'), { gaps: [0, 1], kind: 'secret', meta: { type: 'secret', onMain: false, branchOf: parent.id } });
    if (room) secrets++;
  }
  if (secrets === 0) throw new GenFail('no secret placed');

  return finalize({ rng, planet, depth, rooms, connections, corridorCells, occ, mainPath, boss, exit, start });
}

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function finalize({ rng, planet, depth, rooms, connections, occ, mainPath, boss, exit, start }) {
  // crop
  let minX = GRID, minY = GRID, maxX = -1, maxY = -1;
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (occ[y * GRID + x] !== -1) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const M = 2; const ox = minX - M, oy = minY - M; const W = maxX - minX + 1 + 2 * M, H = maxY - minY + 1 + 2 * M;
  const tiles = new Uint8Array(W * H); const cellRoom = new Int16Array(W * H).fill(-1);
  const at = (x, y) => y * W + x;

  // door / breakable socket marks
  const socketTile = new Map(); // `${roomId}:${socketId}` -> tile
  for (const c of connections) {
    socketTile.set(`${c.a}:${c.aSocket}`, c.kind === 'secret' ? T.BREAKABLE : T.DOOR);
    socketTile.set(`${c.b}:${c.bSocket}`, c.kind === 'secret' ? T.FLOOR : T.DOOR);
  }
  // shift room coords into the cropped frame
  for (const r of rooms) { r.x -= ox; r.y -= oy; }
  for (const c of connections) { c.aCells = c.aCells.map(([x, y]) => [x - ox, y - oy]); c.bCells = c.bCells.map(([x, y]) => [x - ox, y - oy]); c.corridor = c.corridor.map(([x, y, k]) => [x - ox, y - oy, k]); }

  const tileHaz = planet.tileHazard;
  for (const r of rooms) {
    const v = r.v;
    r.hazardsOn = (r.type === 'combat' || r.type === 'elite' || r.type === 'boss') && rng.chance(tileHaz.chance);
    const sockAt = new Map(); for (const s of v.sockets) for (const [x, y] of s.cells) sockAt.set(y * v.w + x, s.id);
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
      const ch = v.chars[y * v.w + x]; if (ch === ' ') continue;
      const i = at(r.x + x, r.y + y); cellRoom[i] = r.id;
      let t;
      switch (ch) {
        case '#': t = T.WALL; break;
        case 'D': t = socketTile.get(`${r.id}:${sockAt.get(y * v.w + x)}`) ?? T.WALL; break;
        case 'o': t = T.PILLAR; break;
        case 'P': t = T.PIT; break;
        case '=': t = T.BRIDGE; break;
        case '~': t = r.hazardsOn ? T.HAZARD : T.FLOOR; break;
        default: t = T.FLOOR;
      }
      tiles[i] = t;
    }
  }
  for (const c of connections) for (const [x, y, k] of c.corridor) { const i = at(x, y); tiles[i] = k === 'floor' ? T.FLOOR : T.WALL; cellRoom[i] = c.b; }

  // per-room records
  const wc = (gx, gy) => [gx * CELL, gy * CELL]; // fractional cell coords → world metres
  const props = [], landmarks = [], lights = [], hazards = [], rewards = [];
  const light = planet.light;
  const mainIndexOf = new Map(mainPath.map((id, i) => [id, i]));
  for (const r of rooms) {
    r.doors = []; r.neighbors = [];
    for (const c of connections) {
      if (c.a !== r.id && c.b !== r.id) continue;
      const mine = c.a === r.id ? c.aCells : c.bCells; const other = c.a === r.id ? c.b : c.a;
      const cx = (mine[0][0] + mine[1][0]) / 2 + 0.5, cy = (mine[0][1] + mine[1][1]) / 2 + 0.5;
      r.doors.push({ conn: c.id, to: other, kind: c.kind, locked: c.locked, cells: mine, dir: c.a === r.id ? c.dir : OPPOSITE[c.dir], pos: wc(cx, cy) });
      r.neighbors.push(other);
    }
  }
  const dist2Door = (r, gx, gy) => { let m = Infinity; for (const d of r.doors) { const dx = d.pos[0] - gx * CELL, dz = d.pos[1] - gy * CELL; m = Math.min(m, Math.hypot(dx, dz)); } return m; };

  // encounter escalation along the main path
  const enc = planet.encounter; const pool = planet.enemyPool.filter((e) => (e.minDepth || 1) <= depth).map((e) => e.id);
  let k = 0, dip = false; const depthMul = 1 + enc.perDepth * (depth - 1);
  const budgetAt = (kk) => Math.round(enc.baseBudget * depthMul * (1 + enc.perRoom * kk) * 10) / 10;
  for (const id of mainPath) {
    const r = rooms[id];
    if (r.type === 'combat' || r.type === 'elite') {
      let b = budgetAt(k++); if (dip) { b = Math.round(b * 0.88 * 10) / 10; dip = false; }
      if (r.type === 'elite') r.encounter = { tier: 'elite', budget: Math.round(b * 1.5 * 10) / 10, waves: 2, eliteId: rng.pick(planet.eliteIds), enemyPool: pool };
      else r.encounter = { tier: 'normal', budget: b, waves: b >= 9 ? 2 : 1, enemyPool: pool };
    } else if (r.type === 'shrine') { dip = true; r.encounter = null; }
    else if (r.type === 'corridor') r.encounter = k > 0 && rng.chance(0.3) ? { tier: 'ambush', budget: Math.round(budgetAt(k) * 0.35 * 10) / 10, waves: 1, enemyPool: pool } : null;
    else if (r.type === 'boss') r.encounter = { tier: 'boss', budget: budgetAt(k), waves: 1, bossId: planet.bossId, enemyPool: pool };
    else r.encounter = null;
  }
  for (const r of rooms) {
    if (r.encounter !== undefined) continue;
    if (r.type === 'combat') { const near = rooms[r.branchOf]; const b = Math.round(((near?.encounter?.budget) || budgetAt(Math.max(0, k - 2))) * 1.1 * 10) / 10; r.encounter = { tier: 'optional', budget: b, waves: b >= 9 ? 2 : 1, enemyPool: pool }; }
    else r.encounter = null;
  }

  for (const r of rooms) {
    const a = r.v.anchors; const gx = (p) => p.x + r.x, gy = (p) => p.y + r.y;
    const cellOf = (p) => [Math.floor(gx(p)), Math.floor(gy(p))];
    // spawn points: authored zones filtered by entrance distance; fallback to open floor
    r.spawnPoints = [];
    if (r.encounter) {
      for (const s of a.spawn) if (dist2Door(r, gx(s), gy(s)) >= MIN_SPAWN_DIST && tiles[at(...cellOf(s))] === T.FLOOR) r.spawnPoints.push(wc(gx(s), gy(s)));
      if (r.spawnPoints.length < 2) {
        const cands = [];
        for (let y = 0; y < r.v.h; y++) for (let x = 0; x < r.v.w; x++) {
          const X = r.x + x, Y = r.y + y; if (cellRoom[at(X, Y)] !== r.id || tiles[at(X, Y)] !== T.FLOOR) continue;
          if (r.v.chars[y * r.v.w + x] !== '.') continue;
          if (dist2Door(r, X + 0.5, Y + 0.5) < MIN_SPAWN_DIST) continue;
          cands.push(wc(X + 0.5, Y + 0.5));
        }
        // farthest-point sampling (deterministic)
        while (r.spawnPoints.length < 3 && cands.length) {
          let best = -1, bd = -1;
          for (let i = 0; i < cands.length; i++) { let m = Infinity; for (const sp of r.spawnPoints) m = Math.min(m, Math.hypot(sp[0] - cands[i][0], sp[1] - cands[i][1])); if (!r.spawnPoints.length) m = dist2Door(r, cands[i][0] / CELL, cands[i][1] / CELL); if (m > bd) { bd = m; best = i; } }
          r.spawnPoints.push(cands.splice(best, 1)[0]);
        }
      }
      if (!r.spawnPoints.length) r.encounter = null; // tiny corridor with nowhere legal to spawn → no ambush
    }
    for (const p of a.prop) props.push({ id: rng.pick(planet.props), room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)), rot: rng.int(0, 3) * Math.PI / 2 + rng.range(-0.25, 0.25), scale: rng.range(0.85, 1.15) });
    for (const p of a.landmark) landmarks.push({ id: r.type === 'boss' ? planet.landmarks[0] : rng.pick(planet.landmarks), room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)), radius: 1.3 });
    for (const p of a.light) lights.push({ room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)), color: light.color, intensity: light.intensity, distance: light.distance, kind: 'brazier' });
    for (const p of a.shrine) { rewards.push({ kind: 'shrine', room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)) }); lights.push({ room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)), color: 0x3fe3ff, intensity: 10, distance: 9, kind: 'shrine' }); }
    for (const p of a.chest) rewards.push({ kind: r.type === 'secret' ? 'secret_cache' : r.type === 'vault' ? 'vault_chest' : 'chest', rarityBias: r.type === 'secret' ? 2 : r.type === 'vault' ? 1 : 0, room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)) });
    if (r.type === 'exit') for (const p of a.exit) { r.portal = { cell: cellOf(p), pos: wc(gx(p), gy(p)) }; lights.push({ room: r.id, cell: cellOf(p), pos: wc(gx(p), gy(p)), color: 0x3fe3ff, intensity: 14, distance: 10, kind: 'portal' }); }
    if (r.type === 'boss') {
      const b = a.boss[0]; r.bossSpawn = wc(gx(b), gy(b));
      const x = a.exit[0]; rewards.push({ kind: 'boss_reward', rarityBias: 3, room: r.id, cell: cellOf(x), pos: wc(gx(x), gy(x)) });
    }
    if (r.type === 'start') { const s = a.start[0]; r.startPos = wc(gx(s), gy(s)); }
    if (r.encounter && (r.type === 'elite' || r.encounter.tier === 'optional')) {
      // room-clear reward at the room's most central open floor cell
      const c = centralFloor(r, tiles, cellRoom, W); rewards.push({ kind: r.type === 'elite' ? 'elite_chest' : 'clear_chest', rarityBias: r.type === 'elite' ? 1 : 0, onClear: true, room: r.id, cell: c, pos: wc(c[0] + 0.5, c[1] + 0.5) });
    }
    // point hazards (forge hammers / arc pylons / gravity wells) in hazard-active combat rooms
    if (r.hazardsOn && r.type !== 'boss') {
      for (const ph of planet.pointHazards) {
        const n = rng.int(ph.perRoom[0], ph.perRoom[1]); if (!n) continue;
        const reserved = new Set(); for (const list of Object.values(a)) for (const p of list) for (const [x, y] of p.cells) reserved.add(at(x + r.x, y + r.y));
        for (const h of hazards) reserved.add(at(h.cell[0], h.cell[1]));
        const cands = [];
        for (let y = 1; y < r.v.h - 1; y++) for (let x = 1; x < r.v.w - 1; x++) {
          const X = r.x + x, Y = r.y + y; if (reserved.has(at(X, Y)) || tiles[at(X, Y)] !== T.FLOOR || cellRoom[at(X, Y)] !== r.id) continue;
          let open = true; for (let dy = -1; dy <= 1 && open; dy++) for (let dx = -1; dx <= 1; dx++) { const t = tiles[at(X + dx, Y + dy)]; if (t !== T.FLOOR && t !== T.HAZARD) { open = false; break; } }
          if (!open || dist2Door(r, X + 0.5, Y + 0.5) < 5) continue;
          cands.push([X, Y]);
        }
        for (let i = 0; i < n && cands.length; i++) { const c = cands.splice(rng.int(0, cands.length - 1), 1)[0]; hazards.push({ id: ph.id, kind: 'point', element: ph.element, radius: ph.radius, period: ph.period, damage: ph.damage, pull: ph.pull || 0, room: r.id, cell: c, pos: wc(c[0] + 0.5, c[1] + 0.5) }); }
      }
    }
  }
  // tile hazards summary (one entry per hazard cell cluster is overkill — list cells per room)
  for (const r of rooms) if (r.hazardsOn) {
    const cells = []; for (let y = 0; y < r.v.h; y++) for (let x = 0; x < r.v.w; x++) if (tiles[at(r.x + x, r.y + y)] === T.HAZARD && cellRoom[at(r.x + x, r.y + y)] === r.id) cells.push([r.x + x, r.y + y]);
    if (cells.length) hazards.push({ id: tileHaz.id, kind: 'tiles', element: tileHaz.element, dps: tileHaz.dps, status: tileHaz.status, room: r.id, cells, cell: cells[0], pos: wc(cells[0][0] + 0.5, cells[0][1] + 0.5) });
  }

  // public room records (drop internal refs)
  const outRooms = rooms.map((r) => ({
    id: r.id, template: r.v.id, name: r.v.tpl.name, type: r.type, onMain: !!r.onMain, mainIndex: mainIndexOf.get(r.id) ?? -1, branchOf: r.branchOf ?? -1, parent: r.parent ?? -1,
    x: r.x, y: r.y, w: r.v.w, h: r.v.h, rot: r.v.rot, mirror: r.v.mirror, variant: r.v.key,
    bounds: { minX: r.x * CELL, minZ: r.y * CELL, maxX: (r.x + r.v.w) * CELL, maxZ: (r.y + r.v.h) * CELL },
    center: [(r.x + r.v.w / 2) * CELL, (r.y + r.v.h / 2) * CELL],
    doors: r.doors, neighbors: r.neighbors, encounter: r.encounter, spawnPoints: r.spawnPoints, hazardsOn: r.hazardsOn,
    ...(r.startPos ? { startPos: r.startPos } : {}), ...(r.bossSpawn ? { bossSpawn: r.bossSpawn } : {}), ...(r.portal ? { portal: r.portal } : {}),
  }));
  const st = rooms[start.id];
  return {
    version: GEN_VERSION, planet: planet.id, theme: planet.theme, depth, cellSize: CELL, width: W, height: H, tiles, cellRoom,
    rooms: outRooms, connections: connections.map((c) => ({ id: c.id, a: c.a, b: c.b, kind: c.kind, locked: c.locked, dir: c.dir, gap: c.gap, aCells: c.aCells, bCells: c.bCells, corridor: c.corridor })),
    mainPath, startRoom: start.id, bossRoom: boss.id, exitRoom: exit.id,
    start: { pos: st.startPos, cell: [Math.floor(st.startPos[0] / CELL), Math.floor(st.startPos[1] / CELL)] },
    rewards, props, landmarks, lights, hazards, tileHazard: tileHaz.id, bossId: planet.bossId,
    stats: { rooms: rooms.length, mainLength: mainPath.length },
  };
}

function centralFloor(r, tiles, cellRoom, W) {
  const cx = r.x + r.v.w / 2, cy = r.y + r.v.h / 2; let best = null, bd = Infinity;
  for (let y = 0; y < r.v.h; y++) for (let x = 0; x < r.v.w; x++) {
    const X = r.x + x, Y = r.y + y, i = Y * W + X; if (tiles[i] !== T.FLOOR || cellRoom[i] !== r.id || r.v.chars[y * r.v.w + x] !== '.') continue;
    const d = (X + 0.5 - cx) ** 2 + (Y + 0.5 - cy) ** 2; if (d < bd) { bd = d; best = [X, Y]; }
  }
  return best || [Math.floor(cx), Math.floor(cy)];
}

/** Weighted random permutation (Efraimidis–Spirakis style with the seeded RNG). */
function weightedOrder(rng, items, wf) {
  return items.map((it) => ({ it, k: Math.pow(rng.next() || 1e-9, 1 / Math.max(1e-6, wf(it))) })).sort((a, b) => b.k - a.k).map((o) => o.it);
}
