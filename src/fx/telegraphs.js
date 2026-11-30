// Enemy attack telegraph ground decals. Shape-exact SDFs (circle, ring, sector/cone, line/rect) with a crimson→orange
// fill sweeping from the inside to the edge over the windup, crisp anti-aliased outline, and an optional high-contrast
// mode (white outline + dark border + diagonal hatching) so the read never relies on colour alone.
import * as THREE from 'three';

const TYPE = { circle: 0, ring: 1, sector: 2, cone: 2, arc: 2, line: 3, rect: 3, box: 3, capsule: 3 };

const VERT = /* glsl */ `
attribute vec2 corner;
uniform vec2 uHalf; uniform vec2 uOff;
varying vec2 vP;
void main(){
  vec2 q = corner * uHalf + uOff; vP = q;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q.x, 0.0, q.y, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec2 vP;
uniform int uType; uniform float uR; uniform float uInner; uniform float uHalfAngle; uniform float uLen; uniform float uWidth;
uniform float uProg; uniform float uFlash; uniform float uFade; uniform float uHC; uniform float uTime;
uniform vec3 uColA; uniform vec3 uColB; uniform float uCapsule;
float aa(float d){ float w = fwidth(d) * 0.75; return 1.0 - smoothstep(-w, w, d); }
void main(){
  vec2 p = vP; float sdf; float fillCoord; float fillMax;
  if (uType == 0) { float r = length(p); sdf = r - uR; fillCoord = r; fillMax = uR; }
  else if (uType == 1) { float r = length(p); sdf = max(r - uR, uInner - r); fillCoord = r - uInner; fillMax = uR - uInner; }
  else if (uType == 2) {
    float r = length(p); vec2 c = vec2(sin(uHalfAngle), cos(uHalfAngle)); vec2 q = vec2(abs(p.x), p.y);
    float l = r - uR; float mm = length(q - c * clamp(dot(q, c), 0.0, uR));
    sdf = max(l, mm * sign(c.y * q.x - c.x * q.y));
    fillCoord = r; fillMax = uR;
  } else {
    float hw = uWidth * 0.5;
    if (uCapsule > 0.5) { float y = clamp(p.y, 0.0, uLen); sdf = length(vec2(p.x, p.y - y)) - hw; }
    else { vec2 d = abs(p - vec2(0.0, uLen * 0.5)) - vec2(hw, uLen * 0.5); sdf = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
    fillCoord = p.y; fillMax = uLen;
  }
  // Readability rule (V1-01): the interior stays see-through (alpha <= 0.2) so floor, player and enemies remain
  // visible; progress is carried by a bright sweeping front + thin trailing band, and the shape by a crisp outline.
  float inside = aa(sdf);
  float outlineW = uHC > 0.5 ? 0.085 : 0.05;
  float outline = aa(abs(sdf + outlineW * 0.5) - outlineW * 0.5);
  float border = uHC > 0.5 ? aa(abs(sdf - 0.045) - 0.045) * (1.0 - outline) : 0.0; // dark outer keyline in HC
  float f = fillCoord / max(fillMax, 1e-3);
  float filled = 1.0 - smoothstep(uProg - 0.006, uProg + 0.006, f);
  float dm = (f - uProg) * fillMax;                       // metres from the sweeping front
  float front = exp(-pow(dm / 0.045, 2.0)) * step(0.015, uProg) * (1.0 - step(0.999, uProg));
  float band = filled * exp(dm / 0.35);                    // short glow trailing behind the front
  vec3 col = mix(uColA, uColB, smoothstep(0.35, 1.0, uProg));
  // fine diagonal hatching (texture, not a solid wash); stronger stripes in high-contrast mode
  float hs = uHC > 0.5 ? 2.4 : 4.5;
  float hatch = smoothstep(0.42, 0.5, abs(fract((p.x + p.y) * hs - uTime * 0.35) - 0.5) * 2.0 - 0.0);
  float aBase = 0.04 + (uHC > 0.5 ? 0.09 : 0.03) * hatch;
  float aFill = 0.07 + 0.04 * f + (uHC > 0.5 ? 0.09 : 0.045) * hatch;
  float a = inside * (mix(aBase, aFill, filled) + band * 0.12);
  vec3 rgb = mix(uColA * 0.9, col, filled);
  // sweeping progress front
  rgb = mix(rgb, uColB * 2.4 + vec3(0.25, 0.12, 0.04), clamp(front, 0.0, 1.0) * inside);
  a = max(a, front * inside * 0.9);
  // outline: crisp, bright; brightens as the windup completes
  vec3 oc = uHC > 0.5 ? vec3(1.1) : mix(uColA, uColB, uProg) * (1.6 + 0.8 * uProg);
  rgb = mix(rgb, oc, outline); a = max(a, outline * 0.95);
  rgb = mix(rgb, vec3(0.0), border); a = max(a, border * 0.7);
  // release: outline pulse + brief light interior tint (never opaque)
  rgb = mix(rgb, uColB * 1.4, uFlash * 0.5 * inside); a = max(a, inside * uFlash * 0.12 + outline * uFlash);
  a *= uFade;
  if (a < 0.003) discard;
  gl_FragColor = vec4(rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CRIMSON = new THREE.Color('#d2243a'), ORANGE = new THREE.Color('#ff7a1a');

export class Telegraphs {
  constructor(count = 24) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]); this.geometry = geo;
    this.group = new THREE.Group(); this.group.name = 'fx.telegraphs'; this.items = []; this.activeCount = 0;
    for (let i = 0; i < count; i++) {
      const u = { uHalf: { value: new THREE.Vector2(1, 1) }, uOff: { value: new THREE.Vector2() }, uType: { value: 0 }, uR: { value: 1 }, uInner: { value: 0 },
        uHalfAngle: { value: 0.5 }, uLen: { value: 1 }, uWidth: { value: 1 }, uProg: { value: 0 }, uFlash: { value: 0 }, uFade: { value: 1 }, uHC: { value: 0 }, uTime: { value: 0 },
        uColA: { value: CRIMSON.clone() }, uColB: { value: ORANGE.clone() }, uCapsule: { value: 0 } };
      const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = 30; this.group.add(m);
      this.items.push({ mesh: m, u, active: false, age: 0, dur: 1, entity: null, follow: false, ox: 0, oz: 0 });
    }
  }
  /** shape: {type, x, z, r, inner?, angle (full arc, rad), facing, len, width}; duration s. */
  spawn(entity, shape, duration, opts = {}) {
    let it = this.items.find((c) => !c.active);
    if (!it) { it = this.items.reduce((a, b) => (b.age / b.dur > a.age / a.dur ? b : a)); }
    const type = TYPE[shape.type] ?? 0; const u = it.u; const m = 0.2;
    it.active = true; it.age = 0; it.dur = Math.max(0.05, duration || 0.8); it.id = opts.id ?? null; it.entity = entity || null; it.follow = !!opts.follow;
    it.ox = (shape.x ?? entity?.pos?.x ?? 0) - (entity?.pos?.x ?? 0); it.oz = (shape.z ?? entity?.pos?.z ?? 0) - (entity?.pos?.z ?? 0);
    it.mesh.visible = true; it.mesh.position.set(shape.x ?? entity?.pos?.x ?? 0, 0.025, shape.z ?? entity?.pos?.z ?? 0);
    it.mesh.rotation.set(0, shape.facing ?? entity?.facing ?? 0, 0);
    u.uType.value = type; u.uCapsule.value = shape.type === 'capsule' || shape.type === 'line' ? 1 : 0; u.uProg.value = 0; u.uFlash.value = 0; u.uFade.value = 1;
    const r = shape.r ?? shape.radius ?? 2;
    if (type === 0 || type === 1 || type === 2) {
      u.uR.value = r; u.uInner.value = shape.inner ?? (type === 1 ? Math.max(0, r - (shape.width ?? r * 0.4)) : 0);
      u.uHalfAngle.value = Math.min(Math.PI, (shape.angle ?? Math.PI / 2) * 0.5);
      u.uHalf.value.set(r + m, r + m); u.uOff.value.set(0, 0);
      if (type === 2 && u.uHalfAngle.value < Math.PI / 2) { const hw = Math.sin(u.uHalfAngle.value) * r; u.uHalf.value.set(hw + m, r * 0.5 + m); u.uOff.value.set(0, r * 0.5); }
    } else {
      const len = shape.len ?? shape.length ?? 4, w = shape.width ?? 1;
      u.uLen.value = len; u.uWidth.value = w; u.uHalf.value.set(w * 0.5 + m, len * 0.5 + w * 0.5 + m); u.uOff.value.set(0, len * 0.5);
    }
    if (opts.color) { u.uColA.value.set(opts.color); u.uColB.value.copy(ORANGE); } else { u.uColA.value.copy(CRIMSON); u.uColB.value.copy(ORANGE); }
    u.uHC.value = opts.highContrast ? 1 : 0;
    return it;
  }
  /** Cancel by telegraph id (C's payload) or by owner entity. */
  cancel(entity, id = null) { for (const it of this.items) if (it.active && it.age < it.dur && (id != null ? it.id === id : it.entity === entity)) { it.age = it.dur + 0.035; it.u.uFlash.value = 0; } }
  update(dt, time, highContrast) {
    let n = 0;
    for (const it of this.items) {
      if (!it.active) continue; it.age += dt; const u = it.u; u.uTime.value = time; u.uHC.value = highContrast ? 1 : u.uHC.value;
      if (it.follow && it.entity?.pos) it.mesh.position.set(it.entity.pos.x + it.ox, 0.025, it.entity.pos.z + it.oz);
      const p = it.age / it.dur;
      if (p < 1) { u.uProg.value = p; u.uFade.value = Math.min(1, it.age / 0.06); u.uFlash.value = 0; n++; }
      else { // G1-17: the hit lands at it.dur — one-frame release pulse, gone within ~3 frames (0.05 s)
        const k = (it.age - it.dur) / 0.05; u.uProg.value = 1; u.uFlash.value = Math.max(0, 1 - k * 1.5); u.uFade.value = Math.max(0, 1 - k * k); if (k >= 1) { it.active = false; it.mesh.visible = false; } }
    }
    this.activeCount = n;
  }
  clear() { for (const it of this.items) { it.active = false; it.mesh.visible = false; } this.activeCount = 0; }
  dispose() { this.geometry.dispose(); for (const it of this.items) it.mesh.material.dispose(); }
}
