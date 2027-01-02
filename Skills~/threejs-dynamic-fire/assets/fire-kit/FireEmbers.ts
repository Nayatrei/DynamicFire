import * as THREE from 'three';
import { patternAt, seededRandom } from './FireNoise';
import type { Uniforms } from './GpuPass';

const VERTEX = /* glsl */ `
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
`;

const FRAGMENT = /* glsl */ `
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
`;

/** Sparks that leave burning spots in small bursts, ride the updraft and fall. */
export class FireEmbers {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  private readonly body: THREE.InstancedBufferAttribute;
  private readonly way: THREE.InstancedBufferAttribute;
  private readonly random: () => number;
  private readonly at = new THREE.Vector3();
  private burst = 0;
  private burstFrom = -1;

  constructor(private readonly count: number, seed: number, tint: THREE.Color) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = count;
    this.body = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.way = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.body.setUsage(THREE.DynamicDrawUsage);
    this.way.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aBody', this.body);
    geometry.setAttribute('aWay', this.way);
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHeight: { value: 1 }, uPixel: { value: 0.001 } }]);
    this.uniforms.uTint = { value: tint };
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, fog: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1001;
    this.mesh.name = 'Dynamic Fire sparks';
    this.mesh.userData.dynamicFire = true;
    this.mesh.raycast = () => {};
    this.mesh.visible = false;
    this.random = seededRandom(seed + 71);
  }

  /**
   * @param rate sparks per slot and second, 0 stops new ones
   * @param flames world positions that are burning now
   */
  update(dt: number, time: number, height: number, rate: number, wind: THREE.Vector3, turbulence: number, flames: readonly THREE.Vector3[]): void {
    const { random, at } = this;
    const body = this.body.array as Float32Array;
    const way = this.way.array as Float32Array;
    const pace = Math.sqrt(height);
    // Embers leave in small bursts, as a knot in the wood bursts.
    this.burst -= dt;
    if (this.burst <= 0 && flames.length && random() < 1 - Math.exp(-2.2 * rate * dt)) {
      this.burst = 0.05;
      this.burstFrom = Math.floor(random() * flames.length);
    }
    const bursting = this.burst > 0 && this.burstFrom < flames.length;
    let alive = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      if (body[o + 3]! <= 0) {
        const often = (bursting && i % 5 === 0 ? 9 : 0.55) * rate;
        if (!flames.length || random() > 1 - Math.exp(-often * dt)) continue;
        const pop = bursting && i % 5 === 0;
        at.copy(flames[pop ? this.burstFrom : Math.floor(random() * flames.length)]!);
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
        const seed = way[o + 3]!;
        const heavy = seed * seed;
        const life = body[o + 3]!;
        // Strong updraft near the fuel, still air above.
        const heat = Math.max(0, life * 1.6 - 0.75);
        const x = body[o]! / height;
        const y = body[o + 1]! / height - 0.37 * time;
        const z = body[o + 2]! / height;
        const calm = pace * (0.45 + 0.55 * turbulence) * (0.55 + 0.6 * heat);
        const eddy = (c: 0 | 1 | 2): number =>
          calm * ((patternAt(x * 0.83, y * 0.83, z * 0.83, c) - 0.5) * 3.1 + (patternAt(x * 2.3 + 0.3, y * 2.3, z * 2.3, c) - 0.5) * 2.4);
        // Light ash follows the air at once. Heavier flecks fly on and fall.
        const follow = Math.min(1, dt * (4.6 - 3.5 * heavy));
        way[o]! += (wind.x * 0.8 + eddy(0) - way[o]!) * follow;
        way[o + 1]! += (pace * (0.42 + 1.9 * heat) + eddy(1) - way[o + 1]!) * follow - dt * (0.3 + 4.3 * heavy) * (1 - 0.6 * Math.min(1, heat));
        way[o + 2]! += (wind.z * 0.8 + eddy(2) - way[o + 2]!) * follow;
        body[o]! += way[o]! * dt;
        body[o + 1]! += way[o + 1]! * dt;
        body[o + 2]! += way[o + 2]! * dt;
        body[o + 3] = life - dt / (0.75 + 1.95 * ((seed * 7.31) % 1));
      }
      alive++;
    }
    this.uniforms.uHeight!.value = height;
    this.mesh.visible = alive > 0;
    if (alive > 0) this.body.needsUpdate = this.way.needsUpdate = true;
  }

  clear(): void {
    (this.body.array as Float32Array).fill(0);
    this.body.needsUpdate = true;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
