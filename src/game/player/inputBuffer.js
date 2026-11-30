// Input buffer: press edges are stamped with sim time and stay consumable for a per-action window.
// Lets players press early (during recovery, windup or mid-dash) and still get the action. Controllers may
// refresh() an entry while the action is guaranteed to become legal later in the current move, so no press is lost.
export class InputBuffer {
  constructor(window = 0.15, windows = null) { this.window = window; this.windows = windows || {}; this.entries = []; }
  win(action) { return this.windows[action] ?? this.window; }
  push(action, time) { this.entries.push({ action, time }); }
  /** Drop entries older than their window. */
  prune(now) { let w = 0; for (const e of this.entries) if (now - e.time <= this.win(e.action) + 1e-9) this.entries[w++] = e; this.entries.length = w; }
  has(action, now) { for (const e of this.entries) if (e.action === action && now - e.time <= this.win(action) + 1e-9) return true; return false; }
  /** Remove and return the oldest valid entry for `action` (or null). */
  consume(action, now) {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.action === action && (now === undefined || now - e.time <= this.win(action) + 1e-9)) { this.entries.splice(i, 1); return e; }
    }
    return null;
  }
  /** Keep a pending press alive (re-stamp to `now`). */
  refresh(action, now) { for (const e of this.entries) if (e.action === action) e.time = now; }
  clear(action) { if (!action) this.entries.length = 0; else this.entries = this.entries.filter((e) => e.action !== action); }
}
