import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '../src/core/events.js';
import installFx from '../src/fx/index.js';
import { ParticleSystem } from '../src/fx/particles.js';

const settings = { v: { damageNumbers: true, highContrastTelegraphs: false, flashes: true }, get(k) { return this.v[k]; }, onChange() {} };
function setup() {
  const ctx = { events: new EventBus(), settings, engine: { manualStep: true, timeScale: 1, hitstop: 0 } };
  const fx = installFx(ctx); const scene = new THREE.Scene(); fx.attachToScene(scene);
  const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100); cam.position.set(0, 16, 11); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const ent = (x, z, team = 'enemy') => ({ pos: new THREE.Vector3(x, 0, z), facing: 0, team, kind: team === 'player' ? 'player' : 'enemy', radius: 0.45, alive: true, statuses: new Map(), rig: { height: 1.8, tint: 0, setTint(c, a) { this.tint = a; } } });
  return { ctx, fx, scene, cam, ent };
}

describe('fx system', () => {
  it('attaches to scene and survives every consumed event without throwing', () => {
    const { ctx, fx, scene, cam, ent } = setup(); const p = ent(0, 2, 'player'), e = ent(0, 0);
    expect(fx.root.parent).toBe(scene);
    const E = (n, d) => ctx.events.emit(n, d);
    E('swing', { entity: p, weapon: 'glaive', attackId: 'glaive_l1', arc: { radius: 2.7, from: -1.3, to: 1.1 }, t: 0.08 });
    E('hit', { target: e, attacker: p, hit: { damage: 20, element: 'ember', crit: true, tags: ['melee'], dir: { x: 0, z: -1 } }, result: { damage: 20, killed: true }, point: { x: 0, y: 1, z: 0 } });
    E('hit', { target: e, attacker: null, hit: { damage: 3, element: 'ember', tags: ['dot'], dir: { x: 0, z: 0 } }, result: { damage: 3 } });
    for (const type of ['circle', 'ring', 'sector', 'line', 'rect']) E('telegraph', { entity: e, shape: { type, x: 0, z: 0, r: 2, inner: 1, angle: 1.2, facing: 0, len: 4, width: 1 }, duration: 0.5 });
    E('telegraph:cancel', { entity: e });
    E('dash', { entity: p, from: { x: 0, z: 2 }, to: { x: 3, z: 2 } }); E('footstep', { entity: p, pos: p.pos });
    const proj = { pos: new THREE.Vector3(0, 1, 0), vel: new THREE.Vector3(5, 0, 0), visual: 'ember_orb', alive: true, team: 'enemy' };
    const wproj = { x: 1, y: 1.1, z: 1, dirX: 1, dirZ: 0, element: 'arc', team: 'player', alive: true, kind: 'bolt' };
    E('projectile:spawn', { proj }); E('projectile:spawn', { proj: wproj });
    e.statuses.set('burn', {}); E('status:apply', { target: e, id: 'burn' });
    for (let i = 0; i < 30; i++) { ctx.events.emit('fixedTick'); fx.update(1 / 60, cam); proj.pos.x += 0.1; wproj.x += 0.2; }
    E('projectile:impact', { proj }); E('death', { entity: { ...e, kind: 'boss' } }); E('boss:phase', { boss: e });
    for (let i = 0; i < 120; i++) fx.update(1 / 60, cam);
    expect(fx.telegraphs.activeCount).toBe(0);
    expect(e.rig.tint).toBe(0); // hit flash decays back to zero
    E('scene:leaving', {}); expect(fx.trails.items.every((t) => !t.active)).toBe(true);
  });
  it('telegraph progress tracks duration and ends with a release flash', () => {
    const { ctx, fx, cam, ent } = setup(); const e = ent(0, 0);
    const it = fx.telegraph({ entity: e, shape: { type: 'circle', x: 0, z: 0, r: 2 }, duration: 1 });
    for (let i = 0; i < 30; i++) fx.update(1 / 60, cam);
    expect(it.u.uProg.value).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 31; i++) fx.update(1 / 60, cam);
    expect(it.u.uFlash.value).toBeGreaterThan(0);
  });
  it('particle ring buffer accumulates dirty ranges until upload', () => {
    const ps = new ParticleSystem(8);
    ps.emit(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0.1, 0); ps.update(0.1); ps.emit(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0.1, 0); ps.update(0.2);
    expect(ps.dmin).toBe(0); expect(ps.dmax).toBe(1); // both slots pending (no GPU upload happened)
    ps._uploaded(); expect(ps.dmax).toBe(-1);
    for (let i = 0; i < 10; i++) ps.emit(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0.1, 0);
    expect(ps.wrapped).toBe(true); expect(ps.head).toBe(4); // (2 + 10) % 8
  });
  it('kill/death ember bursts on normal enemies stay short (V1-12: <= 0.45 s)', () => {
    const { ctx, fx, ent } = setup(); const p = ent(0, 2, 'player'), e = ent(0, 0); fx.add.clear();
    const h0 = fx.add.head;
    ctx.events.emit('hit', { target: e, attacker: p, hit: { damage: 50, element: 'physical', dir: { x: 0, z: -1 } }, result: { damage: 50, killed: true } });
    ctx.events.emit('death', { entity: e });
    const T = fx.add.aTime.array; let maxLife = 0;
    for (let i = h0; i < fx.add.head; i++) maxLife = Math.max(maxLife, T[i * 4 + 1]);
    expect(maxLife).toBeLessThanOrEqual(0.45);
  });
});
