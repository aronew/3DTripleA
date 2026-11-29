// Pure damage rules (no THREE, no DOM). Unit-tested in tests/combat.damage.test.js.
// A Hit describes an attack instance; applyHit() resolves it against a target entity and mutates
// only the target's combat fields (hp, poise, statuses, timers). Knockback *movement* is applied by
// GameWorld so it can respect walls; here we only compute the impulse.

export const ELEMENTS = ['physical', 'ember', 'arc', 'void'];

/** Status rules. Values are per stack unless noted. */
export const STATUS_DEFS = {
  burn: { element: 'ember', maxStacks: 5, duration: 3.0, tickInterval: 0.5, dps: 4 },          // DoT, stacks, refresh on apply
  shock: { element: 'arc', maxStacks: 5, duration: 2.5, slowPerStack: 0.07, chainRatio: 0.35, chainRange: 4.5 }, // slows, chains
  corrode: { element: 'void', maxStacks: 5, duration: 5.0, armorShred: 10, ampPerStack: 0.05 }, // shreds armor, amplifies damage
};
/** Default status a given element applies when the hit carries none explicitly. */
export const ELEMENT_STATUS = { ember: 'burn', arc: 'shock', void: 'corrode' };

export const COMBAT = {
  critMult: 1.75,
  armorK: 100,          // effective = dmg * K / (K + armor)
  minDamage: 1,
  poiseRegenDelay: 2.0, // s without poise damage before regen starts
  poiseRegenRate: 0.35, // fraction of maxPoise per second
  staggerTime: 0.9,     // s (enemies may override via entity.staggerTime)
  superArmorKnockMul: 0.15,
  maxKnockSpeed: 18,    // m/s clamp
  staggerKnockMul: 1.35,
};

/** Ensure entity has the combat fields this module relies on. Returns the entity. */
export function initCombatant(e, o = {}) {
  e.hp ??= o.hp ?? 100; e.maxHp ??= o.maxHp ?? e.hp;
  e.poise ??= o.poise ?? o.maxPoise ?? 50; e.maxPoise ??= o.maxPoise ?? e.poise;
  e.armor ??= o.armor ?? 0;
  e.resist = { physical: 0, ember: 0, arc: 0, void: 0, ...(o.resist || {}), ...(e.resist || {}) };
  e.statuses ??= new Map();
  e.mass ??= o.mass ?? 1;
  e.alive ??= true; e.invulnerable ??= false; e.superArmor ??= false;
  e.poiseTimer ??= 0; e.staggerT ??= 0; e.godMode ??= false;
  return e;
}

export function statusStacks(e, id) { const r = e.statuses?.get(id); return r ? (r.stacks ?? 1) : 0; }

/** Armor after Corrode shred (never negative). */
export function effectiveArmor(e) {
  const c = statusStacks(e, 'corrode');
  return Math.max(0, (e.armor || 0) - c * STATUS_DEFS.corrode.armorShred);
}

/** Damage multiplier from statuses on the defender (Corrode amplification). */
export function damageTakenMult(e) { return 1 + statusStacks(e, 'corrode') * STATUS_DEFS.corrode.ampPerStack; }

/** Movement multiplier from statuses (Shock slow). */
export function moveMult(e) { return Math.max(0.5, 1 - statusStacks(e, 'shock') * STATUS_DEFS.shock.slowPerStack); }

/**
 * Pure damage number for a hit against a target (no mutation).
 * damage = base * crit * (1 - resist) * K/(K+armor) * corrodeAmp ; rounded, >= minDamage when base > 0.
 */
export function computeDamage(hit, target) {
  const base = hit.damage || 0; if (base <= 0) return 0;
  const el = hit.element || 'physical';
  const resist = Math.min(0.9, target.resist?.[el] || 0);
  const armor = (hit.tags && hasTag(hit, 'trueDamage')) ? 0 : effectiveArmor(target);
  let d = base * (hit.crit ? (hit.critMult ?? COMBAT.critMult) : 1) * (1 - resist) * (COMBAT.armorK / (COMBAT.armorK + armor)) * damageTakenMult(target);
  // attacker bonuses vs targets carrying a status (meta stat vsStatus: {burn:1.2, ...})
  if (hit.vsStatus) for (const k in hit.vsStatus) if (statusStacks(target, k) > 0) d *= hit.vsStatus[k];
  return Math.max(COMBAT.minDamage, Math.round(d));
}

export function hasTag(hit, tag) { const t = hit.tags; if (!t) return false; return t instanceof Set ? t.has(tag) : t.includes(tag); }

/** Roll a crit with a deterministic RNG (object with next()). */
export function rollCrit(rng, chance) { return chance > 0 && rng.next() < chance; }

/**
 * Add/refresh a status on target. Stacks add (capped), duration refreshes. Returns the status record.
 * @param {{id:string, stacks?:number, duration?:number}} s
 */
export function applyStatus(target, s, source = null) {
  const def = STATUS_DEFS[s.id]; if (!def) return null;
  let rec = target.statuses.get(s.id);
  if (!rec) { rec = { id: s.id, stacks: 0, t: 0, tick: 0, source }; target.statuses.set(s.id, rec); }
  rec.stacks = Math.min(def.maxStacks, rec.stacks + (s.stacks ?? 1));
  rec.t = Math.max(rec.t, s.duration ?? def.duration);
  rec.source = source ?? rec.source;
  return rec;
}

/**
 * Resolve a hit against a target, mutating target hp/poise/statuses.
 * @returns {{damage:number, killed:boolean, staggered:boolean, blocked:boolean, evaded:boolean, crit:boolean,
 *           knockback:number, status:string|null, poiseBroken:boolean}}
 */
export function applyHit(target, hit) {
  const r = { damage: 0, killed: false, staggered: false, blocked: false, evaded: false, crit: !!hit.crit, knockback: 0, status: null, poiseBroken: false };
  if (!target.alive) return r;
  if (target.invulnerable) { r.evaded = true; return r; }
  let dmg = computeDamage(hit, target);
  // Optional frontal guard: target.guard = {halfAngle, mult} blocks hits coming from the front.
  if (target.guard && hit.dir && !hasTag(hit, 'unblockable')) {
    const fx = Math.sin(target.facing || 0), fz = Math.cos(target.facing || 0);
    // hit.dir points from attacker to target; a frontal hit has dir opposite to facing.
    const dot = -(hit.dir.x * fx + hit.dir.z * fz);
    if (dot >= Math.cos(target.guard.halfAngle ?? 1.0)) { r.blocked = true; dmg = Math.round(dmg * (target.guard.mult ?? 0.2)); }
  }
  if (target.godMode) dmg = 0;
  r.damage = dmg;
  target.hp = Math.max(0, target.hp - dmg);
  // Status
  const st = hit.status || null;
  if (st && !r.blocked) { applyStatus(target, st, hit.attacker || null); r.status = st.id; }
  // Poise
  const pd = (hit.poiseDamage || 0) * (r.blocked ? 0.5 : 1);
  if (pd > 0) {
    target.poiseTimer = COMBAT.poiseRegenDelay;
    if (!target.superArmor || hasTag(hit, 'breaksArmor')) {
      target.poise -= pd;
      if (target.poise <= 0) { r.staggered = true; r.poiseBroken = true; target.poise = target.maxPoise; target.staggerT = target.staggerTime ?? COMBAT.staggerTime; }
    } else {
      // super armor still erodes poise but cannot be broken below 1 unless flagged
      target.poise = Math.max(1, target.poise - pd * 0.5);
    }
  }
  // Knockback impulse (m/s), divided by mass
  let kb = (hit.knockback || 0) / Math.max(0.25, target.mass || 1);
  if (target.superArmor && !r.staggered) kb *= COMBAT.superArmorKnockMul;
  if (r.staggered) kb *= COMBAT.staggerKnockMul;
  if (r.blocked) kb *= 0.5;
  r.knockback = Math.min(COMBAT.maxKnockSpeed, kb);
  if (target.hp <= 0) { target.alive = false; r.killed = true; }
  return r;
}

/**
 * Advance statuses + poise regen + stagger timer. Applies Burn DoT directly to hp.
 * @returns {number} DoT damage dealt this step (0 if none). Sets target.alive=false on lethal DoT.
 */
export function tickCombatant(target, dt) {
  let dot = 0;
  for (const [id, rec] of target.statuses) {
    rec.t -= dt;
    if (id === 'burn' && target.alive) {
      const def = STATUS_DEFS.burn; rec.tick += dt;
      while (rec.tick >= def.tickInterval - 1e-9) {
        rec.tick -= def.tickInterval;
        const d = target.godMode ? 0 : Math.max(1, Math.round(def.dps * def.tickInterval * rec.stacks * (1 - Math.min(0.9, target.resist?.ember || 0))));
        dot += d; target.hp = Math.max(0, target.hp - d);
      }
    }
    if (rec.t <= 0) target.statuses.delete(id);
  }
  if (target.hp <= 0 && target.alive && dot > 0) target.alive = false;
  if (target.poiseTimer > 0) target.poiseTimer -= dt;
  else if (target.poise < target.maxPoise) target.poise = Math.min(target.maxPoise, target.poise + target.maxPoise * COMBAT.poiseRegenRate * dt);
  if (target.staggerT > 0) target.staggerT = Math.max(0, target.staggerT - dt);
  return dot;
}

/** Damage of a Shock chain jump derived from the original hit damage. */
export function shockChainDamage(damage) { return Math.max(1, Math.round(damage * STATUS_DEFS.shock.chainRatio)); }
