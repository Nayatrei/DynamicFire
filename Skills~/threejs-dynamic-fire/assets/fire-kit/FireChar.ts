import * as THREE from 'three';
import { FRONT_GLSL } from './FireShaders';
import type { FirePiece } from './FireSurface';
import type { Uniforms } from './GpuPass';

const PARS = /* glsl */ `
${FRONT_GLSL}
uniform highp sampler3D uWeave, uBlocks;
uniform mat3 normalMatrix;
uniform vec3 uFibre, uFireTint;
uniform vec4 uBurnLook;    // char depth, fibre pull, glow, charring
uniform sampler2D uCutout;
uniform float uCutoutAt;
varying vec3 vFireGrain, vFireRest, vFireNormal;
varying vec2 vFireUv;
// A flat face cut slantwise through repeating noise never shows the repeat.
const mat3 SLANT = mat3(0.7274, 0.5961, -0.3400, -0.6155, 0.7872, 0.0634, 0.3054, 0.1631, 0.9381);
vec3 fireLight = vec3(0.0);
vec3 fireCrust = vec3(0.0), fireWall = vec3(0.0);
`;

const COLOR = /* glsl */ `
#include <color_fragment>
{
  if (uCutoutAt > 0.0 && texture2D(uCutout, vFireUv).a < uCutoutAt) discard;
  Skin s = skinAt(vFireGrain, normalize(vFireNormal));
  vec3 p = vFireGrain / max(0.03, uSize) + uPiece.xyz;
  vec4 knots = texture(uPattern, SLANT * p * 1.43);
  vec4 split = texture(uPattern, p * 0.627 + knots.xzy * 0.158);
  // Wood is drawn out along its fibres, which run down the long side of a plank or a log.
  vec3 streak = p * 9.8 - uFibre * (dot(p, uFibre) * 7.1 * uBurnLook.y) + knots.xyz * 0.41 + split.zxy * 0.22;
  streak = SLANT * streak;
  vec4 ash = texture(uPattern, streak);
  float pores = texture(uPattern, streak * 3.37).r;
  // Cracks across and along the fibres.
  vec3 vein = p * 3.1 - uFibre * (dot(p, uFibre) * 1.3 * uBurnLook.y) + split.yzx * 0.22 + ash.xyz * 0.05;
  vein = SLANT * vein;
  float crack = texture(uWeave, vein).b * 0.62 + texture(uWeave, vein * 2.3 + knots.zxy * 0.2).b * 0.38;

  // Charred wood shrinks into blocks: longer along the fibres, about two centimetres wide on a log.
  vec3 fibre = uFibre * uBurnLook.y;
  vec3 cell = vFireGrain / clamp(uSize * 0.0196, 0.015, 0.05) + uPiece.xyz * 8.0;
  cell += (knots.xyz - 0.5) * 1.1 - fibre * (dot(cell, fibre) * 0.52);
  vec4 block = texture(uBlocks, cell / 8.0), chip = texture(uBlocks, cell * 0.345 + ash.xyz * 0.03);
  // Soot on stone or metal stays smooth, and from far away a block is smaller than a pixel.
  float clear = clamp(1.7 - 1.9 * length(fwidth(cell)), 0.0, 1.0), cracked = clear * uBurnLook.y;
  vec2 gap = vec2(block.w, chip.w) / (vec2(0.16, 0.20) * (0.45 + 1.3 * split.g));
  vec2 wall = exp2(-gap * gap * 2.2);
  float groove = max(wall.x, wall.y * 0.62) * cracked;
  fireWall = (block.xyz - 0.5) * wall.x * min(gap.x, 1.0) * 3.4 + (chip.xyz - 0.5) * wall.y * min(gap.y, 1.0) * 1.7;
  fireWall = (fireWall - fibre * (dot(fireWall, fibre) * 0.52)) * cracked;

  float slow = drag(s) * hem(vFireRest);
  float ragged = (knots.r - 0.5) * 0.15 + (ash.b - 0.5) * 0.10;
  float burn = 0.0, scorch = 0.0, age = -9.0, live = -9.0, hot = 0.0;
  for (int k = 0; k < FIRE_FRONTS; k++) {
    if (k >= uFrontCount) break;
    float old = passed(k, vFireRest, slow) + ragged;
    float worn = uFrontState[k].z;
    burn = max(burn, worn * smoothstep(-0.10, 0.05, old));
    scorch = max(scorch, worn * smoothstep(-0.36, -0.02, old + (split.r - 0.5) * 0.2));
    age = max(age, old);
    if (uFrontState[k].w > 0.0 && old > live) { live = old; hot = worn * uFrontState[k].w; }
  }
  if (scorch < 0.004) discard;

  float grain = ash.r * 0.54 + pores * 0.23 + knots.g * 0.23;
  // What the surface looked like before shows through: furrows stay darker and hold the heat.
  float worn01 = 0.5;
  #ifdef USE_MAP
    float shade = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
    worn01 = shade / (shade + 0.11);
    grain = mix(grain, worn01, 0.45);
  #endif
  float black = clamp(uBurnLook.x * uBurnLook.w * (1.25 - 0.64 * grain), 0.0, 1.0);
  // Wood turns brown, then black, then a pale film of ash lies on the oldest coal.
  vec3 coal = vec3(0.050, 0.039, 0.033) * grain * grain + 0.003;
  coal *= (1.0 - 0.75 * smoothstep(0.70, 0.90, crack) * (1.0 - 0.6 * cracked)) * (1.0 - 0.85 * groove);
  float film = smoothstep(0.95, 2.6, age) * smoothstep(0.50, 0.70, split.b * 0.5 + pores * 0.28 + ash.r * 0.22) * uBurnLook.x;
  coal = mix(coal, vec3(0.092, 0.086, 0.082) * (0.3 + 1.1 * pores), film * 0.5 * (1.0 - smoothstep(0.66, 0.84, crack) * (1.0 - cracked)) * (1.0 - 0.9 * groove));
  vec3 brown = vec3(0.060, 0.027, 0.011) * (0.5 + grain);
  float cover = mix(0.62 * scorch * clamp(uBurnLook.x * uBurnLook.w, 0.0, 1.0), black, burn);

  // Charred wood splits. The cracks show the heat inside.
  float phase = uFireTime * 4.5 + knots.g * 16.0;
  float deep = mix(smoothstep(0.77, 0.96, crack), mix(0.17, smoothstep(0.55, 0.97, groove), clear) * smoothstep(0.30, 0.62, knots.b * 0.6 + split.r * 0.4), uBurnLook.y);
  float ember = smoothstep(0.60, 0.76, ash.g * 0.52 + knots.z * 0.24 + pores * 0.24 + sin(phase) * 0.05);
  float heat = 0.0;
  if (live > -0.3 && hot > 0.0) {
    float flame = live > 0.0 ? flaming(live, pockets(s)) : 0.0;
    float e = (live - 0.040) / 0.034;
    float lip = exp2(-e * e) * smoothstep(0.36, 0.62, ash.r * 0.6 + pores * 0.4);
    float cooling = live > 0.0 ? exp2(-1.5 * live) : 0.0;
    heat = lip * 1.15 + flame * (0.05 * grain + deep * 0.95 + ember * 0.45)
      + cooling * (deep * 0.42 + ember * 0.22) * (0.8 + 0.2 * sin(phase * 0.7)) + deep * 0.05 * step(0.0, live);
    heat *= hot * uBurnLook.z * (1.5 - worn01);
  }
  // Dull red in the depth of a crack, orange where the air reaches it.
  fireLight = uFireTint * mix(vec3(1.5, 0.115, 0.010), vec3(3.0, 0.72, 0.10), clamp(heat * heat * 0.9, 0.0, 1.0)) * heat;
  fireCrust = burn * (ash.xyz + 0.6 * knots.zxy - 0.8) * (1.0 - 0.45 * cracked);
  fireWall *= burn;
  diffuseColor = vec4(mix(brown, coal, burn), clamp(max(cover, clamp(heat, 0.0, 1.0)), 0.0, 1.0));
}
`;

// The char is a raised, cracked crust. Three independent noise channels tilt the normal, which is
// steadier than a slope measured on screen.
const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
normal = normalize(normal + (mat3(viewMatrix) * fireCrust) * 1.15);
vec3 fireTilt = normalMatrix * fireWall;
normal = normalize(normal + fireTilt - normal * dot(fireTilt, normal));
`;

/**
 * Char, glowing cracks and the bright lip of the front, drawn over a mesh with its own geometry.
 * It is a standard material, so the scene's lights, shadows, fog, skinning and morphs apply. The
 * mesh's own material is never touched.
 */
export function createCharLayer(piece: FirePiece, shared: Uniforms, look: Uniforms): THREE.Mesh {
  const source = piece.mesh;
  const make = (m: THREE.Material): THREE.MeshStandardMaterial => charMaterial(piece, m as THREE.MeshStandardMaterial, shared, look);
  const material = Array.isArray(source.material) ? source.material.map(make) : make(source.material);

  let layer: THREE.Mesh;
  if ((source as THREE.SkinnedMesh).isSkinnedMesh) {
    const skin = source as THREE.SkinnedMesh;
    const copy = new THREE.SkinnedMesh(skin.geometry, material);
    copy.bind(skin.skeleton, skin.bindMatrix);
    layer = copy;
  } else layer = new THREE.Mesh(source.geometry, material);
  if (source.morphTargetInfluences) layer.morphTargetInfluences = source.morphTargetInfluences;
  layer.name = 'Dynamic Fire char';
  layer.userData.dynamicFire = true;
  layer.receiveShadow = source.receiveShadow;
  layer.renderOrder = source.renderOrder + 0.5;
  layer.frustumCulled = source.frustumCulled;
  layer.raycast = () => {};
  layer.visible = false;
  return layer;
}

function charMaterial(piece: FirePiece, original: THREE.MeshStandardMaterial | undefined, shared: Uniforms, look: Uniforms): THREE.MeshStandardMaterial {
  const source = piece.mesh;
  const cut = original?.alphaTest ? original.alphaMap ?? original.map : null;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.94, metalness: 0, transparent: true, depthWrite: false,
    side: original?.side ?? THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: source.userData.firePatch ? -2 : -1, polygonOffsetUnits: source.userData.firePatch ? -4 : -1,
    envMapIntensity: 0.35,
    // Bark, boards and brick keep their own relief under the char.
    map: original?.map ?? null, normalMap: original?.normalMap ?? null,
  });
  if (original?.normalMap) {
    material.normalMapType = original.normalMapType;
    material.normalScale.copy(original.normalScale);
  }
  const uniforms: Uniforms = {
    ...shared, ...piece.uniforms, ...look, uFibre: { value: piece.fibre },
    uBurnLook: { value: new THREE.Vector4(piece.traits.char, piece.traits.fibre, 1, 1) },
    uCutout: { value: cut }, uCutoutAt: { value: cut ? original!.alphaTest : 0 },
  };
  material.userData.fire = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform mat4 uRest; uniform mat3 uRestNormal; uniform vec3 uScale;
varying vec3 vFireGrain, vFireRest, vFireNormal; varying vec2 vFireUv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vFireGrain = position * uScale;
vFireRest = (uRest * vec4(position, 1.0)).xyz;
vFireNormal = uRestNormal * normal;
vFireUv = uv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fireLight;');
  };
  material.customProgramCacheKey = () => 'dynamic-fire-char';
  return material;
}
