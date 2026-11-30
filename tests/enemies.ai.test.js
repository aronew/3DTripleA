import { describe, it, expect } from 'vitest';
import { createHarness, openArena, pillarArena, buildCollision } from '../src/game/enemies/harness.js';
import { ENEMY_DEFS, TELEGRAPH_MIN, PROJECTILE_DEFS } from '../src/game/enemies/index.js';
import { BOSS_DEFS } from '../src/game/enemies/boss.js';
import { shapeContains } from '../src/game/enemies/shapes.js';
import { RNG } from '../src/core/rng.js';

const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

describe('enemy defs', () => {
  it('every attack telegraph meets the weight-class minimum and has a tier', () => {
    for (const d of [...Object.values(ENEMY_DEFS), ...Object.values(BOSS_DEFS)]) {
      expect(['fodder', 'standard', 'elite', 'miniboss', 'boss']).toContain(d.tier);
      for (const a of d.attacks) {
        if (a.kind === 'summon') continue;
        expect(a.telegraph, `${d.type}.${a.id}`).toBeGreaterThanOrEqual(TELEGRAPH_MIN[d.weight] - 1e-9);
      }
    }
    expect(TELEGRAPH_MIN.small).toBeGreaterThanOrEqual(0.45); expect(TELEGRAPH_MIN.heavy).toBeGreaterThanOrEqual(0.7);
  });
  it('projectile telegraph lanes are wider than the orb (capsule covers the hitbox)', () => {
    for (const d of Object.values(ENEMY_DEFS)) for (const a of d.attacks) if (a.kind === 'projectile') expect(a.shape.width / 2).toBeGreaterThanOrEqual(PROJECTILE_DEFS[a.projectile].radius);
  });
  it('shape tests', () => {
    expect(shapeContains({ type: 'circle', x: 0, z: 0, r: 2 }, 1.9, 0, 0)).toBe(true);
    expect(shapeContains({ type: 'ring', x: 0, z: 0, r: 4, inner: 2 }, 1, 0, 0)).toBe(false);
    expect(shapeContains({ type: 'ring', x: 0, z: 0, r: 4, inner: 2 }, 3, 0, 0)).toBe(true);
    expect(shapeContains({ type: 'sector', x: 0, z: 0, r: 3, angle: Math.PI / 2, facing: 0 }, 0, 2, 0)).toBe(true);
    expect(shapeContains({ type: 'sector', x: 0, z: 0, r: 3, angle: Math.PI / 2, facing: 0 }, 0, -2, 0)).toBe(false);
    expect(shapeContains({ type: 'line', x: 0, z: 0, len: 5, width: 1, facing: Math.PI / 2 }, 4, 0.3, 0)).toBe(true);
    expect(shapeContains({ type: 'line', x: 0, z: 0, len: 5, width: 1, facing: Math.PI / 2 }, 4, 1.2, 0)).toBe(false);
  });
});

describe('enemy behaviours (headless, deterministic)', () => {
  it('a husk reaches a stationary target and lands its 2-hit swipe after telegraphs', () => {
    const h = createHarness({ map: openArena(24, 24), seed: 3 });
    const e = h.spawn('husk', 0, 7);
    h.run(600);
    const hits = h.hitsOnPlayer();
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const ids = new Set(hits.map((x) => x.p.hit.tags[2])); expect(ids.has('swipe')).toBe(true); expect(ids.has('swipe2')).toBe(true);
    expect(dist(e, h.player)).toBeLessThan(3);
  });
  it('a husk paths around a wall (flow field) to reach the target', () => {
    const map = openArena(26, 26).map((r) => r.split(''));
    for (let x = 4; x < 22; x++) map[10][x] = '#'; // wall between spawn (north) and player (south)
    const h = createHarness({ map: map.map((r) => r.join('')), seed: 5, playerAt: [0, 6] });
    const e = h.spawn('husk', 0, -9);
    const n = h.run(1500, () => h.hitsOnPlayer().length > 0);
    expect(n).toBeLessThan(1500); expect(dist(e, h.player)).toBeLessThan(3);
  });
  it('a spitter keeps its distance band and fires telegraphed orbs', () => {
    const h = createHarness({ map: openArena(34, 34), seed: 9 });
    const e = h.spawn('warden_spitter', 0, 3); // starts too close
    let far = 0, samples = 0;
    for (let i = 0; i < 900; i++) { h.step(); if (i > 240) { samples++; if (dist(e, h.player) >= 5.5) far++; } }
    expect(far / samples).toBeGreaterThan(0.85);
    expect(h.log.some((l) => l.type === 'telegraph' && l.p.entity === e && l.p.shape.type === 'line')).toBe(true);
    expect(h.hitsOnPlayer().length).toBeGreaterThan(0);
  });
  it('a spitter retreats from an approaching player', () => {
    const h = createHarness({ map: openArena(40, 40), seed: 2 });
    const e = h.spawn('warden_spitter', 0, -8); h.run(60);
    h.player.script = (t, p) => { const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, l = Math.hypot(dx, dz) || 1; p.vel.set((dx / l) * 3, 0, (dz / l) * 3); };
    h.run(240); expect(dist(e, h.player)).toBeGreaterThan(4.0);
  });
  it('a brute charge stops at a wall and self-stuns (punish window)', () => {
    const map = openArena(30, 30);
    const h = createHarness({ map, seed: 4, playerAt: [0, -12] }); // player near north wall
    const e = h.spawn('brute', 0, -2);
    let stunned = false, charged = false;
    h.player.godMode = true; h.player.invulnerable = false;
    for (let i = 0; i < 900; i++) {
      h.step(); if (e.atk?.def.id === 'charge' && e.atk.phase === 'active') { charged = true; h.player.pos.x = 8; } // sidestep the charge
      if (e.wallStunned) { stunned = true; break; }
      expect(h.col.overlaps(e.pos.x, e.pos.z, e.radius * 0.98)).toBe(false);
    }
    expect(charged).toBe(true); expect(stunned).toBe(true);
    expect(e.atk.phase).toBe('recover');
    const before = e.hp; e.takeHit({ damage: 20, dir: { x: 0, z: 1 }, element: 'physical' }); expect(before - e.hp).toBeGreaterThan(20 * 100 / 125); // punish bonus
  });
  it('a sentinel shield reduces frontal damage but not rear damage', () => {
    const h = createHarness({ map: openArena(20, 20) });
    const e = h.spawn('sentinel', 0, 4, { facing: Math.PI }); e.facing = Math.PI; // facing the player (−Z)
    const front = e.takeHit({ damage: 40, dir: { x: 0, z: 1 }, element: 'physical' }); // attacker at −Z hitting toward +Z
    const back = e.takeHit({ damage: 40, dir: { x: 0, z: -1 }, element: 'physical' });
    expect(front.blocked).toBe(true); expect(back.blocked).toBe(false); expect(front.damage * 2.5).toBeLessThan(back.damage);
  });
  it('a swarmling shows a 0.8 s ring before exploding and dies', () => {
    const h = createHarness({ map: openArena(20, 20), seed: 8 });
    const e = h.spawn('swarmling', 0, 5);
    h.run(400);
    const tg = h.log.find((l) => l.type === 'telegraph' && l.p.entity === e);
    expect(tg.p.duration).toBeGreaterThanOrEqual(0.8); expect(tg.p.shape.type).toBe('circle');
    expect(e.alive).toBe(false); expect(e.cause).toBe('self');
    expect(h.hitsOnPlayer().length).toBe(1);
  });
  it('small enemies flinch (attack cancelled); heavies keep super armor during windup', () => {
    const h = createHarness({ map: openArena(20, 20), seed: 1 });
    const husk = h.spawn('husk', 0, 1.6); h.run(1, () => false);
    h.run(200, () => husk.atk?.phase === 'telegraph');
    expect(husk.atk?.phase).toBe('telegraph');
    husk.takeHit({ damage: 5, dir: { x: 0, z: 1 }, element: 'physical', poiseDamage: 1 });
    expect(husk.state).toBe('attack'); // poise intact → no flinch from chip damage
    husk.takeHit({ damage: 5, dir: { x: 0, z: 1 }, element: 'physical', poiseDamage: 25 });
    expect(husk.state).toBe('flinch'); expect(h.log.some((l) => l.type === 'telegraph:cancel' && l.p.entity === husk)).toBe(true);
    const brute = h.spawn('brute', 5, 0); brute.pos.set(1.5, 0, 0);
    h.run(300, () => brute.atk?.phase === 'telegraph');
    expect(brute.superArmor).toBe(true);
    brute.takeHit({ damage: 30, dir: { x: 1, z: 0 }, element: 'physical', poiseDamage: 200, knockback: 10 });
    expect(brute.state).toBe('attack'); expect(Math.hypot(brute.knock.x, brute.knock.z)).toBeLessThan(1);
  });
  it('knockback is consumed cleanly and never pushes through walls', () => {
    const h = createHarness({ map: openArena(12, 12), seed: 1 });
    const e = h.spawn('husk', 3.5, 0); h.sys.setAI(false);
    e.state = 'idle'; e.takeHit({ damage: 1, dir: { x: 1, z: 0 }, element: 'physical', knockback: 30 });
    for (let i = 0; i < 60; i++) { h.step(); expect(h.col.overlaps(e.pos.x, e.pos.z, e.radius * 0.98)).toBe(false); }
    expect(Math.hypot(e.knock.x, e.knock.z)).toBe(0);
  });
  it('shock slows movement', () => {
    const run = (shock) => { const h = createHarness({ map: openArena(40, 40), seed: 1, playerAt: [0, 15] }); const e = h.spawn('husk', 0, -15); if (shock) e.statuses.set('shock', { id: 'shock', stacks: 5, t: 99, tick: 0 }); h.run(90); return e.pos.z + 15; };
    expect(run(true)).toBeLessThan(run(false) * 0.8);
  });
});

describe('round 2: poise flinch, commit window, gap closers, mirror, evade', () => {
  it('rapid-fire hits cannot stunlock: flinch immunity after a poise break lets the husk attack', () => {
    const h = createHarness({ map: openArena(24, 24), seed: 2 });
    const e = h.spawn('husk', 0, 2.5); let flinches = 0, prev = e.state, telegraphs = 0;
    h.events.on('telegraph', (p) => { if (p.entity === e) telegraphs++; });
    for (let i = 0; i < 600; i++) { // 10 shots/s, 4 poise each (sidearm-like)
      if (i % 6 === 0 && e.alive) e.takeHit({ damage: 0, dir: { x: 0, z: 1 }, element: 'arc', poiseDamage: 4, tags: ['projectile'] });
      h.step(); if (e.state === 'flinch' && prev !== 'flinch') flinches++; prev = e.state;
    }
    expect(flinches).toBeGreaterThan(0); expect(flinches).toBeLessThanOrEqual(10); expect(telegraphs).toBeGreaterThan(1);
    expect(h.hitsOnPlayer().length).toBeGreaterThan(0);
  });
  it('commit window: the last 0.25 s of a telegraph cannot be interrupted', () => {
    const h = createHarness({ map: openArena(20, 20), seed: 1 });
    const e = h.spawn('husk', 0, 1.8);
    h.run(300, () => e.atk?.phase === 'telegraph' && e.atk.tele - e.atk.t < 0.2);
    e.takeHit({ damage: 5, dir: { x: 0, z: 1 }, element: 'physical', poiseDamage: 99, knockback: 8 });
    expect(e.state).toBe('attack');
  });
  it('husk leap closes the gap onto the target position with a ≥0.45 s landing circle', () => {
    const h = createHarness({ map: openArena(26, 26), seed: 4 });
    const e = h.spawn('husk', 0, 6.5);
    h.run(400, () => e.atk?.def.id === 'leap' && e.atk.phase === 'recover');
    const tg = h.log.find((l) => l.type === 'telegraph' && l.p.attackId === 'leap');
    expect(tg).toBeTruthy(); expect(tg.p.duration).toBeGreaterThanOrEqual(0.45); expect(dist(e, h.player)).toBeLessThan(2.2);
    expect(h.hitsOnPlayer().some((x) => x.p.hit.tags[2] === 'leap')).toBe(true);
  });
  it('spitter mortar punishes standing still but is dodged by moving', () => {
    const still = createHarness({ map: openArena(34, 34), seed: 6 }); const a = still.spawn('warden_spitter', 0, -9); a.cooldowns.orb = a.cooldowns.fan = 99;
    still.run(600); expect(still.hitsOnPlayer().some((x) => x.p.hit.tags[2] === 'mortar')).toBe(true);
    const mover = createHarness({ map: openArena(34, 34), seed: 6 }); const b = mover.spawn('warden_spitter', 0, -9); b.cooldowns.orb = b.cooldowns.fan = 99;
    mover.player.script = (t, p) => p.vel.set(Math.cos(t * 0.8) * 4, 0, -Math.sin(t * 0.8) * 4); // constant 4 m/s circle
    mover.run(600); expect(mover.hitsOnPlayer().some((x) => x.p.hit.tags[2] === 'mortar')).toBe(false);
  });
  it('mirror acolyte blocks frontal projectiles, charges, and answers with a telegraphed burst; melee from behind works', () => {
    const h = createHarness({ map: openArena(24, 24), seed: 3 });
    const e = h.spawn('mirror_acolyte', 0, -6); h.run(60); e.facing = 0; // facing +Z toward the player
    const r = e.takeHit({ damage: 30, dir: { x: 0, z: -1 }, element: 'arc', poiseDamage: 5, tags: ['projectile'] });
    expect(r.blocked).toBe(true); expect(r.damage).toBe(0); expect(e.mirrorCharge).toBe(1);
    e.takeHit({ damage: 30, dir: { x: 0, z: -1 }, element: 'arc', tags: ['projectile'] }); e.takeHit({ damage: 30, dir: { x: 0, z: -1 }, element: 'arc', tags: ['projectile'] });
    const back = e.takeHit({ damage: 30, dir: { x: 0, z: 1 }, element: 'physical', tags: ['light'] }); expect(back.damage).toBeGreaterThan(20);
    h.run(400, () => h.log.some((l) => l.type === 'telegraph' && l.p.attackId === 'mirror_burst'));
    expect(h.log.some((l) => l.type === 'telegraph' && l.p.attackId === 'mirror_burst' && l.p.duration >= 0.6)).toBe(true);
  });
  it('emits evade once per hitbox when the target is invulnerable inside it (and takes no damage)', () => {
    const h = createHarness({ map: openArena(20, 20), seed: 1 });
    const e = h.spawn('husk', 0, 1.8); let evades = 0; h.events.on('evade', (p) => { if (p.target === h.player) evades++; });
    h.run(300, () => e.atk?.phase === 'telegraph' && e.atk.tele - e.atk.t < 0.05);
    h.player.invulnerable = true; h.run(12); h.player.invulnerable = false;
    expect(evades).toBe(1); expect(h.hitsOnPlayer().length).toBe(0);
  });
  it('brute charge keeps a lane telegraph visible while travelling; pound wave is narrow and fast', () => {
    const h = createHarness({ map: openArena(30, 30), seed: 4, godMode: true }); const e = h.spawn('brute', 0, -9); e.cooldowns.pound = 99;
    h.run(600, () => e.atk?.def.id === 'charge' && e.atk.phase === 'active');
    h.run(3); expect(h.sys.telegraphs.some((t) => t.owner === e && t.attackId === 'charge_lane')).toBe(true);
    const w = ENEMY_DEFS.brute.attacks.find((a) => a.id === 'pound').wave; expect(w.time).toBeLessThanOrEqual(0.25); expect(w.band).toBeLessThanOrEqual(0.6);
  });
  it('melee token cap rises to 3 from depth 1', () => {
    const h = createHarness({ map: openArena(20, 20) }); h.sys.setIntensity(0, 1); expect(h.sys.tokens.caps.melee.max).toBe(3);
  });
});

describe('round 3: micro-freeze, dodge probe data, planet behaviours, off-screen mortar', () => {
  it('gun micro-freeze holds AI at most once per 0.15 s and never during telegraph/active (G2-C)', () => {
    const h = createHarness({ map: openArena(24, 24), seed: 2 }); const e = h.spawn('husk', 0, 7); h.run(60);
    let frozenFrames = 0;
    for (let i = 0; i < 120; i++) { e.freezeT = 0.06; e.hitFreezeT = 0.06; const x = e.pos.x, z = e.pos.z; h.step(); if (e._frozen) frozenFrames++; }
    expect(frozenFrames).toBeGreaterThan(5); expect(frozenFrames).toBeLessThan(120 * 0.6); // rapid fire can't hold it permanently
    h.run(400, () => e.atk?.phase === 'telegraph'); const t0 = e.atk.t; e.freezeT = 0.06; h.step();
    expect(e.atk.t).toBeGreaterThan(t0); // committed windup keeps its timer (decal stays in sync)
  });
  it('hitboxes expose locked shape + activation/end time and are kept in recentHitboxes (G2-D)', () => {
    const h = createHarness({ map: openArena(20, 20), seed: 1 }); const e = h.spawn('husk', 0, 1.8);
    h.run(300, () => h.sys.recentHitboxes.length > 0); const hb = h.sys.recentHitboxes[0];
    expect(hb.lockedShape.type).toBe('sector'); expect(hb.activeAt).toBeCloseTo(hb.start); expect(hb.end).toBeGreaterThan(hb.start);
    const tg = h.log.find((l) => l.type === 'telegraph' && l.p.entity === e); expect(tg.p.activeAt).toBeCloseTo(tg.t + tg.p.duration, 5);
    h.run(60); expect(h.sys.recentHitboxes.includes(hb)).toBe(true); expect(h.sys.hitboxes.includes(hb)).toBe(false);
  });
  it('Ilyth tide caster blinks away through a destination decal when crowded', () => {
    const h = createHarness({ map: openArena(30, 30), seed: 5 }); const e = h.spawn('tide_caster', 0, -3); let blinks = 0;
    h.events.on('enemy:blink', (p) => { if (p.entity === e) blinks++; }); h.run(240);
    expect(blinks).toBeGreaterThan(0); expect(h.log.some((l) => l.type === 'telegraph' && l.p.attackId === 'blink')).toBe(true);
    expect(Math.hypot(e.pos.x, e.pos.z)).toBeGreaterThan(4);
  });
  it('Varn tome brute grasp drags the target toward it', () => {
    const h = createHarness({ map: openArena(30, 30), seed: 2 }); const e = h.spawn('tome_brute', 0, -5); e.cooldowns.charge = 99; e.cooldowns.pound = 99; e.cooldowns.grasp = 0;
    let pulled = null; h.events.on('hit', (p) => { if (p.target === h.player && p.hit.tags[2] === 'grasp') pulled = p.hit.dir; });
    h.run(400, () => pulled); expect(pulled).toBeTruthy(); expect(pulled.z).toBeLessThan(-0.5); // toward the brute (−Z)
  });
  it('a spitter never lobs a mortar from off-screen (G2-L)', () => {
    const h = createHarness({ map: openArena(60, 60), seed: 3 }); const e = h.spawn('warden_spitter', 0, -8); e.cooldowns.orb = e.cooldowns.fan = 99;
    h.run(400, () => e.atk?.def.id === 'mortar' && e.atk.phase === 'aim'); e.pos.set(25, 0, 0); h.run(60);
    expect(h.log.some((l) => l.type === 'telegraph' && l.p.attackId === 'mortar' && Math.hypot(l.p.entity.pos.x - h.player.pos.x, 0) > 14)).toBe(false);
  });
});

describe('attack tokens', () => {
  it('caps simultaneous melee attackers at 2 in a crowd of 8 husks', () => {
    const h = createHarness({ map: openArena(30, 30), seed: 11 });
    const es = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; es.push(h.spawn('husk', Math.sin(a) * 6, Math.cos(a) * 6)); }
    let peak = 0;
    for (let i = 0; i < 1200; i++) { h.step(); const n = es.filter((e) => e.atk && (e.atk.phase === 'telegraph' || e.atk.phase === 'active' || e.atk.phase === 'aim')).length; peak = Math.max(peak, n); }
    expect(peak).toBeLessThanOrEqual(2); expect(h.sys.tokens.peak.melee).toBe(2);
    expect(h.hitsOnPlayer().length).toBeGreaterThan(3);
  });
  it('off-screen ranged enemies wait', () => {
    const h = createHarness({ map: openArena(60, 60), seed: 1 });
    const e = h.spawn('warden_spitter', 20, 0); h.run(10);
    expect(h.sys.onScreen(e)).toBe(false);
  });
});

describe('robustness: enemies never end inside solids', () => {
  it('2000 steps × random seeded pillar arenas with mixed rosters and a moving target', () => {
    const types = ['husk', 'warden_spitter', 'brute', 'swarmling', 'sentinel'];
    for (let seed = 1; seed <= 4; seed++) {
      const h = createHarness({ map: pillarArena(30, 30, seed, 0.07), seed, godMode: true });
      const rng = new RNG(seed * 77);
      for (let i = 0; i < 10; i++) { for (let k = 0; k < 50; k++) { const x = rng.range(-13, 13), z = rng.range(-13, 13); if (!h.col.overlaps(x, z, 1.1) && Math.hypot(x, z) > 4) { h.spawn(rng.pick(types), x, z); break; } } }
      h.player.script = (t, p) => { p.vel.set(Math.sin(t * 0.7) * 3, 0, Math.cos(t * 0.45) * 3); };
      for (let i = 0; i < 2000; i++) {
        h.step();
        for (const e of h.sys.list) if (h.col.overlaps(e.pos.x, e.pos.z, e.radius * 0.97)) throw new Error(`seed ${seed} step ${i}: ${e.id} inside solid at ${e.pos.x.toFixed(2)},${e.pos.z.toFixed(2)}`);
      }
      expect(h.hitsOnPlayer().length).toBeGreaterThan(0);
    }
  });
});

describe('projectiles', () => {
  it('a spitter orb that reaches a standing target deals damage (regression)', () => {
    const h = createHarness({ map: openArena(26, 26), seed: 3 }); const e = h.spawn('warden_spitter', 0, -7); e.cooldowns.mortar = 99; e.cooldowns.fan = 99;
    h.run(400); expect(h.hitsOnPlayer().some((x) => (x.p.hit.tags || []).includes('ember_orb'))).toBe(true);
  });
});
