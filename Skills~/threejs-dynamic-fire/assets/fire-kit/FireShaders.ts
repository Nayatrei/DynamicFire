/** Contacts that can burn or leave char on one object at the same time. */
export const MAX_FRONTS = 4;
/** Steps of the gas jet that leaves an upright face. */
export const JETS = 6;

/**
 * Where the fire is on a surface. Shared by the flame source and the char layer so the two always
 * agree. `rest` is the surface at the time the fire was created, in metres, so patterns and the
 * burnt area stay pinned when the object moves, turns or bends.
 */
export const FRONT_GLSL = /* glsl */ `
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
`;

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler3D;
`;

/** Surface samples drawn as points, each into its cell of the grid. MAX blending keeps the hottest. */
export const SOURCE_VERTEX = /* glsl */ `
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
`;

export const SOURCE_FRAGMENT = /* glsl */ `
varying vec3 vFuel;
void main() { gl_FragColor = vec4(vFuel, 1.0); }
`;

const GRID_GLSL = /* glsl */ `
${HEAD}
uniform float uSlice;
uniform vec3 uGrid, uLower, uExtent, uPriorLower, uPriorExtent, uAnchor, uDrift;
uniform float uHeight, uTurbulence;
bool within(vec3 uv) { return all(greaterThan(uv, vec3(0.0))) && all(lessThan(uv, vec3(1.0))); }
`;

/**
 * One step of the air. Red is heat, green rising soot, blue pale ash and alpha how sooty the fuel
 * was. The box follows the object, the gas stays where it is in the world.
 */
export const TRANSPORT_FRAGMENT = /* glsl */ `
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
`;

/** Light inside the smoke at half resolution: what is left of the sky, and the glow of the flames. */
export const SHINE_FRAGMENT = /* glsl */ `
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
`;

/**
 * The gas at the time of this frame. Both steps are moved along the updraft toward that moment, so a
 * fire simulated 15 times a second still rises smoothly.
 */
export const PRESENT_FRAGMENT = /* glsl */ `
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
`;

/** First and last cell along z that holds gas, for every second column of the grid. */
export const COLUMN_FRAGMENT = /* glsl */ `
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
`;

/** Two pixels: the lowest and the highest cell of the grid that hold gas. */
export const SPAN_FRAGMENT = /* glsl */ `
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
`;

/** A box shrunk to the gas inside it. A young fire fills a small part of its grid. */
export const BODY_VERTEX = /* glsl */ `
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
`;

/** March through the gas. Writes premultiplied, linear, unclamped colour. */
export const BODY_FRAGMENT = /* glsl */ `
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
`;
