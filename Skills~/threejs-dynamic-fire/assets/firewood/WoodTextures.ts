import * as THREE from 'three';
import { GpuPass, isolated, type Uniforms } from '../fire-kit/GpuPass';

/** One surface painted on the GPU: colour, normal with roughness, and its height for the mesh. */
export interface Surface { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; heights: Uint8Array; size: number }

const NOISE = /* glsl */ `
precision highp float;
uniform vec2 uSize; uniform float uSeed;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 71.7)); }
// Every function tiles over \`period\` cells.
float noise(vec2 p, vec2 period) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, period), b = mod(i + 1.0, period);
  a += uSeed; b += uSeed;
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
}
float fbm(vec2 uv, vec2 f, int octaves) { float s = 0.0, a = 0.5, t = 0.0; for (int i = 0; i < 8; i++) { if (i >= octaves) break; s += a * noise(uv * f + float(i) * 13.7, f); t += a; a *= 0.5; f *= 2.0; } return s / t; }
// Distance to the nearest border between cells, stretched cells give plates of bark.
vec3 plates(vec2 uv, vec2 period) {
  vec2 p = uv * period, i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), c = mod(i + g, period) + uSeed; vec2 r = g + 0.12 + 0.76 * hash2(c) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; id = c; } else if (d < d2) d2 = d; }
  return vec3(sqrt(d2) - sqrt(d1), hash(id + 5.1), sqrt(d1));
}
`;

// Returns colour in rgb and height in a. uv.y runs along the trunk.
const BARK = /* glsl */ `
vec4 paint(vec2 uv) {
  vec2 warp = vec2(fbm(uv, vec2(6.0, 3.0), 5), fbm(uv + 0.37, vec2(7.0, 5.0), 5)) - 0.5;
  vec2 w = uv + warp * vec2(0.085, 0.13);
  // Long ridges that split and join, broken across into plates, and every plate torn along its length.
  vec3 big = plates(w, vec2(13.0, 3.0));
  vec3 mid = plates(w + warp.yx * 0.07 + 0.21, vec2(21.0, 13.0));
  float torn = fbm(w, vec2(70.0, 9.0), 5), strand = fbm(w + 0.13, vec2(34.0, 5.0), 5), flake = fbm(w, vec2(44.0, 30.0), 6), fine = fbm(uv, vec2(160.0, 96.0), 4);
  float side = big.x + 0.30 * (strand - 0.5) + 0.16 * (flake - 0.5);
  float furrow = smoothstep(0.03, 0.24, side), crack = smoothstep(0.0, 0.13, mid.x + 0.22 * (flake - 0.5));
  // Layers of old bark lie on each other like worn steps.
  float layer = flake * 3.2 + big.y * 2.0, steps = (floor(layer) + smoothstep(0.0, 0.28, fract(layer))) / 5.2;
  float h = furrow * (0.30 + 0.17 * crack + 0.26 * steps + 0.24 * (torn - 0.28) + 0.13 * strand) + 0.13 * fine + 0.04 * torn;
  vec3 deep = vec3(0.016, 0.009, 0.006), warm = vec3(0.118, 0.066, 0.037), brown = vec3(0.165, 0.112, 0.073), grey = vec3(0.265, 0.222, 0.178);
  float t = clamp(h * 1.25, 0.0, 1.0);
  vec3 c = mix(deep, warm, smoothstep(0.10, 0.40, t));
  c = mix(c, brown, smoothstep(0.34, 0.62, t));
  c = mix(c, grey, smoothstep(0.52, 0.92, t + 0.40 * (fine - 0.5) + 0.25 * (torn - 0.5)) * 0.85);
  c *= 0.62 + 0.42 * fbm(uv, vec2(3.0, 2.0), 3) + 0.42 * torn + 0.22 * (mid.y - 0.5);
  // Rust-coloured inner bark where a flake has come off, a little lichen on the weather side.
  float bare = smoothstep(0.62, 0.70, fbm(uv + 0.52, vec2(9.0, 6.0), 5));
  c = mix(c, vec3(0.205, 0.088, 0.038) * (0.5 + torn), furrow * (0.50 * (1.0 - crack) + 0.45 * bare));
  float moss = smoothstep(0.57, 0.72, fbm(uv + 0.11, vec2(6.0, 6.0), 6)) * smoothstep(0.42, 0.75, t);
  c = mix(c, vec3(0.195, 0.205, 0.125) * (0.45 + 1.1 * fine), moss * 0.5);
  return vec4(c, h);
}
`;

const SPLIT = /* glsl */ `
vec4 paint(vec2 uv) {
  float sway = (fbm(uv, vec2(3.0, 3.0), 3) - 0.5) * 0.16;
  // A knot pushes the fibres aside.
  vec2 k = (uv - vec2(0.36, 0.63)) * vec2(1.0, 2.1); float kd = length(k), knot = smoothstep(0.085, 0.045, kd);
  float push = 0.055 * k.x / (0.018 + kd * kd * 9.0) * exp(-kd * 5.0);
  vec2 w = vec2(uv.x + sway - push, uv.y);
  float fibre = fbm(w, vec2(64.0, 2.0), 5), hair = fbm(w, vec2(256.0, 5.0), 3), ring = fbm(w, vec2(15.0, 1.0), 3);
  float torn = smoothstep(0.56, 0.72, fbm(w, vec2(26.0, 3.0), 4));
  float check = smoothstep(0.045, 0.0, abs(fbm(w, vec2(10.0, 1.0), 4) - 0.5)) * smoothstep(0.42, 0.62, fbm(uv + 0.4, vec2(4.0, 3.0), 3));
  float h = 0.50 + 0.34 * (fibre - 0.5) + 0.24 * torn + 0.12 * (hair - 0.5) - 0.55 * check - 0.10 * knot;
  vec3 pale = vec3(0.64, 0.43, 0.235), gold = vec3(0.50, 0.290, 0.135), red = vec3(0.315, 0.145, 0.066), dark = vec3(0.10, 0.045, 0.022);
  vec3 c = mix(pale, gold, smoothstep(0.30, 0.66, ring));
  c = mix(c, red, smoothstep(0.52, 0.80, ring * 0.55 + fibre * 0.45) * 0.72);
  c *= 0.72 + 0.56 * hair; c = mix(c, c * vec3(1.18, 1.10, 0.98), torn);
  // Weather greys the face unevenly.
  c = mix(c, vec3(0.34, 0.285, 0.225) * (0.6 + 0.8 * hair), 0.34 * smoothstep(0.35, 0.75, fbm(uv + 0.7, vec2(3.0, 4.0), 4)));
  c = mix(c, dark, check * 0.86);
  float ringed = 0.5 + 0.5 * sin(kd * 260.0 + 6.0 * hair);
  c = mix(c, mix(dark, red, ringed), knot * 0.92);
  return vec4(c, h);
}
`;

const END = /* glsl */ `
vec4 paint(vec2 uv) {
  vec2 p = (uv - 0.5) * 2.0; p += (vec2(fbm(uv, vec2(4.0), 4), fbm(uv + 0.3, vec2(4.0), 4)) - 0.5) * 0.16;
  vec2 pith = vec2(0.09, -0.06); vec2 q = p - pith; float d = length(q), a = atan(q.y, q.x);
  float wob = d + 0.030 * sin(a * 3.0 + 1.0) * d + 0.020 * sin(a * 7.0) * d * d;
  // Wide and narrow years, each with a soft spring side and a hard dark summer line.
  float years = wob * 30.0 + 2.2 * fbm(vec2(wob * 1.3, 0.3), vec2(7.0, 1.0), 3), f = fract(years);
  float late = smoothstep(0.35, 0.92, f) * (1.0 - smoothstep(0.95, 1.0, f));
  float grain = fbm(uv, vec2(160.0), 3), saw = fbm(uv + vec2(0.0, 0.35 * sin(uv.x * 2.4)), vec2(5.0, 210.0), 3);
  // Checks run from the heart to the bark as the log dries.
  float checks = 0.0;
  for (int i = 0; i < 7; i++) { float n = float(i) + uSeed; float at = 6.2832 * (float(i) / 7.0 + 0.10 * hash(vec2(n, 3.0))); float bend = 0.10 * (fbm(vec2(d * 0.5, n * 0.13), vec2(6.0, 4.0), 3) - 0.5); float off = abs(mod(a - at - bend + 3.14159, 6.2832) - 3.14159) * d; float width = (0.006 + 0.020 * hash(vec2(n, 9.0))) * smoothstep(0.02, 0.35, d) * (1.0 - smoothstep(0.55 + 0.45 * hash(vec2(n, 5.0)), 1.05, d) * 0.8); checks = max(checks, 1.0 - smoothstep(width * 0.4, width, off)); }
  vec3 heart = vec3(0.33, 0.165, 0.080), sap = vec3(0.60, 0.415, 0.235), line = vec3(0.19, 0.088, 0.042);
  vec3 c = mix(heart, sap, smoothstep(0.34, 0.62, wob + 0.06 * (fbm(uv, vec2(9.0), 3) - 0.5)));
  c = mix(c, line, late * 0.55); c *= 0.70 + 0.38 * grain + 0.24 * saw;
  c = mix(c, vec3(0.27, 0.225, 0.18) * (0.6 + 0.8 * grain), 0.30 * smoothstep(0.4, 0.7, fbm(uv + 0.5, vec2(3.0), 4)));
  float bark = smoothstep(0.905, 0.935, length(p)); c = mix(c, vec3(0.075, 0.042, 0.024) * (0.6 + grain), bark);
  c = mix(c, vec3(0.020, 0.010, 0.006), checks * 0.95);
  c = mix(c, vec3(0.10, 0.05, 0.025), 1.0 - smoothstep(0.0, 0.035, d));
  return vec4(c, 0.55 + 0.10 * (saw - 0.5) + 0.08 * late + 0.06 * (grain - 0.5) - 0.50 * checks);
}
`;

const PLANK = /* glsl */ `
vec4 paint(vec2 uv) {
  float sway = (fbm(uv, vec2(2.0, 2.0), 3) - 0.5) * 0.10;
  vec2 k1 = (uv - vec2(0.30, 0.27)) * vec2(1.0, 2.6), k2 = (uv - vec2(0.71, 0.74)) * vec2(1.0, 2.6);
  float d1 = length(k1), d2 = length(k2);
  float knot = max(smoothstep(0.060, 0.038, d1), smoothstep(0.045, 0.028, d2));
  float push = 0.05 * k1.x / (0.012 + d1 * d1 * 9.0) * exp(-d1 * 6.0) + 0.035 * k2.x / (0.010 + d2 * d2 * 9.0) * exp(-d2 * 6.5);
  vec2 w = vec2(uv.x + sway - push, uv.y);
  float band = fbm(w, vec2(11.0, 1.0), 4), fibre = fbm(w, vec2(70.0, 3.0), 5), hair = fbm(w, vec2(300.0, 8.0), 3);
  float line = smoothstep(0.10, 0.0, abs(fract(band * 9.0) - 0.5));
  float check = smoothstep(0.030, 0.0, abs(fbm(w, vec2(7.0, 1.0), 4) - 0.47)) * smoothstep(0.46, 0.62, fbm(uv + 0.17, vec2(3.0, 2.0), 3));
  float h = 0.56 + 0.26 * (fibre - 0.5) + 0.10 * (hair - 0.5) - 0.16 * line - 0.58 * check - 0.06 * knot;
  vec3 warm = vec3(0.345, 0.190, 0.092), pale = vec3(0.47, 0.305, 0.170), dark = vec3(0.085, 0.040, 0.020), grey = vec3(0.30, 0.255, 0.205);
  vec3 c = mix(pale, warm, smoothstep(0.30, 0.68, band)); c = mix(c, dark, line * 0.38); c *= 0.66 + 0.68 * (0.5 * fibre + 0.5 * hair);
  c = mix(c, grey * (0.55 + 0.9 * hair), 0.55 * smoothstep(0.30, 0.72, fbm(uv + 0.6, vec2(2.0, 5.0), 4)));
  c = mix(c, mix(dark, warm * 0.8, 0.5 + 0.5 * sin(min(d1, d2) * 330.0 + 5.0 * hair)), knot * 0.9); c = mix(c, vec3(0.018, 0.010, 0.006), check * 0.9);
  return vec4(c, h);
}
`;

const DIRT = /* glsl */ `
vec4 paint(vec2 uv) {
  vec2 w = uv + (vec2(fbm(uv, vec2(5.0), 4), fbm(uv + 0.4, vec2(5.0), 4)) - 0.5) * 0.06;
  float clod = fbm(w, vec2(14.0), 6), fine = fbm(uv, vec2(120.0), 4); vec3 p1 = plates(w, vec2(34.0)), p2 = plates(w + 0.3, vec2(70.0));
  float stone = step(0.86, p1.y) * smoothstep(0.50, 0.30, p1.z), grit = step(0.72, p2.y) * smoothstep(0.46, 0.26, p2.z);
  float h = 0.42 * clod + 0.16 * fine + 0.34 * stone + 0.13 * grit;
  vec3 c = mix(vec3(0.055, 0.037, 0.025), vec3(0.165, 0.118, 0.080), smoothstep(0.28, 0.72, clod)); c *= 0.66 + 0.7 * fine;
  c = mix(c, vec3(0.20, 0.185, 0.17) * (0.6 + 0.6 * p1.y * fine + 0.3 * fine), stone); c = mix(c, vec3(0.17, 0.145, 0.12), grit * 0.6);
  // Needles and dry stalks, lying every way.
  float straw = 0.0;
  for (int k = 0; k < 3; k++) {
    vec2 f = k == 0 ? vec2(23.0, 9.0) : k == 1 ? vec2(-11.0, 21.0) : vec2(17.0, -19.0);
    vec2 g = vec2(f.x * uv.x + f.y * uv.y, -f.y * uv.x + f.x * uv.y) + 1.6 * (vec2(fbm(uv, vec2(7.0), 3), fbm(uv + 0.5, vec2(7.0), 3)) - 0.5), i = floor(g), q = fract(g);
    float r = hash(mod(i, 289.0) + float(k) * 31.0), lie = (hash(mod(i, 289.0) + 3.7) - 0.5) * 0.7;
    straw = max(straw, step(0.62, r) * smoothstep(0.030, 0.012, abs(q.y - 0.5 + lie * (q.x - 0.5))) * smoothstep(0.08, 0.16, q.x) * smoothstep(0.95, 0.8, q.x) * (0.5 + 0.5 * r));
  }
  c = mix(c, vec3(0.235, 0.165, 0.090) * (0.6 + 0.7 * fine), straw * 0.8); h += 0.10 * straw;
  return vec4(c, h);
}
`;

const STONE = /* glsl */ `
vec4 paint(vec2 uv) {
  float big = fbm(uv, vec2(5.0), 6), fine = fbm(uv, vec2(60.0), 5), pit = fbm(uv + 0.3, vec2(24.0), 4);
  float vein = smoothstep(0.05, 0.0, abs(fbm(uv, vec2(4.0), 6) - 0.5));
  float h = 0.45 * big + 0.32 * fine + 0.25 * smoothstep(0.35, 0.6, pit) - 0.18 * vein;
  vec3 c = mix(vec3(0.085, 0.080, 0.078), vec3(0.235, 0.222, 0.208), smoothstep(0.25, 0.75, big)); c *= 0.6 + 0.8 * fine;
  c = mix(c, vec3(0.17, 0.135, 0.10), 0.45 * smoothstep(0.5, 0.7, fbm(uv + 0.6, vec2(7.0), 4))); c *= 1.0 - 0.45 * vein;
  return vec4(c, h);
}
`;

const KINDS = { stone: STONE, bark: BARK, split: SPLIT, end: END, plank: PLANK, dirt: DIRT } as const;
export type SurfaceKind = keyof typeof KINDS;

function target(w: number, h: number, color: boolean): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8, colorSpace: color ? THREE.SRGBColorSpace : THREE.NoColorSpace });
  return t;
}

/** Paint a surface. Runs in a few milliseconds on a graphics card, so nothing has to be downloaded. */
export function paintSurface(renderer: THREE.WebGLRenderer, kind: SurfaceKind, size = 1024, relief = 1, seed = 0): Surface {
  const uniforms: Uniforms = { uSize: { value: new THREE.Vector2(size, size) }, uSeed: { value: seed } };
  const color = new GpuPass(`${NOISE}${KINDS[kind]} void main() { gl_FragColor = vec4(max(paint(gl_FragCoord.xy / uSize).rgb, 0.0), 1.0); }`, uniforms);
  const raw = new GpuPass(`${NOISE}${KINDS[kind]} void main() { float h = clamp(paint(gl_FragCoord.xy / uSize).a, 0.0, 1.0); gl_FragColor = vec4(h, 0.0, 0.0, 1.0); }`, uniforms);
  const map = target(size, size, true), height = target(size, size, false), normal = target(size, size, false), rough = target(size / 2, size / 2, false);
  const relieved = new GpuPass(/* glsl */ `uniform sampler2D uHeight; uniform vec2 uSize; uniform float uRelief;
    float at(vec2 o) { return texture2D(uHeight, (gl_FragCoord.xy + o) / uSize).r; }
    void main() { float x = at(vec2(-1.0, 0.0)) - at(vec2(1.0, 0.0)) + 0.5 * (at(vec2(-2.0, 0.0)) - at(vec2(2.0, 0.0))); float y = at(vec2(0.0, -1.0)) - at(vec2(0.0, 1.0)) + 0.5 * (at(vec2(0.0, -2.0)) - at(vec2(0.0, 2.0))); gl_FragColor = vec4(normalize(vec3(vec2(x, y) * uRelief, 1.0)) * 0.5 + 0.5, 1.0); }`,
    { uHeight: { value: height.texture }, uSize: { value: new THREE.Vector2(size, size) }, uRelief: { value: relief * 3.2 } });
  // three reads roughness from green. Hollows are rough, worn ridges a little smoother.
  const worn = new GpuPass(/* glsl */ `uniform sampler2D uHeight; uniform vec2 uSize; void main() { float h = texture2D(uHeight, gl_FragCoord.xy / uSize).r; gl_FragColor = vec4(mix(0.55, 1.0, smoothstep(0.05, 0.45, h)), mix(1.0, 0.74, smoothstep(0.45, 0.95, h)), 0.0, 1.0); }`,
    { uHeight: { value: height.texture }, uSize: { value: new THREE.Vector2(size / 2, size / 2) } });
  const heights = new Uint8Array(size * size * 4);
  isolated(renderer, () => {
    color.render(renderer, map); raw.render(renderer, height); relieved.render(renderer, normal); worn.render(renderer, rough);
    renderer.readRenderTargetPixels(height, 0, 0, size, size, heights);
  });
  for (const p of [color, raw, relieved, worn]) p.dispose();
  height.dispose();
  const red = new Uint8Array(size * size);
  for (let i = 0; i < red.length; i++) red[i] = heights[i * 4]!;
  return { map: map.texture, normalMap: normal.texture, roughnessMap: rough.texture, heights: red, size };
}

/** Height of a painted surface at a tiling coordinate, 0 to 1. */
export function heightAt(s: Surface, u: number, v: number): number {
  const x = (u - Math.floor(u)) * s.size - 0.5, y = (v - Math.floor(v)) * s.size - 0.5;
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, n = s.size;
  const at = (a: number, b: number): number => s.heights[((b + n) % n) * n + ((a + n) % n)]! / 255;
  return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
}

export function woodMaterial(s: Surface, name: string, normalScale = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ name, map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(normalScale, normalScale), roughnessMap: s.roughnessMap, aoMap: null, roughness: 1, metalness: 0 });
}
