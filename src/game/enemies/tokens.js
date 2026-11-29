// Attack tokens: crowds stay fair. An enemy must hold a token of its attack's class from windup start until its
// active frames end. Caps + minimum gaps between grants desynchronise attacks so the player is never hit by a wall
// of simultaneous swings. Off-screen enemies are denied (they wait) so nothing hits you from outside the view.
export const TOKEN_CAPS = {
  melee: { max: 2, gap: 0.3 },
  heavy: { max: 1, gap: 0.6 },
  ranged: { max: 2, gap: 0.45 },
  explode: { max: 2, gap: 0.35 },
  boss: { max: 1, gap: 0 },
};

export class AttackTokens {
  constructor(caps = TOKEN_CAPS) {
    this.caps = {}; for (const k in caps) this.caps[k] = { ...caps[k] };
    this.holders = {}; this.lastGrant = {}; for (const k in this.caps) { this.holders[k] = new Set(); this.lastGrant[k] = -1e9; }
    this.time = 0; this.peak = {}; for (const k in this.caps) this.peak[k] = 0;
  }
  /** Intensity 0..1 → melee cap 2 → 3 at high intensity. */
  /** Aggression budget: melee cap 3 from depth ≥ 1 (0-based) or intensity ≥ 0.7. */
  setIntensity(i, depth = 0) { this.caps.melee.max = i >= 0.7 || depth >= 1 ? 3 : 2; this.caps.melee.gap = depth >= 1 ? 0.2 : 0.3; this.caps.ranged.max = i >= 0.85 ? 3 : 2; }
  tick(dt) { this.time += dt; }
  count(kind) { return this.holders[kind]?.size ?? 0; }
  holds(kind, e) { return !!this.holders[kind]?.has(e); }
  canGrant(kind) { const c = this.caps[kind]; if (!c) return true; return this.holders[kind].size < c.max && this.time - this.lastGrant[kind] >= c.gap; }
  /** `punish`: the target is in a recovery/heal window → the grant gap is waived (cap still applies). */
  request(kind, e, punish = false) {
    const c = this.caps[kind]; if (!c) return true; const h = this.holders[kind];
    if (h.has(e)) return true;
    if (h.size >= c.max || (!punish && this.time - this.lastGrant[kind] < c.gap)) return false;
    h.add(e); this.lastGrant[kind] = this.time; if (h.size > this.peak[kind]) this.peak[kind] = h.size; return true;
  }
  release(kind, e) { this.holders[kind]?.delete(e); }
  releaseAll(e) { for (const k in this.holders) this.holders[k].delete(e); }
}
