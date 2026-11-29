import { describe, it, expect } from 'vitest';
import { resolveShape, shapeHitsCircle, Hitbox, segPointDist, wrapAngle } from '../src/game/combat/hitboxes.js';

const ent = (id, x, z, team = 'enemy', r = 0.5) => ({ id, team, alive: true, radius: r, pos: { x, z }, facing: 0 });

describe('shapes', () => {
  it('circle with fwd offset', () => {
    const ws = resolveShape({ type: 'circle', r: 1, fwd: 2 }, 0, 0, 0);
    expect(ws.z).toBeCloseTo(2); expect(shapeHitsCircle(ws, 0, 3.4, 0.5)).toBe(true); expect(shapeHitsCircle(ws, 0, 0.4, 0.5)).toBe(false);
  });
  it('side offset goes to +X for facing 0', () => { const ws = resolveShape({ type: 'circle', r: 1, side: 1 }, 0, 0, 0); expect(ws.x).toBeCloseTo(1); expect(ws.z).toBeCloseTo(0); });
  it('sector respects radius, arc and target padding', () => {
    const ws = resolveShape({ type: 'sector', r: 3, from: -0.5, to: 0.5 }, 0, 0, 0);
    expect(shapeHitsCircle(ws, 0, 2.5, 0.3)).toBe(true);          // straight ahead
    expect(shapeHitsCircle(ws, 0, -2, 0.3)).toBe(false);          // behind
    expect(shapeHitsCircle(ws, 0, 3.6, 0.3)).toBe(false);         // too far
    expect(shapeHitsCircle(ws, 0, 3.25, 0.3)).toBe(true);         // edge within target radius
    expect(shapeHitsCircle(ws, 2, 2, 0.3)).toBe(false);           // 45° outside 0.5 rad
    expect(shapeHitsCircle(ws, 2, 2, 1.0)).toBe(true);            // big target overlaps arc edge
    expect(shapeHitsCircle(ws, 0.1, 0.1, 0.3)).toBe(true);        // overlapping origin
  });
  it('sector rotated by facing', () => {
    const ws = resolveShape({ type: 'sector', r: 3, from: -0.3, to: 0.3 }, 0, 0, Math.PI / 2); // facing +X
    expect(shapeHitsCircle(ws, 2, 0, 0.2)).toBe(true); expect(shapeHitsCircle(ws, 0, 2, 0.2)).toBe(false);
  });
  it('sector inner radius (ring)', () => {
    const ws = resolveShape({ type: 'sector', r: 6, innerR: 3, from: 0, to: Math.PI * 2 }, 0, 0, 0);
    expect(shapeHitsCircle(ws, 0, 1, 0.4)).toBe(false); expect(shapeHitsCircle(ws, 4, 0, 0.4)).toBe(true); expect(shapeHitsCircle(ws, -4, -1, 0.4)).toBe(true);
  });
  it('sweep grows the arc over progress', () => {
    const def = { type: 'sector', r: 3, from: -1.5, to: 1.5, sweep: true };
    const left = [-2, 0.5], right = [2, 0.5]; // left (-X) is negative relative angle
    let ws = resolveShape(def, 0, 0, 0, 0.2); expect(shapeHitsCircle(ws, ...left, 0.2)).toBe(true); expect(shapeHitsCircle(ws, ...right, 0.2)).toBe(false);
    ws = resolveShape(def, 0, 0, 0, 1.0); expect(shapeHitsCircle(ws, ...right, 0.2)).toBe(true);
  });
  it('capsule distance', () => {
    const ws = resolveShape({ type: 'capsule', len: 3, radius: 0.5, fwd: 0.5 }, 0, 0, 0);
    expect(shapeHitsCircle(ws, 0.8, 2, 0.4)).toBe(true); expect(shapeHitsCircle(ws, 1.0, 2, 0.4)).toBe(false); expect(shapeHitsCircle(ws, 0, 4.3, 0.4)).toBe(true); expect(shapeHitsCircle(ws, 0, -0.5, 0.4)).toBe(false);
    expect(segPointDist(0, 0, 0, 0, 3, 4)).toBe(5);
  });
  it('wrapAngle', () => { expect(wrapAngle(Math.PI * 3)).toBeCloseTo(-Math.PI); expect(wrapAngle(-0.5)).toBeCloseTo(-0.5); });
});

describe('Hitbox instance', () => {
  it('active window [start,end)', () => {
    const hb = new Hitbox({ shape: { type: 'circle', r: 1 }, hit: {}, start: 1, end: 1.1, x: 0, z: 0, team: 'player' });
    expect(hb.isActive(0.99)).toBe(false); expect(hb.isActive(1)).toBe(true); expect(hb.isActive(1.1)).toBe(false); expect(hb.expired(1.1)).toBe(true);
  });
  it('hits each target at most once, ignores owner/allies/dead', () => {
    const owner = ent('p', 0, 0, 'player');
    const hb = new Hitbox({ owner, shape: { type: 'circle', r: 2 }, hit: {}, start: 0, end: 1 });
    const a = ent('a', 1, 0), b = ent('b', 0, 1), ally = ent('c', 0.5, 0, 'player'), dead = { ...ent('d', 0, 0.5), alive: false };
    hb.resolve(0);
    expect(hb.tryHit(a)).toBe(true); expect(hb.tryHit(a)).toBe(false); expect(hb.tryHit(b)).toBe(true);
    expect(hb.tryHit(ally)).toBe(false); expect(hb.tryHit(owner)).toBe(false); expect(hb.tryHit(dead)).toBe(false);
  });
  it('follows owner position and facing', () => {
    const owner = ent('p', 0, 0, 'player'); const hb = new Hitbox({ owner, shape: { type: 'circle', r: 0.5, fwd: 2 }, hit: {}, start: 0, end: 1 });
    owner.pos.x = 5; owner.facing = Math.PI / 2; hb.resolve(0);
    expect(hb.ws.x).toBeCloseTo(7); expect(hb.ws.z).toBeCloseTo(0);
  });
  it('maxTargets caps hits', () => {
    const hb = new Hitbox({ shape: { type: 'circle', r: 5 }, hit: {}, start: 0, end: 1, x: 0, z: 0, team: 'player', maxTargets: 1 }); hb.resolve(0);
    expect(hb.tryHit(ent('a', 1, 0))).toBe(true); expect(hb.tryHit(ent('b', -1, 0))).toBe(false);
  });
});
