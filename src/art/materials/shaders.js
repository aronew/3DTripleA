// Animated emissive shader materials for the environment (owner D). All share MAT_TIME, advanced by tickMaterials(dt).
// Outputs are HDR (linear, >1) so only these bloom under the renderer's bloom threshold (~1.0).
import * as THREE from 'three';

export const MAT_TIME = { value: 0 };
/** Advance animated environment materials. Call once per rendered frame (arena.update does it). */
export function tickMaterials(dt) { MAT_TIME.value = (MAT_TIME.value + dt) % 3600; }

const NOISE = /* glsl */`
float fHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float fNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(fHash(i), fHash(i+vec2(1,0)), u.x), mix(fHash(i+vec2(0,1)), fHash(i+vec2(1,1)), u.x), u.y); }
float fFbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*fNoise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
`;
const FOG_V = ['#include <fog_pars_vertex>', '#include <fog_vertex>'];

function withFog(uniforms) { return Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uniforms); } // keep shared uTime by reference
const col = (c) => new THREE.Color(c);

/**
 * Molten flow (lava channels, forge cores). World-space, so adjacent meshes are continuous.
 * opts: { hot:'#ffb347', mid:'#ff5a0a', crust:'#1a0a06', intensity:3.2, flow:[0,1], speed:0.25, scale:0.55, crustAmount:0.55 }
 */
export function moltenMaterial(opts = {}) {
  const o = { hot: '#ffa828', mid: '#ff4a08', crust: '#120806', intensity: 2.2, flow: [0.0, 1.0], speed: 0.22, scale: 0.55, crustAmount: 0.45, mode: 'lava', ...opts };
  const m = new THREE.ShaderMaterial({
    defines: o.mode === 'water' ? { WATER: 1 } : {},
    uniforms: withFog({ uTime: MAT_TIME, uHot: { value: col(o.hot) }, uMid: { value: col(o.mid) }, uCrust: { value: col(o.crust) }, uInt: { value: o.intensity },
      uFlow: { value: new THREE.Vector2(...o.flow) }, uSpeed: { value: o.speed }, uScale: { value: o.scale }, uCrustAmt: { value: o.crustAmount } }),
    vertexShader: /* glsl */`varying vec3 vW;
${FOG_V[0]}
      void main(){ vec4 w = modelMatrix * vec4(position,1.0);
        #ifdef USE_INSTANCING
          w = modelMatrix * instanceMatrix * vec4(position,1.0);
        #endif
        vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
${FOG_V[1]}
      }`,
    fragmentShader: /* glsl */`uniform float uTime; uniform vec3 uHot, uMid, uCrust; uniform float uInt, uSpeed, uScale, uCrustAmt; uniform vec2 uFlow; varying vec3 vW;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        vec2 p = vW.xz * uScale; float t = uTime * uSpeed;
      #ifdef WATER
        // dark glossy tide water: deep colour + thin travelling caustic glow lines + view-dependent sheen. Never clips to white.
        float n1 = fFbm(p * 1.4 + vec2(t * 0.9, t * 0.4));
        float n2 = fFbm(p * 1.8 - vec2(t * 0.6, -t * 0.7) + 3.1);
        float cl = clamp(1.0 - abs(n1 - n2) * 7.0, 0.0, 1.0); float caustic = cl * cl * cl;
        float deep = fFbm(p * 0.35 + t * 0.05);
        vec3 V = normalize(cameraPosition - vW); float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
        float glint = pow(clamp(fNoise(p * 9.0 + t * 3.0), 0.0, 1.0), 12.0);
        vec3 c = uCrust * (0.55 + 0.9 * deep) + uMid * caustic * uInt * 0.55 + uHot * caustic * caustic * uInt * 0.35 + uMid * (fres * 0.25 + glint * 0.6);
      #else
        // lava: dark crust plates over hot cracks. Colour ramps crust -> mid -> hot (saturated), so cores keep hue under ACES.
        vec2 q = vec2(fFbm(p + uFlow*t), fFbm(p + vec2(5.2,1.3) - uFlow*t*0.5));
        float n = fFbm(p*1.3 + q*1.6 + uFlow*t*1.4);
        float crust = smoothstep(uCrustAmt - 0.05, uCrustAmt + 0.08, n);
        float heat = 1.0 - smoothstep(0.2, uCrustAmt, n);
        float pulse = 0.88 + 0.12 * sin(uTime*1.7 + vW.x*0.7 + vW.z*0.5);
        vec3 glow = mix(uMid, uHot, heat * heat) * uInt * (0.45 + 0.55 * heat) * pulse;
        float edge = smoothstep(uCrustAmt + 0.08, uCrustAmt + 0.02, n) * crust;
        vec3 c = mix(glow, uCrust + uMid * edge * 0.6, crust);
      #endif
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  });
  m.userData.animated = true; return m;
}

/**
 * Flame card (use on crossed vertical quads, uv.y=0 at base). Additive.
 */
export function fireMaterial(opts = {}) {
  const o = { core: '#fff1c4', outer: '#ff6a12', intensity: 3.0, speed: 2.2, seed: 0, ...opts };
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: MAT_TIME, uCore: { value: col(o.core) }, uOuter: { value: col(o.outer) }, uInt: { value: o.intensity }, uSpeed: { value: o.speed }, uSeed: { value: o.seed } },
    vertexShader: /* glsl */`varying vec2 vUv; varying float vSeed; uniform float uSeed;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0);
        #ifdef USE_INSTANCING
          w = modelMatrix * instanceMatrix * vec4(position,1.0);
        #endif
        vSeed = uSeed + w.x*1.37 + w.z*2.11; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`uniform float uTime, uInt, uSpeed; uniform vec3 uCore, uOuter; varying vec2 vUv; varying float vSeed;
      ${NOISE}
      void main(){
        float t = uTime*uSpeed + vSeed;
        float n = fFbm(vec2(vUv.x*3.0 + vSeed, vUv.y*2.2 - t));
        float x = abs(vUv.x - 0.5) * 2.0;
        float width = mix(0.95, 0.05, pow(vUv.y, 0.8));
        float shape = smoothstep(width, width*0.35, x + (n-0.5)*0.55*vUv.y) * smoothstep(1.0, 0.25, vUv.y + (n-0.5)*0.35) * smoothstep(0.0, 0.08, vUv.y);
        float core = shape * smoothstep(0.65, 0.0, vUv.y + x*0.6);
        vec3 c = mix(uOuter, uCore, core) * uInt * shape;
        if (shape < 0.01) discard;
        gl_FragColor = vec4(c, shape);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  m.userData.animated = true; return m;
}

/** Energy conduit / glow strip: emissive base with travelling pulses along a world axis. */
export function energyFlowMaterial(opts = {}) {
  const o = { color: '#3fe3ff', base: 1.4, pulse: 2.6, speed: 2.0, spacing: 3.0, axis: [1, 0, 0], ...opts };
  const m = new THREE.ShaderMaterial({
    uniforms: withFog({ uTime: MAT_TIME, uCol: { value: col(o.color) }, uBase: { value: o.base }, uPulse: { value: o.pulse }, uSpeed: { value: o.speed }, uSpacing: { value: o.spacing }, uAxis: { value: new THREE.Vector3(...o.axis) } }),
    vertexShader: /* glsl */`varying vec3 vW; 
${FOG_V[0]}
 void main(){ vec4 w = modelMatrix * vec4(position,1.0);
        #ifdef USE_INSTANCING
          w = modelMatrix * instanceMatrix * vec4(position,1.0);
        #endif
        vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; 
${FOG_V[1]}
 }`,
    fragmentShader: /* glsl */`uniform float uTime, uBase, uPulse, uSpeed, uSpacing; uniform vec3 uCol, uAxis; varying vec3 vW;
      #include <fog_pars_fragment>
      void main(){ float s = dot(vW, uAxis) - uTime*uSpeed; float p = pow(0.5+0.5*sin(s/uSpacing*6.2831), 6.0);
        gl_FragColor = vec4(uCol * (uBase + uPulse*p), 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  });
  m.userData.animated = true; return m;
}

/** Console screen: scanlines, scrolling glyph bars, flicker. Uses mesh uv. */
export function screenMaterial(opts = {}) {
  const o = { color: '#3fe3ff', intensity: 1.6, ...opts };
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: MAT_TIME, uCol: { value: col(o.color) }, uInt: { value: o.intensity } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`uniform float uTime, uInt; uniform vec3 uCol; varying vec2 vUv; ${NOISE}
      void main(){ vec2 g = vec2(floor(vUv.x*14.0), floor(vUv.y*10.0 + uTime*0.8));
        float bar = step(0.45, fHash(g)) * step(0.15, fract(vUv.x*14.0)) * step(0.3, fract(vUv.y*10.0 + uTime*0.8));
        float scan = 0.75 + 0.25*sin(vUv.y*220.0);
        float frame = step(0.04, vUv.x)*step(vUv.x, 0.96)*step(0.05, vUv.y)*step(vUv.y, 0.95);
        float fl = 0.92 + 0.08*sin(uTime*23.0);
        vec3 c = uCol * (0.18 + bar*0.8*frame) * scan * fl * uInt;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  m.userData.animated = true; return m;
}

/** Soft additive haze card (heat shimmer over lava, mist in pits). Uses mesh uv; edges fade. */
export function hazeMaterial(opts = {}) {
  const o = { color: '#ff6a1a', intensity: 0.35, speed: 0.15, scale: 0.35, ...opts };
  const m = new THREE.ShaderMaterial({
    uniforms: withFog({ uTime: MAT_TIME, uCol: { value: col(o.color) }, uInt: { value: o.intensity }, uSpeed: { value: o.speed }, uScale: { value: o.scale } }),
    vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vW; 
${FOG_V[0]}
 void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; 
${FOG_V[1]}
 }`,
    fragmentShader: /* glsl */`uniform float uTime, uInt, uSpeed, uScale; uniform vec3 uCol; varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){ float n = fFbm(vW.xz*uScale + vec2(uTime*uSpeed, -uTime*uSpeed*0.7));
        float e = smoothstep(0.0, 0.25, vUv.x)*smoothstep(1.0, 0.75, vUv.x)*smoothstep(0.0, 0.3, vUv.y)*smoothstep(1.0, 0.7, vUv.y);
        float a = e * smoothstep(0.25, 0.75, n) * uInt;
        gl_FragColor = vec4(uCol * a, a);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true,
  });
  m.userData.animated = true; return m;
}

/** Vertical light shaft / volumetric-ish beam card (additive, fades top & bottom & sides). */
export function shaftMaterial(opts = {}) {
  const o = { color: '#ffb070', intensity: 0.12, ...opts };
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: MAT_TIME, uCol: { value: col(o.color) }, uInt: { value: o.intensity } },
    vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`uniform float uTime, uInt; uniform vec3 uCol; varying vec2 vUv; varying vec3 vW; ${NOISE}
      void main(){ float e = smoothstep(0.0,0.5,vUv.x)*smoothstep(1.0,0.5,vUv.x); e*=e; float v = smoothstep(0.0,0.35,vUv.y)*smoothstep(1.0,0.6,vUv.y);
        float n = 0.6 + 0.4*fNoise(vec2(vW.x*0.4 + uTime*0.05, vUv.y*3.0 - uTime*0.1));
        float a = e*v*n*uInt; gl_FragColor = vec4(uCol*a, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  return m;
}
