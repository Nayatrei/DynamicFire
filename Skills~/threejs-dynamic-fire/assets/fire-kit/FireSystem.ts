import * as THREE from 'three';
import { DynamicFire, type FireOptions } from './DynamicFire';
import { bakeFireNoise, type FireNoise } from './FireNoise';
import { FireSound } from './FireSound';
import { FIRE_TIERS, FireVolume, type FireTier } from './FireVolume';
import { isolated, type Uniforms } from './GpuPass';

export type FireQuality = keyof typeof FIRE_TIERS;

export interface FireSystemOptions {
  /** Default: a guess from the device, see FireSystem.suggestQuality(). Fixed for the life of the system. */
  quality?: FireQuality;
  /** Point lights that follow the largest fires. Created once, because adding lights later recompiles every material. Default 2, 1 on low. */
  lights?: number;
  /** Most fires simulated at once. Others keep their char and wait. Default 8 / 5 / 3 by quality. */
  maxActive?: number;
  /** Brightness of the sky on the smoke. Use less at night. Default white. */
  sky?: THREE.ColorRepresentation;
  /** Lower the picture size of the flames when frames take too long. Default true. Turn off for repeatable pictures. */
  adaptive?: boolean;
  /** Brightest flame in a composer's linear picture. Bloom thresholds sit near 1. Default 1.25. */
  peak?: number;
  /** Needed for sound. Attach it to the camera and create the system after a user gesture, or call listen() later. */
  listener?: THREE.AudioListener;
}

const DEPTH_VERTEX = /* glsl */ `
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
`;

const DEPTH_FRAGMENT = /* glsl */ `
varying float vDistance;
varying vec2 vMaskUv;
uniform sampler2D uMask;
uniform float uMaskAt;
void main() {
  if (uMaskAt > 0.0 && texture2D(uMask, vMaskUv).a < uMaskAt) discard;
  gl_FragColor = vec4(vDistance, 0.0, 0.0, 1.0);
}
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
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
`;

/** Anything see-through, or that is not a solid mesh, must not cut the flame. */
function seeThrough(object: THREE.Object3D): boolean {
  if (object.userData.dynamicFire || object.userData.fireIgnoresDepth) return true;
  const { material } = object as THREE.Mesh;
  if (!material) return false;
  if (!(object as THREE.Mesh).isMesh) return true;
  const first = Array.isArray(material) ? material[0] : material;
  return !first || first.transparent || !first.depthWrite || (first as THREE.MeshPhysicalMaterial).transmission > 0;
}

/**
 * Everything the fires of one scene share: noise, the depth of the scene, the picture the flames are
 * drawn into, lights, wind and the way one burning object sets another alight.
 *
 * Call update(dt) once per frame before you render. Works with renderer.render() and with a composer.
 */
export class FireSystem {
  /** Metres per second. Leans flames, carries smoke and sparks and steers new fronts. */
  readonly wind = new THREE.Vector3();
  readonly quality: FireQuality;
  /** Brightness of the sky on the smoke. */
  readonly sky: THREE.Color;
  /** Change it when your game switches cameras. */
  camera: THREE.Camera;
  /** Burning objects set neighbours alight that touch their flames. 0 turns it off. */
  contagion = 1;

  /** @internal */ readonly tier: FireTier;
  /** @internal */ readonly noise: FireNoise;

  private readonly list: DynamicFire[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private readonly flicker: number[] = [];
  private readonly sounds = new Map<DynamicFire, FireSound>();
  private listener: THREE.AudioListener | undefined;
  private readonly depth: THREE.WebGLRenderTarget;
  private readonly picture: THREE.WebGLRenderTarget;
  private readonly depthMaterial: THREE.ShaderMaterial;
  private readonly composite: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly stage = new THREE.Scene();
  private readonly bodyUniforms: Uniforms;
  private readonly canvas = new THREE.Vector2();
  private readonly frustum = new THREE.Frustum();
  private readonly maxActive: number;
  private readonly adaptive: boolean;
  private strain = 1;
  private slow = 0;
  /** A smaller picture on trial: the frame time before it, and frames until the verdict. */
  private trial: { before: number; left: number } | null = null;
  private settled = 0;
  private spare: DynamicFire | null = null;
  private readonly crowded = new Set<DynamicFire>();
  private lastFrame = 0;
  private spreadIn = 0;
  private nextSeed = 0;

  /** WebGL2 with renderable half-float textures. Every browser of the last years has it, WebGPURenderer does not. */
  static supported(renderer: THREE.WebGLRenderer): boolean {
    if (!(renderer as { isWebGLRenderer?: boolean }).isWebGLRenderer) return false;
    const gl = renderer.getContext();
    return !!gl && 'texStorage3D' in gl && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  }

  /** Low for phones, tablets and software renderers, balanced otherwise. Offer `high` as a setting. */
  static suggestQuality(renderer: THREE.WebGLRenderer): FireQuality {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'low';
    if (typeof navigator === 'undefined') return 'balanced';
    // An iPad calls itself a Mac. A laptop with a touch screen is no phone.
    const { userAgent, maxTouchPoints } = navigator;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? 'low' : 'balanced';
  }

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, camera: THREE.Camera, options: FireSystemOptions = {}) {
    if (!FireSystem.supported(renderer)) throw new Error('Dynamic Fire needs THREE.WebGLRenderer on WebGL2 with half-float render targets.');
    this.camera = camera;
    this.quality = options.quality ?? FireSystem.suggestQuality(renderer);
    this.tier = FIRE_TIERS[this.quality];
    this.maxActive = options.maxActive ?? { high: 8, balanced: 5, low: 3 }[this.quality];
    this.adaptive = options.adaptive ?? true;
    this.sky = new THREE.Color(options.sky ?? 0xffffff);
    this.listener = options.listener;

    let noise!: FireNoise;
    isolated(renderer, () => { noise = bakeFireNoise(renderer); });
    this.noise = noise;

    // Half floats step by half a metre a kilometre away, where map views and orthographic cameras often stand.
    const exact = !!renderer.getContext().getExtension('EXT_color_buffer_float');
    this.depth = new THREE.WebGLRenderTarget(4, 4, {
      type: exact ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    });
    this.picture = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    this.depthMaterial = new THREE.ShaderMaterial({
      vertexShader: DEPTH_VERTEX, fragmentShader: DEPTH_FRAGMENT, side: THREE.DoubleSide, toneMapped: false, blending: THREE.NoBlending,
      uniforms: { uMask: { value: null }, uMaskAt: { value: 0 }, uMaskTransform: { value: new THREE.Matrix3() } },
    });
    // Leaves and wire cut their holes into the depth as well.
    this.depthMaterial.onBeforeRender = (_r, _s, _c, _g, object) => {
      const { material } = object as unknown as THREE.Mesh;
      const first = (Array.isArray(material) ? material[0] : material) as THREE.MeshStandardMaterial;
      const map = first.alphaTest > 0 ? first.alphaMap ?? first.map : null;
      const u = this.depthMaterial.uniforms;
      if (u.uMask!.value === map && !map) return;
      u.uMask!.value = map;
      u.uMaskAt!.value = map ? first.alphaTest : 0;
      if (map) {
        if (map.matrixAutoUpdate) map.updateMatrix();
        (u.uMaskTransform!.value as THREE.Matrix3).copy(map.matrix);
      }
      this.depthMaterial.uniformsNeedUpdate = true;
    };

    this.bodyUniforms = {
      uSky: { value: this.sky }, uNear: { value: 0.1 }, uPixel: { value: 0.001 }, uOrtho: { value: 0 }, uForward: { value: new THREE.Vector3() },
      uSceneDepth: { value: this.depth.texture }, uResolution: { value: new THREE.Vector2(1, 1) },
      uFog: { value: new THREE.Vector4() }, uFogRange: { value: new THREE.Vector2() },
    };
    this.stage.matrixWorldAutoUpdate = false;

    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.composite = new THREE.Mesh(triangle, new THREE.ShaderMaterial({
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: COMPOSITE_FRAGMENT,
      uniforms: { uPicture: { value: this.picture.texture }, uCanvas: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uDisplay: { value: 1 }, uExposure: { value: 1 }, uPeak: { value: 1.25 } },
      transparent: true, toneMapped: false, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    this.composite.material.uniforms.uPeak!.value = options.peak ?? 1.25;
    this.composite.name = 'Dynamic Fire flames';
    this.composite.userData.dynamicFire = true;
    this.composite.frustumCulled = false;
    this.composite.renderOrder = 1000;
    this.composite.raycast = () => {};
    this.composite.visible = false;
    this.composite.onBeforeRender = (r, _scene, view) => {
      const u = this.composite.material.uniforms;
      const into = r.getRenderTarget();
      if (into) (u.uCanvas!.value as THREE.Vector2).set(into.width, into.height);
      else r.getDrawingBufferSize(u.uCanvas!.value as THREE.Vector2);
      u.uDisplay!.value = into ? 0 : 1;
      u.uExposure!.value = r.toneMapping === THREE.NoToneMapping ? 1 : r.toneMappingExposure;
      (u.uTexel!.value as THREE.Vector2).set(1 / this.picture.width, 1 / this.picture.height);
      // The picture belongs to one camera. A mirror or a minimap sees char, light and sparks only.
      if (view !== this.camera) (u.uCanvas!.value as THREE.Vector2).set(-1, -1);
      this.composite.material.uniformsNeedUpdate = true;
    };
    scene.add(this.composite);

    for (let i = 0; i < (options.lights ?? (this.quality === 'low' ? 1 : 2)); i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 2);
      light.name = 'Dynamic Fire light';
      light.userData.dynamicFire = true;
      scene.add(light);
      this.lights.push(light);
      this.flicker.push(i * 3.1);
    }
  }

  /** Make an object able to burn. Nothing is drawn until ignite(). Build fires while loading, not at the hit. */
  add(target: THREE.Object3D, options: FireOptions = {}): DynamicFire {
    const fire = new DynamicFire(target, this, options, this.nextSeed++);
    this.scene.add(fire.embers.mesh);
    this.list.push(fire);
    return fire;
  }

  get fires(): readonly DynamicFire[] {
    return this.list;
  }

  /** Put every fire out. */
  extinguish(): void {
    for (const fire of this.list) fire.extinguish();
  }

  /** Every object clean again. */
  reset(): void {
    for (const fire of this.list) fire.reset();
  }

  /**
   * Compile every shader behind the loading screen, so that the first fire does not stall the game.
   * Call it once after the fires are added, while none burns.
   * @param render draws one frame the way the game does, such as () => composer.render()
   */
  warmUp(render: () => void): void {
    if (this.spare || this.list.some((f) => f.linger > 0)) return;
    const { scene, camera } = this;
    camera.updateWorldMatrix(true, false);
    // A scrap of surface in front of the camera, for the case that no fire is in view.
    const scrap = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshStandardMaterial());
    scrap.position.set(0, 0, -((camera as THREE.PerspectiveCamera).near ?? 0.1) - 1).applyMatrix4(camera.matrixWorld);
    scene.add(scrap);
    const probe = this.add(scrap);
    this.nextSeed--;
    probe.burn = 1;
    this.update(1 / 60);
    const shown = this.list.map((f) => f.show());
    render();
    shown.forEach((restore) => restore());
    // Kept out of sight, because three.js throws a shader away with the last material that uses it.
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
  listen(listener: THREE.AudioListener): void {
    this.listener = listener;
  }

  /** The hottest fire at a point, 0 to 1. */
  heatAt(point: THREE.Vector3): number {
    return Math.max(0, ...this.list.map((f) => f.heatAt(point)));
  }

  /** GPU memory of the grids, in bytes, without the two screen-sized pictures. */
  get bytes(): number {
    return this.list.reduce((sum, f) => sum + (f.volume?.bytes ?? 0), Math.round((3 * 64 ** 3 * 4 * 8) / 7));
  }

  /** @internal */
  release(fire: DynamicFire): void {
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
  update(delta: number): void {
    const dt = THREE.MathUtils.clamp(delta, 0, 0.1);
    const { renderer, camera } = this;
    camera.updateWorldMatrix(true, false);
    for (const fire of this.list) {
      fire.target.updateWorldMatrix(true, true);
      fire.tick(dt);
    }
    if (dt > 0) this.pass(dt);

    // Simulate what the camera can see, nearest first, up to the budget.
    const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(view, renderer.coordinateSystem);
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const box = new THREE.Box3();
    const active: { fire: DynamicFire; cover: number; distance: number }[] = [];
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
      const p = camera.projectionMatrix.elements;
      const half = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1 / p[5]! : Math.max(0.001, distance) / p[5]!;
      active.push({ fire, distance, cover: Math.min(1, height / (2 * half)) });
    }
    // Burning before smoking, then whatever fills more of the picture.
    const rank = (a: (typeof active)[number]): number => a.cover + (a.fire.heat > 0.02 ? 10 : 0);
    this.crowded.clear();
    for (const a of active.sort((a, b) => rank(b) - rank(a)).splice(this.maxActive)) this.crowded.add(a.fire);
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
      u.uniforms.uPicture!.value = this.picture.texture;
    }

    for (const fire of this.list) {
      const { look, embers } = fire;
      const rate = fire.heat * look.sparks;
      if (dt > 0 && (rate > 0 || embers.mesh.visible)) embers.update(dt, fire.clock, Math.max(fire.scale, 0.05), rate, this.wind, look.turbulence, fire.flamePoints);
      embers.uniforms.uPixel!.value = 1 / Math.max(1, this.canvas.y * camera.projectionMatrix.elements[5]!);
    }
    this.shine(dt);
    this.speak(dt);
  }

  private simulate(fire: DynamicFire, cover: number, dt: number): void {
    if (!fire.volume) fire.connect(new FireVolume(this.tier, this.noise, { ...this.bodyUniforms, uLook: { value: new THREE.Vector4() }, uTint: { value: fire.tint }, uNearSmokeFade: { value: 0 } }));
    const { look, surface, volume } = fire;
    surface.pose();
    const u = volume!.body.material.uniforms;
    (u.uLook!.value as THREE.Vector4).set(look.flames, look.smoke * Math.min(1, fire.linger * 0.8), 0, look.glow);
    volume!.update(this.renderer, surface.pieces.map((p) => p.points), {
      bounds: fire.region, height: Math.max(fire.scale, 0.05), heat: fire.fullness, wind: this.wind, turbulence: look.turbulence, time: fire.clock, cover,
    }, dt * look.speed);
  }

  private resize(): void {
    this.renderer.getDrawingBufferSize(this.canvas);
    const scale = this.tier.scale * this.strain;
    const w = Math.max(4, Math.round(this.canvas.x * scale));
    const h = Math.max(4, Math.round(this.canvas.y * scale));
    if (this.picture.width !== w || this.picture.height !== h) {
      this.picture.setSize(w, h);
      this.depth.setSize(w, h);
    }
    (this.bodyUniforms.uResolution!.value as THREE.Vector2).set(w, h);
  }

  /** Shrink the flame picture when frames stay slow, and grow it back carefully. */
  private govern(delta: number): void {
    if (!this.adaptive || delta <= 0) return;
    const now = performance.now();
    const frame = now - this.lastFrame;
    this.lastFrame = now;
    if (frame > 250) return;
    this.slow = THREE.MathUtils.lerp(this.slow || 16, frame, 0.05);
    if (this.trial) {
      if (--this.trial.left > 0) return;
      // No gain means that something else holds the frame, such as a browser that runs at 30 frames a second.
      if (this.slow > this.trial.before * 0.94) {
        this.strain = Math.min(1, this.strain + 0.15);
        this.settled = now + 15000;
      }
      this.trial = null;
    } else if (now < this.settled) return;
    else if (this.slow > 24 && this.strain > 0.5) {
      this.trial = { before: this.slow, left: 60 };
      this.strain = Math.max(0.5, this.strain - 0.15);
    } else if (this.slow < 17.2 && this.strain < 1 && now % 4000 < frame) this.strain = Math.min(1, this.strain + 0.05);
  }

  /** View distance of the solid scene at the size of the flame picture. Only what can cover a flame is drawn. */
  private drawDepth(fires: readonly DynamicFire[]): void {
    const { renderer, scene, camera } = this;
    const hidden: THREE.Object3D[] = [];
    const windows = fires.map((f) => {
      const box = f.region.clone().expandByScalar(f.scale * 0.8);
      box.max.y += f.scale * 1.9;
      return this.windowOf(box.expandByPoint(box.max.clone().addScaledVector(this.wind, 0.6)).expandByPoint(box.min.clone().addScaledVector(this.wind, 0.6)));
    });
    scene.traverseVisible((o) => {
      if (seeThrough(o) || ((o as THREE.Mesh).isMesh && !this.covers(o as THREE.Mesh, windows))) hidden.push(o);
    });
    // Children of a hidden object must stay, so hide with a layer that no camera looks at.
    const masks = hidden.map((o) => o.layers.mask);
    for (const o of hidden) o.layers.mask = 0;
    const { overrideMaterial, background, fog } = scene;
    scene.overrideMaterial = this.depthMaterial;
    scene.background = null;
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.depth);
    renderer.setClearColor(new THREE.Color(FAR, 0, 0), 1);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    renderer.setClearColor(clear, alpha);
    scene.overrideMaterial = overrideMaterial;
    scene.background = background;
    scene.fog = fog;
    hidden.forEach((o, i) => { o.layers.mask = masks[i]!; });
  }

  /** Where a box lies on the screen and how far back it goes. */
  private windowOf(box: THREE.Box3): Window {
    const { camera } = this;
    const w: Window = { left: Infinity, right: -Infinity, low: Infinity, high: -Infinity, far: 0 };
    const p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(camera.matrixWorldInverse);
      w.far = Math.max(w.far, -p.z);
      if (-p.z < 0.05 && !(camera as THREE.OrthographicCamera).isOrthographicCamera) return { left: -1, right: 1, low: -1, high: 1, far: Infinity };
      p.applyMatrix4(camera.projectionMatrix);
      w.left = Math.min(w.left, p.x);
      w.right = Math.max(w.right, p.x);
      w.low = Math.min(w.low, p.y);
      w.high = Math.max(w.high, p.y);
    }
    return w;
  }

  /** Could this mesh stand in front of a flame, or inside it? Anything unsure counts as yes. */
  private covers(mesh: THREE.Mesh, windows: readonly Window[]): boolean {
    if (!mesh.frustumCulled) return true;
    const own = mesh as THREE.InstancedMesh;
    const ball = new THREE.Sphere();
    if (own.isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.BatchedMesh).isBatchedMesh) {
      if (own.boundingSphere === undefined) return true;
      if (own.boundingSphere === null) own.computeBoundingSphere();
      ball.copy(own.boundingSphere!);
    } else {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      ball.copy(mesh.geometry.boundingSphere!);
    }
    const { camera } = this;
    ball.applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const { x, y, z } = ball.center, r = ball.radius, near = -z - r;
    const m = camera.projectionMatrix.elements;
    const flat = (camera as THREE.OrthographicCamera).isOrthographicCamera;
    return windows.some((w) => {
      if (near > w.far) return false;
      if (!flat && near < 0.05) return -z + r > 0;
      // The ball at its nearest is at its largest on screen.
      const k = flat ? 1 : 1 / near;
      const at = flat ? 1 : 1 / -z;
      const cx = x * m[0]! * at + (flat ? m[12]! : 0), cy = y * m[5]! * at + (flat ? m[13]! : 0);
      const spread = (Math.abs(x) + r) * (k - at);
      const rise = (Math.abs(y) + r) * (k - at);
      const wide = (r * k + (flat ? 0 : spread)) * m[0]!, tall = (r * k + (flat ? 0 : rise)) * m[5]!;
      return cx + wide > w.left && cx - wide < w.right && cy + tall > w.low && cy - tall < w.high;
    });
  }

  private drawFlames(fires: readonly DynamicFire[]): void {
    const { renderer, camera, bodyUniforms: u } = this;
    u.uOrtho!.value = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1 : 0;
    // Width of one pixel of the picture at a distance of one metre.
    u.uPixel!.value = 2 / (camera.projectionMatrix.elements[5]! * this.picture.height);
    u.uNear!.value = (camera as THREE.PerspectiveCamera).near ?? 0.1;
    camera.getWorldDirection(u.uForward!.value as THREE.Vector3);
    const { fog } = this.scene;
    const f = u.uFog!.value as THREE.Vector4;
    f.w = 0;
    if (fog) {
      const exp = (fog as THREE.FogExp2).isFogExp2;
      f.set(fog.color.r, fog.color.g, fog.color.b, exp ? 2 : 1);
      if (exp) (u.uFogRange!.value as THREE.Vector2).set((fog as THREE.FogExp2).density, 0);
      else (u.uFogRange!.value as THREE.Vector2).set((fog as THREE.Fog).near, (fog as THREE.Fog).far);
    }
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.picture);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.setClearColor(clear, alpha);
    // Far fires first, so near smoke covers them.
    this.stage.children.length = 0;
    fires.forEach((fire, i) => {
      const { body } = fire.volume!;
      body.renderOrder = -i;
      this.stage.children.push(body);
    });
    renderer.render(this.stage, camera);
    this.stage.children.length = 0;
  }

  /** Flames that lick at a neighbour warm it until it catches. */
  private pass(dt: number): void {
    this.spreadIn -= dt;
    if (this.contagion <= 0 || this.spreadIn > 0) return;
    const step = 0.2;
    this.spreadIn = step;
    const at = new THREE.Vector3();
    for (const to of this.list) {
      if (to.burning || !to.look.catches || to.burnt > 0.3) continue;
      let warmest = 0;
      const contact = new THREE.Vector3();
      for (const from of this.list) {
        if (from === to || !from.burning) continue;
        const reach = from.flameHeight * 0.42;
        if (from.bounds.distanceToPoint(to.bounds.clampPoint(from.center, at)) > reach * 2.5) continue;
        for (const flame of from.flamePoints) {
          // The flame leans with the wind and reaches further up than sideways.
          at.copy(flame).addScaledVector(this.wind, 0.12);
          at.y += reach * 0.5;
          const near = to.bounds.clampPoint(at, new THREE.Vector3());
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

  private shine(dt: number): void {
    const bright = this.list.filter((f) => f.heat > 0 && f.look.light > 0 && !this.crowded.has(f)).sort((a, b) => b.heat * b.flameHeight - a.heat * a.flameHeight);
    this.lights.forEach((light, i) => {
      const fire = bright[i];
      this.flicker[i]! += dt;
      if (!fire) {
        light.intensity = 0;
        return;
      }
      const t = this.flicker[i]!;
      const h = fire.flameHeight;
      const swell = 0.84 + 0.1 * Math.sin(t * 7.7) * Math.sin(t * 3.1 + 1) + 0.07 * Math.sin(t * 23.2) + 0.05 * Math.sin(t * 13.7 + 2);
      const at = fire.center.clone();
      at.y += 0.34 * h;
      // Stay off the burning face, where the flames are, so that it gets no hot spot.
      const out = this.camera.getWorldPosition(new THREE.Vector3()).sub(at).setY(0);
      if (out.lengthSq() > 1e-6) at.add(out.setLength(0.55 * h));
      light.position.lerp(at, light.intensity > 0 ? 1 - Math.exp(-dt * 8) : 1);
      light.color.set(0xff9036).multiply(fire.tint);
      light.distance = THREE.MathUtils.clamp(h * 6, 2, 26);
      light.intensity = fire.heat * fire.look.light * THREE.MathUtils.clamp(h * h * 5.5, 0.4, 70) * swell * (0.35 + 0.65 * fire.fullness);
    });
  }

  private speak(dt: number): void {
    if (!this.listener || this.listener.context.state !== 'running') return;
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

  dispose(): void {
    for (const fire of [...this.list]) fire.dispose();
    if (this.spare) {
      const scrap = this.spare.target as THREE.Mesh;
      this.spare.dispose();
      scrap.geometry.dispose();
      (scrap.material as THREE.Material).dispose();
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
}

/** Part of the screen that a fire can reach. */
interface Window { left: number; right: number; low: number; high: number; far: number }

/** Beyond every scene, and still exact in a half float. */
const FAR = 60000;
