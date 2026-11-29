// GPU-simulated ballistic particles. One InstancedBufferGeometry per system (one draw call); motion is evaluated
// analytically in the vertex shader from spawn state + age, so the CPU only writes a ring-buffer slot on emit.
// Zero per-frame allocation: emit() writes into preallocated typed arrays and widens a dirty range.
import * as THREE from 'three';

export const KIND = { SPARK: 0, EMBER: 1, DUST: 2, DRIP: 3, MOTE: 4, SHARD: 5 };

const VERT = /* glsl */ `
attribute vec2 corner;
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec4 iTime; attribute vec4 iPar;
uniform float uTime;
varying vec2 vUv; varying vec4 vCol; varying float vT; varying float vKind; varying float vSeed;
void main(){
  float age = uTime - iTime.x; float life = iTime.y; float t = age / life;
  vKind = iTime.w; vSeed = iPar.w; vCol = iCol; vT = t; vUv = corner;
  if (age < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float drag = max(iPar.y, 1e-3); float g = iPar.x;
  float k = (1.0 - exp(-drag * age)) / drag;
  vec3 p = iPos + iVel * k + vec3(0.0, -0.5 * g * age * age, 0.0);
  vec3 v = iVel * exp(-drag * age) + vec3(0.0, -g * age, 0.0);
  float size = iTime.z;
  int kind = int(iTime.w + 0.5);
  if (kind == 1 || kind == 4) { // ember / mote: lazy swirl + rising
    float s = iPar.w * 6.2831;
    p.x += sin(age * 3.1 + s) * 0.18 * t; p.z += cos(age * 2.7 + s * 1.3) * 0.18 * t;
    size *= (kind == 1) ? (1.0 - 0.6 * t) : (0.6 + 0.4 * sin(t * 3.14159));
  } else if (kind == 2) { size *= 0.6 + 1.6 * sqrt(t); }
  else if (kind == 5) { size *= 1.0 - 0.5 * t; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec2 off;
  if (kind == 0 || kind == 3 || kind == 5) { // velocity-aligned streak in view space
    vec3 vv = (modelViewMatrix * vec4(v, 0.0)).xyz;
    vec2 d = vv.xy; float sp = length(d);
    vec2 dir = sp > 1e-4 ? d / sp : vec2(0.0, 1.0);
    vec2 perp = vec2(dir.y, -dir.x); // keeps CCW winding
    float len = size + sp * iPar.z; float wid = size * (kind == 5 ? 0.55 : 0.3);
    off = dir * corner.y * len + perp * corner.x * wid;
    // shift so the head leads (tail trails behind)
    off -= dir * len * 0.5;
  } else {
    off = corner * size;
  }
  mv.xy += off;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying vec2 vUv; varying vec4 vCol; varying float vT; varying float vKind; varying float vSeed;
uniform float uAlphaMode;
void main(){
  int kind = int(vKind + 0.5); float a; vec3 c = vCol.rgb; float I = vCol.a; float t = vT;
  if (kind == 0 || kind == 3) {
    float across = exp(-vUv.x * vUv.x * 4.0);
    float along = smoothstep(-1.0, -0.2, vUv.y) * (1.0 - smoothstep(0.6, 1.0, vUv.y));
    a = across * along;
    float hot = 1.0 - smoothstep(0.0, 0.45, t);
    c = mix(c, vec3(1.0, 0.97, 0.92), hot * (kind == 3 ? 0.2 : 0.4) * across);
    a *= (1.0 - t) * (1.0 - t);
  } else if (kind == 5) { // shard: sharp diamond
    float d = abs(vUv.x) + abs(vUv.y);
    a = 1.0 - smoothstep(0.75, 1.0, d);
    a *= 1.0 - t;
  } else if (kind == 1 || kind == 4) {
    float r = length(vUv);
    a = exp(-r * r * 5.0) * (1.0 - smoothstep(0.85, 1.0, r));
    float fl = 0.65 + 0.35 * sin(vSeed * 91.0 + t * 37.0);
    a *= fl * smoothstep(0.0, 0.08, t) * (1.0 - t);
    c = mix(vec3(1.0, 0.85, 0.5), c, smoothstep(0.0, 0.5, t));
  } else { // dust: soft lumpy puff, alpha-blended
    float r = length(vUv);
    float n = sin(atan(vUv.y, vUv.x) * 5.0 + vSeed * 40.0) * 0.08;
    a = 1.0 - smoothstep(0.25 + n, 1.0, r);
    a *= smoothstep(0.0, 0.12, t) * (1.0 - t) * (1.0 - t);
  }
  if (a < 0.003) discard;
  if (uAlphaMode > 0.5) gl_FragColor = vec4(c, a * I);
  else gl_FragColor = vec4(c * I * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class ParticleSystem {
  constructor(capacity = 2048, { additive = true, renderOrder = 10 } = {}) {
    this.capacity = capacity; this.head = 0; this.dmin = Infinity; this.dmax = -1; this.wrapped = false;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = mk(3); this.aVel = mk(3); this.aCol = mk(4); this.aTime = mk(4); this.aPar = mk(4);
    // park every slot as already dead
    for (let i = 0; i < capacity; i++) { this.aTime.array[i * 4] = -1e6; this.aTime.array[i * 4 + 1] = 1; }
    g.setAttribute('iPos', this.aPos); g.setAttribute('iVel', this.aVel); g.setAttribute('iCol', this.aCol); g.setAttribute('iTime', this.aTime); g.setAttribute('iPar', this.aPar);
    g.instanceCount = capacity;
    this.attrs = [this.aPos, this.aVel, this.aCol, this.aTime, this.aPar];
    this.aTime.onUpload(() => this._uploaded());
    this.uniforms = { uTime: { value: 0 }, uAlphaMode: { value: additive ? 0 : 1 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.renderOrder = renderOrder;
    this.mesh.name = additive ? 'fx.particles.add' : 'fx.particles.alpha';
    this.geometry = g; this.time = 0;
  }
  /** Emit one particle. col = intensity multiplier (HDR, >1 blooms). life in s, size in m. */
  emit(x, y, z, vx, vy, vz, r, g, b, intensity, life, size, kind, gravity = 0, drag = 0, stretch = 0.03, seed = 0) {
    const i = this.head; this.head = (this.head + 1) % this.capacity; if (this.head === 0) this.wrapped = true;
    let o = i * 3; const P = this.aPos.array, V = this.aVel.array;
    P[o] = x; P[o + 1] = y; P[o + 2] = z; V[o] = vx; V[o + 1] = vy; V[o + 2] = vz;
    o = i * 4; const C = this.aCol.array, T = this.aTime.array, Q = this.aPar.array;
    C[o] = r; C[o + 1] = g; C[o + 2] = b; C[o + 3] = intensity;
    T[o] = this.time; T[o + 1] = life; T[o + 2] = size; T[o + 3] = kind;
    Q[o] = gravity; Q[o + 1] = drag; Q[o + 2] = stretch; Q[o + 3] = seed;
    if (i < this.dmin) this.dmin = i; if (i > this.dmax) this.dmax = i;
  }
  update(time) {
    this.time = time; this.uniforms.uTime.value = time;
    if (this.dmax < 0 && !this.wrapped) return;
    // dirty range accumulates until the GPU upload actually happens (several updates may precede one render)
    const attrs = this.attrs;
    for (let k = 0; k < 5; k++) {
      const a = attrs[k]; a.clearUpdateRanges();
      if (!this.wrapped) a.addUpdateRange(this.dmin * a.itemSize, (this.dmax - this.dmin + 1) * a.itemSize);
      a.needsUpdate = true;
    }
  }
  _uploaded() { this.dmin = Infinity; this.dmax = -1; this.wrapped = false; }
  /** Kill all live particles (scene change). */
  clear() { const T = this.aTime.array; for (let i = 0; i < this.capacity; i++) T[i * 4] = -1e6; this.aTime.clearUpdateRanges(); this.aTime.needsUpdate = true; }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
