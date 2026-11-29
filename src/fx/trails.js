// Weapon swing trails: an annular ribbon swept procedurally along the swing arc (angles in the game's facing
// convention: dir = (sin a, cos a)). Geometry is a shared (u along arc, v across blade) grid; the vertex shader places
// it from uniforms, so a slot is reusable for any radius/arc with no CPU geometry work.
import * as THREE from 'three';

const SEG = 64;
const VERT = /* glsl */ `
attribute vec2 uvw;
uniform float uFrom; uniform float uTo; uniform float uR0; uniform float uR1; uniform float uY; uniform float uTilt;
varying vec2 vUv;
void main(){
  vUv = uvw;
  float a = mix(uFrom, uTo, uvw.x);
  float r = mix(uR0, uR1, uvw.y);
  // tilt the blade plane: outer edge dips toward the end of the swing (diagonal cut read)
  float y = uY + uTilt * (uvw.x - 0.5) * uvw.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(sin(a) * r, y, cos(a) * r, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uHead; uniform float uTail; uniform float uFade; uniform vec3 uCore; uniform vec3 uEdge; uniform float uIntensity; uniform float uSeed;
float hash(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float u = vUv.x, v = vUv.y;
  float behind = uHead - u;                         // distance behind the head along the arc
  if (behind < -0.02) discard;
  float tail = 1.0 - smoothstep(0.0, uTail, behind); // bright at head, fading back
  float headSoft = smoothstep(-0.02, 0.01, behind);
  // blade profile: sharp bright outer lip, thin inner falloff
  float lip = smoothstep(0.80, 0.975, v) * (1.0 - smoothstep(0.975, 1.0, v));
  float body = pow(v, 4.0) * 0.38;
  float streaks = 0.75 + 0.25 * hash(floor(v * 24.0) + uSeed);
  float a = (lip * 1.25 + body * streaks) * tail * headSoft * uFade;
  a *= smoothstep(0.0, 0.08, u + 0.02);
  if (a < 0.004) discard;
  vec3 c = mix(uEdge, uCore, lip * tail);
  gl_FragColor = vec4(c * a * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SwingTrails {
  constructor(count = 8) {
    const n = (SEG + 1) * 2; const uvw = new Float32Array(n * 2); const idx = [];
    for (let i = 0; i <= SEG; i++) { uvw.set([i / SEG, 0, i / SEG, 1], i * 4); if (i < SEG) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('uvw', new THREE.BufferAttribute(uvw, 2)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setIndex(idx);
    this.geometry = g; this.group = new THREE.Group(); this.group.name = 'fx.trails'; this.items = [];
    for (let i = 0; i < count; i++) {
      const u = { uFrom: { value: 0 }, uTo: { value: 1 }, uR0: { value: 0.5 }, uR1: { value: 2 }, uY: { value: 1 }, uTilt: { value: 0 },
        uHead: { value: 0 }, uTail: { value: 0.6 }, uFade: { value: 1 }, uCore: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() }, uIntensity: { value: 2 }, uSeed: { value: 0 } };
      const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = 25; this.group.add(m);
      this.items.push({ mesh: m, u, active: false, age: 0, sweep: 0.12, hold: 0.1, follow: null });
    }
    this.next = 0;
  }
  /** @param o {x,z,from,to,radius,inner,y,sweep,core:Color,edge:Color,intensity,tilt,tail,follow,seed} */
  spawn(o) {
    const it = this.items[this.next]; this.next = (this.next + 1) % this.items.length;
    it.active = true; it.age = 0; it.sweep = o.sweep; it.hold = o.hold ?? 0.09; it.follow = o.follow || null;
    it.mesh.visible = true; it.mesh.position.set(o.x, 0, o.z);
    const u = it.u; u.uFrom.value = o.from; u.uTo.value = o.to; u.uR1.value = o.radius; u.uR0.value = o.inner; u.uY.value = o.y; u.uTilt.value = o.tilt || 0;
    u.uHead.value = 0; u.uTail.value = o.tail ?? 0.65; u.uFade.value = 1; u.uCore.value.copy(o.core); u.uEdge.value.copy(o.edge); u.uIntensity.value = o.intensity ?? 2; u.uSeed.value = o.seed || 0;
    return it;
  }
  update(dt) {
    for (const it of this.items) {
      if (!it.active) continue; it.age += dt;
      if (it.follow?.pos) it.mesh.position.set(it.follow.pos.x, 0, it.follow.pos.z);
      const s = it.age / it.sweep;
      // ease-out sweep: blade accelerates into the arc
      const head = s >= 1 ? 1 + (it.age - it.sweep) / it.sweep * 0.35 : 1 - (1 - s) * (1 - s);
      it.u.uHead.value = head;
      const f = it.age <= it.sweep ? 1 : 1 - (it.age - it.sweep) / it.hold;
      it.u.uFade.value = Math.max(0, f) ** 1.5;
      if (f <= 0) { it.active = false; it.mesh.visible = false; }
    }
  }
  clear() { for (const it of this.items) { it.active = false; it.mesh.visible = false; } }
  dispose() { this.geometry.dispose(); for (const it of this.items) it.mesh.material.dispose(); }
}
