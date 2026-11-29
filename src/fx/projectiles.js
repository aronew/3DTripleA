// Projectile visuals: shader orb (core + glow) and a camera-facing CPU ribbon trail (fixed history ring, no allocs).
import * as THREE from 'three';
import { frand } from './util.js';

const N = 14; // trail points
export const PROJ_VISUALS = {
  ember_orb: { color: '#ff5a1f', core: '#ffd2a0', size: 0.42, trail: 0.22, intensity: 3.0, particle: [1, 0.35, 0.08] },
  arc_bolt: { color: '#3fe3ff', core: '#eaffff', size: 0.34, trail: 0.14, intensity: 3.2, particle: [0.3, 0.85, 1] },
  void_orb: { color: '#9b4dff', core: '#f0d8ff', size: 0.4, trail: 0.2, intensity: 2.6, particle: [0.6, 0.3, 1] },
  ember_bolt: { color: '#ff7a1a', core: '#fff0d0', size: 0.3, trail: 0.12, intensity: 3.0, particle: [1, 0.5, 0.1] },
  // player rounds: cyan read; ember variant keeps a cyan halo around a molten core
  player_bolt: { color: '#3fe3ff', core: '#f0ffff', size: 0.28, trail: 0.1, intensity: 2.8, particle: [0.45, 0.9, 1] },
  player_ember_bolt: { color: '#3fe3ff', core: '#ffc890', size: 0.3, trail: 0.11, intensity: 2.8, particle: [1, 0.6, 0.25] },
  player_slug: { color: '#7fefff', core: '#ffffff', size: 0.36, trail: 0.16, intensity: 3.0, particle: [0.6, 0.95, 1] },
};

const TVERT = /* glsl */ `
attribute float along; attribute float side;
varying float vA; varying float vS;
void main(){ vA = along; vS = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TFRAG = /* glsl */ `
varying float vA; varying float vS; uniform vec3 uColor; uniform vec3 uCore; uniform float uI; uniform float uFade;
void main(){ float head = 1.0 - vA; float w = 1.0 - abs(vS);
  float a = pow(head, 1.6) * (smoothstep(0.0, 0.6, w) * 0.6 + pow(w, 6.0) * 0.8) * uFade;
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(uColor, uCore, pow(w, 6.0) * head) * a * uI, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _cam = new THREE.Vector3();
const _pp = { x: 0, y: 0, z: 0 };
/** Projectile position: enemy system uses proj.pos (Vector3), GameWorld uses proj.x/y/z. */
export function projPos(pr) { if (pr.pos) return pr.pos; _pp.x = pr.x ?? 0; _pp.y = pr.y ?? 1; _pp.z = pr.z ?? 0; return _pp; }

export class Projectiles {
  constructor(cards, count = 24) {
    this.cards = cards; this.group = new THREE.Group(); this.group.name = 'fx.projectiles'; this.items = [];
    for (let i = 0; i < count; i++) {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(N * 2 * 3), along = new Float32Array(N * 2), side = new Float32Array(N * 2), idx = [];
      for (let k = 0; k < N; k++) { along[k * 2] = along[k * 2 + 1] = k / (N - 1); side[k * 2] = -1; side[k * 2 + 1] = 1; if (k < N - 1) { const a = k * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } }
      const pa = new THREE.BufferAttribute(pos, 3); pa.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', pa); g.setAttribute('along', new THREE.BufferAttribute(along, 1)); g.setAttribute('side', new THREE.BufferAttribute(side, 1)); g.setIndex(idx);
      const u = { uColor: { value: new THREE.Color() }, uCore: { value: new THREE.Color() }, uI: { value: 2 }, uFade: { value: 1 } };
      const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: TVERT, fragmentShader: TFRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = 22; this.group.add(m);
      this.items.push({ proj: null, mesh: m, u, hist: new Float32Array(N * 3), count: 0, orb: null, vis: null, dying: 0, emitT: 0, y: 1 });
    }
  }
  spawn(proj, visual) {
    let it = this.items.find((x) => !x.proj && x.dying <= 0) || this.items.find((x) => x.dying > 0) || this.items[0];
    const vis = typeof visual === 'string' ? (PROJ_VISUALS[visual] || PROJ_VISUALS.ember_orb) : { ...PROJ_VISUALS.ember_orb, ...visual };
    it.proj = proj; it.vis = vis; it.dying = 0; it.count = 0; it.emitT = 0;
    const p = projPos(proj); it.y = p.y > 0.2 ? 0 : (vis.height ?? 1.0);
    it.u.uColor.value.set(vis.color); it.u.uCore.value.set(vis.core); it.u.uI.value = vis.intensity * 0.6; it.u.uFade.value = 1;
    const orb = this.cards.orb.spawn(p.x, p.y + it.y, p.z, 1, vis.size, vis.size); orb.loop = true;
    orb.u.uColor.value.set(vis.color); orb.u.uColor2.value.set(vis.core); orb.u.uIntensity.value = vis.intensity; orb.u.uSeed.value = frand();
    it.orb = orb; it.mesh.visible = true;
    for (let k = 0; k < N; k++) { it.hist[k * 3] = p.x; it.hist[k * 3 + 1] = p.y + it.y; it.hist[k * 3 + 2] = p.z; }
    return it;
  }
  end(proj) { for (const it of this.items) if (it.proj === proj) this._end(it); }
  _end(it) { it.proj = null; it.dying = 0.18; if (it.orb) { this.cards.orb.kill(it.orb); it.orb = null; } }
  update(dt, camera, particles) {
    if (camera) camera.getWorldPosition(_cam);
    for (const it of this.items) {
      if (!it.proj && it.dying <= 0) continue;
      const h = it.hist;
      if (it.proj) {
        const pr = it.proj;
        if (pr.alive === false || pr.dead) { this._end(it); }
        else {
          const p = projPos(pr);
          // shift history (N small, fixed)
          for (let k = N - 1; k > 0; k--) { h[k * 3] = h[(k - 1) * 3]; h[k * 3 + 1] = h[(k - 1) * 3 + 1]; h[k * 3 + 2] = h[(k - 1) * 3 + 2]; }
          h[0] = p.x; h[1] = p.y + it.y; h[2] = p.z;
          if (it.orb) it.orb.mesh.position.set(h[0], h[1], h[2]);
          it.emitT -= dt;
          if (particles && it.emitT <= 0) { it.emitT = 0.035; const c = it.vis.particle; particles.emit(h[0], h[1], h[2], (frand() - 0.5) * 0.6, 0.4 + frand() * 0.5, (frand() - 0.5) * 0.6, c[0], c[1], c[2], 2.0, 0.35, 0.12, 1, -0.6, 1.5, 0, frand()); }
        }
      }
      if (!it.proj) {
        it.dying -= dt; it.u.uFade.value = Math.max(0, it.dying / 0.18);
        // collapse tail toward head
        for (let k = N - 1; k > 0; k--) { h[k * 3] += (h[(k - 1) * 3] - h[k * 3]) * 0.5; h[k * 3 + 1] += (h[(k - 1) * 3 + 1] - h[k * 3 + 1]) * 0.5; h[k * 3 + 2] += (h[(k - 1) * 3 + 2] - h[k * 3 + 2]) * 0.5; }
        if (it.dying <= 0) { it.mesh.visible = false; continue; }
      }
      // build camera-facing ribbon
      const arr = it.mesh.geometry.attributes.position.array; const w = it.vis.trail;
      for (let k = 0; k < N; k++) {
        const a = Math.max(0, k - 1), b = Math.min(N - 1, k + 1);
        _d.set(h[a * 3] - h[b * 3], h[a * 3 + 1] - h[b * 3 + 1], h[a * 3 + 2] - h[b * 3 + 2]);
        _v.set(h[k * 3], h[k * 3 + 1], h[k * 3 + 2]);
        _s.copy(_cam).sub(_v).cross(_d); const L = _s.length(); if (L > 1e-6) _s.multiplyScalar(w * (1 - (k / (N - 1)) * 0.6) / L); else _s.set(0, 0, 0);
        arr[k * 6] = _v.x - _s.x; arr[k * 6 + 1] = _v.y - _s.y; arr[k * 6 + 2] = _v.z - _s.z;
        arr[k * 6 + 3] = _v.x + _s.x; arr[k * 6 + 4] = _v.y + _s.y; arr[k * 6 + 5] = _v.z + _s.z;
      }
      it.mesh.geometry.attributes.position.needsUpdate = true;
    }
  }
  clear() { for (const it of this.items) { it.proj = null; it.dying = 0; it.mesh.visible = false; if (it.orb) { this.cards.orb.kill(it.orb); it.orb = null; } } }
  dispose() { for (const it of this.items) { it.mesh.geometry.dispose(); it.mesh.material.dispose(); } }
}
