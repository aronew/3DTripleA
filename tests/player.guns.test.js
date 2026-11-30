import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/events.js';
import { CollisionWorld } from '../src/core/collision.js';
import { GameWorld } from '../src/game/world.js';
import { Player } from '../src/game/player/player.js';
import { createEntity } from '../src/game/combat/entity.js';
import { GUNS } from '../src/game/weapons/guns.js';
import { Hitbox } from '../src/game/combat/hitboxes.js';

function setup({ loadout = ['rifle', 'glaive'], walls = [], meta = null } = {}) {
  const events = new EventBus(); const log = []; events.on('*', (type, p) => log.push({ type, p }));
  const input = { virtual: { move: [0, 0], aimPoint: [0, 10], held: new Set() }, q: [], device: 'virtual', mouse: {},
    consumePresses() { const q = this.q; this.q = []; return q; }, moveVector() { return { x: this.virtual.move[0], y: this.virtual.move[1] }; },
    held(a) { return this.virtual.held.has(a); }, stickAim() { return null; }, press(a) { this.q.push({ action: a }); } };
  const engine = { hitstop: 0, timeScale: 1, hs: [], addHitstop(s) { this.hs.push(s); } };
  const ctx = { events, input, settings: { v: { aimAssist: 0, reducedMotion: false }, get(k) { return this.v[k]; } }, engine, meta: meta ? { playerStats: () => meta } : undefined };
  const col = new CollisionWorld({ cellSize: 2, width: 30, height: 30, originX: -30, originZ: -30 }); col.solid.fill(0);
  for (const w of walls) col.boxes.push(w);
  const world = new GameWorld(ctx, { collision: col });
  const player = new Player(ctx, world, { x: 0, z: 0, loadout }); world.addEntity(player);
  const step = (n = 1) => { for (let i = 0; i < n; i++) world.fixedUpdate(1 / 60); };
  const count = (t, f = () => true) => log.filter((l) => l.type === t && f(l.p)).length;
  return { ctx, world, player, input, step, log, count, engine, events };
}
const dummy = (w, x, z, o = {}) => w.addEntity(createEntity({ kind: 'enemy', team: 'enemy', x, z, hp: 99999, maxPoise: 9999, radius: 0.5, pushable: false, ...o }));
const R = GUNS.rifle;

describe('Ember Rifle', () => {
  it('fires on the windup frame, emits gun:fire with muzzle/dir/kind, consumes ammo', () => {
    const s = setup(); s.input.press('attack'); s.step(2); expect(s.count('gun:fire')).toBe(0); s.step(1);
    expect(s.count('gun:fire')).toBe(1); const e = s.log.find((l) => l.type === 'gun:fire').p;
    expect(e.kind).toBe('rifle'); expect(e.muzzle.y).toBeGreaterThan(0.5); expect(e.dir.z).toBeCloseTo(1);
    expect(s.player.gunStates.rifle.mag).toBe(R.ammo.size - 1); expect(s.player.latency.at(-1).frames).toBe(0);
  });
  it('tap-tap-finisher chain: holding fire runs l1 → l2 → 3-round burst (5 rounds)', () => {
    const s = setup(); s.input.virtual.held.add('attack'); s.input.press('attack'); s.step(40);
    const ids = s.log.filter((l) => l.type === 'attack:start').map((l) => l.p.attackId);
    expect(ids.slice(0, 3)).toEqual(['rifle_l1', 'rifle_l2', 'rifle_l3']);
    expect(s.count('gun:fire', (p) => p.attackId !== 'rifle_l1' && p.attackId !== 'rifle_l2')).toBeGreaterThanOrEqual(3);
  });
  it('strafes at ≥0.85× speed while firing with facing locked to aim', () => {
    const s = setup(); s.input.virtual.held.add('attack'); s.input.virtual.move = [1, 0]; s.input.virtual.aimPoint = [0, 10]; s.input.press('attack'); s.step(30);
    expect(s.player.state).toBe('attack'); expect(Math.hypot(s.player.moveVel.x, s.player.moveVel.z)).toBeGreaterThanOrEqual(0.85 * 7 - 0.01);
    expect(Math.abs(s.player.facing - Math.atan2(s.player.aimDir.x, s.player.aimDir.z))).toBeLessThan(0.05); expect(s.player.pos.x).toBeGreaterThan(2);
  });
  it('dash cancels on any frame after a shot fires', () => {
    const s = setup(); s.input.press('attack'); s.step(3); s.input.press('dash'); s.step(1); expect(s.player.state).toBe('dash');
  });
  it('empty magazine: the press reloads; reload refills after reloadFrames', () => {
    const s = setup(); s.player.gunStates.rifle = { mag: 0, heat: 0 }; s.input.press('attack'); s.step(1);
    expect(s.player.state).toBe('reload'); s.step(R.ammo.reloadFrames + 1); expect(s.player.gunStates.rifle.mag).toBe(R.ammo.size); expect(s.count('reload:end')).toBe(1);
  });
  it('perfect reload in the window empowers the next magazine (+25% damage)', () => {
    const base = setup(); const d0 = dummy(base.world, 0, 5); base.input.press('attack'); base.step(20); const plain = 99999 - d0.hp;
    const s = setup(); const d = dummy(s.world, 0, 5); s.player.gunStates.rifle = { mag: 3, heat: 0 }; s.input.press('reload'); s.step(1);
    s.step(R.ammo.perfect[0]); s.input.press('reload'); s.step(1);
    expect(s.count('reload:perfect')).toBe(1); expect(s.player.state).toBe('move'); expect(s.player.gunStates.rifle.empowered).toBeTruthy();
    s.input.press('attack'); s.step(20); expect(99999 - d.hp).toBe(Math.round(plain * 1.25));
  });
  it('early press jams (longer reload); reload is dash-cancellable', () => {
    const s = setup(); s.player.gunStates.rifle = { mag: 2, heat: 0 }; s.input.press('reload'); s.step(12); s.input.press('reload'); s.step(1);
    expect(s.count('reload:jam')).toBe(1); expect(s.player.reload.frames).toBe(R.ammo.reloadFrames + R.ammo.jamFrames);
    s.input.press('dash'); s.step(1); expect(s.player.state).toBe('dash'); expect(s.count('reload:cancel')).toBe(1); expect(s.player.gunStates.rifle.mag).toBe(2);
  });
  it('charged rail pierces every enemy in line and ignites', () => {
    const s = setup(); const a = dummy(s.world, 0, 4), b = dummy(s.world, 0, 8), c = dummy(s.world, 0, 12);
    s.input.virtual.held.add('heavy'); s.input.press('heavy'); s.step(40); s.input.virtual.held.delete('heavy'); s.step(20);
    expect(s.log.filter((l) => l.type === 'attack:start').at(-1).p.attackId).toBe('rifle_rail');
    for (const d of [a, b, c]) { expect(d.hp).toBeLessThan(99999); expect(d.statuses.get('burn')).toBeTruthy(); }
  });
  it('gun hits use per-target micro-freeze, not global hit-stop', () => {
    const s = setup(); const d = dummy(s.world, 0, 4); s.input.press('attack'); s.step(10);
    expect(d.hp).toBeLessThan(99999); expect(s.engine.hs.length).toBe(0); expect(s.count('hit:freeze')).toBe(1);
  });
  it('incendiary grenade lands at the aim point and explodes with burn pulses', () => {
    const s = setup(); const d = dummy(s.world, 0, 7); s.input.virtual.aimPoint = [0, 7]; s.input.press('special'); s.step(150);
    expect(s.count('gun:explode')).toBe(1); expect(d.hp).toBeLessThan(99999 - 18); expect(s.count('hit', (p) => p.target === d)).toBeGreaterThanOrEqual(3);
  });
  it('E with a gun active is a close-range bash (secondary band)', () => {
    const s = setup(); const d = dummy(s.world, 0, 1.6); s.input.press('ranged'); s.step(14);
    expect(s.log.filter((l) => l.type === 'attack:start').at(-1).p.attackId).toBe('gun_bash'); expect(d.hp).toBeLessThan(99999);
  });
});

describe('Scatter Cannon', () => {
  it('fires a pellet fan; damage falls off with distance', () => {
    const near = setup({ loadout: ['scatter'] }); const dn = dummy(near.world, 0, 2.5, { radius: 1.2 });
    near.input.press('attack'); near.step(20);
    expect(near.count('projectile:spawn')).toBe(7);
    const far = setup({ loadout: ['scatter'] }); const df = dummy(far.world, 0, 7, { radius: 1.2 }); far.input.press('attack'); far.step(30);
    expect(99999 - dn.hp).toBeGreaterThan(99999 - df.hp);
  });
  it('slug staggers (huge poise damage)', () => {
    const s = setup({ loadout: ['scatter'] }); const d = dummy(s.world, 0, 4, { maxPoise: 60 }); s.input.press('heavy'); s.step(30);
    expect(s.log.some((l) => l.type === 'hit' && l.p.target === d && l.p.result.staggered)).toBe(true);
  });
  it('concussive blast knocks enemies back and recoils the player', () => {
    const s = setup({ loadout: ['scatter'] }); const d = dummy(s.world, 0, 2.5, { pushable: true, mass: 1 }); s.input.press('special'); s.step(40);
    expect(d.pos.z).toBeGreaterThan(3.5); expect(s.player.pos.z).toBeLessThan(-0.5);
  });
});

describe('Void Lance', () => {
  it('sustained beam ramps damage, stacks Corrode and heats; release stops it', () => {
    const s = setup({ loadout: ['lance'] }); const d = dummy(s.world, 0, 5);
    s.input.virtual.held.add('attack'); s.input.press('attack'); s.step(70);
    const hits = s.log.filter((l) => l.type === 'hit' && l.p.target === d).map((l) => l.p.result.damage);
    expect(hits.length).toBeGreaterThan(6); expect(hits.at(-1)).toBeGreaterThan(hits[0]);
    expect(d.statuses.get('corrode').stacks).toBeGreaterThanOrEqual(2); expect(s.player.gunStates.lance.heat).toBeGreaterThan(40);
    s.input.virtual.held.delete('attack'); s.step(30); expect(s.count('gun:beam:stop')).toBe(1); expect(s.player.state).toBe('move');
  });
  it('overheats into a forced vent', () => {
    const s = setup({ loadout: ['lance'] }); s.input.virtual.held.add('attack'); s.input.press('attack'); s.step(140);
    expect(s.count('gun:overheat')).toBe(1); expect(s.player.state).toBe('reload');
    s.input.virtual.held.delete('attack'); s.step(GUNS.lance.heat.overheatFrames + 2); expect(s.player.gunStates.lance.heat).toBe(0);
  });
  it('gravity well pulls enemies toward its centre', () => {
    const s = setup({ loadout: ['lance'] }); const d = dummy(s.world, 3, 7, { pushable: true }); s.input.virtual.aimPoint = [0, 7]; s.input.press('special'); s.step(90);
    expect(s.count('gun:well')).toBe(1); expect(Math.hypot(d.pos.x, d.pos.z - 7)).toBeLessThan(2.5);
  });
});

describe('loadout / feel', () => {
  it('Tab swaps primary ↔ secondary (gun ↔ melee) and rig action ids follow (no melee ids on guns)', () => {
    const s = setup(); expect(s.player.isGun).toBe(true); s.player.update(1 / 60); expect(s.player._rigState.action.name).toBe('gun_aim');
    s.input.press('swap'); s.step(1); expect(s.player.weaponId).toBe('glaive'); s.player.update(1 / 60); expect(s.player._rigState.action).toBe(null);
  });
  it('melee hits at close range deal bonus poise', () => {
    const s = setup({ loadout: ['glaive'] }); const d = dummy(s.world, 0, 1.6, { maxPoise: 1000 }); s.input.press('attack'); s.step(14);
    expect(1000 - d.poise).toBeCloseTo(9 * 1.3, 3);
  });
  it('G1-13: dashing straight into a wall does not consume a charge', () => {
    const s = setup({ walls: [{ minX: -5, maxX: 5, minZ: 0.6, maxZ: 2 }] }); s.input.virtual.move = [0, -1]; // screen down = +Z (into the wall)
    s.input.press('dash'); s.step(16); expect(s.player.dashCharges).toBe(2); expect(s.count('dash:refund')).toBe(1);
  });
  it('G1-04: i-frame overlap with a live enemy hitbox emits evade once and pays off a perfect dodge', () => {
    const s = setup(); const foe = dummy(s.world, 0, 3);
    s.input.virtual.move = [1, 0]; s.input.press('dash'); s.step(4); expect(s.player.invulnerable).toBe(true);
    s.world.hitboxes.push(new Hitbox({ owner: foe, team: 'enemy', follow: false, x: s.player.pos.x, z: s.player.pos.z, shape: { type: 'circle', r: 3 }, hit: { damage: 10 }, start: s.world.time, end: s.world.time + 0.5 }));
    s.step(3);
    expect(s.count('evade')).toBe(1); expect(s.count('player:perfectDash')).toBe(1); expect(s.ctx.engine.timeScale).toBeCloseTo(0.4);
    s.world.update(0.3); expect(s.ctx.engine.timeScale).toBe(1); expect(s.player.hp).toBe(s.player.maxHp);
  });
});

describe('meta gun stats + gun procs (src/meta README)', () => {
  const gun = (o) => ({ gun: { magSizeMult: 1, reloadSpeed: 1, perfectReloadDamagePct: 0, extraPierce: 0, extraPellets: 0, beamRampMult: 1, heatCapacityMult: 1, ...o }, critChance: 0 });
  it('magSizeMult / reloadSpeed / perfectReloadDamagePct', () => {
    const s = setup({ meta: gun({ magSizeMult: 1.5, reloadSpeed: 2, perfectReloadDamagePct: 20 }) });
    expect(s.player.hud().magMax).toBe(27); expect(s.player.gunStates.rifle.mag).toBe(27);
    s.player.gunStates.rifle.mag = 1; s.input.press('reload'); s.step(1);
    expect(s.player.reload.frames).toBe(25); expect(s.player.reload.perfect).toEqual([12, 16]);
    s.step(12); s.input.press('reload'); s.step(1);
    expect(s.player.gunStates.rifle.empowered?.damagePct).toBe(45); expect(s.player.gunStates.rifle.mag).toBe(27);
  });
  it('reload is driven by the `reload` action, not interact', () => {
    const s = setup(); s.player.gunStates.rifle = { mag: 3, heat: 0 }; s.input.press('interact'); s.step(2); expect(s.player.state).toBe('move');
    s.input.press('reload'); s.step(1); expect(s.player.state).toBe('reload');
  });
  it('extraPellets and extraPierce', () => {
    const a = setup({ loadout: ['scatter'], meta: gun({ extraPellets: 2 }) }); a.input.press('attack'); a.step(8); expect(a.count('projectile:spawn')).toBe(9);
    const b = setup({ meta: gun({ extraPierce: 1 }) }); const d1 = dummy(b.world, 0, 4), d2 = dummy(b.world, 0, 8); b.input.press('attack'); b.step(20);
    expect(d1.hp).toBeLessThan(99999); expect(d2.hp).toBeLessThan(99999);
  });
  it('beamRampMult raises the ramp; heatCapacityMult delays overheat', () => {
    const run = (m) => { const s = setup({ loadout: ['lance'], meta: gun(m) }); const d = dummy(s.world, 0, 5); s.input.virtual.held.add('attack'); s.input.press('attack'); s.step(140); return { s, d }; };
    const base = run({}), ramp = run({ beamRampMult: 2 }), cap = run({ heatCapacityMult: 2 });
    expect(99999 - ramp.d.hp).toBeGreaterThan(99999 - base.d.hp);
    expect(base.s.count('gun:overheat')).toBe(1); expect(cap.s.count('gun:overheat')).toBe(0);
  });
  it('proc reload_ignite (perfect_reload → empower_status): next magazine burns on every hit', () => {
    const s = setup({ meta: { ...gun({}), procs: [{ id: 'reload_ignite', trigger: 'perfect_reload', effect: 'empower_status', status: 'burn', param: 'stacks', stacks: 1 }] } });
    const d = dummy(s.world, 0, 5); s.player.hud(); s.player.gunStates.rifle.mag = 2; s.input.press('reload'); s.step(1); s.step(R.ammo.perfect[0]); s.input.press('reload'); s.step(1);
    expect(s.count('proc', (p) => p.id === 'reload_ignite')).toBe(1);
    s.input.press('attack'); s.step(20); expect(d.statuses.get('burn')).toBeTruthy();
  });
  it('proc last_round (empower_shot): the final round hits much harder and staggers', () => {
    const mk = (procs) => { const s = setup({ meta: { ...gun({}), procs } }); const d = dummy(s.world, 0, 5, { maxPoise: 40 }); s.player.hud(); s.player.gunStates.rifle.mag = 1; s.input.press('attack'); s.step(20); return { s, d }; };
    const plain = mk([]), fin = mk([{ id: 'last_round', trigger: 'last_round', effect: 'empower_shot', param: 'damagePct', damagePct: 100, poiseDamagePct: 100 }]);
    expect(99999 - fin.d.hp).toBe(2 * (99999 - plain.d.hp));
    expect(fin.s.log.some((l) => l.type === 'hit' && l.p.target === fin.d && l.p.result.staggered)).toBe(true);
  });
  it('proc vent_nova (overheat → nova) fires on overheat and on manual vent', () => {
    const s = setup({ loadout: ['lance'], meta: { ...gun({}), procs: [{ id: 'vent_nova', trigger: 'overheat', effect: 'nova', element: 'void', status: 'corrode', radius: 3, param: 'damage', damage: 25 }] } });
    const d = dummy(s.world, 1.5, 0); s.input.virtual.held.add('attack'); s.input.press('attack'); s.step(140);
    expect(s.count('proc', (p) => p.id === 'vent_nova')).toBe(1); expect(d.statuses.get('corrode')).toBeTruthy();
    s.input.virtual.held.delete('attack'); s.step(200);
    s.input.press('attack'); s.step(20); s.input.press('reload'); s.step(30); expect(s.player.state).toBe('reload'); expect(s.count('proc', (p) => p.id === 'vent_nova')).toBe(2);
  });
});

describe('G2-A: active reload on the natural path (critic sequences)', () => {
  for (const gunId of ['rifle', 'scatter']) {
    const W = GUNS[gunId];
    const run = (setupFn, act, n = 140) => {
      const s = setup({ loadout: [gunId, 'glaive'] }); s.player.hud(); setupFn(s); const evs = [];
      s.events.on('*', (t) => { if (t.startsWith('reload:')) evs.push(t.slice(7)); });
      for (let f = 0; f < n; f++) { act(s, f); s.step(1); } return { s, evs: evs.join(',') };
    };
    it(`${gunId}: R_on_empty never jams`, () => {
      const r = run((s) => { s.player.gunStates[gunId].mag = 0; }, (s, f) => { if (f === 2) s.input.press('reload'); });
      expect(r.evs).toBe('start,end'); expect(r.s.player.gunStates[gunId].mag).toBe(W.ammo.size);
    });
    it(`${gunId}: R_on_empty_then_perfect succeeds`, () => {
      const r = run((s) => { s.player.gunStates[gunId].mag = 0; }, (s, f) => { const R2 = s.player.reload; if (f === 2) s.input.press('reload'); if (R2 && R2.f === R2.perfect[0] + 2) s.input.press('reload'); });
      expect(r.evs).toBe('start,perfect,end'); expect(r.s.player.gunStates[gunId].empowered).toBeTruthy();
    });
    it(`${gunId}: mashFire_until_empty never jams and keeps firing after the reload`, () => {
      const r = run((s) => { s.player.gunStates[gunId].mag = 2; }, (s, f) => { s.input.virtual.held.add('attack'); if (f % 6 === 0) s.input.press('attack'); }, 160);
      expect(r.evs.includes('jam')).toBe(false); expect(r.evs.startsWith('start')).toBe(true); expect(r.s.player.gunStates[gunId].mag).toBeLessThan(W.ammo.size);
    });
    it(`${gunId}: R pressed after the grace but before the window still jams`, () => {
      const r = run((s) => { s.player.gunStates[gunId].mag = 3; }, (s, f) => { if (f === 0) s.input.press('reload'); if (f === 12) s.input.press('reload'); });
      expect(r.evs).toBe('start,jam,end');
    });
  }
});

describe('G2-D: near-miss perfect dodge', () => {
  it('dashing out of a shape up to 7 frames before it activates counts as perfect and grants the base reward', () => {
    const s = setup({ loadout: ['glaive'] }); const foe = dummy(s.world, 0, 4);
    s.input.virtual.move = [1, 0]; s.player.dashCharges = 1; s.input.press('dash'); s.step(4); // i-frames on, inside the area
    const x0 = s.player.pos.x; s.step(4); // keep dashing out
    s.world.hitboxes.push(new Hitbox({ owner: foe, team: 'enemy', follow: false, x: x0, z: 0, shape: { type: 'circle', r: 1.0 }, hit: { damage: 10 }, start: s.world.time, end: s.world.time + 0.1 }));
    s.step(2);
    expect(Math.abs(s.player.pos.x - x0)).toBeGreaterThan(1.4); // no longer inside when it went live
    expect(s.count('player:perfectDash')).toBe(1); expect(s.player.empower.damagePct).toBe(50); expect(s.player.dashCharges).toBeGreaterThanOrEqual(1);
  });
  it('a hitbox that activates long after the dash is not a perfect dodge', () => {
    const s = setup({ loadout: ['glaive'] }); const foe = dummy(s.world, 0, 4);
    s.input.virtual.move = [1, 0]; s.input.press('dash'); s.step(4); const x0 = s.player.pos.x; s.step(30);
    s.world.hitboxes.push(new Hitbox({ owner: foe, team: 'enemy', follow: false, x: x0, z: 0, shape: { type: 'circle', r: 1.0 }, hit: { damage: 10 }, start: s.world.time, end: s.world.time + 0.1 }));
    s.step(3); expect(s.count('player:perfectDash')).toBe(0);
  });
});
