// Pooled procedural "cards": single-quad meshes whose look is entirely shader-defined (no textures).
// Orientation modes: billboard (camera facing), ground (XZ plane), upright (cylindrical billboard, Y-up).
import * as THREE from 'three';

const ORIENT = { billboard: 0, ground: 1, upright: 2 };

const VERT = /* glsl */ `
attribute vec2 corner;
uniform vec2 uSize; uniform float uRot; uniform vec2 uOffset;
varying vec2 vUv;
void main(){
  vUv = corner;
  float c = cos(uRot), s = sin(uRot);
  vec2 q = corner * uSize + uOffset;
#if ORIENT == 0
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); mv.xy += q;
  gl_Position = projectionMatrix * mv;
#elif ORIENT == 1
  q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y); // rotation about +Y using facing convention
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q.x, 0.0, q.y, 1.0);
#else
  vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
  vec4 wc = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 wp = wc.xyz + right * q.x + vec3(0.0, 1.0, 0.0) * (q.y + uSize.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
#endif
}`;

const COMMON = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor; uniform vec3 uColor2; uniform float uIntensity; uniform float uT; uniform float uSeed; uniform float uParam; uniform float uAlpha;
float hash(float n){ return fract(sin(n) * 43758.5453); }
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }
`;

const MODES = {
  // Impact flash: hot core + N thin spikes. uParam = spike count (4 or 6).
  flash: `void main(){ vec2 p = vUv; float r = length(p); float t = uT;
    float core = exp(-r*r*30.0);
    float ang = atan(p.y, p.x); float n = uParam;
    float ray = pow(abs(cos(ang * n * 0.5)), 60.0) * exp(-r * 2.6) * (1.0 - smoothstep(0.7, 1.0, r));
    float fade = (1.0 - t); fade *= fade;
    float a = (core * 1.2 + ray * 0.9) * fade;
    vec3 c = mix(uColor2, uColor, smoothstep(0.0, 0.5, r + t * 0.5));
    if (a < 0.003) discard;
    gl_FragColor = vec4(c * a * uIntensity, 1.0);`,
  // Directional slash mark: thin curved sliver that unzips along its length then thins out.
  slash: `void main(){ vec2 p = vUv; float t = uT;
    float y0 = uParam * (1.0 - p.x * p.x) * 0.35;
    float thick = 0.16 * (1.0 - p.x * p.x) * (1.0 - t * 0.85) + 0.004;
    float d = abs(p.y - y0);
    float a = 1.0 - smoothstep(thick * 0.35, thick, d);
    float glow = exp(-d * d / (thick * thick * 6.0)) * 0.35;
    float reveal = smoothstep(p.x - 0.1, p.x + 0.05, mix(-1.2, 1.2, clamp(t * 5.0, 0.0, 1.0)));
    float fade = 1.0 - smoothstep(0.35, 1.0, t);
    a = (a + glow) * reveal * fade;
    vec3 c = mix(uColor, uColor2, 1.0 - smoothstep(0.0, thick, d));
    if (a < 0.003) discard;
    gl_FragColor = vec4(c * a * uIntensity, 1.0);`,
  // Expanding ground shock ring.
  ring: `void main(){ vec2 p = vUv; float r = length(p); float t = uT;
    float e = 1.0 - pow(1.0 - t, 3.0);
    float rr = mix(0.15, 0.95, e); float w = mix(0.10, 0.025, t);
    float a = exp(-pow((r - rr) / w, 2.0));
    a += exp(-pow((r - rr * 0.82) / (w * 2.5), 2.0)) * 0.15;
    a *= (1.0 - t) * (1.0 - t) * uAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(mix(uColor2, uColor, t) * a * uIntensity, 1.0);`,
  // Ember scorch glow on the ground (kills / explosions), cooling over life.
  scorch: `void main(){ vec2 p = vUv; float r = length(p); float t = uT;
    float ang = atan(p.y, p.x);
    float n = vnoise(vec2(ang * 2.5 + uSeed * 9.0, r * 3.0)) * 0.5 + vnoise(p * 4.0 + uSeed * 5.0) * 0.5;
    float body = 1.0 - smoothstep(0.05, 0.95, r + (n - 0.5) * 0.45);
    float veins = pow(1.0 - abs(vnoise(vec2(ang * 6.0 + uSeed * 3.0, r * 7.0)) * 2.0 - 1.0), 6.0) * (1.0 - smoothstep(0.2, 0.85, r));
    float cool = 1.0 - t;
    float a = (body * 0.55 + veins * 0.7 * cool) * cool * uAlpha;
    vec3 c = mix(uColor2, uColor, cool * (0.5 + 0.5 * veins));
    if (a < 0.003) discard;
    gl_FragColor = vec4(c * a * uIntensity, 1.0);`,
  // Arc crackle: jagged lightning sliver across the card. Re-rolled ~30 times/s via uSeed.
  arc: `void main(){ vec2 p = vUv; float t = uT;
    float s = floor(uSeed * 1000.0 + t * 6.0);
    float y = 0.0; float amp = 0.55;
    for (int i = 0; i < 4; i++) { float f = pow(2.0, float(i)) * 2.0; float x = (p.x + 1.0) * f;
      float k = floor(x); float fr = fract(x);
      float a0 = hash(k + s * 17.0 + float(i) * 31.0) - 0.5, a1 = hash(k + 1.0 + s * 17.0 + float(i) * 31.0) - 0.5;
      y += mix(a0, a1, fr) * amp; amp *= 0.5; }
    y *= (1.0 - p.x * p.x);
    float d = abs(p.y - y);
    float a = (1.0 - smoothstep(0.02, 0.07, d)) + exp(-d * d * 60.0) * 0.4;
    a *= (1.0 - smoothstep(0.85, 1.0, abs(p.x))) * (1.0 - t);
    if (a < 0.003) discard;
    gl_FragColor = vec4(mix(uColor, uColor2, smoothstep(0.0, 0.05, d)) * a * uIntensity, 1.0);`,
  // Dash afterimage: hooded silhouette, rim-lit, scanlined, fading.
  ghost: `void main(){ vec2 p = vUv; float t = uT; // p.x in [-1,1] width, p.y in [-1,1] height
    vec2 q = vec2(p.x * 0.55, (p.y + 1.0) * 0.5 * 1.8); // metres-ish: 1.1 wide, 1.8 tall
    float head = length((q - vec2(0.0, 1.56)) * vec2(1.0, 0.85)) - 0.17;
    float hw = mix(0.40, 0.18, smoothstep(0.0, 1.45, q.y));
    float body = max(abs(q.x) - hw, max(q.y - 1.45, -q.y));
    float sh = length((q - vec2(0.0, 1.3)) * vec2(0.55, 1.6)) - 0.18;
    float sdf = min(min(head, body), sh);
    float rim = exp(-pow(sdf / 0.025, 2.0));
    float fill = (1.0 - smoothstep(-0.01, 0.01, sdf)) * (0.22 + 0.1 * sin(q.y * 70.0 - t * 20.0));
    float a = (rim + fill) * (1.0 - t) * (1.0 - t) * uAlpha;
    a *= smoothstep(0.0, 0.15, q.y);
    if (a < 0.003) discard;
    gl_FragColor = vec4(mix(uColor, uColor2, rim) * a * uIntensity, 1.0);`,
  // Tapered ground streak (dash trail, charge lines). Local y runs from tail (-1) to head (+1).
  streak: `void main(){ vec2 p = vUv; float t = uT;
    float taper = smoothstep(-1.0, 0.6, p.y) * (1.0 - smoothstep(0.85, 1.0, p.y));
    float w = 0.15 + 0.85 * taper;
    float a = exp(-pow(p.x / (0.45 * w), 2.0)) * taper;
    float core = exp(-pow(p.x / (0.12 * w), 2.0)) * taper;
    float fade = 1.0 - smoothstep(0.0, 1.0, t);
    a = (a * 0.5 + core) * fade * uAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(mix(uColor, uColor2, core) * a * uIntensity, 1.0);`,
  // Projectile core + glow halo, flickering.
  orb: `void main(){ vec2 p = vUv; float r = length(p);
    float fl = 0.85 + 0.15 * sin(uT * 40.0 + uSeed * 10.0);
    float core = exp(-r * r * 40.0);
    float glow = exp(-r * r * 5.0) * 0.55;
    float ringy = exp(-pow((r - 0.32) / 0.06, 2.0)) * 0.25 * (0.5 + 0.5 * sin(atan(p.y, p.x) * 3.0 + uT * 18.0));
    float a = (core * 1.6 + glow + ringy) * fl * (1.0 - smoothstep(0.9, 1.0, r)) * uAlpha;
    if (a < 0.003) discard;
    vec3 c = mix(uColor, uColor2, core);
    gl_FragColor = vec4(c * a * uIntensity, 1.0);`,
};

export class CardPool {
  constructor(mode, orient, count, { renderOrder = 20, additive = true } = {}) {
    this.items = []; this.mode = mode;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]); this.geometry = geo;
    const frag = COMMON + MODES[mode] + `\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`;
    this.group = new THREE.Group(); this.group.name = 'fx.cards.' + mode;
    for (let i = 0; i < count; i++) {
      const uniforms = {
        uSize: { value: new THREE.Vector2(1, 1) }, uRot: { value: 0 }, uOffset: { value: new THREE.Vector2() },
        uColor: { value: new THREE.Color(1, 1, 1) }, uColor2: { value: new THREE.Color(1, 1, 1) }, uIntensity: { value: 1 },
        uT: { value: 0 }, uSeed: { value: 0 }, uParam: { value: 0 }, uAlpha: { value: 1 },
      };
      const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, defines: { ORIENT: ORIENT[orient] },
        transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.visible = false; m.renderOrder = renderOrder; m.matrixAutoUpdate = true;
      this.group.add(m);
      this.items.push({ mesh: m, u: uniforms, active: false, age: 0, life: 1, vy: 0, follow: null, fy: 0, loop: false });
    }
    this.next = 0;
  }
  /** Grab a slot (steals the oldest when full). */
  spawn(x, y, z, life, sx, sy = sx) {
    let it = null;
    for (let k = 0; k < this.items.length; k++) { const c = this.items[(this.next + k) % this.items.length]; if (!c.active) { it = c; this.next = (this.next + k + 1) % this.items.length; break; } }
    if (!it) { it = this.items[this.next]; this.next = (this.next + 1) % this.items.length; }
    it.active = true; it.age = 0; it.life = life; it.vy = 0; it.follow = null; it.loop = false;
    it.mesh.visible = true; it.mesh.position.set(x, y, z);
    const u = it.u; u.uSize.value.set(sx, sy); u.uRot.value = 0; u.uOffset.value.set(0, 0); u.uT.value = 0; u.uIntensity.value = 1; u.uAlpha.value = 1; u.uParam.value = 0; u.uSeed.value = 0;
    return it;
  }
  update(dt) {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i]; if (!it.active) continue;
      it.age += dt;
      if (it.follow) { const p = it.follow.pos || it.follow.root?.position; if (p) it.mesh.position.set(p.x, p.y + it.fy, p.z); }
      if (it.vy) it.mesh.position.y += it.vy * dt;
      let t = it.age / it.life;
      if (t >= 1) { if (it.loop) { it.age = 0; t = 0; } else { it.active = false; it.mesh.visible = false; continue; } }
      it.u.uT.value = it.loop ? it.age : t;
    }
  }
  kill(it) { it.active = false; it.mesh.visible = false; }
  clear() { for (const it of this.items) { it.active = false; it.mesh.visible = false; } }
  dispose() { this.geometry.dispose(); for (const it of this.items) it.mesh.material.dispose(); }
}
