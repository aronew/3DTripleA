// Brains: per-role decision making during 'approach' and 'reposition'. They only set wishes (movement/facing) and
// start attacks via e.tryAttack(); the Enemy state machine executes everything else.
const TAU = Math.PI * 2;

function distTo(e, t) { return Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z); }
/** Point on a ring around the target at the enemy's flank angle. */
function flankPoint(e, t, r) { return { x: t.pos.x + Math.sin(e.flank) * r, z: t.pos.z + Math.cos(e.flank) * r }; }

export const BRAINS = {
  // Husk / Sentinel: engage when a melee token is (or will be) available, otherwise circle on a flank ring.
  melee: {
    approach(e, dt, t) {
      const d = distTo(e, t); const a = e.pickAttack(d, (x) => x.kind !== 'charge' || e.sys.laneClear(e, t, x.shape.width / 2));
      const facingOk = e.facingDiff(t.pos.x, t.pos.z) < (e.def.shield ? 0.9 : 1.2);
      if (a && facingOk && e.tryAttack(a, t)) return;
      const ready = e.def.attacks.some((x) => !x.comboOnly && e.cooldowns[x.id] <= 0);
      const tokens = e.sys.tokens; const engage = ready && (tokens.holds('melee', e) || tokens.canGrant('melee')) && e.sys.onScreen(e);
      const near = e.def.attacks.find((x) => x.kind === 'melee' && !x.comboOnly) || e.def.attacks[0]; const stop = near.range[1] * 0.75;
      if (engage) {
        if (d > stop) { // approach from our flank side so groups arrive spread out
          if (d > 4) { const p = flankPoint(e, t, Math.max(stop, d * 0.5)); e.navTo(p.x, p.z, e.def.speed, dt); }
          else e.navTo(t.pos.x, t.pos.z, e.def.speed, dt);
        }
        if (d < 5) e.faceToward(t.pos.x, t.pos.z);
      } else {
        const ring = e.def.ringRange || 3.4; const p = flankPoint(e, t, ring);
        const dd = Math.hypot(p.x - e.pos.x, p.z - e.pos.z);
        if (dd > 0.4) e.navTo(p.x, p.z, d > ring + 3 ? e.def.speed : e.def.speed * 0.55, dt);
        if (d < ring + 3) e.faceToward(t.pos.x, t.pos.z);
      }
    },
    reposition(e, dt, t) { // step back off the target after a combo (gives the player room)
      const dur = e.def.weight === 'small' ? 0.45 : 0.3;
      if (distTo(e, t) < 2.4) e.navAway(t.pos.x, t.pos.z, e.def.speed * 0.6); e.faceToward(t.pos.x, t.pos.z);
      if (e.stateT >= dur) e.setState('approach');
    },
  },

  // Mirror Acolyte: faces the target to keep its mirror up, holds mid range, palms close attackers away, bursts when charged.
  mirror: {
    approach(e, dt, t) {
      const d = distTo(e, t); e.faceToward(t.pos.x, t.pos.z); e.turnMult = 1.2;
      const a = e.pickAttack(d); if (a && e.facingDiff(t.pos.x, t.pos.z) < 0.5 && e.tryAttack(a, t)) return;
      const [lo, hi] = e.def.keepRange;
      if (d > hi || !e.hasLOS(t)) e.navTo(t.pos.x, t.pos.z, e.def.speed, dt);
      else if (d < lo && d > e.def.fleeRange) e.navAway(t.pos.x, t.pos.z, e.def.speed * 0.6);
      else { e.strafeT -= dt; if (e.strafeT <= 0 || e.lastHitWall) { e.strafeSign = -e.strafeSign; e.strafeT = 1.5 + e.sys.rng.next() * 1.5; } const dx = (t.pos.x - e.pos.x) / d, dz = (t.pos.z - e.pos.z) / d; e.steer(-dz * e.strafeSign, dx * e.strafeSign, e.def.speed * 0.35); }
    },
    reposition(e, dt, t) { e.faceToward(t.pos.x, t.pos.z); if (e.stateT > 0.35) e.setState('approach'); },
  },

  // Warden Spitter: holds a distance band, strafes, retreats when crowded, fires when it has a ranged token.
  ranged: {
    approach(e, dt, t) {
      const d = distTo(e, t); const [lo, hi] = e.def.keepRange; const los = e.hasLOS(t);
      e.faceToward(t.pos.x, t.pos.z);
      if (d < e.def.fleeRange) {
        // cornered? fan point-blank (still telegraphed), else retreat
        const fan = e.cooldowns.fan <= 0 ? e.def.attacks.find((x) => x.id === 'fan') : null;
        if (fan && e.lastHitWall && e.tryAttack(fan, t)) return;
        e.navAway(t.pos.x, t.pos.z, e.def.speed); return;
      }
      if (los && d <= hi + 1.5 && (d >= lo - 0.75 || e.lastHitWall)) {
        const still = (t.vel ? Math.hypot(t.vel.x, t.vel.z) : 0) < 0.6;
        const a = e.pickAttack(d, (x) => (x.id === 'fan' ? d < 7.5 : x.id === 'mortar' ? still || d > 9 : true));
        if (a && e.facingDiff(t.pos.x, t.pos.z) < 0.5 && e.tryAttack(a, t)) return;
      }
      if (d > hi || !los) { e.navTo(t.pos.x, t.pos.z, e.def.speed, dt); return; }
      if (d < lo) { e.navAway(t.pos.x, t.pos.z, e.def.speed); return; }
      // strafe tangentially
      e.strafeT -= dt; if (e.strafeT <= 0 || e.lastHitWall) { e.strafeSign = -e.strafeSign; e.strafeT = 1.4 + e.sys.rng.next() * 1.6; }
      const dx = (t.pos.x - e.pos.x) / d, dz = (t.pos.z - e.pos.z) / d;
      e.steer(-dz * e.strafeSign, dx * e.strafeSign, e.def.speed * 0.45);
    },
    reposition(e, dt, t) { e.faceToward(t.pos.x, t.pos.z); const d = distTo(e, t); if (d < e.def.keepRange[0]) e.navAway(t.pos.x, t.pos.z, e.def.speed * 0.8); if (e.stateT > 0.5) e.setState('approach'); },
  },

  // Blinker (Ilyth tide_caster): ranged kiting, but when crowded it blinks to a tide pool 6–8 m away (destination decal first).
  blinker: {
    approach(e, dt, t) {
      const d = distTo(e, t);
      if (d < e.def.fleeRange + 0.6 && (e.cooldowns.blink ?? 0) <= 0) {
        const col = e.sys.col; const base = Math.atan2(e.pos.x - t.pos.x, e.pos.z - t.pos.z);
        for (let k = 0; k < 12; k++) {
          const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.45; const r = 6.5 + (k % 3) * 0.7;
          const x = t.pos.x + Math.sin(a) * r, z = t.pos.z + Math.cos(a) * r;
          if (col && (col.overlaps(x, z, e.radius + 0.1) || !col.lineOfSight(t.pos.x, t.pos.z, x, z))) continue;
          e.blinkTo = { x, z }; e.sys.telegraph(e, { type: 'circle', x, z, r: 0.9, angle: 0, facing: 0, len: 0, width: 0, inner: 0 }, 0.45, 'blink', 0x3fe3ff);
          e.setState('blink'); return;
        }
      }
      BRAINS.ranged.approach(e, dt, t);
    },
    reposition(e, dt, t) { BRAINS.ranged.reposition(e, dt, t); },
  },

  // Brute: pound up close, charge across open ground (needs a clear lane), lumbers otherwise.
  heavy: {
    approach(e, dt, t) {
      const d = distTo(e, t);
      const pound = e.cooldowns.pound <= 0 && d <= 3.0 ? e.def.attacks.find((x) => x.id === 'pound') : null;
      if (pound && e.tryAttack(pound, t)) return;
      const grasp = (e.cooldowns.grasp ?? 1) <= 0 && d >= 3.5 && d <= 6.5 ? e.def.attacks.find((x) => x.id === 'grasp') : null; // Varn tome_brute
      if (grasp && e.facingDiff(t.pos.x, t.pos.z) < 0.5 && e.tryAttack(grasp, t)) return;
      const charge = e.cooldowns.charge <= 0 && d >= 4.5 && d <= 13 ? e.def.attacks.find((x) => x.id === 'charge') : null;
      if (charge && e.facingDiff(t.pos.x, t.pos.z) < 0.6 && e.sys.laneClear(e, t, charge.shape.width / 2) && e.tryAttack(charge, t)) return;
      e.navTo(t.pos.x, t.pos.z, e.def.speed, dt);
      if (d < 14) e.faceToward(t.pos.x, t.pos.z);
    },
    reposition(e, dt, t) { e.faceToward(t.pos.x, t.pos.z); if (e.stateT > 0.25) e.setState('approach'); },
  },

  // Swarmling: rush in, explode when an explode token is free, otherwise orbit the ring waiting.
  swarm: {
    approach(e, dt, t) {
      const d = distTo(e, t); const a = e.pickAttack(d);
      if (a && e.tryAttack(a, t)) return;
      const tokens = e.sys.tokens;
      if (tokens.canGrant('explode') || tokens.holds('explode', e)) e.navTo(t.pos.x, t.pos.z, e.def.speed, dt);
      else { e.flank += dt * 0.9 * e.strafeSign; if (e.flank > TAU) e.flank -= TAU; const p = flankPoint(e, t, e.def.ringRange); e.navTo(p.x, p.z, e.def.speed * 0.7, dt); }
    },
    reposition(e) { e.setState('approach'); },
  },
};
