// Ambient atmosphere (owner D): a single GPU-animated Points system for embers / spores / dust (one draw call, no
// per-frame CPU work besides the shared time uniform), plus fog-card helpers for pits/channels.
import * as THREE from 'three';
import { MAT_TIME, hazeMaterial, getThemeMaterials, tickMaterials } from '../materials/index.js';
import { taperBox, lathe, mergeStatic, put } from './geo.js';

/**
 * createParticles(theme, rng, { bounds:{minX,maxX,minZ,maxZ}, count, floorY }) -> THREE.Points
 * Particles rise (theme.particles.rise m/s), sway, wrap vertically within [floorY, floorY+height], fade in/out.
 */
export function createParticles(theme, rng, opts = {}) {
  const P = theme.particles; const b = opts.bounds || { minX: -15, maxX: 15, minZ: -15, maxZ: 15 };
  const n = opts.count ?? P.count; const base = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    base[i * 3] = rng.range(b.minX, b.maxX); base[i * 3 + 1] = rng.range(0, P.height); base[i * 3 + 2] = rng.range(b.minZ, b.maxZ);
    seed[i * 2] = rng.next(); seed[i * 2 + 1] = rng.next();
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(base, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 2));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3((b.minX + b.maxX) / 2, P.height / 2, (b.minZ + b.maxZ) / 2), Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ, P.height));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: MAT_TIME, uH: { value: P.height }, uRise: { value: P.rise }, uDrift: { value: P.drift }, uSize: { value: P.size * 520 }, uC1: { value: new THREE.Color(P.color) }, uC2: { value: new THREE.Color(P.color2) }, uOp: { value: P.opacity }, uFloor: { value: opts.floorY ?? -1 } },
    vertexShader: /* glsl */`attribute vec2 seed; uniform float uTime, uH, uRise, uDrift, uSize, uFloor; varying float vA; varying float vMix;
      void main(){ float sp = 0.5 + seed.x; float y = mod(position.y + uTime*uRise*sp, uH);
        vec3 p = vec3(position.x + sin(uTime*0.6*sp + seed.y*40.0)*uDrift + sin(uTime*0.23 + position.z*0.3)*uDrift*1.5, uFloor + y, position.z + cos(uTime*0.5*sp + seed.x*30.0)*uDrift);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45*sin(uTime*(2.0+seed.y*4.0) + seed.x*60.0);
        vA = smoothstep(0.0, 0.15*uH, y) * smoothstep(uH, 0.6*uH, y) * tw; vMix = seed.y;
        gl_PointSize = uSize * (0.5 + seed.x) / -mv.z; }`,
    fragmentShader: /* glsl */`uniform vec3 uC1, uC2; uniform float uOp; varying float vA; varying float vMix;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d)*4.0; float a = (1.0 - r); if (a <= 0.0) discard; a *= a;
        vec3 c = mix(uC1, uC2, step(0.7, vMix)) * 2.2; gl_FragColor = vec4(c * a * vA * uOp, a * vA * uOp); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m); pts.name = 'ambientParticles'; pts.frustumCulled = false; pts.renderOrder = 5; pts.userData.noMerge = true;
  return pts;
}

/** Flat haze card lying over a channel/pit (additive, animated). w along X, d along Z. */
export function hazeCard(theme, M, x, y, z, w, d, intensity) {
  const mat = intensity !== undefined ? M.haze.clone() : M.haze; if (intensity !== undefined) { mat.uniforms.uTime = MAT_TIME; mat.uniforms.uInt.value = intensity; }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat); m.position.set(x, y, z); m.renderOrder = 3; m.userData.noMerge = false;
  return m;
}
export { hazeMaterial };

/**
 * Height-fog gradient for everything below the walkable level (pits, abyss, beyond room edges): stacked additive haze layers
 * that get denser with depth, tinted by the theme haze/fog. Never above y=-0.6, so the play space stays clear.
 * opts: { bounds, layers=[{y,int}], margin=30 }
 */
export function createHeightFog(theme, opts = {}) {
  const b = opts.bounds || { minX: -20, maxX: 20, minZ: -20, maxZ: 20 }; const mg = opts.margin ?? 30;
  const w = b.maxX - b.minX + mg * 2, d = b.maxZ - b.minZ + mg * 2, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const k = theme.heightFog ?? 1;
  const layers = opts.layers || [{ y: -0.9, int: 0.05 * k, s: 0.12 }, { y: -2.6, int: 0.09 * k, s: 0.08 }, { y: -5.5, int: 0.14 * k, s: 0.05 }];
  const g = new THREE.Group(); g.name = 'heightFog';
  for (const L of layers) {
    const m = hazeMaterial({ color: theme.palette.haze || theme.palette.glow, intensity: L.int, scale: L.s, speed: 0.05 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m); mesh.position.set(cx, L.y, cz); mesh.renderOrder = 2; mesh.userData.noMerge = true; g.add(mesh);
  }
  return g;
}

/**
 * Distant silhouettes beyond the play space (colossal spires / arches / shards rising from the abyss), one merged unlit mesh
 * tinted toward the fog colour so they read as dark layered depth against the height-fog glow.
 * opts: { bounds, count=26, near=6, far=26 }
 */
export function createBackdrop(theme, rng, opts = {}) {
  const b = opts.bounds || { minX: -20, maxX: 20, minZ: -20, maxZ: 20 }; const n = opts.count ?? 26; const near = opts.near ?? 6, far = opts.far ?? 26;
  const fogC = new THREE.Color(theme.fog?.color || '#000'); const mat = new THREE.MeshBasicMaterial({ color: fogC.clone().multiplyScalar(0.55), fog: true });
  const g = new THREE.Group(); const id = theme.id;
  for (let i = 0; i < n; i++) {
    // pick a point on a rectangle ring outside the bounds (skip the camera side +Z mostly)
    const side = rng.pick([0, 0, 1, 2, 3]); const dist = rng.range(near, far); let x, z;
    if (side === 0) { x = rng.range(b.minX - far, b.maxX + far); z = b.minZ - dist; }
    else if (side === 1) { x = b.minX - dist; z = rng.range(b.minZ - far, b.maxZ); }
    else if (side === 2) { x = b.maxX + dist; z = rng.range(b.minZ - far, b.maxZ); }
    else { x = rng.range(b.minX - far, b.maxX + far); z = b.maxZ + dist + 6; }
    const top = rng.range(-4, 3) - dist * 0.08; const base = -16, h = top - base;
    let geo;
    if (id === 'ilyth') geo = lathe([[rng.range(0.8, 1.6), 0], [rng.range(0.8, 1.6), h * 0.75], [0, h]], 6, rng.range(0, 1));
    else if (id === 'varn' && rng.chance(0.5)) geo = taperBox(rng.range(2, 4), rng.range(1, 2), rng.range(1.5, 3), rng.range(0.8, 1.6), h, 0.1);
    else if (id === 'ember') geo = lathe([[rng.range(1.5, 2.5), 0], [rng.range(1.5, 2.5), h * 0.9], [rng.range(0.6, 1.2), h]], 10, 0);
    else geo = taperBox(rng.range(2.5, 4.5), rng.range(2.5, 4.5), rng.range(0.8, 2), rng.range(0.8, 2), h, 0.1);
    const m = put(g, geo, mat, x, base, z, rng.range(0, Math.PI), { cast: false, receive: false, rz: rng.range(-0.06, 0.06) });
    void m;
    if (id !== 'ilyth' && rng.chance(0.25)) { // broken arch/bridge spans between spires
      put(g, taperBox(rng.range(5, 9), 1.2, rng.range(5, 9), 1.2, 1.0, 0.05), mat, x, top - rng.range(1, 3), z, rng.range(0, Math.PI), { cast: false, receive: false });
    }
  }
  const out = mergeStatic(g); out.name = 'backdrop'; return out;
}

/**
 * Bundle for level scenes: particles + height fog + backdrop. Returns { group, update(dt), dispose() }.
 * update(dt) also advances shared animated materials (tickMaterials) unless opts.tick === false.
 */
export function createAtmosphere(theme, rng, opts = {}) {
  const b = opts.bounds || { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
  const group = new THREE.Group(); group.name = 'atmosphere';
  if (opts.particles !== false) group.add(createParticles(theme, rng.fork('motes'), { bounds: b, floorY: -0.8, count: opts.count }));
  if (opts.heightFog !== false) group.add(createHeightFog(theme, { bounds: b }));
  if (opts.backdrop !== false) group.add(createBackdrop(theme, rng.fork('backdrop'), { bounds: b }));
  void getThemeMaterials;
  return {
    group,
    update: (dt) => { if (opts.tick !== false) tickMaterials(dt); },
    dispose: () => { group.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.material && o.material.name !== 'haze') o.material.dispose?.(); }); group.removeFromParent(); },
  };
}
