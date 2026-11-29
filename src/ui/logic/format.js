// Small pure formatters for UI text.
export function formatInt(n) { n = Math.round(n || 0); return n.toLocaleString('en-US'); }
export function formatCompact(n) {
  n = Math.round(n || 0); const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
  return formatInt(n);
}
export function formatDuration(sec) {
  sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
/** Trailing "recent damage" bar: returns next trail value given current value. Holds `hold` s then drains. */
export function stepTrail(state, value, dt, hold = 0.55, rate = 0.9) {
  if (value >= state.trail) { state.trail = value; state.hold = 0; return state; }
  if (value < state.last) state.hold = hold;
  state.last = value;
  if (state.hold > 0) state.hold -= dt; else state.trail = Math.max(value, state.trail - rate * dt);
  return state;
}
/** Edge-of-screen placement for an off-screen direction. Returns {x,y,angle} in px given screen w,h, dir (dx,dy screen space). */
export function edgePoint(w, h, dx, dy, margin = 60) {
  const cx = w / 2, cy = h / 2; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const hw = cx - margin, hh = cy - margin;
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}
