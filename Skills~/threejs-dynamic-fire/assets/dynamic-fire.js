// Dynamic Fire for three.js. Built from assets/fire-kit/*.ts. Edit those, not this file. MIT, Genesis Frameworks.

// fire-kit/FireSystem.ts
import * as THREE9 from "three";

// fire-kit/DynamicFire.ts
import * as THREE6 from "three";

// fire-kit/FireChar.ts
import * as THREE from "three";

// fire-kit/FireShaders.ts
var MAX_FRONTS = 4;
var JETS = 6;
var FRONT_GLSL = (
  /* glsl */
  `
#define FIRE_FRONTS ${MAX_FRONTS}
uniform highp sampler3D uPattern;
uniform vec4 uFronts[FIRE_FRONTS];     // contact point, metres the front has come
uniform vec4 uFrontState[FIRE_FRONTS]; // 1 / width of the burning band, flame, char, glow
uniform int uFrontCount;
uniform vec3 uRise;                    // up when the fire started, leaned by the wind
uniform float uSize, uFireTime, uSustain;
uniform vec4 uPiece;                   // seed of this piece, how slowly it catches
uniform vec3 uMiddle, uHalf, uAlong;
uniform vec4 uHem; // centre and radius of a patch at rest, 0 for a whole object

struct Skin {
  vec3 grain;   // metres on the piece, stretched along the climb
  vec3 normal;
  float edge;   // 1 along the corner edges of planks, posts and boxes
};
Skin skinAt(vec3 grain, vec3 normal) {
  Skin s;
  s.grain = grain - uAlong * (dot(grain, uAlong) * 0.74);
  s.normal = normal;
  vec3 q = abs(grain - uMiddle) / max(uHalf, vec3(1e-4));
  float second = max(min(q.x, q.y), min(max(q.x, q.y), q.z));
  s.edge = smoothstep(0.72, 0.98, second);
  return s;
}
// Metres a flame has to travel from a contact to this point. It runs up, creeps sideways and
// hardly goes down. Keep in step with route() in FireSurface.ts.
float route(vec3 rest, vec3 from) {
  vec3 d = rest - from;
  float up = dot(d, uRise);
  float side = length(d - up * uRise);
  float fan = 0.58 + 0.30 * clamp(up / (side + 0.35 * uSize), 0.0, 1.0);
  return length(vec2(up > 0.0 ? up : -up * 2.3, side / fan));
}
// A large wall has more tongues than a small crate, and each of them is wider.
float streaks() { return 1.75 * pow(max(0.02, uSize), -0.6); }
// The grain of the surface splits the front into tongues. Flat tops burn slowly, undersides and edges fast.
float drag(Skin s) {
  vec3 p = s.grain * streaks() + uPiece.xyz;
  vec4 broad = textureLod(uPattern, p, 0.0);
  vec4 fine = textureLod(uPattern, p * 2.7 + broad.yzx * 0.3, 0.0);
  float facing = 1.0 + 0.16 * clamp(s.normal.y, 0.0, 1.0) - 0.12 * clamp(-s.normal.y, 0.0, 1.0) - 0.20 * s.edge;
  return facing * uPiece.w * (0.32 + 1.34 * (broad.x * 0.64 + fine.y * 0.36));
}
// How far front k has passed, in widths of the burning band. Negative is unburnt.
float passed(int k, vec3 rest, float slow) {
  return (uFronts[k].w - route(rest, uFronts[k].xyz) * slow) * uFrontState[k].x;
}
// A piece cut out of a lawn burns to a ragged edge inside its border, never to the cut itself.
float hem(vec3 rest) {
  if (uHem.w <= 0.0) return 1.0;
  vec3 n = textureLod(uPattern, (rest - uHem.xyz) / uHem.w * 0.43 + uPiece.xyz, 0.0).xyz;
  return 1.0 + 40.0 * pow(smoothstep(0.52, 1.0, length(rest - uHem.xyz) / uHem.w + 0.55 * (n.x - 0.5) + 0.25 * (n.y - 0.5)), 2.0);
}
// Separate pockets that go on burning once the front has gone. They wander over a few seconds.
float pockets(Skin s) {
  vec3 p = s.grain * streaks() + uPiece.yzx;
  vec4 a = textureLod(uPattern, p * 1.1 + vec3(0.021, -0.034, 0.017) * uFireTime, 0.0);
  vec4 b = textureLod(uPattern, p * 2.9 + a.zxy * 0.35 - vec3(0.03, 0.05, -0.04) * uFireTime, 0.0);
  float n = a.w * 0.5 + a.y * 0.2 + b.x * 0.3 + 0.05 * s.edge + 0.03 * clamp(-s.normal.y, 0.0, 1.0);
  return smoothstep(0.47 - 0.14 * uSustain, 0.57 - 0.14 * uSustain, n);
}
// Strength of the flame that leaves this point: brightest at the front, then pockets, then coals.
float flaming(float front, float pocket) {
  float lead = smoothstep(0.0, 0.10, front) * (1.0 - smoothstep(0.5, 1.15, front));
  return max(lead, pocket * 0.88 * smoothstep(0.02, 0.3, front));
}
`
);
var HEAD = (
  /* glsl */
  `
precision highp float;
precision highp int;
precision highp sampler3D;
`
);
var SOURCE_VERTEX = (
  /* glsl */
  `
precision highp sampler3D;
${FRONT_GLSL}
uniform mat4 uRest;
uniform mat3 uRestNormal;
uniform vec3 uScale, uLower, uExtent, uGrid;
uniform float uHeight, uTiles, uYield, uSoot;
#ifdef FIRE_SKINNED
attribute vec4 skinIndex;
attribute vec4 skinWeight;
uniform highp sampler2D uBones;
uniform mat4 uBind, uBindInverse;
mat4 bone(float i) {
  int w = textureSize(uBones, 0).x, j = int(i) * 4;
  ivec2 at = ivec2(j % w, j / w);
  return mat4(texelFetch(uBones, at, 0), texelFetch(uBones, at + ivec2(1, 0), 0),
    texelFetch(uBones, at + ivec2(2, 0), 0), texelFetch(uBones, at + ivec2(3, 0), 0));
}
#endif
varying vec3 vFuel;
void main() {
  vFuel = vec3(0.0);
  gl_PointSize = 1.0;
  gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
  vec4 local = vec4(position, 1.0);
  vec3 facing = normal;
  #ifdef FIRE_SKINNED
    mat4 m = bone(skinIndex.x) * skinWeight.x + bone(skinIndex.y) * skinWeight.y
      + bone(skinIndex.z) * skinWeight.z + bone(skinIndex.w) * skinWeight.w;
    m = uBindInverse * m * uBind;
    local = m * local;
    facing = mat3(m) * facing;
  #endif
  vec3 world = (modelMatrix * local).xyz;
  vec3 n = normalize(mat3(modelMatrix) * facing + 1e-6);
  vec3 rest = (uRest * vec4(position, 1.0)).xyz;
  Skin s = skinAt(position * uScale, normalize(uRestNormal * normal + 1e-6));
  float slow = drag(s) * hem(rest);
  float pocket = pockets(s);
  float flame = 0.0, steam = 0.0;
  for (int k = 0; k < FIRE_FRONTS; k++) {
    if (k >= uFrontCount) break;
    float life = uFrontState[k].y;
    if (life <= 0.0) continue;
    float front = passed(k, rest, slow);
    if (front <= 0.0) continue;
    float f = flaming(front, pocket);
    flame = max(flame, f * life);
    // A quenched bed gives off smoke after it has stopped feeding the flame.
    steam = max(steam, f * (1.0 - life) * clamp(life * 4.0 + 0.25, 0.0, 1.0));
  }
  flame *= uYield; steam *= uYield;
  if (max(flame, steam) <= 0.01) return;
  vec3 q = (world - uLower) / uExtent;
  float share = 1.0;
  if (gl_InstanceID > 0) {
    // Gas escapes the open side of an upright face before it rolls up. Horizontal decks stay flat.
    if (dot(n.xz, n.xz) <= 0.45) return;
    vec3 p = (q - 0.5) * uExtent / uHeight;
    vec4 pulse = textureLod(uPattern, p * 0.51 - vec3(-0.06, 0.19, 0.067) * uFireTime, 0.0);
    float jet = smoothstep(0.32, 0.73, pulse.x * 0.68 + pulse.z * 0.32);
    vec3 lift = vec3(n.x, 0.42 + (pulse.w - 0.5), n.z);
    // Scatter the gas along the jet and let it thin out, or the rows of samples show in the air.
    float away = (float(gl_InstanceID) - fract(float(gl_VertexID) * 0.61803 + float(gl_InstanceID) * 0.37)) / ${JETS}.0;
    lift.y += 0.5 * (fract(float(gl_VertexID) * 0.75488 + float(gl_InstanceID) * 0.57) - 0.5) * away;
    q += lift * ((0.046 + 0.174 * jet) * flame * uHeight * away) / uExtent;
    share = (0.42 + 0.58 * jet) * (1.0 - away * away);
    steam = 0.0;
  }
  if (any(lessThanEqual(q, vec3(0.0))) || any(greaterThanEqual(q, vec3(1.0)))) return;
  ivec3 cell = ivec3(q * uGrid);
  int tiles = int(uTiles);
  ivec3 grid = ivec3(uGrid);
  vec2 texel = vec2(ivec2(cell.z % tiles, cell.z / tiles) * grid.xy + cell.xy) + 0.5;
  gl_Position = vec4(texel / (uTiles * uGrid.xy) * 2.0 - 1.0, 0.0, 1.0);
  vFuel = vec3(flame * share, uSoot * 0.5, steam);
}
`
);
var SOURCE_FRAGMENT = (
  /* glsl */
  `
varying vec3 vFuel;
void main() { gl_FragColor = vec4(vFuel, 1.0); }
`
);
var GRID_GLSL = (
  /* glsl */
  `
${HEAD}
uniform float uSlice;
uniform vec3 uGrid, uLower, uExtent, uPriorLower, uPriorExtent, uAnchor, uDrift;
uniform float uHeight, uTurbulence;
bool within(vec3 uv) { return all(greaterThan(uv, vec3(0.0))) && all(lessThan(uv, vec3(1.0))); }
`
);
var TRANSPORT_FRAGMENT = (
  /* glsl */
  `
${GRID_GLSL}
uniform float uDt, uHistory, uTime, uHeat, uTiles;
uniform sampler3D uPrevious, uPattern;
uniform sampler2D uSource;
vec3 past(vec3 uv) { return (uLower + uv * uExtent - uPriorLower) / uPriorExtent; }
vec3 sourceAt(ivec3 p) {
  int tiles = int(uTiles);
  return texelFetch(uSource, ivec2(p.z % tiles, p.z / tiles) * ivec2(uGrid.xy) + p.xy, 0).rgb;
}
void main() {
  float dt = uDt, t = uTime;
  // A fire that has just caught is small: its flames are short, close to the fuel and do not go out between puffs.
  float young = 1.0 - smoothstep(0.06, 0.52, uHeat);
  vec3 i = vec3(floor(gl_FragCoord.xy), uSlice);
  vec3 uv = (i + 0.5) / uGrid;
  vec3 world = uLower + uv * uExtent;
  // Eddies belong to the air, not to the box around a moving object.
  vec3 meters = (world - uAnchor) / uHeight;
  vec3 centred = (uv - 0.5) * uExtent / uHeight;
  vec3 was = past(uv);
  vec3 local = sourceAt(ivec3(i));
  vec4 center = uHistory > 0.0 && within(was) ? textureLod(uPrevious, was, 0.0) : vec4(0.0);
  vec3 q = meters * 0.79 - vec3(0.013, 0.53, -0.033) * t;
  vec4 eddy = textureLod(uPattern, q, 0.0) - 0.5;
  vec4 ripple = textureLod(uPattern, q * 1.83 - vec3(0.12, 0.11, 0.03) * t + eddy.yzx * 0.16, 0.0) - 0.5;
  vec3 lobe = textureLod(uPattern, meters * 0.41 - vec3(0.02, 0.195, 0.061) * t, 0.0).xyz - 0.5;
  vec3 swirl = (eddy.xyz + 0.47 * ripple.zxy + 0.69 * lobe.zxy) * uTurbulence * (1.0 - 0.68 * young);
  vec3 wind = uDrift / uHeight;
  vec3 velocity = wind;
  // Hot boundary layers push out from the fuel before buoyancy takes over.
  vec2 outside = vec2(0.0);
  if (uHistory > 0.0 && center.x + center.y + center.z > 0.006) {
    vec2 pitch = 1.0 / uGrid.xz;
    vec2 gx = textureLod(uPrevious, was - vec3(pitch.x, 0.0, 0.0), 0.0).xy - textureLod(uPrevious, was + vec3(pitch.x, 0.0, 0.0), 0.0).xy;
    vec2 gz = textureLod(uPrevious, was - vec3(0.0, 0.0, pitch.y), 0.0).xy - textureLod(uPrevious, was + vec3(0.0, 0.0, pitch.y), 0.0).xy;
    velocity.xz += vec2(gx.x, gz.x) * 0.57;
    outside = vec2(gx.y, gz.y);
  }
  float billow = clamp(center.y * 2.8, 0.0, 1.0);
  velocity.xz += swirl.xz * (1.24 + 0.63 * billow);
  velocity.xz += vec2(-lobe.z, lobe.x) * (0.69 + 0.36 * billow) * uTurbulence * (1.0 - 0.8 * young);
  velocity.y += 0.92 + 0.68 * center.x + 0.25 * billow + swirl.y * 1.14;
  velocity.y = max(0.28, velocity.y);
  vec3 delta = dt * uHeight * velocity / uExtent;
  vec3 from = past(uv - delta);
  vec4 v = uHistory > 0.0 && within(from) ? textureLod(uPrevious, from, 0.0) : vec4(0.0);

  // A thin surface can lie between the backtraced point and this cell.
  vec3 feed = local;
  for (int j = 1; j <= 3; ++j) {
    vec3 p = floor((uv - delta * (float(j) / 3.0)) * uGrid);
    if (all(greaterThanEqual(p, vec3(0.0))) && all(lessThan(p, uGrid))) feed = max(feed, sourceAt(ivec3(p)));
  }
  float fuel = feed.x, soot = feed.y * 2.0, steam = feed.z;
  // Keep pockets of spent and unlit fuel among the updrafts.
  vec3 bed = meters * vec3(0.82, 0.38, 0.82) + vec3(0.024, -0.197, 0.008) * t + ripple.yzx * 0.09;
  vec4 pores = textureLod(uPattern, bed, 0.0) - 0.5;
  float energy = 0.478 + pores.x * 1.32 + eddy.x * 0.66 + ripple.w * 0.59 + ripple.y * 0.24 + lobe.y * 0.52;
  energy = max(energy, young * (0.74 + 0.55 * ripple.w + 0.3 * pores.x));
  // Expose the first licking flames even when only a small patch has ignited.
  float supply = fuel * mix(0.31 + 0.69 * sqrt(uHeat), 0.94, 0.8 * young) * (0.12 + 0.90 * smoothstep(0.19, 0.82, energy));
  if (local.x + local.z == 0.0 && uHistory > 0.0 && v.x + v.y > 0.001) {
    // Entrain hot gas from the two sides of the curl. A thin upright face
    // otherwise reads as a flat image when the wind runs parallel to it.
    vec2 offset = (0.5 + abs(swirl.xz)) * 1.52 / uGrid.xz;
    offset.y *= sign(eddy.x);
    vec4 side = max(textureLod(uPrevious, from + vec3(offset.x, 0.0, offset.y), 0.0),
                    textureLod(uPrevious, from - vec3(offset.x, 0.0, offset.y), 0.0));
    // Taps half a cell away cannot see a pattern that alternates from cell to cell, and wash it out.
    vec3 nudge = vec3(0.5, 0.0, 0.5) / uGrid;
    vec4 calm = 0.5 * (textureLod(uPrevious, from + nudge, 0.0) + textureLod(uPrevious, from - nudge, 0.0));
    v = mix(max(v, side * min(0.87, 0.68 + dt * 4.6) * (1.0 - 0.3 * young)), calm, 0.3);
  }
  float temp = max(v.x - dt * (0.94 + eddy.z * 0.75 + ripple.y * 0.53) * (1.0 + 1.5 * young), supply);
  float cool = clamp((v.x - 0.025) * 4.0, 0.0, 1.0) * clamp(1.2 - v.x, 0.0, 1.0);
  // Hot gas, rising carbon and pale entrained ash travel separately. The core rises fast. Its
  // cooler shell expands and rolls the other way.
  float advected = 0.0, halo = 0.0;
  if (uHistory > 0.0) {
    vec2 radial = centred.xz * inversesqrt(0.033 + dot(centred.xz, centred.xz));
    vec2 turn = vec2(-radial.y, radial.x) * uTurbulence;
    vec3 up = mix(wind, velocity, 0.74);
    up.xz += turn * (0.155 + 0.25 * eddy.z);
    up.y += 0.16 + 0.14 * center.y;
    vec3 back = past(uv - up * (dt * uHeight) / uExtent);
    if (within(back)) advected = mix(v.y, textureLod(uPrevious, back, 0.0).y, 0.90);
    vec3 drift = mix(wind, velocity, 0.43);
    drift.y += 0.14 + ripple.g * 0.31 + lobe.y * 0.38;
    drift.xz += radial * 0.16 + outside * 0.47 - turn * (0.23 + 0.21 * lobe.x);
    drift.xz += vec2(lobe.z, -lobe.x) * 0.77 * uTurbulence;
    vec3 rolled = past(uv - drift * (dt * uHeight) / uExtent);
    if (within(rolled)) halo = textureLod(uPrevious, rolled, 0.0).z;
  }
  float smoke = max(0.0, advected * (1.0 - dt * 0.405) - 0.014 * dt);
  smoke += dt * (cool * 1.85 + supply * 0.24) * (1.12 + eddy.w * 1.31) * max(v.w, soot);
  // Cooler, oxygen-starved pockets release soot even between very hot tongues.
  float rich = (1.0 - smoothstep(0.17, 0.64, energy)) * fuel;
  float envelope = max(smoke, (supply * 0.146 + rich * 0.19 + steam * 0.42) * soot);
  // Release ash where ambient air mixes into a hot pocket.
  float churn = smoothstep(0.022, 0.21, envelope) * (1.0 - smoothstep(0.23, 0.84, envelope));
  float peeling = clamp(length(outside) * 2.42 + (0.41 + 0.71 * pores.w), 0.0, 1.0);
  halo = max(0.0, halo * (1.0 - dt * 1.26) - 0.038 * dt);
  halo += dt * (churn * peeling * 0.63 + 0.097 * cool * max(soot, v.w));
  // Eat into the gas at the walls of the box with the same noise, or smoke shows them as planes.
  vec3 edge = clamp((min(uv, 1.0 - uv) - 0.055 * clamp(pores.yzw + 0.5, 0.0, 1.0)) * 11.0, 0.0, 1.0);
  float fade = edge.x * clamp((1.0 - uv.y - 0.10 * clamp(pores.x + 0.5, 0.0, 1.0)) * 8.0, 0.0, 1.0) * edge.z;
  gl_FragColor = vec4(temp * fade, min(1.5, envelope) * fade, min(0.78, halo) * fade, max(soot, v.w * (1.0 - 0.32 * dt)));
}
`
);
var SHINE_FRAGMENT = (
  /* glsl */
  `
${GRID_GLSL}
uniform sampler3D uPrevious;
void main() {
  vec3 uv = (vec3(floor(gl_FragCoord.xy), uSlice) + 0.5) * 2.0 / uGrid;
  vec3 probe = uHeight / uExtent;
  float above = 0.0, reach = 0.05;
  for (int k = 0; k < 7; k++) {
    vec3 at = uv + vec3(-0.22, 1.0, 0.14) * reach * probe;
    if (at.y > 1.0) break;
    vec4 gas = textureLod(uPrevious, at, 0.0);
    float pace = 0.055 + 0.024 * float(k);
    above += (gas.y * 3.1 + gas.z * 1.6) * pace;
    reach += pace;
  }
  float glow = 0.0;
  for (int j = 0; j < 14; j++) {
    // Two rings of directions, more of them downward because smoke sits above its fire.
    float turn = float(j) * 2.3999, drop = 0.34 - 1.28 * ((float(j) + 0.5) / 14.0);
    float level = sqrt(1.0 - drop * drop * 0.9);
    bool near = (j & 1) == 1;
    vec4 gas = textureLod(uPrevious, uv + vec3(cos(turn) * level, drop, sin(turn) * level) * (near ? 0.17 : 0.38) * probe, 0.0);
    glow += smoothstep(0.12, 0.8, gas.x) * exp2(-1.4 * gas.y) * (near ? 1.25 : 0.75);
  }
  gl_FragColor = vec4(exp2(-above * 2.9), glow / 14.0, 0.0, 1.0);
}
`
);
var PRESENT_FRAGMENT = (
  /* glsl */
  `
${GRID_GLSL}
uniform sampler3D uPrevious, uLatest;
uniform vec3 uLatestLower, uLatestExtent;
uniform float uInterval, uPart;
void main() {
  vec3 uv = (vec3(floor(gl_FragCoord.xy), uSlice) + 0.5) / uGrid;
  vec3 world = uLower + uv * uExtent;
  vec3 a = (world - uPriorLower) / uPriorExtent, b = (world - uLatestLower) / uLatestExtent;
  vec4 older = within(a) ? textureLod(uPrevious, a, 0.0) : vec4(0.0);
  vec4 newer = within(b) ? textureLod(uLatest, b, 0.0) : vec4(0.0);
  float hot = max(older.x, newer.x);
  vec3 lift = (uDrift + vec3(0.0, (0.72 + 0.6 * hot) * uHeight, 0.0)) * uInterval
    * clamp((older.x + older.y + newer.x + newer.y) * 4.0, 0.0, 1.0);
  a -= lift * uPart / uPriorExtent;
  b += lift * (1.0 - uPart) / uLatestExtent;
  older = within(a) ? textureLod(uPrevious, a, 0.0) : vec4(0.0);
  newer = within(b) ? textureLod(uLatest, b, 0.0) : vec4(0.0);
  gl_FragColor = mix(older, newer, uPart);
}
`
);
var COLUMN_FRAGMENT = (
  /* glsl */
  `
${GRID_GLSL}
uniform sampler3D uState;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 2;
  int deep = int(uGrid.z), first = 255, last = 0;
  for (int z = 0; z < deep; z += 2) {
    vec4 gas = texelFetch(uState, ivec3(at, z), 0);
    if (gas.x > 0.03 || gas.y + gas.z > 0.06) { first = min(first, z); last = max(last, z); }
  }
  gl_FragColor = vec4(float(first) / 255.0, float(last) / 255.0, 0.0, 1.0);
}
`
);
var SPAN_FRAGMENT = (
  /* glsl */
  `
${GRID_GLSL}
uniform sampler2D uColumns;
void main() {
  ivec2 size = ivec2(uGrid.xy) / 2;
  ivec3 low = ivec3(255), high = ivec3(0);
  for (int y = 0; y < size.y; y++) for (int x = 0; x < size.x; x++) {
    ivec2 c = ivec2(texelFetch(uColumns, ivec2(x, y), 0).xy * 255.0 + 0.5);
    if (c.x > c.y) continue;
    low = min(low, ivec3(x * 2, y * 2, c.x));
    high = max(high, ivec3(x * 2, y * 2, c.y));
  }
  gl_FragColor = vec4(vec3(gl_FragCoord.x < 1.0 ? low : high) / 255.0, 1.0);
}
`
);
var BODY_VERTEX = (
  /* glsl */
  `
uniform vec3 uGrid, uLower, uExtent;
uniform sampler2D uSpan;
varying vec3 vWorld;
flat varying vec3 vLow;
flat varying vec3 vHigh;
void main() {
  vec3 first = texelFetch(uSpan, ivec2(0, 0), 0).xyz * 255.0, last = texelFetch(uSpan, ivec2(1, 0), 0).xyz * 255.0;
  vLow = clamp((first - 2.0) / uGrid, 0.0, 1.0);
  vHigh = clamp((last + 4.0) / uGrid, 0.0, 1.0);
  vWorld = uLower + mix(vLow, vHigh, clamp(position + 0.5, 0.0, 1.0)) * uExtent;
  gl_Position = any(lessThan(last, first)) ? vec4(-2.0, -2.0, 0.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`
);
var BODY_FRAGMENT = (
  /* glsl */
  `
${HEAD}
uniform vec3 uGrid, uLower, uExtent, uAnchor, uTint, uSky;
uniform float uHeight, uTime, uTurbulence, uLayers, uPixel, uNear, uOrtho, uNearSmokeFade;
uniform vec4 uLook; // flames, smoke, unused, glow
uniform sampler3D uState, uShade, uPattern, uWeave;
uniform sampler2D uSceneDepth; // view distance of the opaque scene in metres
uniform vec2 uResolution;
uniform vec3 uForward;
uniform vec4 uFog; // colour, and its mode in w: 0 none, 1 linear, 2 exponential
uniform vec2 uFogRange;
varying vec3 vWorld;
flat varying vec3 vLow;
flat varying vec3 vHigh;

// Colour of soot by how much of it glows along the ray: thin edges red, the core pale.
vec3 radiance(float glow, float heat) {
  const vec3 red = vec3(0.80, 0.075, 0.006), orange = vec3(2.1, 0.43, 0.036);
  const vec3 gold = vec3(3.3, 1.18, 0.17), white = vec3(5.0, 2.9, 1.05);
  float k = glow * mix(0.48, 1.16, heat);
  vec3 c = mix(red, orange, smoothstep(0.04, 0.40, k));
  c = mix(c, gold, smoothstep(0.34, 0.98, k));
  return mix(c, white, smoothstep(0.96, 1.75, k));
}
float airAt(vec3 world) {
  float d = dot(world - cameraPosition, uForward);
  if (uFog.w < 0.5) return 1.0;
  if (uFog.w < 1.5) return clamp((uFogRange.y - d) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  return exp(-uFogRange.x * uFogRange.x * d * d);
}
void main() {
  vec3 eye = cameraPosition, dir = normalize(vWorld - eye);
  if (uOrtho > 0.5) { dir = uForward; eye = vWorld - dir * dot(dir, vWorld - eye); }
  float size = uHeight;
  vec3 inv = 1.0 / mix(dir, vec3(1e-6), 1.0 - step(vec3(1e-6), abs(dir)));
  vec3 a = (uLower + vLow * uExtent - eye) * inv, b = (uLower + vHigh * uExtent - eye) * inv;
  vec3 nearT = min(a, b), farT = max(a, b);
  float t0 = max(uNear, max(nearT.x, max(nearT.y, nearT.z)));
  float t1 = min(farT.x, min(farT.y, farT.z));
  float scene = texture(uSceneDepth, gl_FragCoord.xy / uResolution).r / max(0.001, dot(uForward, dir));
  t1 = min(t1, scene);
  if (t1 <= t0) discard;

  // Spend the steps where there is gas: long strides through clear air, short ones in flame.
  float fine = max((t1 - t0) / uLayers, 0.009 * size);
  // A grid-free offset hides the slices. Fine detail below is never thinner than a step,
  // so the offset itself does not show as a pattern.
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  #ifdef FIRE_FINE
    float walk = t0 + fine * (0.25 + 0.5 * grain);
  #else
    float walk = t0 + fine * (0.38 + 0.24 * grain);
  #endif
  float first = t1;
  float trans = 1.0, glow = 0.0, heatSum = 0.0, clearSmoke = 0.0;
  vec3 lit = vec3(0.0);
  float time = uTime;
  // Squeeze the detail along the ray to what a step can resolve. Across the ray it stays sharp.
  float narrow = clamp(0.055 * size / fine, 0.0, 1.0);
  vec3 shrink = dir * (1.0 - 0.28 * narrow);
  float mid = dot(uAnchor - eye, dir);
  int budget = int(uLayers * 1.25);
  for (int j = 0; j < budget && walk < t1; ++j) {
    vec3 world = eye + walk * dir;
    vec3 uv = (world - uLower) / uExtent;
    vec4 v = textureLod(uState, uv, 0.0);
    // Thinner smoke than this disappears in the hollows of its noise.
    if (v.x < 0.03 && v.y + v.z < 0.07) { walk += fine * 1.9; continue; }
    float stride = fine * (v.x > 0.06 ? 0.85 : 1.6);
    float dt = min(stride, t1 - walk + 0.3 * stride) / size;
    vec3 p = (world - uAnchor) / size;
    vec3 thin = p - shrink * ((walk - mid) / size);

    // The air folds the flame more the further it has come from the fuel.
    vec3 drift = mix(p, thin, 0.75) * vec3(0.82, 0.55, 0.82) - vec3(-0.03, 0.60, 0.02) * time;
    vec4 warp = textureLod(uPattern, drift, 0.0) - 0.5;
    float loose = clamp(1.1 - v.x, 0.0, 1.0);
    vec3 bend = (warp.xyz * vec3(1.0, 0.5, 1.0)) * (0.06 + 0.20 * loose) * uTurbulence;
    vec4 gas = textureLod(uState, clamp(uv + bend * size / uExtent, 0.0, 1.0), 0.0);

    float body = 0.0, heat = gas.x;
    if (max(v.x, gas.x) > 0.05) {
      // Long strands that scroll with the updraft. Two scales, the smaller carried by the larger.
      vec3 q = thin + warp.yzx * (0.10 + 0.10 * loose) * uTurbulence;
      vec3 strand = q * vec3(1.55, 0.50, 1.55) - vec3(0.0, 0.98, 0.0) * time;
      vec4 wide = textureLod(uWeave, strand, 0.0);
      vec3 tip = q * vec3(3.9, 1.32, 3.9) + (wide.wxz - 0.5) * 0.34 - vec3(0.05, 2.15, -0.04) * time;
      vec4 slim = textureLod(uWeave, tip, 0.0);
      float weft = wide.z * 0.60 + slim.z * 0.40;
      #ifdef FIRE_FINE
        // A third, thinner set of threads for the eye at arm's length. It fades before it can shimmer.
        float near = 1.0 - smoothstep(0.0022, 0.0052, uPixel * mix(walk, 1.0, uOrtho) / size);
        if (near > 0.0) {
          vec3 thread = q * vec3(9.1, 2.9, 9.1) + (slim.wxz - 0.5) * 0.42 - vec3(0.02, 4.1, 0.05) * time;
          weft += (textureLod(uWeave, thread, 0.0).z - 0.5) * 0.30 * near;
        }
      #endif
      // Cool gas survives only in the strands, so the top splits into tongues and the tongues taper.
      float bite = mix(0.20, 1.02, smoothstep(1.0, 0.18, heat));
      float h = heat * 1.12 - (1.0 - weft) * bite + 0.10 * (wide.w - 0.5);
      body = smoothstep(0.03, 0.34, h) * (0.22 + 1.75 * weft * weft * weft);
      heat = clamp(heat + 0.25 * (weft - 0.5), 0.0, 1.0);
    }
    float flame = body * uLook.x * 5.6;
    float amber = max(0.0, mix(v.x, gas.x, 0.6) - 0.07) * uLook.w;

    float extinction = 0.0;
    vec3 scatter = vec3(0.0);
    if (uLook.y > 0.001 && max(v.y + v.z, gas.y + gas.z) > 0.07) {
      float soot = mix(v.y, gas.y, 0.7), ash = mix(v.z, gas.z, 0.5);
      // Billows roll outward: the noise climbs slower than the gas and turns over on itself.
      vec3 roll = p + warp.zxy * 0.30 * uTurbulence;
      vec4 big = textureLod(uWeave, roll * vec3(0.78, 0.68, 0.78) - vec3(0.02, 0.33, -0.015) * time, 0.0);
      vec4 small = textureLod(uWeave, roll * vec3(2.3, 2.0, 2.3) + (big.wxy - 0.5) * 0.34 - vec3(0.05, 0.84, 0.03) * time, 0.0);
      float billow = big.x * 0.64 + small.x * 0.36;
      float lifted = big.y * 0.64 + small.y * 0.36;
      float rim = min(min(uv.x, 1.0 - uv.x), min(uv.z, 1.0 - uv.z));
      float edge = smoothstep(0.01, 0.20, rim + 0.12 * (big.w - 0.5)) * (1.0 - smoothstep(0.48, 0.97, uv.y + 0.30 * (big.w - 0.5)));
      // Hollow out the thin parts first. What is left are puffs with a soft skin.
      // Close to the flame the carbon still burns. It turns dark on its way up.
      float mass = soot * 1.05 * (1.0 - 0.55 * clamp(gas.x * 1.5, 0.0, 1.0)) + ash * 1.15;
      float hole = (1.0 - billow) * mix(0.82, 0.56, clamp(mass * 1.2, 0.0, 1.0));
      float smoke = max(0.0, mass - hole) * mix(1.1, 2.9, billow);
      extinction = edge * uLook.y * smoke * (1.0 - 0.86 * clamp(body * 1.5, 0.0, 1.0)) * 2.7;
      if (extinction > 0.01) {
        vec4 shade = textureLod(uShade, uv, 0.0);
        float relief = clamp(0.44 + (billow - lifted) * 3.4 + 0.55 * (billow - 0.42), 0.0, 1.0);
        // Light bounces on inside a cloud, so its depth never goes fully black.
        float sky = sqrt(shade.x);
        float cool = clamp(ash / max(ash + soot * 0.8, 0.001), 0.0, 1.0);
        vec3 charcoal = vec3(0.007, 0.006, 0.005) + vec3(0.135, 0.140, 0.152) * uSky * sky * relief;
        vec3 silver = vec3(0.285, 0.298, 0.318) * uSky * (0.08 + 0.92 * sky) * (0.10 + 1.45 * relief);
        scatter = mix(charcoal, silver, cool);
        // Fire lights the folds that face it, red where the smoke is deep.
        float under = shade.y * (0.35 + 1.1 * (1.0 - relief)) * uLook.w;
        scatter += uTint * mix(vec3(0.95, 0.115, 0.012), vec3(1.9, 0.52, 0.11), clamp(shade.y * 1.3, 0.0, 1.0)) * under;
      }
    }

    // A tongue in front covers the ones behind it, so depth does not add up to a white sheet.
    float density = extinction + flame * 0.72;
    float opacity = 1.0 - exp(-density * dt);
    float weight = trans * (density > 0.01 ? opacity / density : dt);
    float fade = uNearSmokeFade * (1.0 - smoothstep(2.0 * size, 4.0 * size, walk));
    clearSmoke += weight * extinction * fade;
    lit += weight * (scatter * (extinction * (1.0 - fade)) + uTint * vec3(1.15, 0.20, 0.026) * amber * 0.55);
    glow += weight * flame;
    heatSum += weight * flame * heat;
    if (density + amber > 0.12) first = min(first, walk);
    trans *= 1.0 - opacity;
    if (trans < 0.014) break;
    walk += stride;
  }
  float mean = heatSum / max(glow, 1e-4);
  lit += uTint * radiance(glow, clamp(mean, 0.0, 1.0)) * (1.0 - exp(-glow * 3.1));
  float cover = clamp(1.0 - trans - clearSmoke, 0.0, 1.0), air = airAt(eye + dir * first);
  // Fog lies between the eye and the smoke. What the smoke covers turns into fog colour.
  gl_FragColor = vec4(lit * air + uFog.rgb * cover * (1.0 - air), cover);
}
`
);

// fire-kit/FireChar.ts
var PARS = (
  /* glsl */
  `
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
`
);
var COLOR = (
  /* glsl */
  `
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
`
);
var NORMAL = (
  /* glsl */
  `
#include <normal_fragment_maps>
normal = normalize(normal + (mat3(viewMatrix) * fireCrust) * 1.15);
vec3 fireTilt = normalMatrix * fireWall;
normal = normalize(normal + fireTilt - normal * dot(fireTilt, normal));
`
);
function createCharLayer(piece, shared, look) {
  const source = piece.mesh;
  const make = (m) => charMaterial(piece, m, shared, look);
  const material = Array.isArray(source.material) ? source.material.map(make) : make(source.material);
  let layer;
  if (source.isSkinnedMesh) {
    const skin = source;
    const copy = new THREE.SkinnedMesh(skin.geometry, material);
    copy.bind(skin.skeleton, skin.bindMatrix);
    layer = copy;
  } else layer = new THREE.Mesh(source.geometry, material);
  if (source.morphTargetInfluences) layer.morphTargetInfluences = source.morphTargetInfluences;
  layer.name = "Dynamic Fire char";
  layer.userData.dynamicFire = true;
  layer.receiveShadow = source.receiveShadow;
  layer.renderOrder = source.renderOrder + 0.5;
  layer.frustumCulled = source.frustumCulled;
  layer.raycast = () => {
  };
  layer.visible = false;
  return layer;
}
function charMaterial(piece, original, shared, look) {
  const source = piece.mesh;
  const cut = original?.alphaTest ? original.alphaMap ?? original.map : null;
  const material = new THREE.MeshStandardMaterial({
    color: 16777215,
    roughness: 0.94,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: original?.side ?? THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: source.userData.firePatch ? -2 : -1,
    polygonOffsetUnits: source.userData.firePatch ? -4 : -1,
    envMapIntensity: 0.35,
    // Bark, boards and brick keep their own relief under the char.
    map: original?.map ?? null,
    normalMap: original?.normalMap ?? null
  });
  if (original?.normalMap) {
    material.normalMapType = original.normalMapType;
    material.normalScale.copy(original.normalScale);
  }
  const uniforms = {
    ...shared,
    ...piece.uniforms,
    ...look,
    uFibre: { value: piece.fibre },
    uBurnLook: { value: new THREE.Vector4(piece.traits.char, piece.traits.fibre, 1, 1) },
    uCutout: { value: cut },
    uCutoutAt: { value: cut ? original.alphaTest : 0 }
  };
  material.userData.fire = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
uniform mat4 uRest; uniform mat3 uRestNormal; uniform vec3 uScale;
varying vec3 vFireGrain, vFireRest, vFireNormal; varying vec2 vFireUv;`).replace("#include <begin_vertex>", `#include <begin_vertex>
vFireGrain = position * uScale;
vFireRest = (uRest * vec4(position, 1.0)).xyz;
vFireNormal = uRestNormal * normal;
vFireUv = uv;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
${PARS}`).replace("#include <color_fragment>", COLOR).replace("#include <normal_fragment_maps>", NORMAL).replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += fireLight;");
  };
  material.customProgramCacheKey = () => "dynamic-fire-char";
  return material;
}

// fire-kit/FireEmbers.ts
import * as THREE4 from "three";

// fire-kit/FireNoise.ts
import * as THREE3 from "three";

// fire-kit/GpuPass.ts
import * as THREE2 from "three";
var camera = new THREE2.OrthographicCamera(-1, 1, 1, -1, 0, 1);
var triangle;
function fullTriangle() {
  if (!triangle) {
    triangle = new THREE2.BufferGeometry();
    triangle.setAttribute("position", new THREE2.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  }
  return triangle;
}
var GpuPass = class {
  uniforms;
  material;
  scene = new THREE2.Scene();
  constructor(fragmentShader, uniforms) {
    this.uniforms = uniforms;
    this.material = new THREE2.ShaderMaterial({
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE2.NoBlending,
      toneMapped: false
    });
    const mesh = new THREE2.Mesh(fullTriangle(), this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(mesh);
  }
  render(renderer, target, layer = 0) {
    renderer.setRenderTarget(target, layer);
    renderer.render(this.scene, camera);
  }
  dispose() {
    this.material.dispose();
  }
};
function isolated(renderer, work) {
  const target = renderer.getRenderTarget();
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
    renderer.setRenderTarget(target, face, mip);
  }
}

// fire-kit/FireNoise.ts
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
function volume() {
  const target = new THREE3.WebGL3DRenderTarget(SIZE, SIZE, SIZE, { depthBuffer: false });
  const t = target.texture;
  t.format = THREE3.RGBAFormat;
  t.type = THREE3.UnsignedByteType;
  t.minFilter = THREE3.LinearMipmapLinearFilter;
  t.magFilter = THREE3.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE3.RepeatWrapping;
  t.generateMipmaps = false;
  return target;
}
function bakeFireNoise(renderer) {
  const targets = [PATTERN_FRAGMENT, WEAVE_FRAGMENT, BLOCKS_FRAGMENT].map((fragmentShader) => {
    const target = volume();
    const pass = new GpuPass(fragmentShader, { uSlice: { value: 0 } });
    for (let z = 0; z < SIZE; z++) {
      pass.uniforms.uSlice.value = z;
      target.texture.generateMipmaps = z === SIZE - 1;
      pass.render(renderer, target, z);
    }
    pass.dispose();
    return target;
  });
  return {
    pattern: targets[0].texture,
    weave: targets[1].texture,
    blocks: targets[2].texture,
    dispose: () => targets.forEach((t) => t.dispose())
  };
}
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

// fire-kit/FireEmbers.ts
var VERTEX = (
  /* glsl */
  `
attribute vec4 aBody;  // position, life left
attribute vec4 aWay;   // velocity, seed
uniform float uHeight, uPixel;
uniform vec3 uTint;
varying vec2 vUv;
varying vec3 vLight;
#include <fog_pars_vertex>
float random(float p) { return fract(sin(p * 23.239 + 3.757) * 7891.432); }
void main() {
  vUv = position.xy;
  vLight = vec3(0.0);
  gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
  if (aBody.w > 0.0) {
    float seed = aWay.w, heavy = seed * seed;
    // The trail is what an eye or a shutter keeps of the path.
    vec3 head = aBody.xyz, tail = head - aWay.xyz * mix(0.016, 0.046, random(seed * 91.0 + 3.0));
    vec3 pose = mix(head, tail, position.y);
    vec3 axis = cross(head - tail, cameraPosition - pose);
    float pixel = max(0.01, (projectionMatrix * viewMatrix * vec4(pose, 1.0)).w) * uPixel;
    float width = sqrt(uHeight) * mix(0.0017, 0.0062, heavy * random(seed * 57.0));
    // A distant spark keeps a pixel of width and loses brightness instead.
    float wide = max(1.35 * pixel, width);
    pose += position.x * wide * axis * inversesqrt(max(1e-8, dot(axis, axis)));
    float cool = clamp(aBody.w * 1.15, 0.0, 1.0);
    float flash = 0.72 + 0.28 * sin(aBody.w * mix(20.0, 61.0, random(seed * 33.0)) + seed * 40.0);
    // White-yellow as it leaves the fire, then orange, then a red speck.
    vec3 color = mix(vec3(2.6, 0.19, 0.010), vec3(9.5, 2.5, 0.25), smoothstep(0.12, 0.6, cool));
    color = mix(color, vec3(13.0, 7.1, 2.2), smoothstep(0.72, 1.0, cool));
    vLight = color * flash * smoothstep(0.0, 0.16, aBody.w) * uTint * min(1.0, 0.25 + 0.75 * width / wide);
    vec4 mvPosition = viewMatrix * vec4(pose, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
}
`
);
var FRAGMENT = (
  /* glsl */
  `
varying vec2 vUv;
varying vec3 vLight;
#include <common>
#include <fog_pars_fragment>
void main() {
  float f = clamp(1.0 - abs(vUv.x), 0.0, 1.0);
  gl_FragColor = vec4(vLight * f * f * (3.0 - 2.0 * f) * (1.0 - vUv.y), 1.0);
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
);
var FireEmbers = class {
  constructor(count, seed, tint) {
    this.count = count;
    const geometry = new THREE4.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE4.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = count;
    this.body = new THREE4.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.way = new THREE4.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.body.setUsage(THREE4.DynamicDrawUsage);
    this.way.setUsage(THREE4.DynamicDrawUsage);
    geometry.setAttribute("aBody", this.body);
    geometry.setAttribute("aWay", this.way);
    this.uniforms = THREE4.UniformsUtils.merge([THREE4.UniformsLib.fog, { uHeight: { value: 1 }, uPixel: { value: 1e-3 } }]);
    this.uniforms.uTint = { value: tint };
    this.mesh = new THREE4.Mesh(geometry, new THREE4.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: this.uniforms,
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE4.DoubleSide,
      blending: THREE4.CustomBlending,
      blendSrc: THREE4.OneFactor,
      blendDst: THREE4.OneFactor,
      blendSrcAlpha: THREE4.ZeroFactor,
      blendDstAlpha: THREE4.OneFactor
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1001;
    this.mesh.name = "Dynamic Fire sparks";
    this.mesh.userData.dynamicFire = true;
    this.mesh.raycast = () => {
    };
    this.mesh.visible = false;
    this.random = seededRandom(seed + 71);
  }
  count;
  mesh;
  uniforms;
  body;
  way;
  random;
  at = new THREE4.Vector3();
  burst = 0;
  burstFrom = -1;
  /**
   * @param rate sparks per slot and second, 0 stops new ones
   * @param flames world positions that are burning now
   */
  update(dt, time, height, rate, wind, turbulence, flames) {
    const { random, at } = this;
    const body = this.body.array;
    const way = this.way.array;
    const pace = Math.sqrt(height);
    this.burst -= dt;
    if (this.burst <= 0 && flames.length && random() < 1 - Math.exp(-2.2 * rate * dt)) {
      this.burst = 0.05;
      this.burstFrom = Math.floor(random() * flames.length);
    }
    const bursting = this.burst > 0 && this.burstFrom < flames.length;
    let alive = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      if (body[o + 3] <= 0) {
        const often = (bursting && i % 5 === 0 ? 9 : 0.55) * rate;
        if (!flames.length || random() > 1 - Math.exp(-often * dt)) continue;
        const pop = bursting && i % 5 === 0;
        at.copy(flames[pop ? this.burstFrom : Math.floor(random() * flames.length)]);
        const turn = random() * Math.PI * 2;
        const kick = pop ? 0.9 + 1.7 * random() : 0.2 + 0.6 * random();
        body[o] = at.x + (random() - 0.5) * 0.02 * height;
        body[o + 1] = at.y + (random() - 0.5) * 0.02 * height;
        body[o + 2] = at.z + (random() - 0.5) * 0.02 * height;
        way[o] = pace * Math.cos(turn) * kick * 0.62;
        way[o + 1] = pace * kick * (0.75 + 0.75 * random());
        way[o + 2] = pace * Math.sin(turn) * kick * 0.62;
        way[o + 3] = random();
        body[o + 3] = 1;
      } else {
        const seed = way[o + 3];
        const heavy = seed * seed;
        const life = body[o + 3];
        const heat = Math.max(0, life * 1.6 - 0.75);
        const x = body[o] / height;
        const y = body[o + 1] / height - 0.37 * time;
        const z = body[o + 2] / height;
        const calm = pace * (0.45 + 0.55 * turbulence) * (0.55 + 0.6 * heat);
        const eddy = (c) => calm * ((patternAt(x * 0.83, y * 0.83, z * 0.83, c) - 0.5) * 3.1 + (patternAt(x * 2.3 + 0.3, y * 2.3, z * 2.3, c) - 0.5) * 2.4);
        const follow = Math.min(1, dt * (4.6 - 3.5 * heavy));
        way[o] += (wind.x * 0.8 + eddy(0) - way[o]) * follow;
        way[o + 1] += (pace * (0.42 + 1.9 * heat) + eddy(1) - way[o + 1]) * follow - dt * (0.3 + 4.3 * heavy) * (1 - 0.6 * Math.min(1, heat));
        way[o + 2] += (wind.z * 0.8 + eddy(2) - way[o + 2]) * follow;
        body[o] += way[o] * dt;
        body[o + 1] += way[o + 1] * dt;
        body[o + 2] += way[o + 2] * dt;
        body[o + 3] = life - dt / (0.75 + 1.95 * (seed * 7.31 % 1));
      }
      alive++;
    }
    this.uniforms.uHeight.value = height;
    this.mesh.visible = alive > 0;
    if (alive > 0) this.body.needsUpdate = this.way.needsUpdate = true;
  }
  clear() {
    this.body.array.fill(0);
    this.body.needsUpdate = true;
    this.mesh.visible = false;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
};

// fire-kit/FireSurface.ts
import * as THREE5 from "three";

// fire-kit/FireFuel.ts
var FUEL_TRAITS = {
  wood: { char: 1, soot: 1, fibre: 1, crackle: 1, yield: 1, pace: 1 },
  fabric: { char: 0.92, soot: 0.87, fibre: 0.18, crackle: 0.38, yield: 1, pace: 1.3 },
  leaves: { char: 0.86, soot: 1.28, fibre: 0.36, crackle: 1.32, yield: 1, pace: 1.4 },
  oil: { char: 0.66, soot: 1.8, fibre: 0, crackle: 0.4, yield: 1, pace: 1.5 },
  stone: { char: 0.48, soot: 0.53, fibre: 0, crackle: 0.18, yield: 0.78, pace: 0.85 },
  metal: { char: 0.22, soot: 0.24, fibre: 0, crackle: 0.08, yield: 0.68, pace: 0.8 }
};
var WORDS = [
  ["leaves", ["*leaf", "*leaves", "leafy", "needle", "needles", "bush*", "hedge", "hedges", "ivy", "shrub*", "*grass", "foliage*", "hay", "straw", "\uC78E", "\uC794\uB514", "\uD480", "\uC9DA"]],
  ["wood", ["*wood", "woods", "wooden", "woodwork", "timber*", "plank*", "log", "logs", "oak", "oaken", "*bark", "trunk", "trunks", "twig*", "branch", "branches", "board", "boards", "crate*", "\uC7A5\uC791", "\uB098\uBB34", "\uBAA9\uC7AC"]],
  ["oil", ["oil", "oily", "pitch", "tar", "\uAE30\uB984"]],
  ["fabric", ["*cloth", "cloths", "clothes", "clothing", "fabric*", "*paper", "sail", "sails", "canvas", "\uCC9C\uB9C9", "\uC885\uC774"]],
  ["stone", ["*stone", "stones", "brick*", "rock", "rocks", "rocky", "concrete", "\uC11D\uC7AC", "\uBCBD\uB3CC"]],
  ["metal", ["*metal", "metals", "metallic", "iron", "ironwork", "*steel", "brass", "\uAE08\uC18D", "\uCCA0\uC81C"]]
];
var isHangul = (s) => s.charCodeAt(0) > 11903;
function fuelFromName(label) {
  const words = label.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/([\u2e80-\uffff])([^\u2e80-\uffff])/g, "$1 $2").replace(/([^\u2e80-\uffff])([\u2e80-\uffff])/g, "$1 $2").split(/[^a-zA-Z\u2e80-\uffff]+/).filter(Boolean).map((w) => w.toLowerCase());
  for (const [fuel, keys] of WORDS) {
    for (const word of words) {
      for (const key of keys) {
        const hit = isHangul(key) ? word.includes(key) : key.startsWith("*") ? word.endsWith(key.slice(1)) : key.endsWith("*") ? word.startsWith(key.slice(0, -1)) : word === key;
        if (hit) return fuel;
      }
    }
  }
  return null;
}
function detectFuel(materialName, metalness, objectName) {
  return fuelFromName(materialName) ?? (metalness > 0.65 ? "metal" : null) ?? fuelFromName(objectName) ?? "wood";
}

// fire-kit/FireSurface.ts
var TRACKED = 320;
var isSkinned = (m) => m.isSkinnedMesh === true;
var firstMaterial = (mesh) => Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
function route(d, rise, size) {
  const up = d.dot(rise);
  const side = Math.sqrt(Math.max(0, d.lengthSq() - up * up));
  const fan = 0.58 + 0.3 * THREE5.MathUtils.clamp(up / (side + 0.35 * size), 0, 1);
  return Math.hypot(up > 0 ? up : -up * 2.3, side / fan);
}
function flameAt(age, pocket) {
  if (age <= 0) return 0;
  const { smoothstep } = THREE5.MathUtils;
  const lead = smoothstep(age, 0, 0.1) * (1 - smoothstep(age, 0.5, 1.15));
  return Math.max(lead, pocket * 0.88 * smoothstep(age, 0.02, 0.3));
}
var FireSurface = class {
  constructor(root, fuel, seed, pattern, accept) {
    this.pattern = pattern;
    this.root = root;
    root.updateWorldMatrix(true, true);
    this.rootRestInverse = root.matrixWorld.clone().invert();
    const meshes = [];
    root.traverse((o) => {
      const mesh = o;
      if (!mesh.isMesh || !accept(mesh)) return;
      if (mesh.isInstancedMesh || mesh.isBatchedMesh) {
        throw new Error(`Dynamic Fire: "${mesh.name}" is an instanced or batched mesh. Burn cutPatch(mesh, point, Infinity, instanceId) instead.`);
      }
      if (mesh.geometry.getAttribute("position")) meshes.push(mesh);
    });
    if (!meshes.length) throw new Error(`Dynamic Fire: "${root.name}" holds no mesh to burn.`);
    let slowest = 1;
    let crackle = 0;
    let pace = 0;
    const areas = [];
    meshes.forEach((mesh, order) => {
      const material = firstMaterial(mesh);
      const kind = fuel === "auto" ? detectFuel(material?.name ?? "", material?.metalness ?? 0, mesh.name) : fuel;
      const traits = FUEL_TRAITS[kind];
      const turn = order + seed * 7.13;
      const slow = (1 + 0.28 * ((turn * 0.618 + 0.11) % 1)) / traits.pace;
      slowest = Math.max(slowest, slow);
      crackle = Math.max(crackle, traits.crackle);
      pace = Math.max(pace, traits.pace);
      const rest = mesh.matrixWorld.clone();
      const scale = new THREE5.Vector3().setFromMatrixScale(rest);
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox ?? new THREE5.Box3();
      const middle = box.getCenter(new THREE5.Vector3()).multiply(scale);
      const half = box.getSize(new THREE5.Vector3()).multiplyScalar(0.5).multiply(scale);
      const fibre = new THREE5.Vector3(
        half.x > half.y && half.x > half.z ? 1 : 0,
        half.y >= half.x && half.y > half.z ? 1 : 0,
        half.z >= half.x && half.z >= half.y ? 1 : 0
      );
      this.bounds.union(box.clone().applyMatrix4(rest));
      const uniforms = {
        uRest: { value: rest },
        uRestNormal: { value: new THREE5.Matrix3().getNormalMatrix(rest) },
        uScale: { value: scale },
        uPiece: { value: new THREE5.Vector4(turn * 0.618 % 1, (turn * 0.381 + 0.27) % 1, (turn * 0.753 + 0.61) % 1, slow) },
        uMiddle: { value: middle },
        uHalf: { value: half },
        uAlong: { value: new THREE5.Vector3(0, 1, 0) },
        uHem: { value: hemOf(mesh, rest) }
      };
      const piece = {
        mesh,
        traits,
        rest,
        scale,
        middle,
        half,
        fibre,
        uniforms,
        id: uniforms.uPiece.value,
        restNormal: uniforms.uRestNormal.value,
        along: uniforms.uAlong.value,
        points: new THREE5.Points()
      };
      this.pieces.push(piece);
      areas.push({ piece, ...measure(piece) });
    });
    this.slowest = slowest;
    this.crackle = crackle;
    this.pace = pace;
    const size = this.bounds.getSize(new THREE5.Vector3());
    this.size = THREE5.MathUtils.clamp(0.76 * Math.max(size.x, size.z) + 0.47 * size.y, 0.12, 4.2);
    this.sample(areas, seed);
  }
  pattern;
  pieces = [];
  /** Box around the object at rest. */
  bounds = new THREE5.Box3();
  /** Flame height that suits the object, in metres. */
  size;
  /** Slowest piece, for the time a front needs to reach the far side. */
  slowest;
  crackle;
  pace;
  rise = new THREE5.Vector3(0, 1, 0);
  root;
  rootRestInverse;
  tracked = [];
  /** Spread samples over every triangle, close enough that no cell of the grid is missed. */
  sample(areas, seed) {
    const total = areas.reduce((sum, a) => sum + a.area, 0);
    const cell = this.size * 3.2 / 64;
    const wanted = THREE5.MathUtils.clamp(total / (0.12 * cell * cell), 1600, 14e3);
    const random = seededRandom(seed + 11);
    const corners = [new THREE5.Vector3(), new THREE5.Vector3(), new THREE5.Vector3()];
    const edgeA = new THREE5.Vector3();
    const edgeB = new THREE5.Vector3();
    for (const { piece, cumulative, area } of areas) {
      const { geometry } = piece.mesh;
      const count = Math.max(24, Math.round(wanted * area / Math.max(total, 1e-9)));
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const skinned = isSkinned(piece.mesh);
      const skinIndex = new Uint16Array(skinned ? count * 4 : 0);
      const skinWeight = new Float32Array(skinned ? count * 4 : 0);
      const follow = Math.max(4, Math.round(TRACKED * area / Math.max(total, 1e-9)));
      const every = Math.max(1, Math.floor(count / follow));
      const points = geometry.getAttribute("position");
      const whole = cumulative[cumulative.length - 1] ?? 0;
      for (let i = 0; i < count; i++) {
        const target = (i + 0.5) / count * whole;
        let low = 0;
        let high = cumulative.length - 1;
        while (low < high) {
          const m = low + high >> 1;
          if (cumulative[m] < target) low = m + 1;
          else high = m;
        }
        const ids = [0, 1, 2].map((c) => vertexOf(geometry, low * 3 + c));
        corners.forEach((c, n2) => c.fromBufferAttribute(points, ids[n2]));
        let u = (random() * 0.35 + i * 0.7548776662) % 1;
        let v = (random() * 0.35 + i * 0.5698402909) % 1;
        if (u + v > 1) {
          u = 1 - u;
          v = 1 - v;
        }
        edgeA.subVectors(corners[1], corners[0]);
        edgeB.subVectors(corners[2], corners[0]);
        const at = corners[0].clone().addScaledVector(edgeA, u).addScaledVector(edgeB, v);
        const n = edgeA.cross(edgeB).normalize();
        at.toArray(position, i * 3);
        n.toArray(normal, i * 3);
        const nearest = ids[u > 0.5 ? 1 : v > 0.5 ? 2 : 0];
        if (skinned) {
          const index = geometry.getAttribute("skinIndex");
          const weight = geometry.getAttribute("skinWeight");
          for (let c = 0; c < 4; c++) {
            skinIndex[i * 4 + c] = index.getComponent(nearest, c);
            skinWeight[i * 4 + c] = weight.getComponent(nearest, c);
          }
        }
        if (i % every === 0) {
          this.tracked.push({
            piece,
            local: at,
            rest: at.clone().applyMatrix4(piece.rest),
            normal: n.clone().applyMatrix3(piece.restNormal).normalize(),
            vertex: nearest,
            pocket: 0,
            drag: 1
          });
        }
      }
      const cloud = new THREE5.InstancedBufferGeometry();
      cloud.instanceCount = 1 + JETS;
      cloud.setAttribute("position", new THREE5.BufferAttribute(position, 3));
      cloud.setAttribute("normal", new THREE5.BufferAttribute(normal, 3));
      if (skinned) {
        cloud.setAttribute("skinIndex", new THREE5.BufferAttribute(skinIndex, 4));
        cloud.setAttribute("skinWeight", new THREE5.BufferAttribute(skinWeight, 4));
      }
      piece.points.geometry = cloud;
      piece.points.frustumCulled = false;
      piece.points.matrixAutoUpdate = piece.points.matrixWorldAutoUpdate = false;
    }
  }
  /** Give every piece a material that writes its flame into the source of `shared`'s grid. */
  connect(shared) {
    for (const piece of this.pieces) {
      const { mesh } = piece;
      const skinned = isSkinned(mesh);
      const uniforms = {
        ...shared,
        ...piece.uniforms,
        uPattern: { value: this.pattern },
        uYield: { value: piece.traits.yield },
        uSoot: { value: piece.traits.soot }
      };
      if (isSkinned(mesh)) {
        Object.assign(uniforms, { uBones: { value: null }, uBind: { value: mesh.bindMatrix }, uBindInverse: { value: mesh.bindMatrixInverse } });
      }
      piece.points.material.dispose();
      piece.points.material = new THREE5.ShaderMaterial({
        vertexShader: SOURCE_VERTEX,
        fragmentShader: SOURCE_FRAGMENT,
        uniforms,
        defines: skinned ? { FIRE_SKINNED: "" } : {},
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: THREE5.CustomBlending,
        blendEquation: THREE5.MaxEquation,
        blendSrc: THREE5.OneFactor,
        blendDst: THREE5.OneFactor
      });
    }
  }
  /** Copy the current pose into the source points. */
  pose() {
    for (const piece of this.pieces) {
      piece.points.matrixWorld.copy(piece.mesh.matrixWorld);
      piece.points.visible = shown(piece.mesh);
      if (!isSkinned(piece.mesh)) continue;
      const { skeleton } = piece.mesh;
      if (!skeleton.boneTexture) skeleton.computeBoneTexture();
      piece.points.material.uniforms.uBones.value = skeleton.boneTexture;
    }
  }
  /** World box of the object as it is now. */
  worldBounds(target) {
    target.makeEmpty();
    const box = new THREE5.Box3();
    const at = new THREE5.Vector3();
    for (const { mesh } of this.pieces) {
      if (!shown(mesh)) continue;
      if (isSkinned(mesh)) {
        box.makeEmpty();
        for (const bone of mesh.skeleton.bones) box.expandByPoint(at.setFromMatrixPosition(bone.matrixWorld));
        box.expandByScalar(0.06 * this.size + 0.02);
        target.union(box);
      } else if (mesh.geometry.boundingBox) target.union(box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    }
    return target;
  }
  /** From the world as it is now to the object at rest. */
  toRest(world) {
    const back = new THREE5.Matrix4().copy(this.root.matrixWorld).invert();
    return world.applyMatrix4(back).applyMatrix4(new THREE5.Matrix4().copy(this.rootRestInverse).invert());
  }
  /** Heat rises and the wind leans it. Fixed while the char lasts, so a falling torch keeps its front. */
  setRise(wind) {
    const lean = new THREE5.Vector3(wind.x, 0, wind.z).multiplyScalar(0.16).clampLength(0, 0.45);
    const now = new THREE5.Quaternion();
    const then = new THREE5.Quaternion();
    this.root.matrixWorld.decompose(new THREE5.Vector3(), now, new THREE5.Vector3());
    new THREE5.Matrix4().copy(this.rootRestInverse).invert().decompose(new THREE5.Vector3(), then, new THREE5.Vector3());
    this.rise.set(0, 1, 0).add(lean).normalize().applyQuaternion(then.multiply(now.invert()));
    for (const piece of this.pieces) {
      const inverse = new THREE5.Matrix3().setFromMatrix4(piece.rest).invert();
      piece.along.copy(this.rise).applyMatrix3(inverse).multiply(piece.scale).normalize();
    }
    const streaks = 1.75 * Math.pow(Math.max(0.02, this.size), -0.6);
    for (const t of this.tracked) {
      const { piece } = t;
      const g = t.local.clone().multiply(piece.scale);
      g.addScaledVector(piece.along, -0.74 * g.dot(piece.along)).multiplyScalar(streaks);
      const [x, y, z] = [g.x + piece.id.x, g.y + piece.id.y, g.z + piece.id.z];
      const broad = [patternAt(x, y, z, 0), patternAt(x, y, z, 1), patternAt(x, y, z, 2)];
      const fine = patternAt(x * 2.7 + broad[1] * 0.3, y * 2.7 + broad[2] * 0.3, z * 2.7 + broad[0] * 0.3, 1);
      const facing = 1 + 0.16 * Math.max(0, t.normal.y) - 0.12 * Math.max(0, -t.normal.y);
      t.drag = facing * piece.id.w * (0.32 + 1.34 * (broad[0] * 0.64 + fine * 0.36)) * this.hemAt(piece, t.rest);
      const n = patternAt(g.x * 1.1 + piece.id.y, g.y * 1.1 + piece.id.z, g.z * 1.1 + piece.id.x, 1);
      t.pocket = THREE5.MathUtils.smoothstep(n, 0.47, 0.6);
    }
  }
  /** As hem() in FireShaders.ts. */
  hemAt(piece, rest) {
    const hem = piece.uniforms.uHem.value;
    if (hem.w <= 0) return 1;
    const d = new THREE5.Vector3(rest.x - hem.x, rest.y - hem.y, rest.z - hem.z).divideScalar(hem.w);
    const at = d.clone().multiplyScalar(0.43).add(new THREE5.Vector3(piece.id.x, piece.id.y, piece.id.z));
    const ragged = 0.55 * (patternAt(at.x, at.y, at.z, 0) - 0.5) + 0.25 * (patternAt(at.x, at.y, at.z, 1) - 0.5);
    return 1 + 40 * THREE5.MathUtils.smoothstep(d.length() + ragged, 0.52, 1) ** 2;
  }
  /** World box of everything the fronts have reached. Smaller than the object while a fire is young. */
  reached(fronts, target) {
    target.makeEmpty();
    const at = new THREE5.Vector3();
    const reach = fronts.map((f) => f.life > 0 ? this.band(f).reach : -1);
    for (let i = 0; i < this.tracked.length; i++) {
      if (fronts.some((f, k) => f.distance[i] < reach[k])) target.expandByPoint(this.sampleWorld(i, at));
    }
    const forth = new THREE5.Matrix4().multiplyMatrices(this.root.matrixWorld, this.rootRestInverse);
    for (const f of fronts) if (f.life > 0) target.expandByPoint(at.copy(f.at).applyMatrix4(forth));
    return target.isEmpty() ? target : target.expandByScalar(0.06 * this.size);
  }
  /** The surface sample nearest to a rest point, or null when none lies within `radius`. */
  nearest(rest, radius) {
    let best = Infinity;
    const found = new THREE5.Vector3();
    const at = new THREE5.Vector3();
    for (const piece of this.pieces) {
      if (!shown(piece.mesh)) continue;
      const position = piece.points.geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i).applyMatrix4(piece.rest);
        const d = at.distanceToSquared(rest);
        if (d < best) {
          best = d;
          found.copy(at);
        }
      }
    }
    return best <= radius * radius ? found : null;
  }
  /** Metres a front covers on its way from a contact to the last corner to catch. */
  reachOf(front, spread = front.spread) {
    const d = new THREE5.Vector3();
    const { min, max } = this.bounds;
    let far = 0;
    for (let i = 0; i < 8; i++) {
      d.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).sub(front.at);
      far = Math.max(far, route(d, this.rise, this.size));
    }
    const whole = far * 1.12 * this.slowest + this.size * 0.05;
    return THREE5.MathUtils.lerp(this.size * 0.05, whole, Math.pow(THREE5.MathUtils.clamp(spread, 0, 1), 1.5));
  }
  createFront(at) {
    const d = new THREE5.Vector3();
    const distance = Float32Array.from(this.tracked, (t) => route(d.subVectors(t.rest, at), this.rise, this.size) * t.drag);
    const front = { at, spread: 0.02, whole: 0, life: 1, burning: true, held: false, glow: 0, distance };
    front.whole = this.reachOf(front, 1);
    return front;
  }
  /** Width of the burning band behind a front, and how far the front has come. */
  band(front) {
    const width = 0.13 * front.whole + 0.05 * this.size;
    return { width, reach: this.reachOf(front) + width * 1.1 * front.spread * front.spread };
  }
  /** Visit tracked samples that are flaming now. `heat` is 0 to 1. */
  eachFlame(fronts, visit) {
    const bands = fronts.map((f) => this.band(f));
    for (let i = 0; i < this.tracked.length; i++) {
      let heat = 0;
      fronts.forEach((f, k) => {
        if (f.life <= 0) return;
        const { width, reach } = bands[k];
        heat = Math.max(heat, flameAt((reach - f.distance[i]) / width, this.tracked[i].pocket) * f.life);
      });
      if (heat > 0.04) visit(i, heat);
    }
  }
  /** Share of the surface that is burnt or burning. */
  burnt(fronts) {
    const reach = fronts.map((f) => this.band(f).reach);
    let n = 0;
    for (let i = 0; i < this.tracked.length; i++) if (fronts.some((f, k) => f.distance[i] < reach[k])) n++;
    return n / this.tracked.length;
  }
  /** World position of a tracked sample in the current pose. */
  sampleWorld(sample, target) {
    const { piece, local, vertex } = this.tracked[sample];
    if (isSkinned(piece.mesh)) return piece.mesh.getVertexPosition(vertex, target).applyMatrix4(piece.mesh.matrixWorld);
    return target.copy(local).applyMatrix4(piece.mesh.matrixWorld);
  }
  dispose() {
    for (const { points } of this.pieces) {
      points.geometry.dispose();
      points.material.dispose();
    }
  }
};
function hemOf(mesh, rest) {
  const cut = mesh.userData.firePatch;
  if (!cut || !Number.isFinite(cut.radius)) return new THREE5.Vector4(0, 0, 0, 0);
  const at = cut.center.clone().applyMatrix4(rest);
  return new THREE5.Vector4(at.x, at.y, at.z, cut.radius);
}
function shown(object) {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}
function vertexOf(geometry, corner) {
  return geometry.index ? geometry.index.getX(corner) : corner;
}
function measure(piece) {
  const { geometry } = piece.mesh;
  const position = geometry.getAttribute("position");
  const triangles = Math.floor((geometry.index ? geometry.index.count : position.count) / 3);
  const cumulative = new Float32Array(Math.max(1, triangles));
  const [a, b, c] = [new THREE5.Vector3(), new THREE5.Vector3(), new THREE5.Vector3()];
  let area = 0;
  for (let t = 0; t < triangles; t++) {
    a.fromBufferAttribute(position, vertexOf(geometry, t * 3)).applyMatrix4(piece.rest);
    b.fromBufferAttribute(position, vertexOf(geometry, t * 3 + 1)).applyMatrix4(piece.rest).sub(a);
    c.fromBufferAttribute(position, vertexOf(geometry, t * 3 + 2)).applyMatrix4(piece.rest).sub(a);
    area += b.cross(c).length() * 0.5;
    cumulative[t] = area;
  }
  return { cumulative, area };
}
function frontUniforms(surface) {
  return {
    uFronts: { value: Array.from({ length: MAX_FRONTS }, () => new THREE5.Vector4()) },
    uFrontState: { value: Array.from({ length: MAX_FRONTS }, () => new THREE5.Vector4()) },
    uFrontCount: { value: 0 },
    uRise: { value: surface.rise },
    uSize: { value: surface.size },
    uFireTime: { value: 0 },
    uSustain: { value: 0 }
  };
}

// fire-kit/DynamicFire.ts
var DEFAULTS = {
  spreadSeconds: 0,
  quenchSeconds: 1.2,
  burnSeconds: Infinity,
  sustain: 0,
  height: 1,
  flames: 1,
  smoke: 1,
  sparks: 1,
  glow: 1,
  charring: 1,
  turbulence: 1,
  speed: 1,
  light: 1,
  sound: 0.55,
  crackle: 1,
  catches: true
};
var materials = (mesh) => Array.isArray(mesh.material) ? mesh.material : [mesh.material];
var DynamicFire = class {
  /** @internal */
  constructor(target, system, options, seed) {
    this.target = target;
    this.system = system;
    const { fuel = "auto", seed: own, filter, tint, ...look } = options;
    this.look = { ...DEFAULTS, ...look };
    this.tint = new THREE6.Color(tint ?? 16777215);
    const id = own ?? seed;
    this.surface = new FireSurface(target, fuel, id, system.noise.pattern, (mesh) => !mesh.userData.dynamicFire && (filter?.(mesh) ?? true));
    this.shared = frontUniforms(this.surface);
    if (!options.spreadSeconds) this.look.spreadSeconds = THREE6.MathUtils.clamp(4.6 * Math.pow(this.surface.size, 1.25), 1.5, 30);
    this.clock = id * 3.717 % 21.7;
    this.embers = new FireEmbers(system.tier.sparks, id, this.tint);
    const layer = { uWeave: { value: system.noise.weave }, uFireTint: { value: this.tint }, uPattern: { value: system.noise.pattern }, uBlocks: { value: system.noise.blocks } };
    this.chars = this.surface.pieces.map((piece) => {
      const char = createCharLayer(piece, this.shared, layer);
      piece.mesh.add(char);
      return char;
    });
  }
  target;
  system;
  /** Every look and timing option. Change any of them at any time. */
  look;
  tint;
  /** Fires when the first contact takes, and when the last flame is out. */
  onIgnite;
  onOut;
  /** @internal */
  surface;
  /** @internal */
  volume = null;
  /** @internal */
  embers;
  /** @internal */
  bounds = new THREE6.Box3();
  /** @internal Box round what has caught so far, in the world. The air is simulated here. */
  region = new THREE6.Box3();
  /** @internal Scale of the flames now: short while the fire is young, flameHeight once it is full. */
  scale = 0;
  /** @internal */
  center = new THREE6.Vector3();
  /** @internal */
  exposure = 0;
  /** @internal */
  clock = 0;
  /** @internal */
  linger = 0;
  fronts = [];
  shared;
  chars;
  flames = [];
  consumed = 0;
  sampleIn = 0;
  grasp = new THREE6.Box3();
  hull = new THREE6.Box3();
  fresh = true;
  wasBurning = false;
  /** Any part is alight. */
  get burning() {
    return this.fronts.some((f) => f.burning);
  }
  /** How far the fire has spread, 0 to 1. */
  get spread() {
    return Math.max(0, ...this.fronts.filter((f) => f.burning).map((f) => f.spread));
  }
  /** Share of the surface that is burnt or burning, 0 to 1. Use it for damage. */
  get burnt() {
    return this.fronts.length ? this.surface.burnt(this.fronts) : 0;
  }
  /**
   * A reversible look control for sliders and cutscenes. 0 restores the clean surface, 1 burns all of it.
   * The value holds until you change it. Use ignite() for a fire that spreads by itself.
   */
  get burn() {
    return this.spread;
  }
  set burn(value) {
    const v = THREE6.MathUtils.clamp(value, 0, 1);
    if (v <= 0) {
      this.reset();
      return;
    }
    let held = this.fronts.find((f) => f.held && f.burning);
    if (!held) {
      this.fronts.length = 0;
      this.target.updateWorldMatrix(true, true);
      const { min, max } = this.surface.bounds;
      const foot = new THREE6.Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
      this.surface.setRise(this.system.wind);
      held = this.surface.createFront(this.surface.nearest(foot, Infinity) ?? foot);
      held.held = true;
      this.fronts.push(held);
      this.wasBurning = true;
    }
    held.spread = Math.max(0.02, v);
    this.sampleIn = 0;
  }
  /** Flame height in metres. */
  get flameHeight() {
    return Math.max(0.05, this.surface.size * this.look.height);
  }
  /**
   * Start a fire where something hot touches the surface. Several contacts may burn at once.
   * @param point world position, such as the point of a raycast hit
   * @param radius how far from the surface the contact may be, in metres
   * @returns false when the surface is out of reach or already alight there
   */
  ignite(point, radius = Math.max(0.25, this.surface.size * 0.15)) {
    this.target.updateWorldMatrix(true, true);
    const at = this.surface.nearest(this.surface.toRest(point.clone()), radius);
    if (!at) return false;
    if (this.fronts.some((f) => f.burning && this.surface.reachOf(f) > f.at.distanceTo(at) * 1.4)) return false;
    if (this.fronts.length === MAX_FRONTS) {
      const dead = this.fronts.filter((f) => !f.burning && f.life <= 0).sort((a, b) => a.spread - b.spread)[0];
      if (!dead) return false;
      this.fronts.splice(this.fronts.indexOf(dead), 1);
    }
    if (this.fronts.some((f) => f.held)) this.fronts.length = 0;
    if (!this.fronts.length) this.surface.setRise(this.system.wind);
    this.fronts.push(this.surface.createFront(at));
    this.sampleIn = 0;
    this.consumed = 0;
    this.exposure = 0;
    if (!this.wasBurning) this.onIgnite?.();
    this.wasBurning = true;
    return true;
  }
  /** Put the fire out. Flames die over quenchSeconds, smoke drifts off and the char stays where it burned. */
  extinguish() {
    for (const f of this.fronts) f.burning = false;
    this.exposure = 0;
  }
  /** Clean surface, no fire. */
  reset() {
    this.fronts.length = 0;
    this.linger = 0;
    this.fresh = true;
    this.consumed = this.exposure = 0;
    this.wasBurning = false;
    this.embers.clear();
    for (const c of this.chars) c.visible = false;
    if (this.volume) this.volume.primed = false;
  }
  /** Move the fire on by some seconds without drawing it, to start a scene with a fire under way. */
  advance(seconds) {
    for (let left = seconds; left > 0; left -= 0.05) this.spreadOn(Math.min(0.05, left));
  }
  /**
   * Heat at a world point, 0 to 1, for damage and triggers. It reaches further above a flame than beside it.
   */
  heatAt(point, reach = this.flameHeight * 0.6) {
    let heat = 0;
    for (const f of this.flames) {
      const dy = point.y - f.y;
      const d = Math.hypot(point.x - f.x, dy > 0 ? dy * 0.5 : dy * 1.6, point.z - f.z);
      heat = Math.max(heat, 1 - d / reach);
    }
    return this.burning ? heat : 0;
  }
  /** World positions that are flaming now. Refreshed a few times a second. */
  get flamePoints() {
    return this.flames;
  }
  /** @internal Put the char through the renderer once, until the returned function is called. Nothing shows. */
  show() {
    const were = this.chars.map((c) => [c.visible, c.frustumCulled]);
    for (const c of this.chars) {
      c.visible = true;
      c.frustumCulled = false;
    }
    return () => this.chars.forEach((c, i) => {
      [c.visible, c.frustumCulled] = were[i];
    });
  }
  /** Remove the fire and give the object back as it was. */
  dispose() {
    this.system.release(this);
    this.volume?.dispose();
    this.volume = null;
    this.surface.dispose();
    this.embers.dispose();
    for (const c of this.chars) {
      c.removeFromParent();
      for (const m of materials(c)) m.dispose();
    }
  }
  spreadOn(dt) {
    const { spreadSeconds, quenchSeconds, burnSeconds } = this.look;
    for (const f of this.fronts) {
      if (f.burning && !f.held) f.spread = Math.min(1, f.spread + dt / Math.max(0.1, spreadSeconds));
      else if (!f.burning) f.life = Math.max(0, f.life - dt / Math.max(0.01, quenchSeconds));
      const heat = f.life * f.spread;
      f.glow = heat >= f.glow ? heat : Math.max(heat, f.glow - dt * 0.15);
    }
    if (this.fronts.some((f) => f.burning && !f.held && f.spread >= 1)) {
      this.consumed += dt;
      if (this.consumed > burnSeconds) this.extinguish();
    }
  }
  /** @internal Move the front on and publish it to the shaders. */
  tick(dt) {
    this.spreadOn(dt);
    this.clock = (this.clock + dt * this.look.speed) % 8192;
    const lit = this.fronts.some((f) => f.life > 0);
    this.linger = lit ? 3.2 : Math.max(0, this.linger - dt);
    if (this.wasBurning && !lit) {
      this.wasBurning = false;
      this.onOut?.();
    }
    const { shared, surface, look } = this;
    shared.uFrontCount.value = this.fronts.length;
    shared.uFireTime.value = this.clock;
    shared.uSustain.value = look.sustain;
    this.fronts.forEach((f, k) => {
      const { width, reach } = surface.band(f);
      shared.uFronts.value[k].set(f.at.x, f.at.y, f.at.z, reach);
      shared.uFrontState.value[k].set(1 / width, f.life, Math.min(1, f.spread * 3.5), Math.min(1, f.glow * 1.6));
    });
    for (const c of this.chars) {
      c.visible = this.fronts.length > 0 && look.charring + look.glow > 0;
      for (const m of materials(c)) {
        const burn = m.userData.fire.uBurnLook.value;
        burn.z = look.glow;
        burn.w = look.charring;
      }
    }
    surface.worldBounds(this.bounds);
    this.sampleIn -= dt;
    if (this.sampleIn <= 0) {
      this.sampleIn = 0.12;
      this.flames.length = 0;
      if (lit) surface.reached(this.fronts, this.grasp);
      const sum = new THREE6.Vector3();
      let weight = 0;
      if (lit) {
        surface.eachFlame(this.fronts, (i, heat) => {
          const at = surface.sampleWorld(i, new THREE6.Vector3());
          if (heat > 0.25) this.flames.push(at);
          sum.addScaledVector(at, heat);
          weight += heat;
        });
      }
      if (weight > 0) this.center.copy(sum.divideScalar(weight));
      else if (!lit) this.bounds.getCenter(this.center);
    }
    this.frame(dt, lit);
  }
  /** Grow the simulated box and the flames with the fire, so a small fire on a large object gets the whole grid. */
  frame(dt, lit) {
    const { grasp, hull, region, bounds } = this;
    const held = this.fronts.some((f) => f.held);
    const full = this.flameHeight * (0.4 + 0.6 * THREE6.MathUtils.smoothstep(this.fullness, 0, 0.5));
    if (this.linger <= 0 || grasp.isEmpty()) this.fresh = true;
    if (grasp.isEmpty()) {
      region.copy(bounds);
      return;
    }
    const middle = bounds.getCenter(new THREE6.Vector3());
    if (lit) {
      const min = grasp.min.clone().sub(middle), max = grasp.max.clone().sub(middle);
      if (this.fresh || held) {
        hull.set(min, max);
        this.scale = full;
      } else {
        hull.min.lerp(min, 1 - Math.exp(-dt * 5));
        hull.max.lerp(max, 1 - Math.exp(-dt * 5));
        this.scale = THREE6.MathUtils.lerp(this.scale, full, 1 - Math.exp(-dt * 3));
      }
      this.fresh = false;
    }
    region.min.copy(hull.min).add(middle);
    region.max.copy(hull.max).add(middle);
  }
  /** @internal Overall strength of the flame, for the light, the sound and the size of the fire. */
  get heat() {
    return Math.max(0, ...this.fronts.map((f) => f.life * f.spread));
  }
  /** @internal Spread of the live and dying fronts, which sets how full the flame is. */
  get fullness() {
    return Math.max(0, ...this.fronts.filter((f) => f.life > 0).map((f) => f.spread));
  }
  /** @internal */
  connect(volume2) {
    this.volume = volume2;
    this.surface.connect({ ...this.shared, ...volume2.sourceUniforms });
  }
};

// fire-kit/FireSound.ts
import * as THREE7 from "three";
var RATE = 24e3;
function synthesizeFire(crackle) {
  const n = (crackle ? 11 : 7) * RATE;
  const wave = new Float32Array(n);
  let seed = crackle ? 121 : 203;
  const unit = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed & 16777215) / 16777216;
  };
  const noise = () => unit() * 2 - 1;
  if (crackle) {
    for (let k = 0; k < 184; k++) {
      const at = Math.floor(unit() * n);
      let amp = 0.035 + 0.5 * unit() ** 4;
      const damp = 0.989 + 8e-3 * noise();
      const step = 0.21 + 0.16 * noise();
      for (let j = 0; j < 1050; j++) {
        const i = (at + j) % n;
        wave[i] = (wave[i] ?? 0) + amp * (0.79 * noise() + 0.47 * Math.sin(step * j));
        amp *= damp;
      }
    }
  } else {
    let bass = 0, middle = 0, low = 0, deep = 0, swell = 0, gust = 0;
    for (let i = 0; i < n; i++) {
      middle += (noise() - middle) * 0.21;
      bass += (middle - bass) * 0.067;
      low += (bass - low) * 0.039;
      deep += (low - deep) * 0.014;
      swell += (noise() - swell) * 12e-4;
      gust += (swell - gust) * 92e-5;
      const air = THREE7.MathUtils.clamp(0.93 + 24 * gust, 0.38, 1.54);
      wave[i] = (1.94 * (low - deep) + 0.49 * bass + 0.12 * middle) * air * Math.min(1, Math.min(i, n - 1 - i) / 750);
    }
  }
  for (let i = 0; i < n; i++) wave[i] = THREE7.MathUtils.clamp(wave[i] ?? 0, -0.96, 0.96);
  return wave;
}
var loops = /* @__PURE__ */ new WeakMap();
function buffers(context) {
  let pair = loops.get(context);
  if (!pair) {
    pair = [false, true].map((crackle) => {
      const wave = synthesizeFire(crackle);
      const buffer = context.createBuffer(1, wave.length, RATE);
      buffer.copyToChannel(wave, 0);
      return buffer;
    });
    loops.set(context, pair);
  }
  return pair;
}
var FireSound = class {
  group = new THREE7.Group();
  air;
  pops;
  level = 0;
  constructor(listener, variation) {
    const [air, pops] = buffers(listener.context);
    const voice = (buffer, pitch) => {
      const audio = new THREE7.PositionalAudio(listener);
      audio.setBuffer(buffer);
      audio.setLoop(true);
      audio.setPlaybackRate(pitch);
      audio.setVolume(0);
      audio.offset = variation * 1.007 % buffer.duration;
      audio.play();
      this.group.add(audio);
      return audio;
    };
    this.air = voice(air, 0.91 + 0.06 * (variation % 4));
    this.pops = voice(pops, 0.95 + 0.07 * (variation % 3));
    this.group.name = "Dynamic Fire sound";
  }
  update(at, height, heat, volume2, crackle, swell, dt) {
    this.group.position.copy(at);
    this.level += THREE7.MathUtils.clamp(heat - this.level, -7 * dt, 7 * dt);
    for (const voice of [this.air, this.pops]) {
      voice.setRefDistance(THREE7.MathUtils.clamp(height * 0.76, 0.5, 3.2));
      voice.setMaxDistance(Math.max(7, height * 9));
    }
    this.air.setVolume(volume2 * this.level * swell);
    this.pops.setVolume(Math.min(1, volume2 * this.level * crackle * 1.41));
  }
  dispose() {
    for (const voice of [this.air, this.pops]) {
      if (voice.isPlaying) voice.stop();
      voice.disconnect();
    }
    this.group.removeFromParent();
  }
};

// fire-kit/FireVolume.ts
import * as THREE8 from "three";
var FIRE_TIERS = {
  high: { grid: [64, 80], rate: 40, layers: 64, scale: 1, sparks: 128, fine: true },
  balanced: { grid: [44, 56], rate: 30, layers: 44, scale: 0.66, sparks: 80, fine: true },
  low: { grid: [28, 36], rate: 15, layers: 26, scale: 0.45, sparks: 44, fine: false }
};
function grid(w, h) {
  const target = new THREE8.WebGL3DRenderTarget(w, h, w, { depthBuffer: false });
  const t = target.texture;
  t.format = THREE8.RGBAFormat;
  t.type = THREE8.HalfFloatType;
  t.minFilter = t.magFilter = THREE8.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE8.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  return target;
}
function sheet(w, h) {
  return new THREE8.WebGLRenderTarget(w, h, {
    depthBuffer: false,
    minFilter: THREE8.NearestFilter,
    magFilter: THREE8.NearestFilter,
    generateMipmaps: false
  });
}
var FireVolume = class {
  constructor(tier, noise, bodyUniforms) {
    this.tier = tier;
    const [w, h] = tier.grid;
    this.w = w;
    this.h = h;
    this.current = grid(w, h);
    this.previous = grid(w, h);
    this.shown = grid(w, h);
    this.shade = grid(w / 2, h / 2);
    const tiles = Math.ceil(Math.sqrt(w));
    this.source = sheet(tiles * w, tiles * h);
    this.columns = sheet(w / 2, h / 2);
    this.span = sheet(2, 1);
    this.shared = {
      uSlice: { value: 0 },
      uGrid: { value: new THREE8.Vector3(w, h, w) },
      uLower: { value: this.lower },
      uExtent: { value: this.extent },
      uPriorLower: { value: this.priorLower },
      uPriorExtent: { value: this.priorExtent },
      uAnchor: { value: new THREE8.Vector3() },
      uDrift: { value: new THREE8.Vector3() },
      uHeight: { value: 1 },
      uTurbulence: { value: 1 },
      uTime: { value: 0 }
    };
    this.sourceUniforms = {
      uLower: this.shared.uLower,
      uExtent: this.shared.uExtent,
      uGrid: this.shared.uGrid,
      uHeight: this.shared.uHeight,
      uTiles: { value: tiles }
    };
    const gas = { ...this.shared, uPattern: { value: noise.pattern }, uPrevious: { value: null } };
    this.transport = new GpuPass(TRANSPORT_FRAGMENT, {
      ...gas,
      uSource: { value: this.source.texture },
      uTiles: { value: tiles },
      uDt: { value: 0 },
      uHistory: { value: 0 },
      uHeat: { value: 0 },
      uTime: { value: 0 }
    });
    this.shine = new GpuPass(SHINE_FRAGMENT, { ...gas, uPrevious: { value: null } });
    this.present = new GpuPass(PRESENT_FRAGMENT, {
      ...gas,
      uPrevious: { value: null },
      uLatest: { value: null },
      uLatestLower: { value: this.currentLower },
      uLatestExtent: { value: this.currentExtent },
      uInterval: { value: 0 },
      uPart: { value: 0 }
    });
    this.column = new GpuPass(COLUMN_FRAGMENT, { ...this.shared, uState: { value: this.shown.texture } });
    this.extents = new GpuPass(SPAN_FRAGMENT, { ...this.shared, uColumns: { value: this.columns.texture } });
    this.body = new THREE8.Mesh(
      new THREE8.BoxGeometry(1, 1, 1),
      new THREE8.ShaderMaterial({
        vertexShader: BODY_VERTEX,
        fragmentShader: BODY_FRAGMENT,
        side: THREE8.BackSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        defines: tier.fine ? { FIRE_FINE: "" } : {},
        toneMapped: false,
        blending: THREE8.CustomBlending,
        blendSrc: THREE8.OneFactor,
        blendDst: THREE8.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE8.OneFactor,
        blendDstAlpha: THREE8.OneMinusSrcAlphaFactor,
        uniforms: {
          ...bodyUniforms,
          uGrid: this.shared.uGrid,
          uLower: this.shared.uLower,
          uExtent: this.shared.uExtent,
          uAnchor: this.shared.uAnchor,
          uHeight: this.shared.uHeight,
          uTime: this.shared.uTime,
          uTurbulence: this.shared.uTurbulence,
          uLayers: { value: tier.layers },
          uState: { value: this.shown.texture },
          uShade: { value: this.shade.texture },
          uSpan: { value: this.span.texture },
          uPattern: { value: noise.pattern },
          uWeave: { value: noise.weave }
        }
      })
    );
    this.body.frustumCulled = false;
    this.body.matrixAutoUpdate = false;
    this.stage.matrixWorldAutoUpdate = false;
  }
  tier;
  /** Where the surface points write their flame, one tile per layer of the grid. */
  source;
  /** Grid uniforms for the source points. */
  sourceUniforms;
  body;
  box = new THREE8.Box3();
  primed = false;
  w;
  h;
  current;
  previous;
  shown;
  shade;
  columns;
  span;
  shared;
  transport;
  shine;
  present;
  column;
  extents;
  stage = new THREE8.Scene();
  lower = new THREE8.Vector3();
  extent = new THREE8.Vector3();
  currentLower = new THREE8.Vector3();
  currentExtent = new THREE8.Vector3();
  priorLower = new THREE8.Vector3();
  priorExtent = new THREE8.Vector3();
  elapsed = 0;
  interval = 1 / 30;
  lastHeat = 0;
  /** GPU memory of this fire's own grids in bytes. */
  get bytes() {
    const cells = this.w * this.h * this.w;
    return cells * 8 * 3 + cells + this.source.width * this.source.height * 4;
  }
  /** The box the gas can fill. It moves with the object and leans with the wind. */
  place(bounds, height, wind) {
    const side = height * 0.74;
    const push = wind.clone().multiplyScalar(0.56);
    const box = this.box.copy(bounds);
    box.min.x -= side;
    box.min.z -= side;
    box.min.y -= height * 0.085;
    box.max.x += side;
    box.max.z += side;
    box.max.y += height * 0.085;
    box.expandByPoint(bounds.max.clone().add(push).addScalar(height * 0.29).setY(bounds.max.y + height * 2.6));
    box.expandByPoint(bounds.min.clone().add(push).addScalar(-height * 0.29).setY(bounds.min.y + height * 1.27));
    return box;
  }
  /** Advance the air and prepare this frame's gas. Call inside isolated(). */
  update(renderer, points, input, dt) {
    const { shared, lower, extent } = this;
    const { height } = input;
    const wind = input.wind.clone().clampLength(0, 3 * height);
    this.place(input.bounds, height, wind);
    lower.copy(this.box.min);
    this.box.getSize(extent);
    this.elapsed += dt;
    shared.uHeight.value = height;
    shared.uTurbulence.value = input.turbulence;
    shared.uTime.value = input.time;
    shared.uDrift.value.copy(wind);
    let rate = this.tier.rate * THREE8.MathUtils.lerp(0.4, 1, THREE8.MathUtils.clamp((input.cover - 0.03) / 0.19, 0, 1));
    const cell = (extent.x / this.w) ** 2 + (extent.y / this.h) ** 2 + (extent.z / this.w) ** 2;
    if (this.primed && lower.distanceToSquared(this.currentLower) > 0.2 * cell) rate = Math.min(60, rate * 2.5);
    const wait = 1 / rate;
    const middle = lower.clone().addScaledVector(extent, 0.5);
    const was = this.currentLower.clone().addScaledVector(this.currentExtent, 0.5);
    const reset = !this.primed || input.heat - this.lastHeat > 0.36 || was.distanceToSquared(middle) > height * height * 2.25 || this.currentExtent.distanceToSquared(extent) > height * height * 1.21;
    this.lastHeat = input.heat;
    if (reset || this.elapsed >= wait - 1e-5) this.step(renderer, points, input, reset, wait, middle);
    const p = this.present.uniforms;
    p.uPrevious.value = this.previous.texture;
    p.uLatest.value = this.current.texture;
    p.uInterval.value = this.interval;
    p.uPart.value = THREE8.MathUtils.clamp((this.elapsed + dt) / Math.max(1e-3, this.interval), 0, 1);
    this.fill(renderer, this.present, this.shown);
    this.column.render(renderer, this.columns);
    this.extents.render(renderer, this.span);
    this.body.material.uniforms.uLayers.value = Math.round(this.tier.layers * THREE8.MathUtils.lerp(0.5, 1, Math.min(1, input.cover * 3)));
  }
  step(renderer, points, input, reset, wait, middle) {
    const { shared, lower, extent } = this;
    if (reset) {
      shared.uAnchor.value.copy(middle);
      this.currentLower.copy(lower);
      this.currentExtent.copy(extent);
    }
    this.draw(renderer, points);
    const stale = !reset && this.elapsed > 0.4;
    const dt = reset ? 0.05 : stale ? 0.08 : Math.min(this.elapsed, 0.095);
    const rounds = reset || stale ? 8 : 1;
    const u = this.transport.uniforms;
    u.uHeat.value = THREE8.MathUtils.clamp(input.heat, 0, 1);
    u.uDt.value = dt;
    for (let i = 0; i < rounds; i++) {
      [this.current, this.previous] = [this.previous, this.current];
      this.priorLower.copy(this.currentLower);
      this.priorExtent.copy(this.currentExtent);
      this.currentLower.copy(lower);
      this.currentExtent.copy(extent);
      u.uHistory.value = reset && i === 0 ? 0 : 1;
      u.uTime.value = input.time - dt * (rounds - 1 - i);
      u.uPrevious.value = this.previous.texture;
      this.fill(renderer, this.transport, this.current);
    }
    this.shine.uniforms.uPrevious.value = this.current.texture;
    this.fill(renderer, this.shine, this.shade);
    this.interval = Math.max(wait, dt);
    this.elapsed = 0;
    this.primed = true;
  }
  fill(renderer, pass, target) {
    for (let z = 0; z < target.depth; z++) {
      this.shared.uSlice.value = z;
      pass.render(renderer, target, z);
    }
  }
  draw(renderer, points) {
    renderer.setRenderTarget(this.source);
    const color = renderer.getClearColor(new THREE8.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0, 0);
    renderer.clear(true, false, false);
    renderer.setClearColor(color, alpha);
    this.stage.children.length = 0;
    this.stage.children.push(...points);
    renderer.render(this.stage, blank);
    this.stage.children.length = 0;
  }
  /** Give the grids back and keep the compiled shaders. */
  release() {
    for (const t of [this.current, this.previous, this.shown, this.shade, this.source, this.columns, this.span]) t.dispose();
    this.primed = false;
  }
  dispose() {
    this.release();
    for (const p of [this.transport, this.shine, this.present, this.column, this.extents]) p.dispose();
    this.body.geometry.dispose();
    this.body.material.dispose();
  }
};
var blank = new THREE8.Camera();

// fire-kit/FireSystem.ts
var DEPTH_VERTEX = (
  /* glsl */
  `
#include <common>
#include <batching_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
varying float vDistance;
varying vec2 vMaskUv;
uniform mat3 uMaskTransform;
void main() {
  vMaskUv = (uMaskTransform * vec3(uv, 1.0)).xy;
  #include <batching_vertex>
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vDistance = -mvPosition.z;
}
`
);
var DEPTH_FRAGMENT = (
  /* glsl */
  `
varying float vDistance;
varying vec2 vMaskUv;
uniform sampler2D uMask;
uniform float uMaskAt;
void main() {
  if (uMaskAt > 0.0 && texture2D(uMask, vMaskUv).a < uMaskAt) discard;
  gl_FragColor = vec4(vDistance, 0.0, 0.0, 1.0);
}
`
);
var COMPOSITE_FRAGMENT = (
  /* glsl */
  `
uniform sampler2D uPicture;
uniform vec2 uCanvas, uTexel;
uniform float uDisplay, uExposure, uPeak;
void main() {
  vec2 uv = gl_FragCoord.xy / uCanvas;
  // Four soft taps melt the offset between neighbouring rays.
  vec4 fire = 0.25 * (texture2D(uPicture, uv + uTexel * vec2(0.7, 0.3)) + texture2D(uPicture, uv + uTexel * vec2(-0.3, 0.7))
    + texture2D(uPicture, uv + uTexel * vec2(-0.7, -0.3)) + texture2D(uPicture, uv + uTexel * vec2(0.3, -0.7)));
  if (fire.a + fire.r < 0.002) discard;
  // Filmic curves wash flame out to cream. This curve keeps orange orange.
  vec3 kept = 1.0 - exp(-1.5 * uExposure * fire.rgb);
  if (uDisplay > 0.5) {
    // Encode smoke by its own colour and then thin it out. Encoding the thinned light paints a white rim round it.
    vec3 glow = linearToOutputTexel(vec4(kept, 1.0)).rgb;
    vec3 veil = linearToOutputTexel(vec4(min(kept / max(fire.a, 1e-3), 1.0), 1.0)).rgb * fire.a;
    float burns = smoothstep(0.30, 0.85, max(kept.r, max(kept.g, kept.b)) / max(fire.a, 1e-3));
    gl_FragColor = vec4(mix(veil, glow, burns), fire.a);
    // The colours underneath are display colours by now. Adding light there would burn out a bright
    // background, so the flame covers it in step with its own brightness.
    gl_FragColor.a = max(fire.a, 0.85 * burns * max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)));
  } else {
    // Into a linear target that bloom and a tone curve still follow. Deeper colour and a modest peak
    // survive both, and leave only the cores above 1 for the bloom.
    float flame = smoothstep(0.25, 0.9, fire.r);
    gl_FragColor = vec4(mix(fire.rgb, kept * kept * uPeak / uExposure, flame), fire.a);
  }
}
`
);
function seeThrough(object) {
  if (object.userData.dynamicFire || object.userData.fireIgnoresDepth) return true;
  const { material } = object;
  if (!material) return false;
  if (!object.isMesh) return true;
  const first = Array.isArray(material) ? material[0] : material;
  return !first || first.transparent || !first.depthWrite || first.transmission > 0;
}
var FireSystem = class _FireSystem {
  constructor(renderer, scene, camera2, options = {}) {
    this.renderer = renderer;
    this.scene = scene;
    if (!_FireSystem.supported(renderer)) throw new Error("Dynamic Fire needs THREE.WebGLRenderer on WebGL2 with half-float render targets.");
    this.camera = camera2;
    this.quality = options.quality ?? _FireSystem.suggestQuality(renderer);
    this.tier = FIRE_TIERS[this.quality];
    this.maxActive = options.maxActive ?? { high: 8, balanced: 5, low: 3 }[this.quality];
    this.adaptive = options.adaptive ?? true;
    this.sky = new THREE9.Color(options.sky ?? 16777215);
    this.listener = options.listener;
    let noise;
    isolated(renderer, () => {
      noise = bakeFireNoise(renderer);
    });
    this.noise = noise;
    const exact = !!renderer.getContext().getExtension("EXT_color_buffer_float");
    this.depth = new THREE9.WebGLRenderTarget(4, 4, {
      type: exact ? THREE9.FloatType : THREE9.HalfFloatType,
      format: THREE9.RedFormat,
      minFilter: THREE9.NearestFilter,
      magFilter: THREE9.NearestFilter,
      generateMipmaps: false
    });
    this.picture = new THREE9.WebGLRenderTarget(4, 4, { type: THREE9.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    this.depthMaterial = new THREE9.ShaderMaterial({
      vertexShader: DEPTH_VERTEX,
      fragmentShader: DEPTH_FRAGMENT,
      side: THREE9.DoubleSide,
      toneMapped: false,
      blending: THREE9.NoBlending,
      uniforms: { uMask: { value: null }, uMaskAt: { value: 0 }, uMaskTransform: { value: new THREE9.Matrix3() } }
    });
    this.depthMaterial.onBeforeRender = (_r, _s, _c, _g, object) => {
      const { material } = object;
      const first = Array.isArray(material) ? material[0] : material;
      const map = first.alphaTest > 0 ? first.alphaMap ?? first.map : null;
      const u = this.depthMaterial.uniforms;
      if (u.uMask.value === map && !map) return;
      u.uMask.value = map;
      u.uMaskAt.value = map ? first.alphaTest : 0;
      if (map) {
        if (map.matrixAutoUpdate) map.updateMatrix();
        u.uMaskTransform.value.copy(map.matrix);
      }
      this.depthMaterial.uniformsNeedUpdate = true;
    };
    this.bodyUniforms = {
      uSky: { value: this.sky },
      uNear: { value: 0.1 },
      uPixel: { value: 1e-3 },
      uOrtho: { value: 0 },
      uForward: { value: new THREE9.Vector3() },
      uSceneDepth: { value: this.depth.texture },
      uResolution: { value: new THREE9.Vector2(1, 1) },
      uFog: { value: new THREE9.Vector4() },
      uFogRange: { value: new THREE9.Vector2() }
    };
    this.stage.matrixWorldAutoUpdate = false;
    const triangle2 = new THREE9.BufferGeometry();
    triangle2.setAttribute("position", new THREE9.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.composite = new THREE9.Mesh(triangle2, new THREE9.ShaderMaterial({
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: COMPOSITE_FRAGMENT,
      uniforms: { uPicture: { value: this.picture.texture }, uCanvas: { value: new THREE9.Vector2(1, 1) }, uTexel: { value: new THREE9.Vector2() }, uDisplay: { value: 1 }, uExposure: { value: 1 }, uPeak: { value: 1.25 } },
      transparent: true,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      blending: THREE9.CustomBlending,
      blendSrc: THREE9.OneFactor,
      blendDst: THREE9.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE9.OneFactor,
      blendDstAlpha: THREE9.OneMinusSrcAlphaFactor
    }));
    this.composite.material.uniforms.uPeak.value = options.peak ?? 1.25;
    this.composite.name = "Dynamic Fire flames";
    this.composite.userData.dynamicFire = true;
    this.composite.frustumCulled = false;
    this.composite.renderOrder = 1e3;
    this.composite.raycast = () => {
    };
    this.composite.visible = false;
    this.composite.onBeforeRender = (r, _scene, view) => {
      const u = this.composite.material.uniforms;
      const into = r.getRenderTarget();
      if (into) u.uCanvas.value.set(into.width, into.height);
      else r.getDrawingBufferSize(u.uCanvas.value);
      u.uDisplay.value = into ? 0 : 1;
      u.uExposure.value = r.toneMapping === THREE9.NoToneMapping ? 1 : r.toneMappingExposure;
      u.uTexel.value.set(1 / this.picture.width, 1 / this.picture.height);
      if (view !== this.camera) u.uCanvas.value.set(-1, -1);
      this.composite.material.uniformsNeedUpdate = true;
    };
    scene.add(this.composite);
    for (let i = 0; i < (options.lights ?? (this.quality === "low" ? 1 : 2)); i++) {
      const light = new THREE9.PointLight(16777215, 0, 1, 2);
      light.name = "Dynamic Fire light";
      light.userData.dynamicFire = true;
      scene.add(light);
      this.lights.push(light);
      this.flicker.push(i * 3.1);
    }
  }
  renderer;
  scene;
  /** Metres per second. Leans flames, carries smoke and sparks and steers new fronts. */
  wind = new THREE9.Vector3();
  quality;
  /** Brightness of the sky on the smoke. */
  sky;
  /** Change it when your game switches cameras. */
  camera;
  /** Burning objects set neighbours alight that touch their flames. 0 turns it off. */
  contagion = 1;
  /** @internal */
  tier;
  /** @internal */
  noise;
  list = [];
  lights = [];
  flicker = [];
  sounds = /* @__PURE__ */ new Map();
  listener;
  depth;
  picture;
  depthMaterial;
  composite;
  stage = new THREE9.Scene();
  bodyUniforms;
  canvas = new THREE9.Vector2();
  frustum = new THREE9.Frustum();
  maxActive;
  adaptive;
  strain = 1;
  slow = 0;
  /** A smaller picture on trial: the frame time before it, and frames until the verdict. */
  trial = null;
  settled = 0;
  spare = null;
  crowded = /* @__PURE__ */ new Set();
  lastFrame = 0;
  spreadIn = 0;
  nextSeed = 0;
  /** WebGL2 with renderable half-float textures. Every browser of the last years has it, WebGPURenderer does not. */
  static supported(renderer) {
    if (!renderer.isWebGLRenderer) return false;
    const gl = renderer.getContext();
    return !!gl && "texStorage3D" in gl && !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  }
  /** Low for phones, tablets and software renderers, balanced otherwise. Offer `high` as a setting. */
  static suggestQuality(renderer) {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return "low";
    if (typeof navigator === "undefined") return "balanced";
    const { userAgent, maxTouchPoints } = navigator;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || /Macintosh/.test(userAgent) && maxTouchPoints > 1 ? "low" : "balanced";
  }
  /** Make an object able to burn. Nothing is drawn until ignite(). Build fires while loading, not at the hit. */
  add(target, options = {}) {
    const fire = new DynamicFire(target, this, options, this.nextSeed++);
    this.scene.add(fire.embers.mesh);
    this.list.push(fire);
    return fire;
  }
  get fires() {
    return this.list;
  }
  /** Put every fire out. */
  extinguish() {
    for (const fire of this.list) fire.extinguish();
  }
  /** Every object clean again. */
  reset() {
    for (const fire of this.list) fire.reset();
  }
  /**
   * Compile every shader behind the loading screen, so that the first fire does not stall the game.
   * Call it once after the fires are added, while none burns.
   * @param render draws one frame the way the game does, such as () => composer.render()
   */
  warmUp(render) {
    if (this.spare || this.list.some((f) => f.linger > 0)) return;
    const { scene, camera: camera2 } = this;
    camera2.updateWorldMatrix(true, false);
    const scrap = new THREE9.Mesh(new THREE9.PlaneGeometry(0.1, 0.1), new THREE9.MeshStandardMaterial());
    scrap.position.set(0, 0, -(camera2.near ?? 0.1) - 1).applyMatrix4(camera2.matrixWorld);
    scene.add(scrap);
    const probe = this.add(scrap);
    this.nextSeed--;
    probe.burn = 1;
    this.update(1 / 60);
    const shown2 = this.list.map((f) => f.show());
    render();
    shown2.forEach((restore) => restore());
    this.release(probe);
    probe.embers.mesh.removeFromParent();
    probe.volume?.release();
    scrap.removeFromParent();
    this.spare = probe;
    this.update(0);
  }
  /**
   * Turn sound on after the first user gesture. The listener usually sits on the camera. Under a far
   * or orthographic camera put it at the place the player looks at instead.
   */
  listen(listener) {
    this.listener = listener;
  }
  /** The hottest fire at a point, 0 to 1. */
  heatAt(point) {
    return Math.max(0, ...this.list.map((f) => f.heatAt(point)));
  }
  /** GPU memory of the grids, in bytes, without the two screen-sized pictures. */
  get bytes() {
    return this.list.reduce((sum, f) => sum + (f.volume?.bytes ?? 0), Math.round(3 * 64 ** 3 * 4 * 8 / 7));
  }
  /** @internal */
  release(fire) {
    const i = this.list.indexOf(fire);
    if (i >= 0) this.list.splice(i, 1);
    this.sounds.get(fire)?.dispose();
    this.sounds.delete(fire);
  }
  /**
   * Advance every fire and draw the flames for this frame. Call it after you have moved your objects
   * and the camera, and before you render.
   * @param delta seconds since the last frame. Pass 0 to hold the picture.
   */
  update(delta) {
    const dt = THREE9.MathUtils.clamp(delta, 0, 0.1);
    const { renderer, camera: camera2 } = this;
    camera2.updateWorldMatrix(true, false);
    for (const fire of this.list) {
      fire.target.updateWorldMatrix(true, true);
      fire.tick(dt);
    }
    if (dt > 0) this.pass(dt);
    const view = new THREE9.Matrix4().multiplyMatrices(camera2.projectionMatrix, camera2.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(view, renderer.coordinateSystem);
    const eye = new THREE9.Vector3().setFromMatrixPosition(camera2.matrixWorld);
    const box = new THREE9.Box3();
    const active = [];
    for (const fire of this.list) {
      if (fire.linger <= 0) {
        if (fire.volume) fire.volume.primed = false;
        continue;
      }
      const height = Math.max(fire.scale, 0.05);
      box.copy(fire.region).expandByScalar(height * 0.8);
      box.max.y += height * 1.8;
      if (!this.frustum.intersectsBox(box)) continue;
      const distance = box.distanceToPoint(eye);
      const p = camera2.projectionMatrix.elements;
      const half = camera2.isOrthographicCamera ? 1 / p[5] : Math.max(1e-3, distance) / p[5];
      active.push({ fire, distance, cover: Math.min(1, height / (2 * half)) });
    }
    const rank = (a) => a.cover + (a.fire.heat > 0.02 ? 10 : 0);
    this.crowded.clear();
    for (const a of active.sort((a2, b) => rank(b) - rank(a2)).splice(this.maxActive)) this.crowded.add(a.fire);
    active.sort((a, b) => a.distance - b.distance);
    const u = this.composite.material;
    this.composite.visible = active.length > 0;
    if (active.length) {
      this.govern(delta);
      this.resize();
      isolated(renderer, () => {
        this.drawDepth(active.map((a) => a.fire));
        for (const { fire, cover } of active) this.simulate(fire, cover, dt);
        this.drawFlames(active.map((a) => a.fire));
      });
      u.uniforms.uPicture.value = this.picture.texture;
    }
    for (const fire of this.list) {
      const { look, embers } = fire;
      const rate = fire.heat * look.sparks;
      if (dt > 0 && (rate > 0 || embers.mesh.visible)) embers.update(dt, fire.clock, Math.max(fire.scale, 0.05), rate, this.wind, look.turbulence, fire.flamePoints);
      embers.uniforms.uPixel.value = 1 / Math.max(1, this.canvas.y * camera2.projectionMatrix.elements[5]);
    }
    this.shine(dt);
    this.speak(dt);
  }
  simulate(fire, cover, dt) {
    if (!fire.volume) fire.connect(new FireVolume(this.tier, this.noise, { ...this.bodyUniforms, uLook: { value: new THREE9.Vector4() }, uTint: { value: fire.tint }, uNearSmokeFade: { value: 0 } }));
    const { look, surface, volume: volume2 } = fire;
    surface.pose();
    const u = volume2.body.material.uniforms;
    u.uLook.value.set(look.flames, look.smoke * Math.min(1, fire.linger * 0.8), 0, look.glow);
    volume2.update(this.renderer, surface.pieces.map((p) => p.points), {
      bounds: fire.region,
      height: Math.max(fire.scale, 0.05),
      heat: fire.fullness,
      wind: this.wind,
      turbulence: look.turbulence,
      time: fire.clock,
      cover
    }, dt * look.speed);
  }
  resize() {
    this.renderer.getDrawingBufferSize(this.canvas);
    const scale = this.tier.scale * this.strain;
    const w = Math.max(4, Math.round(this.canvas.x * scale));
    const h = Math.max(4, Math.round(this.canvas.y * scale));
    if (this.picture.width !== w || this.picture.height !== h) {
      this.picture.setSize(w, h);
      this.depth.setSize(w, h);
    }
    this.bodyUniforms.uResolution.value.set(w, h);
  }
  /** Shrink the flame picture when frames stay slow, and grow it back carefully. */
  govern(delta) {
    if (!this.adaptive || delta <= 0) return;
    const now = performance.now();
    const frame = now - this.lastFrame;
    this.lastFrame = now;
    if (frame > 250) return;
    this.slow = THREE9.MathUtils.lerp(this.slow || 16, frame, 0.05);
    if (this.trial) {
      if (--this.trial.left > 0) return;
      if (this.slow > this.trial.before * 0.94) {
        this.strain = Math.min(1, this.strain + 0.15);
        this.settled = now + 15e3;
      }
      this.trial = null;
    } else if (now < this.settled) return;
    else if (this.slow > 24 && this.strain > 0.5) {
      this.trial = { before: this.slow, left: 60 };
      this.strain = Math.max(0.5, this.strain - 0.15);
    } else if (this.slow < 17.2 && this.strain < 1 && now % 4e3 < frame) this.strain = Math.min(1, this.strain + 0.05);
  }
  /** View distance of the solid scene at the size of the flame picture. Only what can cover a flame is drawn. */
  drawDepth(fires) {
    const { renderer, scene, camera: camera2 } = this;
    const hidden = [];
    const windows = fires.map((f) => {
      const box = f.region.clone().expandByScalar(f.scale * 0.8);
      box.max.y += f.scale * 1.9;
      return this.windowOf(box.expandByPoint(box.max.clone().addScaledVector(this.wind, 0.6)).expandByPoint(box.min.clone().addScaledVector(this.wind, 0.6)));
    });
    scene.traverseVisible((o) => {
      if (seeThrough(o) || o.isMesh && !this.covers(o, windows)) hidden.push(o);
    });
    const masks = hidden.map((o) => o.layers.mask);
    for (const o of hidden) o.layers.mask = 0;
    const { overrideMaterial, background, fog } = scene;
    scene.overrideMaterial = this.depthMaterial;
    scene.background = null;
    const clear = renderer.getClearColor(new THREE9.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.depth);
    renderer.setClearColor(new THREE9.Color(FAR, 0, 0), 1);
    renderer.clear(true, true, false);
    renderer.render(scene, camera2);
    renderer.setClearColor(clear, alpha);
    scene.overrideMaterial = overrideMaterial;
    scene.background = background;
    scene.fog = fog;
    hidden.forEach((o, i) => {
      o.layers.mask = masks[i];
    });
  }
  /** Where a box lies on the screen and how far back it goes. */
  windowOf(box) {
    const { camera: camera2 } = this;
    const w = { left: Infinity, right: -Infinity, low: Infinity, high: -Infinity, far: 0 };
    const p = new THREE9.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(camera2.matrixWorldInverse);
      w.far = Math.max(w.far, -p.z);
      if (-p.z < 0.05 && !camera2.isOrthographicCamera) return { left: -1, right: 1, low: -1, high: 1, far: Infinity };
      p.applyMatrix4(camera2.projectionMatrix);
      w.left = Math.min(w.left, p.x);
      w.right = Math.max(w.right, p.x);
      w.low = Math.min(w.low, p.y);
      w.high = Math.max(w.high, p.y);
    }
    return w;
  }
  /** Could this mesh stand in front of a flame, or inside it? Anything unsure counts as yes. */
  covers(mesh, windows) {
    if (!mesh.frustumCulled) return true;
    const own = mesh;
    const ball = new THREE9.Sphere();
    if (own.isInstancedMesh || mesh.isSkinnedMesh || mesh.isBatchedMesh) {
      if (own.boundingSphere === void 0) return true;
      if (own.boundingSphere === null) own.computeBoundingSphere();
      ball.copy(own.boundingSphere);
    } else {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      ball.copy(mesh.geometry.boundingSphere);
    }
    const { camera: camera2 } = this;
    ball.applyMatrix4(mesh.matrixWorld).applyMatrix4(camera2.matrixWorldInverse);
    const { x, y, z } = ball.center, r = ball.radius, near = -z - r;
    const m = camera2.projectionMatrix.elements;
    const flat = camera2.isOrthographicCamera;
    return windows.some((w) => {
      if (near > w.far) return false;
      if (!flat && near < 0.05) return -z + r > 0;
      const k = flat ? 1 : 1 / near;
      const at = flat ? 1 : 1 / -z;
      const cx = x * m[0] * at + (flat ? m[12] : 0), cy = y * m[5] * at + (flat ? m[13] : 0);
      const spread = (Math.abs(x) + r) * (k - at);
      const rise = (Math.abs(y) + r) * (k - at);
      const wide = (r * k + (flat ? 0 : spread)) * m[0], tall = (r * k + (flat ? 0 : rise)) * m[5];
      return cx + wide > w.left && cx - wide < w.right && cy + tall > w.low && cy - tall < w.high;
    });
  }
  drawFlames(fires) {
    const { renderer, camera: camera2, bodyUniforms: u } = this;
    u.uOrtho.value = camera2.isOrthographicCamera ? 1 : 0;
    u.uPixel.value = 2 / (camera2.projectionMatrix.elements[5] * this.picture.height);
    u.uNear.value = camera2.near ?? 0.1;
    camera2.getWorldDirection(u.uForward.value);
    const { fog } = this.scene;
    const f = u.uFog.value;
    f.w = 0;
    if (fog) {
      const exp = fog.isFogExp2;
      f.set(fog.color.r, fog.color.g, fog.color.b, exp ? 2 : 1);
      if (exp) u.uFogRange.value.set(fog.density, 0);
      else u.uFogRange.value.set(fog.near, fog.far);
    }
    const clear = renderer.getClearColor(new THREE9.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.picture);
    renderer.setClearColor(0, 0);
    renderer.clear(true, false, false);
    renderer.setClearColor(clear, alpha);
    this.stage.children.length = 0;
    fires.forEach((fire, i) => {
      const { body } = fire.volume;
      body.renderOrder = -i;
      this.stage.children.push(body);
    });
    renderer.render(this.stage, camera2);
    this.stage.children.length = 0;
  }
  /** Flames that lick at a neighbour warm it until it catches. */
  pass(dt) {
    this.spreadIn -= dt;
    if (this.contagion <= 0 || this.spreadIn > 0) return;
    const step = 0.2;
    this.spreadIn = step;
    const at = new THREE9.Vector3();
    for (const to of this.list) {
      if (to.burning || !to.look.catches || to.burnt > 0.3) continue;
      let warmest = 0;
      const contact = new THREE9.Vector3();
      for (const from of this.list) {
        if (from === to || !from.burning) continue;
        const reach = from.flameHeight * 0.42;
        if (from.bounds.distanceToPoint(to.bounds.clampPoint(from.center, at)) > reach * 2.5) continue;
        for (const flame of from.flamePoints) {
          at.copy(flame).addScaledVector(this.wind, 0.12);
          at.y += reach * 0.5;
          const near = to.bounds.clampPoint(at, new THREE9.Vector3());
          const heat = (1 - near.distanceTo(at) / reach) * from.heat;
          if (heat > warmest) {
            warmest = heat;
            contact.copy(near);
          }
        }
      }
      to.exposure = Math.max(0, to.exposure + step * (warmest > 0 ? warmest * 1.1 * to.surface.pace * this.contagion : -0.25));
      if (to.exposure > 1) to.ignite(contact, to.surface.size);
    }
  }
  shine(dt) {
    const bright = this.list.filter((f) => f.heat > 0 && f.look.light > 0 && !this.crowded.has(f)).sort((a, b) => b.heat * b.flameHeight - a.heat * a.flameHeight);
    this.lights.forEach((light, i) => {
      const fire = bright[i];
      this.flicker[i] += dt;
      if (!fire) {
        light.intensity = 0;
        return;
      }
      const t = this.flicker[i];
      const h = fire.flameHeight;
      const swell = 0.84 + 0.1 * Math.sin(t * 7.7) * Math.sin(t * 3.1 + 1) + 0.07 * Math.sin(t * 23.2) + 0.05 * Math.sin(t * 13.7 + 2);
      const at = fire.center.clone();
      at.y += 0.34 * h;
      const out = this.camera.getWorldPosition(new THREE9.Vector3()).sub(at).setY(0);
      if (out.lengthSq() > 1e-6) at.add(out.setLength(0.55 * h));
      light.position.lerp(at, light.intensity > 0 ? 1 - Math.exp(-dt * 8) : 1);
      light.color.set(16748598).multiply(fire.tint);
      light.distance = THREE9.MathUtils.clamp(h * 6, 2, 26);
      light.intensity = fire.heat * fire.look.light * THREE9.MathUtils.clamp(h * h * 5.5, 0.4, 70) * swell * (0.35 + 0.65 * fire.fullness);
    });
  }
  speak(dt) {
    if (!this.listener || this.listener.context.state !== "running") return;
    for (const fire of this.list) {
      let sound = this.sounds.get(fire);
      const on = fire.heat > 0 && fire.look.sound > 0;
      if (!sound && !on) continue;
      if (!sound) {
        sound = new FireSound(this.listener, this.sounds.size);
        this.scene.add(sound.group);
        this.sounds.set(fire, sound);
      }
      const t = fire.clock;
      const swell = 0.86 + 0.14 * Math.sin(t * 3.9) * Math.sin(t * 1.7) + 0.06 * Math.sin(t * 23);
      sound.update(fire.center, fire.flameHeight, fire.heat, fire.look.sound, fire.surface.crackle * fire.look.crackle, swell, dt);
    }
  }
  dispose() {
    for (const fire of [...this.list]) fire.dispose();
    if (this.spare) {
      const scrap = this.spare.target;
      this.spare.dispose();
      scrap.geometry.dispose();
      scrap.material.dispose();
    }
    for (const light of this.lights) light.removeFromParent();
    this.composite.removeFromParent();
    this.composite.geometry.dispose();
    this.composite.material.dispose();
    this.depthMaterial.dispose();
    this.depth.dispose();
    this.picture.dispose();
    this.noise.dispose();
  }
};
var FAR = 6e4;

// fire-kit/FirePatch.ts
import * as THREE10 from "three";
function clip(polygon, axis, at, sign) {
  const kept = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const da = sign * (at - a.p.getComponent(axis));
    const db = sign * (at - b.p.getComponent(axis));
    if (da >= 0) kept.push(a);
    if (da >= 0 === db >= 0) return;
    const t = da / (da - db);
    kept.push({ p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t), uv: a.uv.clone().lerp(b.uv, t) });
  });
  return kept;
}
function cutPatch(source, center, radius, instance = 0) {
  source.updateWorldMatrix(true, false);
  const { geometry } = source;
  const local = new THREE10.Matrix4();
  if (source.isInstancedMesh) source.getMatrixAt(instance, local);
  const world = source.matrixWorld.clone().multiply(local);
  const back = world.clone().invert();
  const turned = new THREE10.Matrix3().getNormalMatrix(world);
  const upright = new THREE10.Matrix3().getNormalMatrix(back);
  const points = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  const uvs = geometry.getAttribute("uv");
  const { index } = geometry;
  const total = index ? index.count : points.count;
  const first = Math.max(0, geometry.drawRange.start);
  const last = Math.min(total, first + geometry.drawRange.count);
  const position = [], normal = [], uv = [];
  const box = new THREE10.Box3().setFromCenterAndSize(center, new THREE10.Vector3().setScalar(radius * 2));
  const reach = new THREE10.Box3();
  for (let i = first; i + 2 < last; i += 3) {
    const face = [0, 1, 2].map((c) => {
      const v = index ? index.getX(i + c) : i + c;
      return {
        p: new THREE10.Vector3().fromBufferAttribute(points, v).applyMatrix4(world),
        n: normals ? new THREE10.Vector3().fromBufferAttribute(normals, v).applyMatrix3(turned) : new THREE10.Vector3(),
        uv: uvs ? new THREE10.Vector2(uvs.getX(v), uvs.getY(v)) : new THREE10.Vector2()
      };
    });
    if (!normals) {
      const n = face[1].p.clone().sub(face[0].p).cross(face[2].p.clone().sub(face[0].p));
      for (const corner of face) corner.n.copy(n);
    }
    let polygon = face;
    if (Number.isFinite(radius)) {
      if (!reach.setFromPoints(face.map((f) => f.p)).intersectsBox(box)) continue;
      for (const axis of [0, 1, 2]) {
        polygon = clip(polygon, axis, box.max.getComponent(axis), 1);
        polygon = clip(polygon, axis, box.min.getComponent(axis), -1);
      }
    }
    for (let k = 1; k + 1 < polygon.length; k++) {
      for (const corner of [polygon[0], polygon[k], polygon[k + 1]]) {
        position.push(...corner.p.clone().applyMatrix4(back).toArray());
        normal.push(...corner.n.clone().applyMatrix3(upright).normalize().toArray());
        uv.push(corner.uv.x, corner.uv.y);
      }
    }
  }
  if (!position.length) throw new Error(`Dynamic Fire: "${source.name}" has no surface within ${radius} m of that point.`);
  const cut = new THREE10.BufferGeometry();
  cut.setAttribute("position", new THREE10.Float32BufferAttribute(position, 3));
  cut.setAttribute("normal", new THREE10.Float32BufferAttribute(normal, 3));
  cut.setAttribute("uv", new THREE10.Float32BufferAttribute(uv, 2));
  const original = Array.isArray(source.material) ? source.material[0] : source.material;
  const patch = new THREE10.Mesh(cut, new THREE10.MeshBasicMaterial({
    name: original?.name ?? "",
    side: original?.side ?? THREE10.FrontSide,
    colorWrite: false,
    depthWrite: false,
    map: original?.map ?? null,
    alphaMap: original?.alphaMap ?? null,
    alphaTest: original?.alphaTest ?? 0
  }));
  patch.name = `${source.name} patch`;
  patch.userData.firePatch = { center: center.clone().applyMatrix4(back), radius };
  patch.raycast = () => {
  };
  patch.receiveShadow = source.receiveShadow;
  patch.matrixAutoUpdate = false;
  patch.matrix.copy(local);
  source.add(patch);
  patch.updateWorldMatrix(true, false);
  return patch;
}
export {
  DynamicFire,
  FIRE_TIERS,
  FUEL_TRAITS,
  FireSystem,
  cutPatch,
  fuelFromName
};
