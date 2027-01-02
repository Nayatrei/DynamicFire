// Firewood, boards, crates and stones for three.js. Built from assets/firewood/*.ts. Edit those, not this file. MIT, Genesis Frameworks.

// firewood/Firewood.ts
import * as THREE4 from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// firewood/WoodTextures.ts
import * as THREE2 from "three";

// fire-kit/GpuPass.ts
import * as THREE from "three";
var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
var triangle;
function fullTriangle() {
  if (!triangle) {
    triangle = new THREE.BufferGeometry();
    triangle.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  }
  return triangle;
}
var GpuPass = class {
  uniforms;
  material;
  scene = new THREE.Scene();
  constructor(fragmentShader, uniforms) {
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      toneMapped: false
    });
    const mesh = new THREE.Mesh(fullTriangle(), this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(mesh);
  }
  render(renderer, target2, layer = 0) {
    renderer.setRenderTarget(target2, layer);
    renderer.render(this.scene, camera);
  }
  dispose() {
    this.material.dispose();
  }
};
function isolated(renderer, work) {
  const target2 = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const mip = renderer.getActiveMipmapLevel();
  const { autoClear } = renderer;
  const xr = renderer.xr.enabled;
  const shadows = renderer.shadowMap.autoUpdate;
  const shadowsDue = renderer.shadowMap.needsUpdate;
  renderer.autoClear = false;
  renderer.xr.enabled = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = false;
  try {
    work();
  } finally {
    renderer.autoClear = autoClear;
    renderer.xr.enabled = xr;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.shadowMap.needsUpdate = shadowsDue;
    renderer.setRenderTarget(target2, face, mip);
  }
}

// firewood/WoodTextures.ts
var NOISE = (
  /* glsl */
  `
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
`
);
var BARK = (
  /* glsl */
  `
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
`
);
var SPLIT = (
  /* glsl */
  `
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
`
);
var END = (
  /* glsl */
  `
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
`
);
var PLANK = (
  /* glsl */
  `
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
`
);
var DIRT = (
  /* glsl */
  `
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
`
);
var STONE = (
  /* glsl */
  `
vec4 paint(vec2 uv) {
  float big = fbm(uv, vec2(5.0), 6), fine = fbm(uv, vec2(60.0), 5), pit = fbm(uv + 0.3, vec2(24.0), 4);
  float vein = smoothstep(0.05, 0.0, abs(fbm(uv, vec2(4.0), 6) - 0.5));
  float h = 0.45 * big + 0.32 * fine + 0.25 * smoothstep(0.35, 0.6, pit) - 0.18 * vein;
  vec3 c = mix(vec3(0.085, 0.080, 0.078), vec3(0.235, 0.222, 0.208), smoothstep(0.25, 0.75, big)); c *= 0.6 + 0.8 * fine;
  c = mix(c, vec3(0.17, 0.135, 0.10), 0.45 * smoothstep(0.5, 0.7, fbm(uv + 0.6, vec2(7.0), 4))); c *= 1.0 - 0.45 * vein;
  return vec4(c, h);
}
`
);
var KINDS = { stone: STONE, bark: BARK, split: SPLIT, end: END, plank: PLANK, dirt: DIRT };
function target(w, h, color) {
  const t = new THREE2.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE2.LinearMipmapLinearFilter, magFilter: THREE2.LinearFilter, wrapS: THREE2.RepeatWrapping, wrapT: THREE2.RepeatWrapping, anisotropy: 8, colorSpace: color ? THREE2.SRGBColorSpace : THREE2.NoColorSpace });
  return t;
}
function paintSurface(renderer, kind, size = 1024, relief = 1, seed = 0) {
  const uniforms = { uSize: { value: new THREE2.Vector2(size, size) }, uSeed: { value: seed } };
  const color = new GpuPass(`${NOISE}${KINDS[kind]} void main() { gl_FragColor = vec4(max(paint(gl_FragCoord.xy / uSize).rgb, 0.0), 1.0); }`, uniforms);
  const raw = new GpuPass(`${NOISE}${KINDS[kind]} void main() { float h = clamp(paint(gl_FragCoord.xy / uSize).a, 0.0, 1.0); gl_FragColor = vec4(h, 0.0, 0.0, 1.0); }`, uniforms);
  const map = target(size, size, true), height = target(size, size, false), normal = target(size, size, false), rough = target(size / 2, size / 2, false);
  const relieved = new GpuPass(
    /* glsl */
    `uniform sampler2D uHeight; uniform vec2 uSize; uniform float uRelief;
    float at(vec2 o) { return texture2D(uHeight, (gl_FragCoord.xy + o) / uSize).r; }
    void main() { float x = at(vec2(-1.0, 0.0)) - at(vec2(1.0, 0.0)) + 0.5 * (at(vec2(-2.0, 0.0)) - at(vec2(2.0, 0.0))); float y = at(vec2(0.0, -1.0)) - at(vec2(0.0, 1.0)) + 0.5 * (at(vec2(0.0, -2.0)) - at(vec2(0.0, 2.0))); gl_FragColor = vec4(normalize(vec3(vec2(x, y) * uRelief, 1.0)) * 0.5 + 0.5, 1.0); }`,
    { uHeight: { value: height.texture }, uSize: { value: new THREE2.Vector2(size, size) }, uRelief: { value: relief * 3.2 } }
  );
  const worn = new GpuPass(
    /* glsl */
    `uniform sampler2D uHeight; uniform vec2 uSize; void main() { float h = texture2D(uHeight, gl_FragCoord.xy / uSize).r; gl_FragColor = vec4(mix(0.55, 1.0, smoothstep(0.05, 0.45, h)), mix(1.0, 0.74, smoothstep(0.45, 0.95, h)), 0.0, 1.0); }`,
    { uHeight: { value: height.texture }, uSize: { value: new THREE2.Vector2(size / 2, size / 2) } }
  );
  const heights = new Uint8Array(size * size * 4);
  isolated(renderer, () => {
    color.render(renderer, map);
    raw.render(renderer, height);
    relieved.render(renderer, normal);
    worn.render(renderer, rough);
    renderer.readRenderTargetPixels(height, 0, 0, size, size, heights);
  });
  for (const p of [color, raw, relieved, worn]) p.dispose();
  height.dispose();
  const red = new Uint8Array(size * size);
  for (let i = 0; i < red.length; i++) red[i] = heights[i * 4];
  return { map: map.texture, normalMap: normal.texture, roughnessMap: rough.texture, heights: red, size };
}
function heightAt(s, u, v) {
  const x = (u - Math.floor(u)) * s.size - 0.5, y = (v - Math.floor(v)) * s.size - 0.5;
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, n = s.size;
  const at = (a, b) => s.heights[(b + n) % n * n + (a + n) % n] / 255;
  return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
}
function woodMaterial(s, name, normalScale = 1) {
  return new THREE2.MeshStandardMaterial({ name, map: s.map, normalMap: s.normalMap, normalScale: new THREE2.Vector2(normalScale, normalScale), roughnessMap: s.roughnessMap, aoMap: null, roughness: 1, metalness: 0 });
}

// fire-kit/FireNoise.ts
import * as THREE3 from "three";
var SIZE = 64;
var HASH_GLSL = (
  /* glsl */
  `
uint scramble(uint a) {
  a ^= a >> 16; a *= 0x7feb352du; a ^= a >> 15; a *= 0x846ca68bu;
  return a ^ (a >> 16);
}
uint hashKey(uvec3 p) { return scramble(p.x ^ (p.y * 51133u) ^ (p.z * 11396187u)); }
`
);
var NOISE_GLSL = (
  /* glsl */
  `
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
`
);
var PATTERN_FRAGMENT = (
  /* glsl */
  `
${NOISE_GLSL}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SIZE}.0;
  vec4 v = noiseAt(p, 4u) * 0.59 + noiseAt(p, 8u) * 0.28 + noiseAt(p, 16u) * 0.13;
  v.w = v.w * 0.55 + noiseAt(p, 16u).x * 0.30 + noiseAt(p, 32u).z * 0.15;
  gl_FragColor = clamp((v - 0.5) * 1.56 + 0.5, 0.0, 1.0);
}
`
);
var WEAVE_FRAGMENT = (
  /* glsl */
  `
${NOISE_GLSL}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SIZE}.0;
  vec3 q = p + 0.05 * vec3(flow(p + 0.19, 4u), 0.0, flow(p + 0.57, 4u));
  float ridge = (1.0 - abs(flow(q, 4u)) * 2.3) * 0.52 + (1.0 - abs(flow(q + 0.31, 8u)) * 2.3) * 0.31
    + (1.0 - abs(flow(q + 0.67, 16u)) * 2.3) * 0.17;
  gl_FragColor = clamp(vec4(puff(p), puff(fract(p + vec3(-0.018, 0.062, -0.014))),
    ridge * 1.5 - 0.36, 0.5 + flow(p + 0.43, 4u) * 0.78 + flow(p + 0.11, 8u) * 0.34), 0.0, 1.0);
}
`
);
var BLOCKS_FRAGMENT = (
  /* glsl */
  `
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
`
);
var scramble = (v) => {
  let a = v | 0;
  a ^= a >>> 16;
  a = Math.imul(a, 2146121005);
  a ^= a >>> 15;
  a = Math.imul(a, 2221713035);
  return (a ^ a >>> 16) >>> 0;
};
function channel(x, y, z, period, shift) {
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
  const at = (i, j, k) => (scramble(cx + i & m ^ Math.imul(cy + j & m, 51133) ^ Math.imul(cz + k & m, 11396187)) >>> shift & 255) / 255;
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(at(0, 0, 0), at(1, 0, 0), fx), l(at(0, 1, 0), at(1, 1, 0), fx), fy),
    l(l(at(0, 0, 1), at(1, 0, 1), fx), l(at(0, 1, 1), at(1, 1, 1), fx), fy),
    fz
  );
}
function patternAt(x, y, z, index) {
  const shift = index * 8;
  const u = x - Math.floor(x);
  const v = y - Math.floor(y);
  const w = z - Math.floor(z);
  const n = channel(u, v, w, 4, shift) * 0.59 + channel(u, v, w, 8, shift) * 0.28 + channel(u, v, w, 16, shift) * 0.13;
  return Math.min(1, Math.max(0, (n - 0.5) * 1.56 + 0.5));
}
function seededRandom(seed) {
  let state = seed | 0;
  return () => {
    state = state + 1831565813 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// firewood/Firewood.ts
function paintWood(renderer, size = 1024) {
  const bark = paintSurface(renderer, "bark", size, 2.1, 1);
  const split = paintSurface(renderer, "split", size, 1.15, 2);
  const ends = [3, 7].map((s) => paintSurface(renderer, "end", size, 1.2, s));
  const plank = paintSurface(renderer, "plank", size, 1, 4);
  const stone = paintSurface(renderer, "stone", size / 2, 1.4, 5);
  return {
    bark,
    split,
    ends,
    plank,
    stone,
    materials: {
      bark: woodMaterial(bark, "Oak bark wood"),
      split: woodMaterial(split, "Oak split wood"),
      ends: ends.map((e) => woodMaterial(e, "Oak end wood")),
      plank: woodMaterial(plank, "Plank wood"),
      stone: woodMaterial(stone, "Field stone")
    }
  };
}
function createLog(wood, o) {
  const random = seededRandom(o.seed * 97 + 5);
  const { length: L, radius: R } = o;
  const detail = THREE4.MathUtils.clamp(R / 0.085, 0.24, 1);
  const phase = random() * 6.28, taper = 0.05 + 0.1 * random(), bend = (random() - 0.5) * 0.06 * L, turn = random() * 6.28;
  const lobes = (a) => R * (1 + 0.045 * Math.sin(2 * a + phase) + 0.028 * Math.sin(3 * a + phase * 2.3) + 0.014 * Math.sin(5 * a + phase));
  const rim = (a) => [Math.cos(a) * lobes(a), Math.sin(a) * lobes(a)];
  const arcStrip = (from, to) => ({
    bark: true,
    n: Math.max(6, Math.round(Math.abs(to - from) / (Math.PI * 2) * 92 * detail)),
    at: (t) => rim(from + (to - from) * t),
    out: (t) => [Math.cos(from + (to - from) * t), Math.sin(from + (to - from) * t)],
    arc: (t) => (to - from) * t / (Math.PI * 2)
  });
  const flat = (a, b) => {
    const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]);
    return { bark: false, n: Math.round(26 * detail), at: (t) => [a[0] + d[0] * t, a[1] + d[1] * t], out: () => [d[1] / l, -d[0] / l], arc: (t) => l * t / 0.3 };
  };
  const strips = [];
  if (o.kind === "round") strips.push(arcStrip(0, Math.PI * 2));
  else {
    const open = o.kind === "half" ? Math.PI * (0.92 + 0.12 * random()) : Math.PI * (0.5 + 0.14 * random());
    const from = -open / 2, to = open / 2;
    strips.push(arcStrip(from, to));
    if (o.kind === "half") strips.push(flat(rim(to), rim(from)));
    else {
      const heart = [-0.02 * R, 0.03 * R];
      strips.push(flat(rim(to), heart), flat(heart, rim(from)));
    }
  }
  const M = Math.round(54 * detail);
  const position = [], uv = [], index = [];
  const geometry = new THREE4.BufferGeometry();
  const ends = [[], []];
  const along = (k) => {
    const t = k / M;
    return t < 0.04 ? t * 0.55 : t > 0.96 ? 1 - (1 - t) * 0.55 : t;
  };
  const start = () => position.length / 3;
  const uShift = random(), vShift = random();
  const scar = { x: 0.25 + 0.5 * random(), a: random() * 6.28, r: 0.32 + 0.2 * random() };
  for (const bark of [true, false]) {
    const first = index.length;
    for (const s of strips) {
      if (s.bark !== bark) continue;
      const base = start();
      for (let j = 0; j <= M; j++) {
        const tx = along(j), x = (tx - 0.5) * L, shrink = 1 - taper * tx;
        for (let i = 0; i <= s.n; i++) {
          const t = i / s.n;
          const [y, z] = s.at(t), [ny, nz] = s.out(t);
          const u = s.arc(t) * (bark ? 1 : 1) + uShift, v = tx * L / (bark ? 2 * Math.PI * R : 1) * (bark ? 0.9 : 1) + vShift;
          const edge = o.kind === "round" ? 1 : THREE4.MathUtils.smoothstep(Math.min(t, 1 - t), 0, 0.05);
          const h = heightAt(bark ? wood.bark : wood.split, u, v);
          let lift = bark ? (h - 0.5) * 0.27 * R : (h - 0.5) * 0.13 * R + 0.05 * R * Math.sin(tx * 9 + t * 4 + phase) * Math.sin(t * Math.PI);
          if (bark) {
            const a = Math.atan2(z, y), da = Math.atan2(Math.sin(a - scar.a), Math.cos(a - scar.a)) * 1.1, dx = (tx - scar.x) * L / R;
            const d = Math.hypot(da, dx) / scar.r;
            lift += R * 0.17 * Math.exp(-d * d * 1.6) - R * 0.1 * Math.exp(-d * d * 9);
          }
          const sag = bend * Math.sin(Math.PI * tx);
          const jag = j === 0 || j === M ? (heightAt(wood.stone, t * 2, j) - 0.5) * 0.1 * R : 0;
          const py = (y + ny * lift * edge) * shrink + sag, pz = (z + nz * lift * edge) * shrink;
          position.push(x + jag, py, pz);
          uv.push(u, v);
          if (j === 0 || j === M) ends[j === 0 ? 0 : 1].push([x + jag, py, pz]);
        }
      }
      const w = s.n + 1;
      for (let j = 0; j < M; j++) for (let i = 0; i < s.n; i++) {
        const a = base + j * w + i, b = a + 1, c = a + w, d = c + 1;
        index.push(a, b, c, c, b, d);
      }
    }
    geometry.addGroup(first, index.length - first, bark ? 0 : 1);
  }
  const K = Math.round(15 * detail);
  const surface = wood.ends[o.seed % wood.ends.length];
  const capFirst = index.length;
  ends.forEach((outline, side) => {
    const sag = 0, shrink = side ? 1 - taper : 1, cx = side ? L / 2 : -L / 2;
    const mid = outline.reduce((m, p) => [m[0] + p[1] / outline.length, m[1] + p[2] / outline.length], [0, 0]);
    const ring = [...outline].sort((p, q2) => Math.atan2(p[2] - mid[1], p[1] - mid[0]) - Math.atan2(q2[2] - mid[1], q2[1] - mid[0]));
    const n = ring.length, base = start(), c = Math.cos(turn), q = Math.sin(turn);
    for (let k = 0; k <= K; k++) for (let i = 0; i <= n; i++) {
      const p = ring[i % n], f = Math.pow(k / K, 0.85);
      const y = mid[0] + (p[1] - mid[0]) * f, z = mid[1] + (p[2] - mid[1]) * f;
      const ry = (y - sag) / (R * shrink), rz = z / (R * shrink);
      const U = 0.5 + 0.475 * (ry * c - rz * q), V = 0.5 + 0.475 * (ry * q + rz * c);
      const sink = (0.55 - heightAt(surface, U, V)) * 0.16 * R * THREE4.MathUtils.smoothstep(1 - f, 0, 0.1);
      const x = THREE4.MathUtils.lerp(cx, p[0], f * f);
      position.push(x + (side ? -1 : 1) * sink, y, z);
      uv.push(U, V);
    }
    const w = n + 1;
    for (let k = 0; k < K; k++) for (let i = 0; i < n; i++) {
      const a = base + k * w + i, b = a + 1, e = a + w, d = e + 1;
      if (side) index.push(a, e, b, b, e, d);
      else index.push(a, b, e, e, b, d);
    }
  });
  geometry.addGroup(capFirst, index.length - capFirst, 2);
  geometry.setAttribute("position", new THREE4.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE4.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  if (o.kind === "round") closeSeam(geometry, 0, strips[0].n, M);
  const mesh = new THREE4.Mesh(geometry, [wood.materials.bark, wood.materials.split, wood.materials.ends[o.seed % wood.ends.length]]);
  mesh.name = `Firewood ${o.kind}`;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function closeSeam(geometry, base, n, rows) {
  const normal = geometry.getAttribute("normal");
  const a = new THREE4.Vector3(), b = new THREE4.Vector3();
  for (let j = 0; j <= rows; j++) {
    const i = base + j * (n + 1);
    a.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, i + n)).normalize();
    normal.setXYZ(i, a.x, a.y, a.z);
    normal.setXYZ(i + n, a.x, a.y, a.z);
  }
}
function createPlank(wood, w, h, d, seed, ragged = 1) {
  const random = seededRandom(seed * 31 + 3);
  const geometry = new THREE4.BoxGeometry(w, h, d, 14, Math.max(4, Math.round(h * 34)), 3);
  const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), uv = geometry.getAttribute("uv");
  const u0 = random(), v0 = random(), flip = random() > 0.5 ? 1 : -1, lean = (random() - 0.5) * 0.02, bow = (random() - 0.5) * 0.012;
  const broken = (random() * 0.05 + 0.012) * ragged;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), t = y / h + 0.5;
    const along = Math.abs(ny) > 0.5;
    const u = (along ? x : Math.abs(nx) > 0.5 ? z + w * 0.5 : x) / 0.26 * flip + u0, v = (along ? z * 4 : y) / 1.5 + v0;
    uv.setXY(i, u, v);
    const relief = along ? 0 : (heightAt(wood.plank, u, v) - 0.56) * 0.016;
    const ex = Math.abs(x) / (w / 2), ez = Math.abs(z) / (d / 2);
    const round = 5e-3 * THREE4.MathUtils.smoothstep(ex, 0.86, 1) * THREE4.MathUtils.smoothstep(ez, 0.6, 1);
    const wander = (heightAt(wood.stone, t * 1.7 + u0, x > 0 ? 0.2 : 0.7) - 0.45) * 0.011;
    x += Math.sign(x) * (THREE4.MathUtils.smoothstep(ex, 0.6, 1) * wander - round) + nx * relief + lean * t * h * 0.4 + bow * Math.sin(t * 3.1);
    z += nz * relief - Math.sign(z) * round;
    if (t > 0.93) y -= THREE4.MathUtils.smoothstep(t, 0.93, 1) * broken * (0.4 + 1.6 * heightAt(wood.stone, x * 3.1 + v0, u0));
    p.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE4.Mesh(geometry, wood.materials.plank);
  mesh.name = "Plank";
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
var slant = (p) => [0.42 * p.x + 0.23 * p.y + 0.1 * p.z, 0.42 * p.z - 0.27 * p.y - 0.08 * p.x];
function createStone(wood, radius, seed) {
  const random = seededRandom(seed * 53 + 9);
  const geometry = new THREE4.SphereGeometry(radius, 40, 28);
  const p = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  const v = new THREE4.Vector3(), squash = new THREE4.Vector3(0.85 + 0.4 * random(), 0.6 + 0.2 * random(), 0.75 + 0.3 * random());
  const cuts = Array.from({ length: 6 }, () => ({ n: new THREE4.Vector3(random() - 0.5, random() - 0.35, random() - 0.5).normalize(), d: 0.68 + 0.2 * random() }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).divideScalar(radius);
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over * 0.82);
    }
    const k = 1 + 0.16 * (patternAt(v.x * 0.55 + seed * 0.37, v.y * 0.55, v.z * 0.55, 0) - 0.5) + 0.09 * (heightAt(wood.stone, slant(v)[0], slant(v)[1]) - 0.45);
    v.multiplyScalar(radius * k).multiply(squash);
    p.setXYZ(i, v.x, v.y, v.z);
    uv.setXY(i, ...slant(v.divideScalar(radius)));
  }
  geometry.computeVertexNormals();
  const mesh = new THREE4.Mesh(geometry, wood.materials.stone);
  mesh.rotation.y = random() * 6.28;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = "Stone";
  return mesh;
}
function mergeMeshes(meshes, materials) {
  const slots = materials.map((_, slot) => mergeGeometries(meshes.map((mesh) => {
    mesh.updateMatrix();
    const { geometry } = mesh;
    const part = geometry.clone().applyMatrix4(mesh.matrix);
    if (materials.length > 1) {
      const index = geometry.getIndex();
      const wanted = geometry.groups.filter((g) => g.materialIndex === slot);
      part.setIndex(wanted.flatMap((g) => Array.from(index.array.slice(g.start, g.start + g.count))));
    }
    part.clearGroups();
    return part;
  })));
  for (const mesh of meshes) mesh.geometry.dispose();
  const merged = new THREE4.Mesh(slots.length > 1 ? mergeGeometries(slots, true) : slots[0], materials.length > 1 ? materials : materials[0]);
  merged.castShadow = merged.receiveShadow = true;
  return merged;
}
function createCrate(wood, size, seed) {
  const parts = [];
  const board = (w, h, d, place) => {
    const m = createPlank(wood, w, h, d, seed * 40 + parts.length, 0.1);
    place(m);
    parts.push(m);
  };
  const half = size / 2, slat = size / 4 - 8e-3, thick = size * 0.035;
  for (let side = 0; side < 4; side++) {
    const turn = new THREE4.Matrix4().makeRotationY(side * Math.PI / 2);
    const at = (x, y, z, roll) => (m) => {
      m.applyMatrix4(new THREE4.Matrix4().makeRotationZ(roll).setPosition(x, y, z).premultiply(turn));
    };
    for (let i = 0; i < 4; i++) board(slat, size * 0.97, thick, at(0, (i + 0.5) * (size / 4), half - thick * 1.5, Math.PI / 2));
    for (const x of [-1, 1]) board(size * 0.12, size, thick, at(x * (half - size * 0.06), half, half - thick * 0.5, 0));
    board(size * 0.11, size * 1.05, thick, at(0, half, half - thick * 0.5, side % 2 ? 0.78 : -0.78));
  }
  for (let i = 0; i < 4; i++) {
    board(slat, size * 0.96, thick, (m) => {
      m.rotation.set(Math.PI / 2, 0, 0);
      m.position.set((i - 1.5) * (size / 4), size - thick * 0.5, 0);
    });
  }
  const crate = mergeMeshes(parts, [wood.materials.plank]);
  crate.name = "Wooden crate";
  return crate;
}
function createHearth(wood) {
  const g = new THREE4.Group();
  g.name = "Firewood stack";
  const put = (kind, length, radius, seed, x, y, z, yaw, roll, pitch = 0) => {
    const log = createLog(wood, { kind, length, radius, seed });
    log.rotation.set(roll, yaw, pitch, "YZX");
    log.position.set(x, y, z);
    g.add(log);
  };
  put("round", 1.16, 0.1, 1, 0.02, 0.098, 0.27, 0.05, 0.4);
  put("half", 1.1, 0.118, 2, -0.04, 0.062, -0.26, -0.06, Math.PI / 2 + 0.05);
  put("quarter", 1.02, 0.15, 3, -0.27, 0.232, 0, 1.5, 2.25);
  put("round", 0.98, 0.074, 4, 0.03, 0.25, 0.02, 1.66, 1.2);
  put("half", 1, 0.105, 5, 0.31, 0.24, -0.01, 1.47, -0.35);
  put("quarter", 0.98, 0.135, 6, 0, 0.385, 0.17, 0.1, 1.9);
  put("round", 1.02, 0.082, 7, -0.03, 0.392, -0.15, -0.13, 2);
  put("half", 0.74, 0.066, 8, 0.05, 0.52, 0, 0.85, 0.7, 0.05);
  const thin = seededRandom(77);
  const logs = g.children.length;
  for (let i = 0; i < 9; i++) put(i % 3 ? "round" : "quarter", 0.42 + 0.25 * thin(), 0.013 + 0.01 * thin(), 20 + i, (thin() - 0.5) * 0.34, 0.03 + 0.1 * thin(), (thin() - 0.5) * 0.26, thin() * 3.14, thin() * 6.28, (thin() - 0.5) * 0.35);
  const sticks = g.children.slice(logs);
  const kindling = mergeMeshes(sticks, [wood.materials.bark, wood.materials.split, wood.materials.ends[0]]);
  kindling.name = "Firewood kindling";
  g.remove(...sticks);
  g.add(kindling);
  return g;
}
function createFence(wood) {
  const g = new THREE4.Group();
  g.name = "Board fence";
  const random = seededRandom(5);
  let x = -1.26;
  for (let i = 0; x < 1.24; i++) {
    const w = 0.2 + 0.09 * random(), h = 2.02 + 0.16 * (random() - 0.3);
    const board = createPlank(wood, w, h, 0.032, i + 1);
    board.position.set(x + w / 2, h / 2 + 0.02, 0.012 * (random() - 0.5));
    board.rotation.z = (random() - 0.5) * 0.018;
    g.add(board);
    x += w + 6e-3 + 0.012 * random();
  }
  for (const [y, seed] of [[0.46, 31], [1.58, 32]]) {
    const rail = createPlank(wood, 0.115, 2.66, 0.055, seed, 0.3);
    rail.rotation.z = Math.PI / 2 + (random() - 0.5) * 0.01;
    rail.position.set(0, y, 0.046);
    g.add(rail);
  }
  for (const px of [-1.36, 1.36]) {
    const post = createPlank(wood, 0.13, 2.3, 0.13, px > 0 ? 41 : 42, 0.5);
    post.position.set(px, 1.15, 0.01);
    g.add(post);
  }
  return g;
}
export {
  createCrate,
  createFence,
  createHearth,
  createLog,
  createPlank,
  createStone,
  paintSurface,
  paintWood,
  woodMaterial
};
