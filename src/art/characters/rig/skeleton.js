// Skeleton builders (owner: B). Bones have identity rest rotation; positions given in bind (model) space.
// Convention: character faces +Z, right side = -X. Bone names use _l/_r suffixes.
import * as THREE from 'three';

/** defs: [{name, parent, pos:[x,y,z]}] in bind space (parents must precede children). */
export function buildSkeleton(defs) {
  const bones = [], map = {}, index = {}, bindPos = {};
  for (const d of defs) {
    const b = new THREE.Bone(); b.name = d.name;
    const p = new THREE.Vector3(...d.pos); bindPos[d.name] = p;
    if (d.parent) { const pp = bindPos[d.parent]; b.position.copy(p).sub(pp); map[d.parent].add(b); }
    else b.position.copy(p);
    index[d.name] = bones.length; bones.push(b); map[d.name] = b;
  }
  const skeleton = new THREE.Skeleton(bones);
  return { bones, map, index, bindPos, skeleton, root: bones[0] };
}

/**
 * Humanoid proportions -> bone defs. All values metres.
 * P: { ankleY, shin, thigh, hipW, spine, chest, neck, head, shoulderW, shoulderDrop, upperArm, foreArm, hand, hipZ, chestZ, neckZ }
 */
export function humanoidDefs(P) {
  const hipY = P.ankleY + P.shin + P.thigh + 0.05;
  const spineY = hipY + 0.08, chestY = spineY + P.spine, neckY = chestY + P.chest, headY = neckY + P.neck;
  const shY = neckY - (P.shoulderDrop ?? 0.04);
  const cz = P.chestZ ?? 0, nz = P.neckZ ?? 0;
  const defs = [
    { name: 'root', parent: null, pos: [0, 0, 0] },
    { name: 'hips', parent: 'root', pos: [0, hipY, P.hipZ ?? 0] },
    { name: 'spine', parent: 'hips', pos: [0, spineY, P.hipZ ?? 0] },
    { name: 'chest', parent: 'spine', pos: [0, chestY, cz] },
    { name: 'neck', parent: 'chest', pos: [0, neckY, nz] },
    { name: 'head', parent: 'neck', pos: [0, headY, nz + (P.headZ ?? 0)] },
  ];
  for (const [s, sx] of [['r', -1], ['l', 1]]) {
    const x = sx * P.shoulderW;
    defs.push(
      { name: 'clav_' + s, parent: 'chest', pos: [sx * 0.04, shY + 0.01, cz] },
      { name: 'upperarm_' + s, parent: 'clav_' + s, pos: [x, shY, cz] },
      { name: 'forearm_' + s, parent: 'upperarm_' + s, pos: [x, shY - P.upperArm, cz] },
      { name: 'hand_' + s, parent: 'forearm_' + s, pos: [x, shY - P.upperArm - P.foreArm, cz] },
    );
  }
  for (const [s, sx] of [['r', -1], ['l', 1]]) {
    const x = sx * P.hipW;
    defs.push(
      { name: 'thigh_' + s, parent: 'hips', pos: [x, hipY - 0.05, 0] },
      { name: 'shin_' + s, parent: 'thigh_' + s, pos: [x, hipY - 0.05 - P.thigh, 0] },
      { name: 'foot_' + s, parent: 'shin_' + s, pos: [x, P.ankleY, 0] },
    );
  }
  return { defs, y: { hip: hipY, spine: spineY, chest: chestY, neck: neckY, head: headY, shoulder: shY } };
}

/** Append a hanging chain: n bones from `start` stepping by `step` ([dx,dy,dz]) under parent. Returns names. */
export function chainDefs(defs, prefix, parent, start, step, n) {
  const names = [];
  let prev = parent;
  for (let i = 0; i < n; i++) {
    const name = `${prefix}${i}`; names.push(name);
    defs.push({ name, parent: prev, pos: [start[0] + step[0] * i, start[1] + step[1] * i, start[2] + step[2] * i] });
    prev = name;
  }
  return names;
}
