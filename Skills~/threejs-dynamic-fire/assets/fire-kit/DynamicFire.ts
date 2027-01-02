import * as THREE from 'three';
import { createCharLayer } from './FireChar';
import { FireEmbers } from './FireEmbers';
import type { FireFuel } from './FireFuel';
import { MAX_FRONTS } from './FireShaders';
import { FireSurface, frontUniforms, type Front } from './FireSurface';
import type { FireSystem } from './FireSystem';
import type { Uniforms } from './GpuPass';
import type { FireVolume } from './FireVolume';

export interface FireOptions {
  /** What burns. `auto` reads the material and mesh names and falls back to wood. */
  fuel?: FireFuel;
  /** Seconds for a contact to spread over the whole object. Default by size: about 6 for a crate, 20 for a 3 m wall. */
  spreadSeconds?: number;
  /** Seconds for the flames to die after extinguish(). Smoke and coals last longer. Default 1.2. */
  quenchSeconds?: number;
  /** Seconds the object goes on burning once all of it has caught. Default Infinity. */
  burnSeconds?: number;
  /** 0 leaves separate pockets behind the front, 1 keeps the whole bed alight, as in a hearth. Default 0. */
  sustain?: number;
  /** Flame height against the size of the object. Default 1. */
  height?: number;
  flames?: number;
  smoke?: number;
  sparks?: number;
  glow?: number;
  charring?: number;
  turbulence?: number;
  /** Speed of the air. The front keeps its own time. Default 1. */
  speed?: number;
  light?: number;
  sound?: number;
  crackle?: number;
  tint?: THREE.ColorRepresentation;
  /** Let burning neighbours in the same system set this alight. Default true. */
  catches?: boolean;
  /** Repeatable variation. Defaults to the order in which fires are added. */
  seed?: number;
  /** Skip meshes of the object that should not burn. */
  filter?: (mesh: THREE.Mesh) => boolean;
}

type Look = Required<Omit<FireOptions, 'fuel' | 'seed' | 'filter' | 'tint'>>;

const DEFAULTS: Look = {
  spreadSeconds: 0, quenchSeconds: 1.2, burnSeconds: Infinity, sustain: 0, height: 1, flames: 1, smoke: 1, sparks: 1, glow: 1,
  charring: 1, turbulence: 1, speed: 1, light: 1, sound: 0.55, crackle: 1, catches: true,
};

const materials = (mesh: THREE.Mesh): THREE.Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

/** Fire on one object. Create it with FireSystem.add(). */
export class DynamicFire {
  /** Every look and timing option. Change any of them at any time. */
  readonly look: Look;
  readonly tint: THREE.Color;
  /** Fires when the first contact takes, and when the last flame is out. */
  onIgnite?: () => void;
  onOut?: () => void;

  /** @internal */ readonly surface: FireSurface;
  /** @internal */ volume: FireVolume | null = null;
  /** @internal */ readonly embers: FireEmbers;
  /** @internal */ readonly bounds = new THREE.Box3();
  /** @internal Box round what has caught so far, in the world. The air is simulated here. */
  readonly region = new THREE.Box3();
  /** @internal Scale of the flames now: short while the fire is young, flameHeight once it is full. */
  scale = 0;
  /** @internal */ readonly center = new THREE.Vector3();
  /** @internal */ exposure = 0;
  /** @internal */ clock = 0;
  /** @internal */ linger = 0;

  private readonly fronts: Front[] = [];
  private readonly shared: Uniforms;
  private readonly chars: THREE.Mesh[];
  private readonly flames: THREE.Vector3[] = [];
  private consumed = 0;
  private sampleIn = 0;
  private readonly grasp = new THREE.Box3();
  private readonly hull = new THREE.Box3();
  private fresh = true;
  private wasBurning = false;

  /** @internal */
  constructor(readonly target: THREE.Object3D, private readonly system: FireSystem, options: FireOptions, seed: number) {
    const { fuel = 'auto', seed: own, filter, tint, ...look } = options;
    this.look = { ...DEFAULTS, ...look };
    this.tint = new THREE.Color(tint ?? 0xffffff);
    const id = own ?? seed;
    this.surface = new FireSurface(target, fuel, id, system.noise.pattern, (mesh) => !mesh.userData.dynamicFire && (filter?.(mesh) ?? true));
    this.shared = frontUniforms(this.surface);
    if (!options.spreadSeconds) this.look.spreadSeconds = THREE.MathUtils.clamp(4.6 * Math.pow(this.surface.size, 1.25), 1.5, 30);
    this.clock = (id * 3.717) % 21.7;
    this.embers = new FireEmbers(system.tier.sparks, id, this.tint);
    const layer: Uniforms = { uWeave: { value: system.noise.weave }, uFireTint: { value: this.tint }, uPattern: { value: system.noise.pattern }, uBlocks: { value: system.noise.blocks } };
    this.chars = this.surface.pieces.map((piece) => {
      const char = createCharLayer(piece, this.shared, layer);
      piece.mesh.add(char);
      return char;
    });
  }

  /** Any part is alight. */
  get burning(): boolean {
    return this.fronts.some((f) => f.burning);
  }

  /** How far the fire has spread, 0 to 1. */
  get spread(): number {
    return Math.max(0, ...this.fronts.filter((f) => f.burning).map((f) => f.spread));
  }

  /** Share of the surface that is burnt or burning, 0 to 1. Use it for damage. */
  get burnt(): number {
    return this.fronts.length ? this.surface.burnt(this.fronts) : 0;
  }

  /**
   * A reversible look control for sliders and cutscenes. 0 restores the clean surface, 1 burns all of it.
   * The value holds until you change it. Use ignite() for a fire that spreads by itself.
   */
  get burn(): number {
    return this.spread;
  }

  set burn(value: number) {
    const v = THREE.MathUtils.clamp(value, 0, 1);
    if (v <= 0) {
      this.reset();
      return;
    }
    let held = this.fronts.find((f) => f.held && f.burning);
    if (!held) {
      this.fronts.length = 0;
      this.target.updateWorldMatrix(true, true);
      const { min, max } = this.surface.bounds;
      const foot = new THREE.Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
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
  get flameHeight(): number {
    return Math.max(0.05, this.surface.size * this.look.height);
  }

  /**
   * Start a fire where something hot touches the surface. Several contacts may burn at once.
   * @param point world position, such as the point of a raycast hit
   * @param radius how far from the surface the contact may be, in metres
   * @returns false when the surface is out of reach or already alight there
   */
  ignite(point: THREE.Vector3, radius = Math.max(0.25, this.surface.size * 0.15)): boolean {
    this.target.updateWorldMatrix(true, true);
    const at = this.surface.nearest(this.surface.toRest(point.clone()), radius);
    if (!at) return false;
    if (this.fronts.some((f) => f.burning && this.surface.reachOf(f) > f.at.distanceTo(at) * 1.4)) return false;
    if (this.fronts.length === MAX_FRONTS) {
      // Out of room. Let go of the smallest dead patch, which is the least missed.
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
  extinguish(): void {
    for (const f of this.fronts) f.burning = false;
    this.exposure = 0;
  }

  /** Clean surface, no fire. */
  reset(): void {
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
  advance(seconds: number): void {
    for (let left = seconds; left > 0; left -= 0.05) this.spreadOn(Math.min(0.05, left));
  }

  /**
   * Heat at a world point, 0 to 1, for damage and triggers. It reaches further above a flame than beside it.
   */
  heatAt(point: THREE.Vector3, reach = this.flameHeight * 0.6): number {
    let heat = 0;
    for (const f of this.flames) {
      const dy = point.y - f.y;
      const d = Math.hypot(point.x - f.x, dy > 0 ? dy * 0.5 : dy * 1.6, point.z - f.z);
      heat = Math.max(heat, 1 - d / reach);
    }
    return this.burning ? heat : 0;
  }

  /** World positions that are flaming now. Refreshed a few times a second. */
  get flamePoints(): readonly THREE.Vector3[] {
    return this.flames;
  }

  /** @internal Put the char through the renderer once, until the returned function is called. Nothing shows. */
  show(): () => void {
    const were = this.chars.map((c) => [c.visible, c.frustumCulled] as const);
    for (const c of this.chars) {
      c.visible = true;
      c.frustumCulled = false;
    }
    return () => this.chars.forEach((c, i) => { [c.visible, c.frustumCulled] = were[i]!; });
  }

  /** Remove the fire and give the object back as it was. */
  dispose(): void {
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

  private spreadOn(dt: number): void {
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
  tick(dt: number): void {
    this.spreadOn(dt);
    this.clock = (this.clock + dt * this.look.speed) % 8192;
    const lit = this.fronts.some((f) => f.life > 0);
    this.linger = lit ? 3.2 : Math.max(0, this.linger - dt);
    if (this.wasBurning && !lit) {
      this.wasBurning = false;
      this.onOut?.();
    }
    const { shared, surface, look } = this;
    shared.uFrontCount!.value = this.fronts.length;
    shared.uFireTime!.value = this.clock;
    shared.uSustain!.value = look.sustain;
    this.fronts.forEach((f, k) => {
      const { width, reach } = surface.band(f);
      (shared.uFronts!.value as THREE.Vector4[])[k]!.set(f.at.x, f.at.y, f.at.z, reach);
      (shared.uFrontState!.value as THREE.Vector4[])[k]!.set(1 / width, f.life, Math.min(1, f.spread * 3.5), Math.min(1, f.glow * 1.6));
    });
    for (const c of this.chars) {
      c.visible = this.fronts.length > 0 && look.charring + look.glow > 0;
      for (const m of materials(c)) {
        const burn = m.userData.fire.uBurnLook.value as THREE.Vector4;
        burn.z = look.glow;
        burn.w = look.charring;
      }
    }
    surface.worldBounds(this.bounds);

    // Follow the flames on the processor a few times a second.
    this.sampleIn -= dt;
    if (this.sampleIn <= 0) {
      this.sampleIn = 0.12;
      this.flames.length = 0;
      if (lit) surface.reached(this.fronts, this.grasp);
      const sum = new THREE.Vector3();
      let weight = 0;
      if (lit) {
        surface.eachFlame(this.fronts, (i, heat) => {
          const at = surface.sampleWorld(i, new THREE.Vector3());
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
  private frame(dt: number, lit: boolean): void {
    const { grasp, hull, region, bounds } = this;
    const held = this.fronts.some((f) => f.held);
    const full = this.flameHeight * (0.40 + 0.60 * THREE.MathUtils.smoothstep(this.fullness, 0, 0.5));
    if (this.linger <= 0 || grasp.isEmpty()) this.fresh = true;
    if (grasp.isEmpty()) {
      region.copy(bounds);
      return;
    }
    // Kept against the middle of the object, so the box does not trail behind one that moves.
    const middle = bounds.getCenter(new THREE.Vector3());
    if (lit) {
      const min = grasp.min.clone().sub(middle), max = grasp.max.clone().sub(middle);
      if (this.fresh || held) {
        hull.set(min, max);
        this.scale = full;
      } else {
        hull.min.lerp(min, 1 - Math.exp(-dt * 5));
        hull.max.lerp(max, 1 - Math.exp(-dt * 5));
        this.scale = THREE.MathUtils.lerp(this.scale, full, 1 - Math.exp(-dt * 3));
      }
      this.fresh = false;
    }
    region.min.copy(hull.min).add(middle);
    region.max.copy(hull.max).add(middle);
  }

  /** @internal Overall strength of the flame, for the light, the sound and the size of the fire. */
  get heat(): number {
    return Math.max(0, ...this.fronts.map((f) => f.life * f.spread));
  }

  /** @internal Spread of the live and dying fronts, which sets how full the flame is. */
  get fullness(): number {
    return Math.max(0, ...this.fronts.filter((f) => f.life > 0).map((f) => f.spread));
  }

  /** @internal */
  connect(volume: FireVolume): void {
    this.volume = volume;
    this.surface.connect({ ...this.shared, ...volume.sourceUniforms });
  }
}
