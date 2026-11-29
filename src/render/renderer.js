// Renderer + post chain. Owned by: Environment/Lighting agent (post/grade), Integration (API).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const QUALITY = {
  low: { pixelRatio: 0.75, shadows: false, shadowSize: 1024, bloom: false, post: false },
  medium: { pixelRatio: 1.0, shadows: true, shadowSize: 1024, bloom: true, post: true },
  high: { pixelRatio: 1.0, shadows: true, shadowSize: 2048, bloom: true, post: true },
  ultra: { pixelRatio: 1.5, shadows: true, shadowSize: 4096, bloom: true, post: true },
};

// Grade (runs on linear HDR, before OutputPass tone mapping). Per-scene overrides via scene.userData.grade = {uniform: value}.
// uContrast pivots around mid-grey 0.18; split toning adds uShadowTint to darks and uHighTint to brights.
const GRADE_DEFAULTS = { uVignette: 0.35, uLift: new THREE.Vector3(0.0, 0.004, 0.01), uGain: new THREE.Vector3(1, 1, 1), uSaturation: 1.05, uGrain: 0.025, uContrast: 1.0, uShadowTint: new THREE.Vector3(0, 0, 0), uHighTint: new THREE.Vector3(0, 0, 0) };
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVignette: { value: 0.35 }, uLift: { value: new THREE.Vector3(0.0, 0.004, 0.01) }, uGain: { value: new THREE.Vector3(1.0, 1.0, 1.0) }, uSaturation: { value: 1.05 }, uFlash: { value: new THREE.Vector4(0, 0, 0, 0) }, uTime: { value: 0 }, uGrain: { value: 0.025 },
    uContrast: { value: 1.0 }, uShadowTint: { value: new THREE.Vector3() }, uHighTint: { value: new THREE.Vector3() } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVignette; uniform vec3 uLift; uniform vec3 uGain; uniform float uSaturation; uniform vec4 uFlash; uniform float uTime; uniform float uGrain;
  uniform float uContrast; uniform vec3 uShadowTint; uniform vec3 uHighTint; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
  void main(){ vec4 c = texture2D(tDiffuse, vUv); vec3 col = max(c.rgb, vec3(0.0));
    float l = dot(col, vec3(0.2126,0.7152,0.0722)); col = mix(vec3(l), col, uSaturation);
    col = 0.18 * pow(col / 0.18, vec3(uContrast));
    float sw = 1.0 - smoothstep(0.0, 0.25, l); float hw = smoothstep(0.3, 1.5, l);
    col += uShadowTint * sw * 0.25 + uHighTint * hw;
    col = col*uGain + uLift*(1.0-clamp(col, 0.0, 1.0));
    vec2 d = vUv-0.5; float v = 1.0 - uVignette*smoothstep(0.25, 0.85, length(d*vec2(1.0,0.85))*1.25); col *= v;
    col = mix(col, uFlash.rgb, uFlash.a);
    col += (h(vUv*vec2(1920.,1080.)+fract(uTime)*91.7)-0.5)*uGrain*(0.3 + min(l, 1.0));
    gl_FragColor = vec4(max(col, vec3(0.0)), c.a); }`,
};
const BLOOM_DEFAULTS = { strength: 0.6, radius: 0.45, threshold: 1.0 }; // threshold on linear HDR: only emissives (>1) bloom

export class Graphics {
  constructor(canvas, settings) {
    this.canvas = canvas; this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.info.autoReset = false; /* reset once per frame so stats cover all passes */ this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.composer = null; this._scene = null; this._camera = null; this.flash = { color: new THREE.Color(), a: 0 };
    this.setQuality(settings.get('quality'));
    window.addEventListener('resize', () => this.resize());
    settings.onChange((k, v) => { if (k === 'quality' || k === 'resolutionScale') this.setQuality(settings.get('quality')); });
  }
  setQuality(q) { this.quality = QUALITY[q] || QUALITY.high; this.renderer.shadowMap.enabled = this.quality.shadows; this._scene = null; this.resize(); }
  resize() { const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight; const pr = Math.min(window.devicePixelRatio || 1, 2) * this.quality.pixelRatio * (this.settings.get('resolutionScale') || 1); this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.composer?.setPixelRatio(pr); this.composer?.setSize(w, h); this.width = w; this.height = h; this.onResize?.(w, h); }
  _build(scene, camera) {
    this._scene = scene; this._camera = camera; if (!this.quality.post) { this.composer = null; return; }
    const c = new EffectComposer(this.renderer); c.addPass(new RenderPass(scene, camera));
    if (this.quality.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), BLOOM_DEFAULTS.strength, BLOOM_DEFAULTS.radius, BLOOM_DEFAULTS.threshold); c.addPass(this.bloom); }
    this.grade = new ShaderPass(GradeShader); for (const k in GRADE_DEFAULTS) { const d = GRADE_DEFAULTS[k]; this.grade.uniforms[k].value = d.isVector3 ? d.clone() : d; } c.addPass(this.grade); c.addPass(new OutputPass());
    c.setPixelRatio(this.renderer.getPixelRatio()); c.setSize(this.width, this.height); this.composer = c;
  }
  /** Brief full-screen flash (respects flashes setting). */
  screenFlash(color, alpha = 0.25) { if (!this.settings.get('flashes')) return; this.flash.color.set(color); this.flash.a = Math.max(this.flash.a, alpha); }
  render(scene, camera, dt) {
    this.renderer.info.reset();
    if (scene !== this._scene || camera !== this._camera) this._build(scene, camera);
    if (camera.isPerspectiveCamera) { const a = this.width / this.height; if (Math.abs(camera.aspect - a) > 1e-3) { camera.aspect = a; camera.updateProjectionMatrix(); } }
    this.flash.a = Math.max(0, this.flash.a - dt * 4); this.renderer.toneMappingExposure = scene.userData.exposure ?? 1.0;
    if (this.composer) { if (this.grade) { const u = this.grade.uniforms; u.uFlash.value.set(this.flash.color.r, this.flash.color.g, this.flash.color.b, this.flash.a); u.uTime.value += dt; const g = scene.userData.grade; if (g) for (const k in g) { if (u[k]) u[k].value = g[k]; } } if (this.bloom) { const b = scene.userData.bloom || BLOOM_DEFAULTS; this.bloom.strength = b.strength ?? BLOOM_DEFAULTS.strength; this.bloom.radius = b.radius ?? BLOOM_DEFAULTS.radius; this.bloom.threshold = b.threshold ?? BLOOM_DEFAULTS.threshold; } this.composer.render(dt); }
    else this.renderer.render(scene, camera);
  }
}
