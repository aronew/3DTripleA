// Geometry helpers + skinned-part builder (owner: B).
// All builders return BufferGeometry in "bind space" (character model space, metres, +Y up, +Z forward, right = -X).
// SkinBuilder collects parts per material, assigns skin weights (rigid per bone, or blended across a joint),
// generates metre-scale box-projected UVs (consistent texel density) and merges into one SkinnedMesh per material.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const D2R = Math.PI / 180;

/** Apply TRS to a geometry. rot in degrees [x,y,z] (XYZ order). */
export function xf(geo, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  _e.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R); _q.setFromEuler(_e);
  _s.set(...(Array.isArray(scale) ? scale : [scale, scale, scale])); _p.set(...pos);
  geo.applyMatrix4(_m.compose(_p, _q, _s)); return geo;
}

/** Bevelled box centred at origin. */
export function bbox(w, h, d, bevel = 0.015, seg = 1) {
  const r = Math.min(bevel, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  return r > 0.002 ? new RoundedBoxGeometry(w, h, d, seg, r) : new THREE.BoxGeometry(w, h, d);
}

/**
 * Tapered limb along -Y from y=0 to y=-len. Elliptical sections (rx, rz) interpolated top→bottom,
 * optional bulge (fraction of radius at mid) and rounded caps.
 */
export function limb(len, top, bot, { radial = 8, rings = 4, bulge = 0, capTop = true, capBot = true, shift = [0, 0] } = {}) {
  const [rx0, rz0] = Array.isArray(top) ? top : [top, top];
  const [rx1, rz1] = Array.isArray(bot) ? bot : [bot, bot];
  const pos = [], idx = [];
  const ringCount = rings + 1;
  for (let r = 0; r < ringCount; r++) {
    const s = r / rings, y = -len * s, b = 1 + bulge * Math.sin(Math.PI * s);
    const rx = (rx0 + (rx1 - rx0) * s) * b, rz = (rz0 + (rz1 - rz0) * s) * b;
    const ox = shift[0] * Math.sin(Math.PI * s), oz = shift[1] * Math.sin(Math.PI * s);
    for (let i = 0; i < radial; i++) { const a = (i / radial) * Math.PI * 2; pos.push(Math.sin(a) * rx + ox, y, Math.cos(a) * rz + oz); }
  }
  for (let r = 0; r < rings; r++) for (let i = 0; i < radial; i++) {
    const a = r * radial + i, b = r * radial + ((i + 1) % radial), c = a + radial, d = b + radial;
    idx.push(a, c, b, b, c, d);
  }
  const addCap = (ringIdx, y, dir, rx, rz) => {
    const c = pos.length / 3; pos.push(0, y + dir * Math.min(rx, rz) * 0.45, 0);
    for (let i = 0; i < radial; i++) {
      const a = ringIdx * radial + i, b = ringIdx * radial + ((i + 1) % radial);
      if (dir > 0) idx.push(c, a, b); else idx.push(c, b, a);
    }
  };
  if (capTop) addCap(0, 0, 1, rx0, rz0);
  if (capBot) addCap(rings, -len, -1, rx1, rz1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.computeVertexNormals(); return g;
}

/** Lathe from [r,y] profile (around Y). */
export function lathe(profile, segments = 12, phiStart = 0, phiLength = Math.PI * 2) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), segments, phiStart, phiLength);
  return g;
}

/** Extrude a 2D outline ([x,y] points, XY plane) along +Z by depth, centred on Z. */
export function extrude(points, depth, bevel = 0.005, curveSegments = 2) {
  const sh = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments });
  g.translate(0, 0, -depth / 2); return g;
}

export function ellipsoid(rx, ry, rz, w = 10, h = 8, phiStart = 0, phiLen = Math.PI * 2, thetaStart = 0, thetaLen = Math.PI) {
  const g = new THREE.SphereGeometry(1, w, h, phiStart, phiLen, thetaStart, thetaLen); g.scale(rx, ry, rz); return g;
}

export function cyl(rTop, rBot, h, radial = 8, open = false) { return new THREE.CylinderGeometry(rTop, rBot, h, radial, 1, open); }
export function cone(r, h, radial = 6) { return new THREE.ConeGeometry(r, h, radial); }
export function torus(R, r, radial = 6, tubular = 16, arc = Math.PI * 2) { return new THREE.TorusGeometry(R, r, radial, tubular, arc); }

/** Thin strip following a polyline (for rune lines): points [[x,y,z]], width, normal offset outward along `out`. */
export function strip(points, width, thickness = 0.006) {
  const geos = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = new THREE.Vector3(...points[i]), b = new THREE.Vector3(...points[i + 1]);
    const len = a.distanceTo(b); const g = new THREE.BoxGeometry(width, len, thickness);
    // UV u along length for rune texture
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) * len * 4);
    const mid = a.clone().add(b).multiplyScalar(0.5); const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(q); g.translate(mid.x, mid.y, mid.z); geos.push(g);
  }
  return merge(geos);
}

function prep(g) {
  let out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  out.morphAttributes = {}; out.clearGroups();
  return out;
}
export function merge(geos) { const m = mergeGeometries(geos.map(prep), false); geos.forEach((g) => g.dispose?.()); return m; }

/** Metre-scale box projection UVs (per triangle dominant axis). Keeps texel density constant across parts. */
export function boxProjectUVs(g, scale = 1) {
  const p = g.attributes.position, uv = g.attributes.uv, n = p.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    nn.subVectors(c, b).cross(a.clone().sub(b)); const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      if (ax >= ay && ax >= az) uv.setXY(i + k, z * scale, y * scale);
      else if (ay >= az) uv.setXY(i + k, x * scale, z * scale);
      else uv.setXY(i + k, x * scale, y * scale);
    }
  }
  uv.needsUpdate = true;
}

function smoothstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/**
 * Collects skinned parts. Usage:
 *   const sb = new SkinBuilder(skel);  sb.add(geo, 'cloth', 'thigh_r', { blend:[{bone:'hips', at:[..], dir:[0,-1,0], len:0.06}] })
 *   const meshes = sb.build(mats)  // one SkinnedMesh per material key
 * blend: list of {bone, at, dir, len}: weight for `bone` = 0.5*(1-smoothstep(-len,len, dot(p-at, dir))),
 *   i.e. 50/50 at the joint plane, fading to the primary bone `len` metres into the part.
 * weights(p) -> [[boneName, w], ...] fully custom weighting (cloaks).
 */
export class SkinBuilder {
  constructor(skel) { this.skel = skel; this.parts = new Map(); this.tris = 0; }
  add(geo, mat, bone, opts = {}) {
    const g = prep(geo); const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const bi = this.skel.index[bone]; if (bi === undefined) throw new Error('SkinBuilder: unknown bone ' + bone);
    const pv = new THREE.Vector3();
    const blends = (opts.blend || []).map((b) => ({ i: this.skel.index[b.bone], at: new THREE.Vector3(...b.at), dir: new THREE.Vector3(...b.dir).normalize(), len: b.len ?? 0.05 }));
    for (let v = 0; v < n; v++) {
      pv.fromBufferAttribute(g.attributes.position, v);
      let list;
      if (opts.weights) list = opts.weights(pv).map(([name, w]) => [this.skel.index[name], w]);
      else {
        list = [[bi, 1]];
        for (const b of blends) {
          const s = pv.clone().sub(b.at).dot(b.dir); const w = 0.5 * (1 - smoothstep(-b.len, b.len, s));
          if (w > 1e-3) { list[0][1] -= w; list.push([b.i, w]); }
        }
      }
      list = list.filter((x) => x[1] > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4);
      const tot = list.reduce((s, x) => s + x[1], 0) || 1;
      for (let k = 0; k < 4; k++) { si[v * 4 + k] = list[k] ? list[k][0] : 0; sw[v * 4 + k] = list[k] ? list[k][1] / tot : 0; }
    }
    if (opts.uv !== false) boxProjectUVs(g, opts.uvScale ?? 1);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g); this.tris += n / 3;
    return this;
  }
  build(mats) {
    const out = [];
    for (const [key, geos] of this.parts) {
      const g = mergeGeometries(geos, false); geos.forEach((x) => x.dispose());
      g.computeBoundingSphere(); g.boundingSphere.radius *= 1.6;
      const mesh = new THREE.SkinnedMesh(g, mats.get(key));
      mesh.name = 'skin_' + key; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      out.push(mesh);
    }
    this.parts.clear(); return out;
  }
}

/** Static (non-skinned) mesh builder per material, for weapons/props. Returns Group with one Mesh per material. */
export function buildStatic(partsByMat, matFn) {
  const grp = new THREE.Group(); let tris = 0;
  for (const [key, geos] of Object.entries(partsByMat)) {
    if (!geos.length) continue;
    const g = merge(geos); boxProjectUVs(g, 1); tris += g.attributes.position.count / 3;
    const m = new THREE.Mesh(g, matFn(key)); m.castShadow = true; m.name = 'wpn_' + key; grp.add(m);
  }
  grp.userData.tris = tris; return grp;
}

/** Tapered limb from point a to point b (bind space), radii r0 at a, r1 at b. */
export function segment(a, b, r0, r1, opts = {}) {
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b); const d = Bv.clone().sub(A); const len = d.length();
  const g = limb(len, r0, r1, opts);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize())); g.translate(A.x, A.y, A.z); return g;
}
