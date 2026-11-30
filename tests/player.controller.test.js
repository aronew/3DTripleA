import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/events.js';
import { CollisionWorld } from '../src/core/collision.js';
import { GameWorld } from '../src/game/world.js';
import { Player, PLAYER_TUNING } from '../src/game/player/player.js';
import { createEntity } from '../src/game/combat/entity.js';
import { InputBuffer } from '../src/game/player/inputBuffer.js';
import { aimAssist } from '../src/game/player/aimAssist.js';

const DT = 1 / 60;
function setup({ walls = [], loadout = ['glaive', 'hammer'] } = {}) {
  const events = new EventBus(); const log = [];
  events.on('*', (type, p) => log.push({ type, p }));
  const input = {
    virtual: { move: [0, 0], aimPoint: null, held: new Set() }, q: [], device: 'virtual', mouse: { moved: false },
    consumePresses() { const q = this.q; this.q = []; return q; }, moveVector() { return { x: this.virtual.move[0], y: this.virtual.move[1] }; },
    held(a) { return this.virtual.held.has(a); }, stickAim() { return null; }, press(a) { this.q.push({ action: a, time: 0 }); },
  };
  const settings = { v: { aimAssist: 0.5, screenShake: 1 }, get(k) { return this.v[k]; } };
  const engine = { hitstop: 0, timeScale: 1, hs: [], addHitstop(s) { this.hs.push(s); } };
  const ctx = { events, input, settings, engine };
  const col = new CollisionWorld({ cellSize: 2, width: 30, height: 30, originX: -30, originZ: -30 });
  col.solid.fill(0); for (let i = 0; i < 30; i++) { col.setCell(i, 0, 1); col.setCell(i, 29, 1); col.setCell(0, i, 1); col.setCell(29, i, 1); }
  for (const w of walls) col.boxes.push(w);
  const world = new GameWorld(ctx, { collision: col });
  const player = new Player(ctx, world, { x: 0, z: 0, loadout }); world.addEntity(player);
  const step = (n = 1) => { for (let i = 0; i < n; i++) world.fixedUpdate(DT); };
  return { ctx, world, player, input, step, log, engine };
}
const dummy = (world, x, z, o = {}) => world.addEntity(createEntity({ kind: 'enemy', team: 'enemy', x, z, hp: 9999, maxPoise: 999, radius: 0.5, ...o }));

describe('locomotion', () => {
  it('accelerates to ~7 m/s in ~0.08 s and stops in ~0.06 s', () => {
    const { player, input, step } = setup();
    input.virtual.move = [1, 0]; let f = 0;
    while (Math.hypot(player.moveVel.x, player.moveVel.z) < PLAYER_TUNING.maxSpeed - 1e-6 && f < 60) { step(); f++; }
    expect(f).toBeGreaterThanOrEqual(4); expect(f).toBeLessThanOrEqual(6);
    expect(player.vel.x).toBeCloseTo(7);
    input.virtual.move = [0, 0]; f = 0;
    while (Math.hypot(player.moveVel.x, player.moveVel.z) > 1e-6 && f < 60) { step(); f++; }
    expect(f).toBeGreaterThanOrEqual(3); expect(f).toBeLessThanOrEqual(5);
  });
  it('screen up maps to world -Z', () => { const { player, input, step } = setup(); input.virtual.move = [0, 1]; step(20); expect(player.pos.z).toBeLessThan(-1); expect(Math.abs(player.pos.x)).toBeLessThan(1e-6); });
});

describe('attacks', () => {
  it('starts a light attack on the same sim tick as the press (0-frame latency) and hits a dummy once', () => {
    const { world, player, input, step, log } = setup(); const d = dummy(world, 0, 2.2);
    input.virtual.aimPoint = [0, 5]; input.press('attack'); step();
    expect(player.state).toBe('attack'); expect(player.latency.at(-1).frames).toBe(0);
    expect(Math.abs(player.facing)).toBeLessThan(1e-6);
    step(12);
    const hits = log.filter((l) => l.type === 'hit' && l.p.target === d);
    expect(hits.length).toBe(1); expect(d.hp).toBeLessThan(9999);
    expect(log.some((l) => l.type === 'swing')).toBe(true);
  });
  it('chains a 3-hit combo through buffered presses and resets after', () => {
    const { world, player, input, step, log } = setup(); dummy(world, 0, 2.6);
    input.virtual.aimPoint = [0, 5];
    const ids = () => log.filter((l) => l.type === 'attack:start').map((l) => l.p.attackId);
    input.press('attack'); step(8); input.press('attack'); step(30); input.press('attack'); step(30);
    expect(ids()).toEqual(['glaive_l1', 'glaive_l2', 'glaive_l3']);
    step(80); input.press('attack'); step(1); expect(ids().at(-1)).toBe('glaive_l1');
  });
  it('buffer expires after 150 ms', () => {
    const { player, input, step, log } = setup(); input.virtual.aimPoint = [0, 5];
    input.press('attack'); step(1); input.press('attack'); step(15); // second press stays buffered until chain opens at f=9 → used
    expect(log.filter((l) => l.type === 'attack:start').length).toBe(2);
    const s2 = setup(); s2.input.virtual.aimPoint = [0, 5]; s2.ctx.engine;
    s2.input.press('heavy'); s2.input.virtual.held.add('heavy'); s2.step(1); // charging
    s2.input.press('attack'); s2.step(30); // light not allowed during charge → expires
    s2.input.virtual.held.delete('heavy'); s2.step(60);
    expect(s2.log.filter((l) => l.type === 'attack:start').map((l) => l.p.attackId)).toEqual(['glaive_h1']);
  });
  it('dash cancels windup immediately, is held through active frames, then fires at the commit frame', () => {
    const { player, input, step } = setup(); input.virtual.aimPoint = [0, 5];
    input.press('attack'); step(2); input.press('dash'); step(1); expect(player.state).toBe('dash');
    const s = setup(); s.input.virtual.aimPoint = [0, 5];
    s.input.press('attack'); s.step(7); s.input.press('dash'); s.step(1); expect(s.player.state).toBe('attack'); // active frames
    s.step(3); expect(s.player.state).toBe('dash');
  });
  it('G1-01: hammer — attack and dash pressed anywhere in windup both resolve', () => {
    for (let k = 1; k <= 14; k++) {
      const s = setup(); s.input.virtual.aimPoint = [0, 5]; s.input.press('swap'); s.step(1);
      s.input.press('attack'); s.step(k); s.input.press('attack'); s.step(60);
      expect(s.log.filter((l) => l.type === 'attack:start').map((l) => l.p.attackId)).toEqual(['hammer_l1', 'hammer_l2']);
    }
    for (let k = 15; k <= 20; k++) { // press during active frames → held until the dash-cancel frame
      const s = setup(); s.input.virtual.aimPoint = [0, 5]; s.input.press('swap'); s.step(1);
      s.input.press('attack'); s.step(k); s.input.press('dash'); s.step(25);
      expect(s.log.some((l) => l.type === 'dash')).toBe(true);
    }
  });
  it('charged heavy reaches level 2 and releases the strongest variant', () => {
    const { player, input, step, log } = setup(); input.virtual.aimPoint = [0, 5];
    input.virtual.held.add('heavy'); input.press('heavy'); step(60);
    expect(player.charge.level).toBe(2);
    input.virtual.held.delete('heavy'); step(1);
    expect(log.filter((l) => l.type === 'attack:start').at(-1).p.attackId).toBe('glaive_h2');
  });
  it('hit-stop is requested on hits (light ≈ 0.045 s)', () => {
    const { world, input, step, engine } = setup(); dummy(world, 0, 2.2); input.virtual.aimPoint = [0, 5];
    input.press('attack'); step(14); expect(engine.hs.length).toBe(1); expect(engine.hs[0]).toBeGreaterThanOrEqual(0.045); expect(engine.hs[0]).toBeLessThan(0.07);
  });
  it('cinder arc fires a piercing projectile and has a cooldown', () => {
    const { world, player, input, step, log } = setup(); const a = dummy(world, 0, 5), b = dummy(world, 0, 8);
    input.virtual.aimPoint = [0, 10]; input.press('special'); step(60);
    expect(log.some((l) => l.type === 'projectile:spawn')).toBe(true);
    expect(a.hp).toBeLessThan(9999); expect(b.hp).toBeLessThan(9999);
    input.press('special'); step(5); expect(log.filter((l) => l.type === 'attack:start').length).toBe(1);
  });
  it('sidearm consumes ammo and regenerates', () => {
    const { player, input, step } = setup(); input.virtual.aimPoint = [0, 10];
    for (let i = 0; i < 8; i++) { input.press('ranged'); step(13); }
    expect(player.ammo).toBeLessThanOrEqual(1);
    step(240); expect(player.ammo).toBe(6);
  });
  it('weapon swap changes the combo', () => {
    const { player, input, step, log } = setup(); input.virtual.aimPoint = [0, 5];
    input.press('swap'); step(1); expect(player.weaponId).toBe('hammer');
    input.press('attack'); step(1); expect(log.filter((l) => l.type === 'attack:start').at(-1).p.attackId).toBe('hammer_l1');
  });
});

describe('dash', () => {
  it('travels ~5.5 m in 0.22 s with i-frames 0.04–0.18 s', () => {
    const { player, input, step } = setup(); input.virtual.move = [1, 0]; step(1); const x0 = player.pos.x;
    input.press('dash'); const inv = [];
    for (let i = 0; i < 14; i++) { step(1); inv.push(player.invulnerable); }
    expect(player.pos.x - x0).toBeGreaterThan(5.4); expect(player.pos.x - x0).toBeLessThan(6.0);
    expect(inv.slice(0, 2)).toEqual([false, false]); expect(inv.slice(3, 10).every(Boolean)).toBe(true); expect(inv[12]).toBe(false);
  });
  it('has 2 charges and a 0.6 s recharge', () => {
    const { player, input, step } = setup(); input.virtual.move = [1, 0];
    input.press('dash'); step(14); input.press('dash'); step(14); expect(player.dashCharges).toBe(0);
    input.press('dash'); step(1); expect(player.state).not.toBe('dash');
    step(25); expect(player.dashCharges).toBe(0); step(15); expect(player.dashCharges).toBeGreaterThanOrEqual(1);
  });
  it('passes through enemies but not walls', () => {
    const { world, player, input, step } = setup({ walls: [{ minX: 3, minZ: -5, maxX: 4, maxZ: 5 }] });
    dummy(world, 1.5, 0, { pushable: false });
    input.virtual.move = [1, 0]; input.press('dash'); step(14);
    expect(player.pos.x).toBeLessThanOrEqual(3 - 0.4 + 1e-3); expect(player.pos.x).toBeGreaterThan(2.0);
    const s = setup(); dummy(s.world, 2, 0, { pushable: false }); s.input.virtual.move = [1, 0]; s.input.press('dash'); s.step(14);
    expect(s.player.pos.x).toBeGreaterThan(4.5);
  });
  it('dash → attack cancel only on the last 30%', () => {
    const { player, input, step } = setup(); input.virtual.move = [1, 0]; input.virtual.aimPoint = [10, 0];
    input.press('dash'); step(3); input.press('attack'); step(1); expect(player.state).toBe('dash');
    step(9); input.press('attack'); step(1); expect(player.state).toBe('attack');
  });
});

describe('health', () => {
  it('hurt grants 0.5 s invulnerability, knockback, and death', () => {
    const { world, player, step, log } = setup(); const foe = dummy(world, 0, -1);
    world.dealHit(player, { attacker: foe, damage: 30, poiseDamage: 10, knockback: 8, dir: { x: 0, z: 1 }, hitstop: 0.05 });
    expect(player.hp).toBe(70); expect(player.state).toBe('hurt'); step(1); expect(player.invulnerable).toBe(true);
    step(5); expect(player.pos.z).toBeGreaterThan(0.3);
    expect(world.dealHit(player, { attacker: foe, damage: 30, dir: { x: 0, z: 1 } }).evaded).toBe(true);
    step(40); world.dealHit(player, { attacker: foe, damage: 500, dir: { x: 0, z: 1 } }); step(1);
    expect(player.state).toBe('dead'); expect(log.some((l) => l.type === 'player:death')).toBe(true);
  });
  it('direct takeHit (enemy system path) is routed through the world (knockback applied)', () => {
    const { player, step } = setup(); player.takeHit({ damage: 5, poiseDamage: 5, knockback: 8, dir: { x: 1, z: 0 } }); step(5); expect(player.pos.x).toBeGreaterThan(0.3);
  });
  it('ember flask heals with 3 charges', () => {
    const { player, input, step, log } = setup();
    for (let i = 0; i < 4; i++) { player.hp = 20; input.press('heal'); step(60); }
    expect(player.flasks).toBe(0); expect(player.hp).toBe(20); expect(log.filter((l) => l.type === 'heal').length).toBe(3);
    expect(log.some((l) => l.type === 'heal:denied')).toBe(true);
  });
});

describe('helpers', () => {
  it('InputBuffer window', () => { const b = new InputBuffer(0.15); b.push('a', 0); expect(b.has('a', 0.15)).toBe(true); expect(b.consume('a', 0.16)).toBe(null); b.push('a', 1); expect(b.consume('a', 1.1)).not.toBe(null); expect(b.consume('a', 1.1)).toBe(null); });
  it('aimAssist prefers in-cone close targets and respects strength 0', () => {
    const o = { x: 0, z: 0 }, d = { x: 0, z: 1 };
    const near = { pos: { x: 0.6, z: 3 }, radius: 0.5 }, far = { pos: { x: 0, z: 7.5 }, radius: 0.5 }, behind = { pos: { x: 0, z: -2 }, radius: 0.5 };
    const r = aimAssist(o, d, [far, near, behind], { strength: 1, maxDist: 8 });
    expect(r.target).toBe(near); expect(r.x).toBeGreaterThan(0);
    expect(aimAssist(o, d, [near], { strength: 0 }).target).toBe(null);
    expect(aimAssist(o, d, [behind], { strength: 1 }).target).toBe(null);
  });
});
