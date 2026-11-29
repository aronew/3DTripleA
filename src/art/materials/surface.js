// Shader patch for environment PBR materials (owner D):
//  - world-space box-projected UVs (no stretching, consistent 128 px/m texel density, works for InstancedMesh + merged geo)
//  - low-frequency macro albedo variation in world space (kills visible tiling)
//  - height-based contact darkening (props/walls get darker toward the ground plane)
//  - optional "top light": upward-facing surfaces brightened slightly (readable wall copings / edges)
import * as THREE from 'three';
import { TILE_M } from './textures.js';

const NOISE_GLSL = /* glsl */`
float dHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float dNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(dHash(i), dHash(i+vec2(1,0)), u.x), mix(dHash(i+vec2(0,1)), dHash(i+vec2(1,1)), u.x), u.y); }
`;

/**
 * Patches a MeshStandardMaterial/MeshPhysicalMaterial in place.
 * opts: { worldUV=true, tile=TILE_M, macro=0.18, macroScale=0.09, contactAO=false, contactHeight=0.6, contactMin=0.45,
 *         ground=0, topLight=0 }
 */
export function patchSurface(mat, opts = {}) {
  const o = { worldUV: true, tile: TILE_M, macro: 0.18, macroScale: 0.09, contactAO: false, contactHeight: 0.6, contactMin: 0.45, ground: 0, topLight: 0, ...opts };
  mat.userData.surface = o;
  const key = `dsurf:${o.worldUV ? 1 : 0}:${o.macro > 0 ? 1 : 0}:${o.contactAO ? 1 : 0}:${o.topLight > 0 ? 1 : 0}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDTile = { value: o.tile };
    shader.uniforms.uDMacro = { value: o.macro };
    shader.uniforms.uDMacroScale = { value: o.macroScale };
    shader.uniforms.uDContact = { value: new THREE.Vector3(o.ground, o.contactHeight, o.contactMin) };
    shader.uniforms.uDTop = { value: o.topLight };
    mat.userData.shader = shader;
    const defs = [];
    if (o.worldUV) defs.push('#define D_WORLDUV');
    if (o.macro > 0) defs.push('#define D_MACRO');
    if (o.contactAO) defs.push('#define D_CONTACT');
    if (o.topLight > 0) defs.push('#define D_TOP');
    const head = defs.join('\n') + '\nvarying vec3 vDWorld;\nvarying vec3 vDNormal;\n';
    shader.vertexShader = head + 'uniform float uDTile;\n' + shader.vertexShader.replace('#include <fog_vertex>', /* glsl */`#include <fog_vertex>
  vec4 dWp = vec4(transformed, 1.0);
  vec3 dN = objectNormal;
  #ifdef USE_INSTANCING
    dWp = instanceMatrix * dWp; dN = mat3(instanceMatrix) * dN;
  #endif
  dWp = modelMatrix * dWp; dN = normalize(mat3(modelMatrix) * dN);
  vDWorld = dWp.xyz; vDNormal = dN;
  #ifdef D_WORLDUV
    vec3 dA = abs(dN);
    vec2 dUv = (dA.y > max(dA.x, dA.z)) ? vec2(dWp.x, -dWp.z) : ((dA.x > dA.z) ? vec2(-dWp.z * sign(dN.x), dWp.y) : vec2(dWp.x * sign(dN.z), dWp.y));
    dUv /= uDTile;
    #ifdef USE_MAP
      vMapUv = dUv;
    #endif
    #ifdef USE_NORMALMAP
      vNormalMapUv = dUv;
    #endif
    #ifdef USE_ROUGHNESSMAP
      vRoughnessMapUv = dUv;
    #endif
    #ifdef USE_METALNESSMAP
      vMetalnessMapUv = dUv;
    #endif
    #ifdef USE_EMISSIVEMAP
      vEmissiveMapUv = dUv;
    #endif
  #endif`);
    shader.fragmentShader = head + 'uniform float uDMacro; uniform float uDMacroScale; uniform vec3 uDContact; uniform float uDTop;\n' + NOISE_GLSL +
      shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
  #ifdef D_MACRO
    vec2 dMp = vDWorld.xz * uDMacroScale + vDWorld.y * 0.05;
    float dM = dNoise(dMp) * 0.6 + dNoise(dMp * 3.1 + 7.3) * 0.4;
    diffuseColor.rgb *= 1.0 + (dM - 0.5) * 2.0 * uDMacro;
  #endif
  #ifdef D_CONTACT
    float dC = smoothstep(uDContact.x, uDContact.x + uDContact.y, vDWorld.y);
    diffuseColor.rgb *= mix(uDContact.z, 1.0, dC);
  #endif
  #ifdef D_TOP
    diffuseColor.rgb *= 1.0 + uDTop * smoothstep(0.55, 0.95, vDNormal.y);
  #endif`);
  };
  mat.needsUpdate = true;
  return mat;
}
