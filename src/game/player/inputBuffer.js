// Input buffer: press edges are stamped with sim time and stay consumable for `window` seconds.
// Lets players press slightly early (e.g. during recovery or mid-dash) and still get the action.
export class InputBuffer {
  constructor(window = 0.15) { this.window = window; this.entries = []; }
  push(action, time) { this.entries.push({ action, time }); }
  /** Drop entries older than the window. */
  prune(now) { let w = 0; for (const e of this.entries) if (now - e.time <= this.window + 1e-9) this.entries[w++] = e; this.entries.length = w; }
  has(action, now) { for (const e of this.entries) if (e.action === action && now - e.time <= this.window + 1e-9) return true; return false; }
  /** Remove and return the oldest valid entry for `action` (or null). */
  consume(action, now) {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.action === action && now - e.time <= this.window + 1e-9) { this.entries.splice(i, 1); return e; }
    }
    return null;
  }
  clear(action) { if (!action) this.entries.length = 0; else this.entries = this.entries.filter((e) => e.action !== action); }
}
