// Gun visuals: hitscan tracers and continuous beams as camera-facing CPU quads/strips (pooled, no per-frame allocs).
// Muzzle flashes, shell ejection and heat venting are composed in index.js from the shared cards/particles.
import * as THREE from 'three';

const SEGS = 12; // beam segments (for wobble)
const VERT = /* glsl */ `
attribute float along; attribute float side;
varying float vA; varying float vS;
void main(){ vA = along; vS = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
varying float vA; varying float vS; uniform vec3 uColor; uniform vec3 uCore; uniform float uI; uniform float uFade; uniform float uHead; uniform float uTime; uniform float uBeam;
void main(){
  float w = 1.0 - abs(vS);
  float core = pow(w, 8.0); float glow = smoothstep(0.0, 1.0, w) * 0.45;
  float a;
  if (uBeam > 0.5) { // continuous beam: flowing energy + flicker, brighter at the muzzle
    float flow = 0.75 + 0.25 * sin(vA * 40.0 - uTime * 50.0);
    a = (core * 1.3 + glow * flow) * (0.85 + 0.15 * sin(uTime * 90.0)) * (1.0 - smoothstep(0.92, 1.0, vA));
  } else { // tracer: bright head travelling to the end, short fading tail
    float d = uHead - vA; float tail = d < 0.0 ? 0.0 : exp(-d * 5.0);
    a = (core * 1.4 + glow) * tail;
  }
  a *= uFade; if (a < 0.003) discard;
  gl_FragColor = vec4(mix(uColor, uCore, core) * a * uI, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _cam = new THREE.Vector3(), _p = new THREE.Vector3();

export class GunLines {
  constructor(count = 16) {
    this.group = new THREE.Group(); this.group.name = 'fx.gunlines'; this.items = [];
    for (let i = 0; i < count; i++) {
      const n = (SEGS + 1) * 2; const g = new THREE.BufferGeometry(); const along = new Float32Array(n), side = new Float32Array(n), idx = [];
      for (let k = 0; k <= SEGS; k++) { along[k * 2] = along[k * 2 + 1] = k / SEGS; side[k * 2] = -1; side[k * 2 + 1] = 1; if (k < SEGS) { const a = k * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } }
      const pa = new THREE.BufferAttribute(new Float32Array(n * 3), 3); pa.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', pa); g.setAttribute('along', new THREE.BufferAttribute(along, 1)); g.setAttribute('side', new THREE.BufferAttribute(side, 1)); g.setIndex(idx);
      const u = { uColor: { value: new THREE.Color() }, uCore: { value: new THREE.Color() }, uI: { value: 2 }, uFade: { value: 1 }, uHead: { value: 0 }, uTime: { value: 0 }, uBeam: { value: 0 } };
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.frustumCulled = false; m.visible = false; m.renderOrder = 24; this.group.add(m);
      this.items.push({ mesh: m, u, active: false, beam: false, age: 0, life: 0.1, width: 0.05, a: new THREE.Vector3(), b: new THREE.Vector3(), entity: null, len: 0, ox: 0, oy: 0, oz: 0, travel: 0.05 });
    }
  }
  _grab() { return this.items.find((x) => !x.active) || this.items.reduce((p, c) => (c.age / c.life > p.age / p.life ? c : p)); }
  tracer(a, b, { color = '#3fe3ff', core = '#f0ffff', width = 0.06, life = 0.11, travel = 0.045, intensity = 2.4 } = {}) {
    const it = this._grab(); it.active = true; it.beam = false; it.age = 0; it.life = life; it.width = width; it.travel = travel; it.entity = null;
    it.a.set(a.x, a.y, a.z); it.b.set(b.x, b.y, b.z); it.u.uBeam.value = 0; it.u.uColor.value.set(color); it.u.uCore.value.set(core); it.u.uI.value = intensity; it.u.uFade.value = 1; it.u.uHead.value = 0;
    it.mesh.visible = true; return it;
  }
  /** Continuous beam from an entity's muzzle; re-calling for the same entity refreshes it (call every fire tick). */
  beam(entity, a, b, { color = '#3fe3ff', core = '#f4ffff', width = 0.16, hold = 0.12, intensity = 2.6 } = {}) {
    let it = entity ? this.items.find((x) => x.active && x.beam && x.entity === entity) : null;
    if (!it) { it = this._grab(); it.age = 0; it.mesh.visible = true; it.u.uFade.value = 0; }
    it.active = true; it.beam = true; it.entity = entity; it.life = it.age + hold; it.width = width;
    it.a.set(a.x, a.y, a.z); it.b.set(b.x, b.y, b.z); it.u.uBeam.value = 1; it.u.uColor.value.set(color); it.u.uCore.value.set(core); it.u.uI.value = intensity;
    return it;
  }
  stopBeam(entity) { for (const it of this.items) if (it.active && it.beam && it.entity === entity) it.life = Math.min(it.life, it.age + 0.06); }
  update(dt, camera, time) {
    if (camera) camera.getWorldPosition(_cam);
    for (const it of this.items) {
      if (!it.active) continue; it.age += dt; it.u.uTime.value = time;
      const k = it.age / it.life;
      if (k >= 1) { it.active = false; it.mesh.visible = false; continue; }
      if (it.beam) { const fin = Math.max(0, it.life - it.age); it.u.uFade.value = Math.min(1, it.age / 0.04, fin / 0.06); }
      else { it.u.uHead.value = Math.min(1, it.age / it.travel) * 1.0; it.u.uFade.value = it.age < it.travel ? 1 : Math.max(0, 1 - (it.age - it.travel) / (it.life - it.travel)); }
      // camera-facing strip
      const arr = it.mesh.geometry.attributes.position.array;
      _d.subVectors(it.b, it.a); _p.copy(it.a).addScaledVector(_d, 0.5);
      _s.subVectors(_cam, _p).cross(_d); const L = _s.length(); if (L > 1e-6) _s.multiplyScalar(1 / L); else _s.set(0, 1, 0);
      for (let s = 0; s <= SEGS; s++) {
        const f = s / SEGS; _a.copy(it.a).addScaledVector(_d, f);
        const wob = it.beam ? Math.sin(f * 17 + time * 31) * 0.025 * Math.sin(f * Math.PI) : 0;
        const w = it.width * (it.beam ? (0.8 + 0.2 * Math.sin(time * 70 + f * 9)) : 1 - f * 0.3);
        _b.copy(_a).addScaledVector(_s, wob);
        const o = s * 6; arr[o] = _b.x - _s.x * w; arr[o + 1] = _b.y - _s.y * w; arr[o + 2] = _b.z - _s.z * w; arr[o + 3] = _b.x + _s.x * w; arr[o + 4] = _b.y + _s.y * w; arr[o + 5] = _b.z + _s.z * w;
      }
      it.mesh.geometry.attributes.position.needsUpdate = true;
    }
  }
  clear() { for (const it of this.items) { it.active = false; it.mesh.visible = false; } }
  dispose() { for (const it of this.items) { it.mesh.geometry.dispose(); it.mesh.material.dispose(); } }
}
