// Geometry helpers for the environment kit (owner D): chamfered boxes (crisp light-catching bevels), tapered blocks,
// faceted lathes, box-projected UVs and a static batcher that merges meshes per material.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const geoCache = new Map();
const cached = (key, fn) => { let g = geoCache.get(key); if (!g) { g = fn(); g.userData.shared = true; geoCache.set(key, g); } return g; };
const r3 = (x) => Math.round(x * 1000) / 1000;

/** Box-projected UVs (tile metres per 0..1). Works on non-indexed geometry with normals. */
export function boxUV(geo, tile = 4) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v; if (ay >= ax && ay >= az) { u = p.getX(i); v = -p.getZ(i); } else if (ax >= az) { u = -p.getZ(i) * Math.sign(n.getX(i)); v = p.getY(i); } else { u = p.getX(i) * Math.sign(n.getZ(i)); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
}

/** Hull of points -> flat-shaded non-indexed geometry with box UVs. */
export function hull(points) { const g = new ConvexGeometry(points); return boxUV(g); }

/** Chamfered box centred on origin. c = chamfer size (m). Cached & shared — clone before mutating. */
export function chamferBox(w, h, d, c = 0.04) {
  return cached(`cb:${r3(w)}:${r3(h)}:${r3(d)}:${r3(c)}`, () => {
    const hw = w / 2, hh = h / 2, hd = d / 2, cc = Math.min(c, hw * 0.45, hh * 0.45, hd * 0.45); const pts = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      pts.push(new THREE.Vector3(sx * hw, sy * (hh - cc), sz * (hd - cc)), new THREE.Vector3(sx * (hw - cc), sy * hh, sz * (hd - cc)), new THREE.Vector3(sx * (hw - cc), sy * (hh - cc), sz * hd));
    }
    return hull(pts);
  });
}

/** Tapered chamfered block, base at y=0. wb/db base size, wt/dt top size. */
export function taperBox(wb, db, wt, dt, h, c = 0.04) {
  return cached(`tb:${r3(wb)}:${r3(db)}:${r3(wt)}:${r3(dt)}:${r3(h)}:${r3(c)}`, () => {
    const pts = [];
    for (const [y, w, d, s] of [[0, wb, db, 1], [h, wt, dt, -1]]) {
      const hw = w / 2, hd = d / 2;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        pts.push(new THREE.Vector3(sx * hw, y + s * c, sz * (hd - c)), new THREE.Vector3(sx * (hw - c), y + s * c, sz * hd), new THREE.Vector3(sx * (hw - c), y, sz * (hd - c)));
      }
    }
    return hull(pts);
  });
}

/** Faceted lathe from [r,y] profile (flat normals => crisp machined/stone facets). */
export function lathe(profile, segments = 8, phase = Math.PI / 8, flat = true) {
  return cached(`la:${profile.map((p) => p.map(r3).join(',')).join(';')}:${segments}:${r3(phase)}:${flat}`, () => {
    let g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), segments, phase);
    if (flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }
    return boxUV(g.index ? g.toNonIndexed() : g);
  });
}

/** Normalised geometry for merging: non-indexed, only position/normal/uv. */
export function prepGeo(g) {
  let o = g.index ? g.toNonIndexed() : g.clone();
  if (!o.attributes.normal) o.computeVertexNormals();
  if (!o.attributes.uv) boxUV(o);
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') o.deleteAttribute(k);
  o.morphAttributes = {}; o.clearGroups();
  return o;
}

/** Convenience: create mesh, place, add to parent. */
export function put(parent, geo, mat, x = 0, y = 0, z = 0, ry = 0, opt = {}) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry;
  if (opt.rx) m.rotation.x = opt.rx; if (opt.rz) m.rotation.z = opt.rz;
  if (opt.s !== undefined) { if (Array.isArray(opt.s)) m.scale.set(...opt.s); else m.scale.setScalar(opt.s); }
  m.castShadow = opt.cast ?? true; m.receiveShadow = opt.receive ?? true;
  parent.add(m); return m;
}

/**
 * Merge all static meshes under `root` per (material, shadow flags) into a new Group (local to root).
 * Subtrees with userData.occluder or userData.unit are merged separately (kept as their own child groups, flags preserved),
 * subtrees with userData.noMerge, InstancedMesh, Points, Sprites, lights and markers are kept as-is.
 */
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const out = new THREE.Group(); out.name = root.name; Object.assign(out.userData, root.userData);
  out.position.copy(root.position); out.quaternion.copy(root.quaternion); out.scale.copy(root.scale);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map(); const keep = [];
  const tmp = new THREE.Matrix4();
  const walk = (o, isRoot) => {
    if (!isRoot && (o.userData.occluder || o.userData.unit) && !o.userData.noMerge) { const sub = mergeStatic(o); tmp.multiplyMatrices(inv, o.matrixWorld); tmp.decompose(sub.position, sub.quaternion, sub.scale); keep.push(sub); return; }
    if (!isRoot && (o.userData.noMerge || o.isInstancedMesh || o.isPoints || o.isSprite || o.isLight || o.isSkinnedMesh)) { keep.push(o); return; }
    if (o.isMesh && !Array.isArray(o.material)) {
      const key = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '') + (o.renderOrder || 0);
      let b = buckets.get(key); if (!b) { b = { mat: o.material, geos: [], cast: o.castShadow, receive: o.receiveShadow, ro: o.renderOrder }; buckets.set(key, b); }
      const g = prepGeo(o.geometry); tmp.multiplyMatrices(inv, o.matrixWorld); g.applyMatrix4(tmp); b.geos.push(g);
    } else if (!o.isMesh && !isRoot && o.children.length === 0 && (o.userData.lightSpec || o.userData.socket)) { const m = new THREE.Object3D(); m.userData = o.userData; m.name = o.name; tmp.multiplyMatrices(inv, o.matrixWorld); tmp.decompose(m.position, m.quaternion, m.scale); keep.push(m); return; }
    for (const c of [...o.children]) walk(c, false);
  };
  walk(root, true);
  for (const b of buckets.values()) {
    const g = mergeGeometries(b.geos, false); b.geos.forEach((x) => x.dispose()); if (!g) continue;
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, b.mat); m.castShadow = b.cast; m.receiveShadow = b.receive; m.renderOrder = b.ro || 0; m.name = 'merged:' + (b.mat.name || ''); out.add(m);
  }
  for (const k of keep) {
    if (k.parent && k.parent !== out) { // re-parent preserving transform relative to root
      k.updateMatrixWorld(true); tmp.multiplyMatrices(inv, k.matrixWorld); k.removeFromParent(); tmp.decompose(k.position, k.quaternion, k.scale);
    }
    out.add(k);
  }
  return out;
}

/** Dispose non-shared geometries in a tree. */
export function disposeTree(root) {
  root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
}
export function clearGeoCache() { geoCache.forEach((g) => g.dispose()); geoCache.clear(); }
