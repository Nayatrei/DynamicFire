import * as THREE from 'three';
import { GpuPass } from './GpuPass';

/** Edge of the three tiling noise volumes. 64 cubed, four 8-bit channels: 1 MiB each, and a seventh more for mipmaps. */
const SIZE = 64;

export const HASH_GLSL = /* glsl */ `
uint scramble(uint a) {
  a ^= a >> 16; a *= 0x7feb352du; a ^= a >> 15; a *= 0x846ca68bu;
  return a ^ (a >> 16);
}
uint hashKey(uvec3 p) { return scramble(p.x ^ (p.y * 51133u) ^ (p.z * 11396187u)); }
`;

const NOISE_GLSL = /* glsl */ `
precision highp int;
uniform float uSlice;
${HASH_GLSL}
vec4 corner(uvec3 p, uint period) {
  uint n = hashKey(p & uvec3(period - 1u));
  return vec4(float(n & 255u), float((n >> 8) & 255u), float((n >> 16) & 255u), float(n >> 24)) / 255.0;
}
vec4 noiseAt(vec3 p, uint period) {
  p *= float(period);
  uvec3 c = uvec3(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 b = mix(mix(corner(c, period), corner(c + uvec3(1u, 0u, 0u), period), f.x),
               mix(corner(c + uvec3(0u, 1u, 0u), period), corner(c + uvec3(1u, 1u, 0u), period), f.x), f.y);
  c.z++;
  vec4 t = mix(mix(corner(c, period), corner(c + uvec3(1u, 0u, 0u), period), f.x),
               mix(corner(c + uvec3(0u, 1u, 0u), period), corner(c + uvec3(1u, 1u, 0u), period), f.x), f.y);
  return mix(b, t, f.z);
}
vec3 slope(uvec3 p, uint period) {
  uint n = hashKey(p & uvec3(period - 1u));
  return vec3(float(n & 255u), float((n >> 8) & 255u), float((n >> 16) & 255u)) / 127.5 - 1.0;
}
// Gradient noise has no blocky plateaus, so thin ridges of it read as strands of gas.
float flow(vec3 p, uint period) {
  p = fract(p) * float(period);
  uvec3 c = uvec3(p);
  vec3 f = fract(p), s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n = 0.0;
  for (uint k = 0u; k < 8u; k++) {
    uvec3 o = uvec3(k & 1u, (k >> 1) & 1u, k >> 2);
    vec3 w = mix(1.0 - s, s, vec3(o));
    n += w.x * w.y * w.z * dot(slope(c + o, period), f - vec3(o));
  }
  return n;
}
float cells(vec3 p, uint period) {
  p = fract(p) * float(period);
  ivec3 c = ivec3(p);
  vec3 f = fract(p);
  float best = 4.0;
  for (int k = 0; k < 27; k++) {
    ivec3 o = ivec3(k % 3, (k / 3) % 3, k / 9) - 1;
    vec3 d = vec3(o) + corner(uvec3(c + o + int(period)), period).xyz - f;
    best = min(best, dot(d, d));
  }
  return sqrt(best);
}
float puff(vec3 p) {
  return clamp(1.12 - 0.78 * cells(p, 4u) - 0.36 * cells(p + 0.37, 8u) - 0.17 * cells(p + 0.71, 16u) + 0.30 * flow(p, 4u), 0.0, 1.0);
}
`;

const PATTERN_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SIZE}.0;
  vec4 v = noiseAt(p, 4u) * 0.59 + noiseAt(p, 8u) * 0.28 + noiseAt(p, 16u) * 0.13;
  v.w = v.w * 0.55 + noiseAt(p, 16u).x * 0.30 + noiseAt(p, 32u).z * 0.15;
  gl_FragColor = clamp((v - 0.5) * 1.56 + 0.5, 0.0, 1.0);
}
`;

// Red is a billow of smoke and green the same billow a little higher, so their difference shades
// its upper side. Blue holds ridged strands of flame, alpha a smooth bend for them.
const WEAVE_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SIZE}.0;
  vec3 q = p + 0.05 * vec3(flow(p + 0.19, 4u), 0.0, flow(p + 0.57, 4u));
  float ridge = (1.0 - abs(flow(q, 4u)) * 2.3) * 0.52 + (1.0 - abs(flow(q + 0.31, 8u)) * 2.3) * 0.31
    + (1.0 - abs(flow(q + 0.67, 16u)) * 2.3) * 0.17;
  gl_FragColor = clamp(vec4(puff(p), puff(fract(p + vec3(-0.018, 0.062, -0.014))),
    ridge * 1.5 - 0.36, 0.5 + flow(p + 0.43, 4u) * 0.78 + flow(p + 0.11, 8u) * 0.34), 0.0, 1.0);
}
`;

// Charcoal splits into blocks. Distance to the nearest wall in alpha, and the way across it in rgb.
const BLOCKS_FRAGMENT = /* glsl */ `
${NOISE_GLSL}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SIZE}.0 * 8.0, f = fract(p), first = vec3(0.0), second = vec3(0.0);
  ivec3 c = ivec3(p);
  float near = 9.0, next = 9.0;
  for (int k = 0; k < 27; k++) {
    ivec3 o = ivec3(k % 3, (k / 3) % 3, k / 9) - 1;
    vec3 d = vec3(o) + 0.24 + 0.52 * corner(uvec3(c + o + 8), 8u).xyz - f;
    float r = dot(d, d);
    if (r < near) { next = near; second = first; near = r; first = d; }
    else if (r < next) { next = r; second = d; }
  }
  vec3 across = normalize(second - first);
  gl_FragColor = vec4(across * 0.5 + 0.5, clamp(dot((first + second) * 0.5, across) * 2.0, 0.0, 1.0));
}
`;

export interface FireNoise {
  /** Smooth value noise in four channels. */
  pattern: THREE.Data3DTexture;
  /** Smoke billows (r, g), flame strands (b) and a bend (a). */
  weave: THREE.Data3DTexture;
  /** Cracked blocks: the way across the nearest wall (rgb) and the distance to it (a). */
  blocks: THREE.Data3DTexture;
  dispose(): void;
}

function volume(): THREE.WebGL3DRenderTarget {
  const target = new THREE.WebGL3DRenderTarget(SIZE, SIZE, SIZE, { depthBuffer: false });
  const t = target.texture;
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  // Char is seen from far away too, where unfiltered noise would flicker.
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.generateMipmaps = false;
  return target;
}

/** Draw the noise volumes on the GPU. Runs once per renderer. */
export function bakeFireNoise(renderer: THREE.WebGLRenderer): FireNoise {
  const targets = [PATTERN_FRAGMENT, WEAVE_FRAGMENT, BLOCKS_FRAGMENT].map((fragmentShader) => {
    const target = volume();
    const pass = new GpuPass(fragmentShader, { uSlice: { value: 0 } });
    for (let z = 0; z < SIZE; z++) {
      pass.uniforms.uSlice!.value = z;
      // The mipmaps are built once, after the last slice.
      target.texture.generateMipmaps = z === SIZE - 1;
      pass.render(renderer, target, z);
    }
    pass.dispose();
    return target;
  }) as [THREE.WebGL3DRenderTarget, THREE.WebGL3DRenderTarget, THREE.WebGL3DRenderTarget];
  return {
    pattern: targets[0].texture,
    weave: targets[1].texture,
    blocks: targets[2].texture,
    dispose: () => targets.forEach((t) => t.dispose()),
  };
}

// ---- The same value noise on the CPU, for gameplay queries, sparks and the light. ----

const scramble = (v: number): number => {
  let a = v | 0;
  a ^= a >>> 16;
  a = Math.imul(a, 0x7feb352d);
  a ^= a >>> 15;
  a = Math.imul(a, 0x846ca68b);
  return (a ^ (a >>> 16)) >>> 0;
};

function channel(x: number, y: number, z: number, period: number, shift: number): number {
  const m = period - 1;
  const px = x * period;
  const py = y * period;
  const pz = z * period;
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  let fx = px - cx;
  let fy = py - cy;
  let fz = pz - cz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const at = (i: number, j: number, k: number): number =>
    ((scramble(((cx + i) & m) ^ Math.imul((cy + j) & m, 51133) ^ Math.imul((cz + k) & m, 11396187)) >>> shift) & 255) / 255;
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(
    l(l(at(0, 0, 0), at(1, 0, 0), fx), l(at(0, 1, 0), at(1, 1, 0), fx), fy),
    l(l(at(0, 0, 1), at(1, 0, 1), fx), l(at(0, 1, 1), at(1, 1, 1), fx), fy),
    fz,
  );
}

/** One channel (0 to 2) of the `pattern` volume at a tiling coordinate. */
export function patternAt(x: number, y: number, z: number, index: 0 | 1 | 2): number {
  const shift = index * 8;
  const u = x - Math.floor(x);
  const v = y - Math.floor(y);
  const w = z - Math.floor(z);
  const n = channel(u, v, w, 4, shift) * 0.59 + channel(u, v, w, 8, shift) * 0.28 + channel(u, v, w, 16, shift) * 0.13;
  return Math.min(1, Math.max(0, (n - 0.5) * 1.56 + 0.5));
}

/** Seeded generator in [0, 1). The kit never calls Math.random, so a run can be repeated. */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
