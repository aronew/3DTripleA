// Headless simulation harness for enemy tests: a real GameWorld (owner A) when available, a dummy player, ASCII maps.
// Usage: const h = createHarness({ map: ARENA_PILLARS, seed: 7 }); h.spawn('husk', 4, 4); h.run(600);
import { CollisionWorld } from '../../core/collision.js';
import { EventBus } from '../../core/events.js';
import { RNG } from '../../core/rng.js';
import { GameWorld } from '../world.js';
import { createEntity } from '../combat/entity.js';
import { getEnemySystem } from './system.js';
import './boss.js';
import './planets.js';

export const DT = 1 / 60;
/** '#' solid, '.' floor, 'P' player start. 1 char = 1 cell. */
export function buildCollision(rows, cellSize = 1) {
  const h = rows.length, w = rows[0].length; const col = new CollisionWorld({ cellSize, width: w, height: h, originX: -(w * cellSize) / 2, originZ: -(h * cellSize) / 2 });
  let start = null;
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) { const c = rows[z][x]; col.setCell(x, z, c === '#'); if (c === 'P') start = col.cellCenter(x, z); }
  return { col, start };
}
export function openArena(w = 30, h = 30) { const rows = []; for (let z = 0; z < h; z++) { let r = ''; for (let x = 0; x < w; x++) r += x === 0 || z === 0 || x === w - 1 || z === h - 1 ? '#' : '.'; rows.push(r); } return rows; }
export function pillarArena(w = 30, h = 30, seed = 1, density = 0.06) {
  const rng = new RNG(seed); const rows = openArena(w, h).map((r) => r.split(''));
  for (let z = 2; z < h - 2; z += 1) for (let x = 2; x < w - 2; x += 1) if (rng.chance(density)) { rows[z][x] = '#'; if (rng.chance(0.5) && x + 1 < w - 1) rows[z][x + 1] = '#'; }
  const cz = h >> 1, cx = w >> 1; for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) rows[z][x] = '.';
  return rows.map((r) => r.join(''));
}

export function createHarness({ map = openArena(), cellSize = 1, seed = 1, playerHp = 1e6, playerAt = null, godMode = false } = {}) {
  const { col, start } = buildCollision(map, cellSize);
  const events = new EventBus(); const ctx = { events };
  const world = new GameWorld(ctx, { collision: col, seed });
  const [px, pz] = playerAt || start || [0, 0];
  const player = createEntity({ kind: 'player', team: 'player', type: 'dummy', x: px, z: pz, radius: 0.4, hp: playerHp, maxPoise: 1e9, mass: 1 });
  player.godMode = godMode; world.addEntity(player);
  const sys = getEnemySystem(world, { seed, debug: false, autoDrive: false });
  const log = []; const counts = {};
  events.on('*', (type, p) => { counts[type] = (counts[type] || 0) + 1; if (type === 'telegraph' || type === 'hit' || type === 'boss:phase' || type === 'telegraph:cancel' || type === 'death') log.push({ type, t: sys.time, p }); });
  const h = {
    world, sys, player, events, log, counts, col,
    spawn: (type, x, z, opts) => sys.spawn(type, x, z, { aggro: true, initialCooldown: 0, ...opts }),
    step() { player.script?.(sys.time, player); world.fixedUpdate(DT); sys.fixedUpdate(DT); },
    run(n, until) { for (let i = 0; i < n; i++) { h.step(); if (until && until()) return i + 1; } return n; },
    hitsOnPlayer: () => log.filter((l) => l.type === 'hit' && l.p.target === player && !l.p.result?.evaded && !(l.p.hit?.tags || []).includes('dot')),
  };
  return h;
}
