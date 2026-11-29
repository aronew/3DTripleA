// Room template registry: parses ASCII stamps into cell arrays, door sockets and anchors, and precomputes
// the rotated / mirrored variants used by the assembler. Pure data, no THREE.
import { COMBAT_TEMPLATES } from './combat.js';
import { CONNECTOR_TEMPLATES } from './connectors.js';
import { SPECIAL_TEMPLATES } from './special.js';

export const TEMPLATES = [...SPECIAL_TEMPLATES, ...COMBAT_TEMPLATES, ...CONNECTOR_TEMPLATES];
export const TEMPLATE_BY_ID = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));
export const ROOM_TYPES = ['start', 'combat', 'corridor', 'elite', 'shrine', 'vault', 'secret', 'boss', 'exit'];

/** chars that are part of the room (everything except void) */
export const LEGEND = {
  '#': 'wall', '.': 'floor', D: 'door', o: 'pillar', P: 'pit', '=': 'bridge', '~': 'hazard',
  S: 'spawn', '*': 'prop', l: 'light', L: 'landmark', C: 'chest', R: 'shrine', X: 'exit', '@': 'start', B: 'boss',
};
const ANCHOR_CHARS = { S: 'spawn', '*': 'prop', l: 'light', L: 'landmark', C: 'chest', R: 'shrine', X: 'exit', '@': 'start', B: 'boss' };
// Anchors that form a single object over a block of adjacent cells (centroid used).
const GROUPED = new Set(['L', 'R', 'X', 'B']);

function transformRows(rows, rot, mirror) {
  let g = rows.map((r) => r.split(''));
  if (mirror) g = g.map((r) => r.slice().reverse());
  for (let i = 0; i < rot; i++) { // rotate 90° clockwise: new(x,y) = old(y, h-1-x)
    const h = g.length, w = g[0].length; const n = [];
    for (let y = 0; y < w; y++) { const row = []; for (let x = 0; x < h; x++) row.push(g[h - 1 - x][y]); n.push(row); }
    g = n;
  }
  return g.map((r) => r.join(''));
}

/** Parse a stamp (already transformed) into a variant record. Throws on malformed templates. */
export function parseStamp(tpl, rows, rot = 0, mirror = false) {
  const h = rows.length, w = rows[0].length;
  for (const r of rows) if (r.length !== w) throw new Error(`template ${tpl.id}: ragged rows`);
  const chars = new Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = rows[y][x]; if (c !== ' ' && !(c in LEGEND)) throw new Error(`template ${tpl.id}: unknown char '${c}'`);
    chars[y * w + x] = c;
  }
  // door sockets: runs of D along each bbox edge
  const sockets = []; const seen = new Set();
  const edge = (dir, cells) => {
    let run = [];
    const flush = () => { if (run.length) { if (run.length !== 2) throw new Error(`template ${tpl.id}: door run of ${run.length} on ${dir}`); sockets.push({ id: sockets.length, dir, cells: run }); } run = []; };
    for (const [x, y] of cells) { if (chars[y * w + x] === 'D') { run.push([x, y]); seen.add(y * w + x); } else flush(); }
    flush();
  };
  edge('N', Array.from({ length: w }, (_, x) => [x, 0]));
  edge('S', Array.from({ length: w }, (_, x) => [x, h - 1]));
  edge('W', Array.from({ length: h }, (_, y) => [0, y]));
  edge('E', Array.from({ length: h }, (_, y) => [w - 1, y]));
  for (let i = 0; i < chars.length; i++) if (chars[i] === 'D' && !seen.has(i)) throw new Error(`template ${tpl.id}: door not on bbox edge`);
  for (const s of sockets) for (const [x, y] of s.cells) if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) throw new Error(`template ${tpl.id}: corner door`);
  // anchors
  const anchors = {}; for (const k of Object.values(ANCHOR_CHARS)) anchors[k] = [];
  const grouped = new Set();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = chars[y * w + x]; const kind = ANCHOR_CHARS[c]; if (!kind) continue;
    if (GROUPED.has(c)) {
      if (grouped.has(y * w + x)) continue;
      // flood the block
      const stack = [[x, y]], cells = []; grouped.add(y * w + x);
      while (stack.length) { const [cx, cy] = stack.pop(); cells.push([cx, cy]); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const k = ny * w + nx; if (!grouped.has(k) && chars[k] === c) { grouped.add(k); stack.push([nx, ny]); } } }
      cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      const cx = cells.reduce((s, c2) => s + c2[0] + 0.5, 0) / cells.length, cy = cells.reduce((s, c2) => s + c2[1] + 0.5, 0) / cells.length;
      anchors[kind].push({ x: cx, y: cy, cells });
    } else anchors[kind].push({ x: x + 0.5, y: y + 0.5, cells: [[x, y]] });
  }
  let floorCount = 0; for (const c of chars) if (c !== ' ' && c !== '#' && c !== 'D' && c !== 'o' && c !== 'P') floorCount++;
  return { tpl, id: tpl.id, type: tpl.type, rot, mirror, w, h, chars, sockets, anchors, floorCount, key: `${tpl.id}:${rot}:${mirror ? 1 : 0}` };
}

const variantCache = new Map();
/** All distinct rotated/mirrored variants of a template (cached). */
export function variantsOf(tpl) {
  if (variantCache.has(tpl.id)) return variantCache.get(tpl.id);
  const out = []; const sig = new Set();
  const rots = tpl.rotate === false ? [0] : [0, 1, 2, 3];
  for (const mirror of [false, true]) for (const rot of rots) {
    const rows = transformRows(tpl.grid, rot, mirror); const s = rows.join('\n');
    if (sig.has(s)) continue; sig.add(s); out.push(parseStamp(tpl, rows, rot, mirror));
  }
  variantCache.set(tpl.id, out);
  return out;
}

/** Validates every template parses and is internally connected (all walkable cells + door sockets). */
export function checkTemplate(tpl) {
  const v = parseStamp(tpl, tpl.grid);
  const { w, h, chars } = v; const walk = (c) => c !== ' ' && c !== '#' && c !== 'o' && c !== 'P';
  let start = -1, total = 0;
  for (let i = 0; i < chars.length; i++) if (walk(chars[i])) { total++; if (start < 0) start = i; }
  const seen = new Uint8Array(w * h); const q = [start]; seen[start] = 1; let n = 0;
  while (q.length) { const i = q.pop(); n++; const x = i % w, y = (i / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const k = ny * w + nx; if (!seen[k] && walk(chars[k])) { seen[k] = 1; q.push(k); } } }
  // enclosure: every walkable cell's 4-neighbours inside bbox are non-void; walkable cells on bbox edge must be doors
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = chars[y * w + x]; if (!walk(c)) continue;
    if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && c !== 'D') return { ok: false, reason: `walkable on edge at ${x},${y}` };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; if (chars[ny * w + nx] === ' ') return { ok: false, reason: `walkable touches void at ${x},${y}` }; }
  }
  return { ok: n === total, reason: n === total ? '' : `disconnected ${n}/${total}`, sockets: v.sockets.length };
}
