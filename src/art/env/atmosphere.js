// Ambient atmosphere (owner D): a single GPU-animated Points system for embers / spores / dust (one draw call, no
// per-frame CPU work besides the shared time uniform), plus fog-card helpers for pits/channels.
import * as THREE from 'three';
import { MAT_TIME, hazeMaterial } from '../materials/index.js';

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
