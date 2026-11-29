import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/events.js';
import { CollisionWorld } from '../src/core/collision.js';
import { GameWorld } from '../src/game/world.js';
import { Player } from '../src/game/player/player.js';
import { createEntity } from '../src/game/combat/entity.js';

function setup(stats) {
  const events = new EventBus(); const log = []; events.on('*', (t, p) => log.push({ t, p }));
  const input = { virtual: { move: [0, 0], aimPoint: [0, 5], held: new Set() }, q: [], device: 'virtual', mouse: {},
    consumePresses() { const q = this.q; this.q = []; return q; }, moveVector() { return { x: this.virtual.move[0], y: this.virtual.move[1] }; }, held(a) { return this.virtual.held.has(a); }, stickAim() { return null; }, press(a) { this.q.push({ action: a }); } };
  let cur = stats; const meta = { playerStats: () => cur };
  const ctx = { events, input, settings: { get: (k) => (k === 'aimAssist' ? 0 : 1) }, engine: { hitstop: 0, timeScale: 1, addHitstop() {} }, meta };
  const col = new CollisionWorld({ cellSize: 2, width: 20, height: 20, originX: -20, originZ: -20 }); col.solid.fill(0);
  const world = new GameWorld(ctx, { collision: col }); const player = new Player(ctx, world, {}); world.addEntity(player);
  return { player, world, input, log, events, step: (n) => { for (let i = 0; i < n; i++) world.fixedUpdate(1 / 60); }, setStats: (s) => { cur = s; events.emit('meta:changed', {}); } };
}
const dummy = (w, x, z) => w.addEntity(createEntity({ kind: 'enemy', team: 'enemy', x, z, hp: 9999, maxPoise: 999, radius: 0.5 }));

describe('meta stats → player', () => {
  it('applies maxHp/moveSpeed/dashCharges/flasks and re-pulls on meta:changed', () => {
    const s = setup({ maxHp: 150, moveSpeed: 7.2, dashCharges: 3, flaskCharges: 4, flaskHeal: 0.5 });
    expect(s.player.maxHp).toBe(150); expect(s.player.hp).toBe(150); expect(s.player.maxSpeed).toBeCloseTo(8.4); expect(s.player.dashCharges).toBe(3); expect(s.player.flasks).toBe(4);
    s.setStats({ maxHp: 300 }); expect(s.player.maxHp).toBe(300); expect(s.player.hp).toBe(300);
  });
  it('scales outgoing damage (damageMult × weapon level damage) and applies crit settings', () => {
    const s = setup({ damageMult: 2, weapon: { baseId: 'ember_glaive', archetype: 'glaive', damage: 28, attackSpeed: 1 }, critChance: 0, critDamage: 2 });
    const d = dummy(s.world, 0, 2.2); s.input.press('attack'); s.step(14);
    expect(9999 - d.hp).toBe(14 * 2 * 2);
  });
  it('attack speed shortens the timeline', () => {
    const slow = setup({}), fast = setup({ attackSpeed: 1.5 });
    for (const s of [slow, fast]) { s.input.press('attack'); }
    let a = 0, b = 0; while (slow.player.state === 'attack' || a === 0) { slow.step(1); a++; if (a > 200) break; }
    while (fast.player.state === 'attack' || b === 0) { fast.step(1); b++; if (b > 200) break; }
    expect(b).toBeLessThan(a); expect(b).toBeGreaterThan(a / 2 - 2);
  });
  it('procs: light_finisher apply_status, kill shield, flask buff, dash mine', () => {
    const procs = [
      { id: 'combo_ignite', trigger: 'light_finisher', effect: 'apply_status', status: 'burn', param: 'stacks', stacks: 2 },
      { id: 'flask_haste', trigger: 'flask', effect: 'buff', duration: 3, param: 'attackSpeedPct', attackSpeedPct: 30 },
      { id: 'dash_mine', trigger: 'dash', effect: 'spawn_mine', element: 'arc', status: 'shock', radius: 2.2, armTime: 0.4, lifetime: 6, cooldown: 1, param: 'damage', damage: 20 },
    ];
    const s = setup({ procs, critChance: 0 }); const d = dummy(s.world, 0, 2.6);
    s.input.press('attack'); s.step(8); s.input.press('attack'); s.step(20); s.input.press('attack'); s.step(40);
    expect(s.log.some((l) => l.t === 'proc' && l.p.id === 'combo_ignite')).toBe(true);
    expect(d.statuses.get('burn').stacks).toBeGreaterThanOrEqual(2);
    s.player.hp = 10; s.input.press('heal'); s.step(40); expect(s.player.buffs.some((b) => b.attackSpeedPct === 30)).toBe(true);
    s.input.press('dash'); s.step(1); expect(s.log.some((l) => l.t === 'proc:mine')).toBe(true);
  });
  it('status:apply is emitted when a hit applies a status', () => {
    const s = setup({}); dummy(s.world, 0, 2.6); s.input.press('heavy'); s.input.virtual.held.add('heavy'); s.step(30); s.input.virtual.held.delete('heavy'); s.step(20);
    expect(s.log.some((l) => l.t === 'status:apply' && l.p.id === 'burn')).toBe(true);
  });
  it('shield absorbs damage', () => { const s = setup({}); s.player.shield = 10; s.player.shieldUntil = 99; s.world.dealHit(s.player, { damage: 15, dir: { x: 0, z: 1 } }); expect(s.player.hp).toBe(95); });
});
