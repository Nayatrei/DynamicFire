import * as THREE from 'three';
import type { FireNoise } from './FireNoise';
import { GpuPass, type Uniforms } from './GpuPass';
import { BODY_FRAGMENT, BODY_VERTEX, COLUMN_FRAGMENT, PRESENT_FRAGMENT, SHINE_FRAGMENT, SPAN_FRAGMENT, TRANSPORT_FRAGMENT } from './FireShaders';

export interface FireTier {
  /** Cells of the air grid: width and depth, height. Both even. */
  grid: readonly [number, number];
  /** Simulation steps per second. Motion is blended between steps. */
  rate: number;
  /** Samples along each ray. */
  layers: number;
  /** Size of the flame picture against the canvas. */
  scale: number;
  /** Sparks per fire. */
  sparks: number;
  /** Add the finest threads to flames near the camera. */
  fine: boolean;
}

/** Three tiers with the same look and behaviour. Each step down costs roughly a third of the last. */
export const FIRE_TIERS = {
  high: { grid: [64, 80], rate: 40, layers: 64, scale: 1, sparks: 128, fine: true },
  balanced: { grid: [44, 56], rate: 30, layers: 44, scale: 0.66, sparks: 80, fine: true },
  low: { grid: [28, 36], rate: 15, layers: 26, scale: 0.45, sparks: 44, fine: false },
} as const satisfies Record<string, FireTier>;

function grid(w: number, h: number): THREE.WebGL3DRenderTarget {
  const target = new THREE.WebGL3DRenderTarget(w, h, w, { depthBuffer: false });
  const t = target.texture;
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  return target;
}

function sheet(w: number, h: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
  });
}

export interface VolumeInput {
  bounds: THREE.Box3;
  height: number;
  /** How far the fire has spread, 0 to 1. Small fires flame less. */
  heat: number;
  wind: THREE.Vector3;
  turbulence: number;
  time: number;
  /** Share of the picture's height the flame takes up. */
  cover: number;
}

/** The air around one fire: a grid of heat, soot and ash, simulated on the GPU and ray marched. */
export class FireVolume {
  /** Where the surface points write their flame, one tile per layer of the grid. */
  readonly source: THREE.WebGLRenderTarget;
  /** Grid uniforms for the source points. */
  readonly sourceUniforms: Uniforms;
  readonly body: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  readonly box = new THREE.Box3();
  primed = false;

  private readonly w: number;
  private readonly h: number;
  private current: THREE.WebGL3DRenderTarget;
  private previous: THREE.WebGL3DRenderTarget;
  private readonly shown: THREE.WebGL3DRenderTarget;
  private readonly shade: THREE.WebGL3DRenderTarget;
  private readonly columns: THREE.WebGLRenderTarget;
  private readonly span: THREE.WebGLRenderTarget;
  private readonly shared: Uniforms;
  private readonly transport: GpuPass;
  private readonly shine: GpuPass;
  private readonly present: GpuPass;
  private readonly column: GpuPass;
  private readonly extents: GpuPass;
  private readonly stage = new THREE.Scene();
  private readonly lower = new THREE.Vector3();
  private readonly extent = new THREE.Vector3();
  private readonly currentLower = new THREE.Vector3();
  private readonly currentExtent = new THREE.Vector3();
  private readonly priorLower = new THREE.Vector3();
  private readonly priorExtent = new THREE.Vector3();
  private elapsed = 0;
  private interval = 1 / 30;
  private lastHeat = 0;

  constructor(private readonly tier: FireTier, noise: FireNoise, bodyUniforms: Uniforms) {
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
      uSlice: { value: 0 }, uGrid: { value: new THREE.Vector3(w, h, w) }, uLower: { value: this.lower }, uExtent: { value: this.extent },
      uPriorLower: { value: this.priorLower }, uPriorExtent: { value: this.priorExtent }, uAnchor: { value: new THREE.Vector3() },
      uDrift: { value: new THREE.Vector3() }, uHeight: { value: 1 }, uTurbulence: { value: 1 }, uTime: { value: 0 },
    };
    this.sourceUniforms = {
      uLower: this.shared.uLower!, uExtent: this.shared.uExtent!, uGrid: this.shared.uGrid!, uHeight: this.shared.uHeight!, uTiles: { value: tiles },
    };
    const gas: Uniforms = { ...this.shared, uPattern: { value: noise.pattern }, uPrevious: { value: null } };
    this.transport = new GpuPass(TRANSPORT_FRAGMENT, {
      ...gas, uSource: { value: this.source.texture }, uTiles: { value: tiles }, uDt: { value: 0 }, uHistory: { value: 0 }, uHeat: { value: 0 }, uTime: { value: 0 },
    });
    this.shine = new GpuPass(SHINE_FRAGMENT, { ...gas, uPrevious: { value: null } });
    this.present = new GpuPass(PRESENT_FRAGMENT, {
      ...gas, uPrevious: { value: null }, uLatest: { value: null }, uLatestLower: { value: this.currentLower },
      uLatestExtent: { value: this.currentExtent }, uInterval: { value: 0 }, uPart: { value: 0 },
    });
    this.column = new GpuPass(COLUMN_FRAGMENT, { ...this.shared, uState: { value: this.shown.texture } });
    this.extents = new GpuPass(SPAN_FRAGMENT, { ...this.shared, uColumns: { value: this.columns.texture } });

    this.body = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERTEX, fragmentShader: BODY_FRAGMENT, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
        defines: tier.fine ? { FIRE_FINE: '' } : {},
        toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        uniforms: {
          ...bodyUniforms, uGrid: this.shared.uGrid!, uLower: this.shared.uLower!, uExtent: this.shared.uExtent!, uAnchor: this.shared.uAnchor!,
          uHeight: this.shared.uHeight!, uTime: this.shared.uTime!, uTurbulence: this.shared.uTurbulence!, uLayers: { value: tier.layers },
          uState: { value: this.shown.texture }, uShade: { value: this.shade.texture }, uSpan: { value: this.span.texture },
          uPattern: { value: noise.pattern }, uWeave: { value: noise.weave },
        },
      }),
    );
    this.body.frustumCulled = false;
    this.body.matrixAutoUpdate = false;
    this.stage.matrixWorldAutoUpdate = false;
  }

  /** GPU memory of this fire's own grids in bytes. */
  get bytes(): number {
    const cells = this.w * this.h * this.w;
    return cells * 8 * 3 + cells + this.source.width * this.source.height * 4;
  }

  /** The box the gas can fill. It moves with the object and leans with the wind. */
  place(bounds: THREE.Box3, height: number, wind: THREE.Vector3): THREE.Box3 {
    const side = height * 0.74;
    const push = wind.clone().multiplyScalar(0.56);
    const box = this.box.copy(bounds);
    box.min.x -= side; box.min.z -= side; box.min.y -= height * 0.085;
    box.max.x += side; box.max.z += side; box.max.y += height * 0.085;
    box.expandByPoint(bounds.max.clone().add(push).addScalar(height * 0.29).setY(bounds.max.y + height * 2.6));
    box.expandByPoint(bounds.min.clone().add(push).addScalar(-height * 0.29).setY(bounds.min.y + height * 1.27));
    return box;
  }

  /** Advance the air and prepare this frame's gas. Call inside isolated(). */
  update(renderer: THREE.WebGLRenderer, points: readonly THREE.Points[], input: VolumeInput, dt: number): void {
    const { shared, lower, extent } = this;
    const { height } = input;
    const wind = input.wind.clone().clampLength(0, 3 * height);
    this.place(input.bounds, height, wind);
    lower.copy(this.box.min);
    this.box.getSize(extent);
    this.elapsed += dt;
    shared.uHeight!.value = height;
    shared.uTurbulence!.value = input.turbulence;
    shared.uTime!.value = input.time;
    (shared.uDrift!.value as THREE.Vector3).copy(wind);

    // Small on screen needs fewer steps. Motion needs more: the flame must stay on its torch.
    let rate = this.tier.rate * THREE.MathUtils.lerp(0.4, 1, THREE.MathUtils.clamp((input.cover - 0.03) / 0.19, 0, 1));
    const cell = (extent.x / this.w) ** 2 + (extent.y / this.h) ** 2 + (extent.z / this.w) ** 2;
    if (this.primed && lower.distanceToSquared(this.currentLower) > 0.2 * cell) rate = Math.min(60, rate * 2.5);
    const wait = 1 / rate;
    const middle = lower.clone().addScaledVector(extent, 0.5);
    const was = this.currentLower.clone().addScaledVector(this.currentExtent, 0.5);
    const reset = !this.primed || input.heat - this.lastHeat > 0.36 || was.distanceToSquared(middle) > height * height * 2.25
      || this.currentExtent.distanceToSquared(extent) > height * height * 1.21;
    this.lastHeat = input.heat;
    if (reset || this.elapsed >= wait - 1e-5) this.step(renderer, points, input, reset, wait, middle);

    // Blend the last two steps at the time of this frame, in the box where the object is now.
    const p = this.present.uniforms;
    p.uPrevious!.value = this.previous.texture;
    p.uLatest!.value = this.current.texture;
    p.uInterval!.value = this.interval;
    p.uPart!.value = THREE.MathUtils.clamp((this.elapsed + dt) / Math.max(0.001, this.interval), 0, 1);
    this.fill(renderer, this.present, this.shown);
    this.column.render(renderer, this.columns);
    this.extents.render(renderer, this.span);
    this.body.material.uniforms.uLayers!.value = Math.round(this.tier.layers * THREE.MathUtils.lerp(0.5, 1, Math.min(1, input.cover * 3)));
  }

  private step(renderer: THREE.WebGLRenderer, points: readonly THREE.Points[], input: VolumeInput, reset: boolean, wait: number, middle: THREE.Vector3): void {
    const { shared, lower, extent } = this;
    if (reset) {
      (shared.uAnchor!.value as THREE.Vector3).copy(middle);
      this.currentLower.copy(lower);
      this.currentExtent.copy(extent);
    }
    this.draw(renderer, points);
    // After a pause off screen run several steps, so the flame has caught up when it is seen.
    const stale = !reset && this.elapsed > 0.4;
    const dt = reset ? 0.05 : stale ? 0.08 : Math.min(this.elapsed, 0.095);
    const rounds = reset || stale ? 8 : 1;
    const u = this.transport.uniforms;
    u.uHeat!.value = THREE.MathUtils.clamp(input.heat, 0, 1);
    u.uDt!.value = dt;
    for (let i = 0; i < rounds; i++) {
      [this.current, this.previous] = [this.previous, this.current];
      this.priorLower.copy(this.currentLower);
      this.priorExtent.copy(this.currentExtent);
      this.currentLower.copy(lower);
      this.currentExtent.copy(extent);
      u.uHistory!.value = reset && i === 0 ? 0 : 1;
      u.uTime!.value = input.time - dt * (rounds - 1 - i);
      u.uPrevious!.value = this.previous.texture;
      this.fill(renderer, this.transport, this.current);
    }
    this.shine.uniforms.uPrevious!.value = this.current.texture;
    this.fill(renderer, this.shine, this.shade);
    this.interval = Math.max(wait, dt);
    this.elapsed = 0;
    this.primed = true;
  }

  private fill(renderer: THREE.WebGLRenderer, pass: GpuPass, target: THREE.WebGL3DRenderTarget): void {
    for (let z = 0; z < target.depth; z++) {
      this.shared.uSlice!.value = z;
      pass.render(renderer, target, z);
    }
  }

  private draw(renderer: THREE.WebGLRenderer, points: readonly THREE.Points[]): void {
    renderer.setRenderTarget(this.source);
    const color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.setClearColor(color, alpha);
    this.stage.children.length = 0;
    this.stage.children.push(...points);
    renderer.render(this.stage, blank);
    this.stage.children.length = 0;
  }

  /** Give the grids back and keep the compiled shaders. */
  release(): void {
    for (const t of [this.current, this.previous, this.shown, this.shade, this.source, this.columns, this.span]) t.dispose();
    this.primed = false;
  }

  dispose(): void {
    this.release();
    for (const p of [this.transport, this.shine, this.present, this.column, this.extents]) p.dispose();
    this.body.geometry.dispose();
    this.body.material.dispose();
  }
}

const blank = new THREE.Camera();
