// Pure spatial focus navigation for controller / keyboard menu navigation.
// rects: [{id, x, y, w, h}] in screen space. dir: 'up'|'down'|'left'|'right'.

const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** Choose the best neighbour of `fromId` in direction `dir`. Returns id or null. */
export function spatialNext(rects, fromId, dir) {
  const from = rects.find((r) => r.id === fromId);
  if (!from) return rects[0]?.id ?? null;
  const [dx, dy] = DIRS[dir] || [0, 0];
  const fcx = from.x + from.w / 2, fcy = from.y + from.h / 2;
  let best = null, bestScore = Infinity;
  for (const r of rects) {
    if (r.id === fromId) continue;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    // Edge-based primary distance so rows/columns of different sizes navigate intuitively.
    let primary;
    if (dx > 0) primary = r.x - (from.x + from.w);
    else if (dx < 0) primary = from.x - (r.x + r.w);
    else if (dy > 0) primary = r.y - (from.y + from.h);
    else primary = from.y - (r.y + r.h);
    const centerAlong = dx ? (cx - fcx) * dx : (cy - fcy) * dy;
    if (centerAlong <= 1 || primary < -Math.min(from.w, from.h) * 0.5) continue; // not in that direction
    primary = Math.max(0, primary);
    // Orthogonal offset: overlap counts as zero.
    const overlap = dx ? Math.min(from.y + from.h, r.y + r.h) - Math.max(from.y, r.y) : Math.min(from.x + from.w, r.x + r.w) - Math.max(from.x, r.x);
    const ortho = overlap > 0 ? 0 : Math.abs(dx ? cy - fcy : cx - fcx);
    const score = primary + ortho * 2.5;
    if (score < bestScore) { bestScore = score; best = r.id; }
  }
  return best;
}

/** Index navigation in a fixed-column grid. Returns new index (clamped; no wrap unless wrap=true). */
export function gridMove(index, cols, count, dir, wrap = false) {
  if (count <= 0) return -1;
  let i = index < 0 ? 0 : index;
  const row = Math.floor(i / cols), col = i % cols, rows = Math.ceil(count / cols);
  if (dir === 'left') { if (col > 0) i--; else if (wrap) i = Math.min(count - 1, row * cols + cols - 1); }
  else if (dir === 'right') { if (col < cols - 1 && i + 1 < count) i++; else if (wrap) i = row * cols; }
  else if (dir === 'up') { if (row > 0) i -= cols; else if (wrap) i = Math.min(count - 1, (rows - 1) * cols + col); }
  else if (dir === 'down') { if (i + cols < count) i += cols; else if (row < rows - 1) i = count - 1; else if (wrap) i = col; }
  return i;
}

/** Vertical list move with wrap. */
export function listMove(index, count, delta, wrap = true) {
  if (count <= 0) return -1;
  let i = index + delta;
  if (wrap) i = ((i % count) + count) % count; else i = Math.max(0, Math.min(count - 1, i));
  return i;
}

/** Stick-to-direction with deadzone + dominant axis. Returns dir or null. (y up positive) */
export function stickDir(x, y, dead = 0.5) {
  if (Math.hypot(x, y) < dead) return null;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'up' : 'down');
}

/** Key-repeat helper state machine: returns true on first press and then every `rate` after `delay`. */
export function makeRepeater(delay = 0.38, rate = 0.11) {
  let held = null, t = 0, next = 0;
  return (dir, dt) => {
    if (dir !== held) { held = dir; t = 0; next = delay; return !!dir; }
    if (!dir) return false;
    t += dt; if (t >= next) { next += rate; return true; } return false;
  };
}
