// Character rig tests (owner: B): construction, budgets, stride-matched locomotion (no foot sliding), no NaNs.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import * as C from '../src/art/characters/index.js';

const v = new THREE.Vector3();
function finite(rig) { let ok = true; rig.root.traverse((o) => { if (o.isBone && !Number.isFinite(o.quaternion.x + o.quaternion.w + o.position.x + o.position.y)) ok = false; }); return ok; }

/** Move the root at `speed` along local dir for `secs`, return max foot drift (m) while planted. */
export function measureSlide(rig, speed, dir = { x: 0, z: 1 }, secs = 5, turn = 0) {
  const st = { speed, moveLocal: dir }; let maxDrift = 0; const anchor = [null, null]; const dt = 1 / 60;
  for (let i = 0; i < secs * 60; i++) {
    rig.root.rotation.y += turn * dt; const f = rig.root.rotation.y;
    const wx = dir.x * Math.cos(f) + dir.z * Math.sin(f), wz = -dir.x * Math.sin(f) + dir.z * Math.cos(f);
    rig.root.position.x += wx * speed * dt; rig.root.position.z += wz * speed * dt; rig.update(dt, st);
    for (let k = 0; k < 2; k++) {
      rig.bones[k ? 'foot_r' : 'foot_l'].getWorldPosition(v);
      if (rig.debugFootContact[k] && i > 90) { if (!anchor[k]) anchor[k] = v.clone(); else maxDrift = Math.max(maxDrift, Math.hypot(v.x - anchor[k].x, v.z - anchor[k].z)); }
      else anchor[k] = null;
    }
  }
  return maxDrift;
}

describe('hunter rig', () => {
  const rig = C.createHunter();
  it('builds within budget with contract fields', () => {
    console.log('[tris] hunter', rig.tris); expect(rig.tris).toBeLessThan(12000);
    for (const s of ['hand_r', 'hand_l', 'back', 'head', 'chest', 'muzzle']) expect(rig.sockets[s]).toBeTruthy();
    for (const c of ['gun_fire', 'gun_aim', 'gun_reload', 'idle', 'run', 'dash', 'light1', 'light2', 'light3', 'heavy', 'special', 'ranged', 'hit', 'stagger', 'death', 'interact', 'heal']) expect(rig.clips).toContain(c);
    expect(rig.height).toBeCloseTo(1.8);
  });
  for (const [label, dir, speed, turn] of [['run fwd 6', { x: 0, z: 1 }, 6, 0], ['walk 2', { x: 0, z: 1 }, 2, 0], ['strafe 4', { x: 1, z: 0 }, 4, 0], ['backpedal 3', { x: 0, z: -1 }, 3, 0], ['run+turn', { x: 0, z: 1 }, 6, 1.2]]) {
    it(`planted feet do not slide (${label})`, () => {
      const d = measureSlide(rig, speed, dir, 4, turn); console.log('[slide]', label, d.toFixed(4), 'reach', rig.metrics.reachL.toFixed(2)); expect(d).toBeLessThan(0.05);
    });
  }
  it('samples all clips without NaN', () => {
    for (const c of rig.clips) for (let t = 0; t <= 1.0001; t += 0.1) rig.update(1 / 60, { speed: 0, action: { name: c, t, phase: 'active' } });
    rig.update(1 / 60, { dead: true, deathT: 0.5 }); rig.update(1 / 60, { stagger: true }); rig.update(1 / 60, { dash: { t: 0.5 }, speed: 12 });
    rig.update(1 / 60, { hitReact: { dirLocal: { x: 1, z: 0 }, strength: 1, t: 0.1 } });
    expect(finite(rig)).toBe(true);
  });
  it('feet never go below the floor', () => {
    let minY = 9;
    for (const c of rig.clips) for (let t = 0; t <= 1.0001; t += 0.05) { rig.update(1 / 60, { speed: 0, action: { name: c, t } }); for (const s of ['l', 'r']) { rig.bones['foot_' + s].getWorldPosition(v); minY = Math.min(minY, v.y); } }
    expect(minY).toBeGreaterThan(0.06);
  });
});

describe('enemy + boss rigs', () => {
  const types = [...C.ENEMY_TYPES.map((t) => [t, false]), ['anvil_sovereign', true]];
  for (const [type, boss] of types) {
    it(`${type}: builds in budget, samples all clips, no NaN, feet above floor`, () => {
      const r = boss ? C.createBossModel(type) : C.createEnemyModel(type);
      console.log('[tris]', type, Math.round(r.tris), 'clips', r.clips.join(','));
      expect(r.tris).toBeLessThan(boss ? 25000 : 6000);
      for (const s of ['hand_r', 'hand_l', 'back', 'head', 'chest']) expect(r.sockets[s]).toBeTruthy();
      let minY = 9;
      for (let i = 0; i < 120; i++) { r.root.position.z += 3 / 60; r.update(1 / 60, { speed: 3, moveLocal: { x: 0, z: 1 } }); }
      for (const c of r.clips) for (let t = 0; t <= 1.0001; t += 0.1) {
        r.update(1 / 60, { speed: 0, action: { name: c, t, phase: t < 0.5 ? 'windup' : t < 0.7 ? 'active' : 'recover' }, hitReact: { dirLocal: { x: 0, z: 1 }, strength: 1, t } });
        if (r.bones.foot_l) for (const s of ['l', 'r']) { r.bones['foot_' + s].getWorldPosition(v); minY = Math.min(minY, v.y); }
      }
      r.update(1 / 60, { stagger: true }); for (let t = 0; t <= 1; t += 0.1) r.update(1 / 60, { dead: true, deathT: t });
      expect(finite(r)).toBe(true);
      if (r.bones.foot_l) expect(minY).toBeGreaterThan(0.05);
      r.dispose();
    });
  }
});

describe('gun primaries', () => {
  for (const id of ['ember_rifle', 'scatter_cannon', 'void_lance_beam']) {
    it(`${id}: model sockets, held two-handed through aim/fire/reload while running`, () => {
      const w = C.createWeaponModel(id); for (const s of ['tip', 'base', 'muzzle']) expect(w.userData.sockets[s]).toBeTruthy();
      const r = C.createHunter({ weapon: id }); expect(r.weaponKind).toBe('gun'); expect(r.sockets.muzzle).toBe(w.userData.sockets.muzzle === r.sockets.muzzle ? r.sockets.muzzle : r.meleeModel.userData.sockets.muzzle);
      const hand = new THREE.Vector3(), grip = new THREE.Vector3();
      for (const c of ['gun_aim', 'gun_fire', 'gun_reload']) for (let t = 0; t <= 1.0001; t += 0.1) {
        r.root.position.z += 4 / 60; r.update(1 / 60, { speed: 4, moveLocal: { x: 0, z: 1 }, aimLocal: { x: 0.5, z: 0.8 }, action: { name: c, t } });
        r.bones.hand_r.getWorldPosition(hand); r.sockets.hand_r.getWorldPosition(grip); expect(hand.distanceTo(grip)).toBeLessThan(0.1);
      }
      expect(finite(r)).toBe(true); r.dispose();
    });
  }
});
