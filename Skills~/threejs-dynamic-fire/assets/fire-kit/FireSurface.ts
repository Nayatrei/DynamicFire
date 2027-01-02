import * as THREE from 'three';
import { detectFuel, FUEL_TRAITS, type FireFuel, type FuelTraits } from './FireFuel';
import { patternAt, seededRandom } from './FireNoise';
import { JETS, MAX_FRONTS, SOURCE_FRAGMENT, SOURCE_VERTEX } from './FireShaders';
import type { Uniforms } from './GpuPass';

/** Surface samples that the processor follows too, for sparks, the light and gameplay queries. */
const TRACKED = 320;

/** One contact: where it is, how far it has run and what is left of its flame. */
export interface Front {
  /** Contact point in rest space. */
  at: THREE.Vector3;
  /** 0 at the contact, 1 when the whole object has caught. */
  spread: number;
  /** Metres from the contact to the slowest corner of the object. */
  whole: number;
  /** 1 while burning, falling to 0 after a quench. */
  life: number;
  burning: boolean;
  /** Set by the burn slider. It stays where the slider puts it. */
  held: boolean;
  /** Coals hold their colour for a few seconds after the last flame. */
  glow: number;
  /** Travel distance of each tracked sample. */
  distance: Float32Array;
}

/** One mesh of the burning object. */
export interface FirePiece {
  mesh: THREE.Mesh;
  traits: FuelTraits;
  /** Seed in xyz, slowness in w. */
  id: THREE.Vector4;
  rest: THREE.Matrix4;
  restNormal: THREE.Matrix3;
  scale: THREE.Vector3;
  middle: THREE.Vector3;
  half: THREE.Vector3;
  along: THREE.Vector3;
  fibre: THREE.Vector3;
  points: THREE.Points;
  uniforms: Uniforms;
}

const isSkinned = (m: THREE.Mesh): m is THREE.SkinnedMesh => (m as THREE.SkinnedMesh).isSkinnedMesh === true;

const firstMaterial = (mesh: THREE.Mesh): THREE.Material | undefined =>
  Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;

/** Metres a flame travels between two rest points. Keep in step with route() in FireShaders.ts. */
function route(d: THREE.Vector3, rise: THREE.Vector3, size: number): number {
  const up = d.dot(rise);
  const side = Math.sqrt(Math.max(0, d.lengthSq() - up * up));
  const fan = 0.58 + 0.3 * THREE.MathUtils.clamp(up / (side + 0.35 * size), 0, 1);
  return Math.hypot(up > 0 ? up : -up * 2.3, side / fan);
}

/** Flame strength for a front age in band widths, as flaming() in FireShaders.ts. */
export function flameAt(age: number, pocket: number): number {
  if (age <= 0) return 0;
  const { smoothstep } = THREE.MathUtils;
  const lead = smoothstep(age, 0, 0.1) * (1 - smoothstep(age, 0.5, 1.15));
  return Math.max(lead, pocket * 0.88 * smoothstep(age, 0.02, 0.3));
}

/** The meshes of one burning object, sampled once into points that feed the flame. */
export class FireSurface {
  readonly pieces: FirePiece[] = [];
  /** Box around the object at rest. */
  readonly bounds = new THREE.Box3();
  /** Flame height that suits the object, in metres. */
  readonly size: number;
  /** Slowest piece, for the time a front needs to reach the far side. */
  readonly slowest: number;
  readonly crackle: number;
  readonly pace: number;
  readonly rise = new THREE.Vector3(0, 1, 0);

  private readonly root: THREE.Object3D;
  private readonly rootRestInverse: THREE.Matrix4;
  private readonly tracked: { piece: FirePiece; local: THREE.Vector3; rest: THREE.Vector3; normal: THREE.Vector3; vertex: number; pocket: number; drag: number }[] = [];

  constructor(root: THREE.Object3D, fuel: FireFuel, seed: number, private readonly pattern: THREE.Texture, accept: (mesh: THREE.Mesh) => boolean) {
    this.root = root;
    root.updateWorldMatrix(true, true);
    this.rootRestInverse = root.matrixWorld.clone().invert();

    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !accept(mesh)) return;
      if ((mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.BatchedMesh).isBatchedMesh) {
        throw new Error(`Dynamic Fire: "${mesh.name}" is an instanced or batched mesh. Burn cutPatch(mesh, point, Infinity, instanceId) instead.`);
      }
      if (mesh.geometry.getAttribute('position')) meshes.push(mesh);
    });
    if (!meshes.length) throw new Error(`Dynamic Fire: "${root.name}" holds no mesh to burn.`);

    let slowest = 1;
    let crackle = 0;
    let pace = 0;
    const areas: { piece: FirePiece; cumulative: Float32Array; area: number }[] = [];
    meshes.forEach((mesh, order) => {
      const material = firstMaterial(mesh);
      const kind = fuel === 'auto'
        ? detectFuel(material?.name ?? '', (material as THREE.MeshStandardMaterial | undefined)?.metalness ?? 0, mesh.name)
        : fuel;
      const traits = FUEL_TRAITS[kind];
      // Every piece has its own grain and catches at its own pace, so a wall of planks does not
      // light as one sheet.
      const turn = order + seed * 7.13;
      const slow = (1 + 0.28 * ((turn * 0.618 + 0.11) % 1)) / traits.pace;
      slowest = Math.max(slowest, slow);
      crackle = Math.max(crackle, traits.crackle);
      pace = Math.max(pace, traits.pace);

      const rest = mesh.matrixWorld.clone();
      const scale = new THREE.Vector3().setFromMatrixScale(rest);
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox ?? new THREE.Box3();
      const middle = box.getCenter(new THREE.Vector3()).multiply(scale);
      const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5).multiply(scale);
      const fibre = new THREE.Vector3(
        half.x > half.y && half.x > half.z ? 1 : 0,
        half.y >= half.x && half.y > half.z ? 1 : 0,
        half.z >= half.x && half.z >= half.y ? 1 : 0,
      );
      this.bounds.union(box.clone().applyMatrix4(rest));
      const uniforms: Uniforms = {
        uRest: { value: rest },
        uRestNormal: { value: new THREE.Matrix3().getNormalMatrix(rest) },
        uScale: { value: scale },
        uPiece: { value: new THREE.Vector4((turn * 0.618) % 1, (turn * 0.381 + 0.27) % 1, (turn * 0.753 + 0.61) % 1, slow) },
        uMiddle: { value: middle },
        uHalf: { value: half },
        uAlong: { value: new THREE.Vector3(0, 1, 0) },
        uHem: { value: hemOf(mesh, rest) },
      };
      const piece: FirePiece = {
        mesh, traits, rest, scale, middle, half, fibre, uniforms,
        id: uniforms.uPiece!.value as THREE.Vector4,
        restNormal: uniforms.uRestNormal!.value as THREE.Matrix3,
        along: uniforms.uAlong!.value as THREE.Vector3,
        points: new THREE.Points(),
      };
      this.pieces.push(piece);
      areas.push({ piece, ...measure(piece) });
    });
    this.slowest = slowest;
    this.crackle = crackle;
    this.pace = pace;

    const size = this.bounds.getSize(new THREE.Vector3());
    this.size = THREE.MathUtils.clamp(0.76 * Math.max(size.x, size.z) + 0.47 * size.y, 0.12, 4.2);
    this.sample(areas, seed);
  }

  /** Spread samples over every triangle, close enough that no cell of the grid is missed. */
  private sample(areas: { piece: FirePiece; cumulative: Float32Array; area: number }[], seed: number): void {
    const total = areas.reduce((sum, a) => sum + a.area, 0);
    const cell = (this.size * 3.2) / 64;
    const wanted = THREE.MathUtils.clamp(total / (0.12 * cell * cell), 1600, 14000);
    const random = seededRandom(seed + 11);
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
    const edgeA = new THREE.Vector3();
    const edgeB = new THREE.Vector3();
    for (const { piece, cumulative, area } of areas) {
      const { geometry } = piece.mesh;
      const count = Math.max(24, Math.round((wanted * area) / Math.max(total, 1e-9)));
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const skinned = isSkinned(piece.mesh);
      const skinIndex = new Uint16Array(skinned ? count * 4 : 0);
      const skinWeight = new Float32Array(skinned ? count * 4 : 0);
      const follow = Math.max(4, Math.round((TRACKED * area) / Math.max(total, 1e-9)));
      const every = Math.max(1, Math.floor(count / follow));
      const points = geometry.getAttribute('position');
      const whole = cumulative[cumulative.length - 1] ?? 0;
      for (let i = 0; i < count; i++) {
        const target = ((i + 0.5) / count) * whole;
        let low = 0;
        let high = cumulative.length - 1;
        while (low < high) {
          const m = (low + high) >> 1;
          if (cumulative[m]! < target) low = m + 1;
          else high = m;
        }
        const ids = [0, 1, 2].map((c) => vertexOf(geometry, low * 3 + c));
        corners.forEach((c, n) => c.fromBufferAttribute(points, ids[n]!));
        // The plastic sequence fills a triangle evenly without clumps.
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
        const nearest = ids[u > 0.5 ? 1 : v > 0.5 ? 2 : 0]!;
        if (skinned) {
          const index = geometry.getAttribute('skinIndex');
          const weight = geometry.getAttribute('skinWeight');
          for (let c = 0; c < 4; c++) {
            skinIndex[i * 4 + c] = index.getComponent(nearest, c);
            skinWeight[i * 4 + c] = weight.getComponent(nearest, c);
          }
        }
        if (i % every === 0) {
          this.tracked.push({
            piece, local: at, rest: at.clone().applyMatrix4(piece.rest),
            normal: n.clone().applyMatrix3(piece.restNormal).normalize(), vertex: nearest, pocket: 0, drag: 1,
          });
        }
      }
      const cloud = new THREE.InstancedBufferGeometry();
      cloud.instanceCount = 1 + JETS;
      cloud.setAttribute('position', new THREE.BufferAttribute(position, 3));
      cloud.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      if (skinned) {
        cloud.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
        cloud.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
      }
      piece.points.geometry = cloud;
      piece.points.frustumCulled = false;
      piece.points.matrixAutoUpdate = piece.points.matrixWorldAutoUpdate = false;
    }
  }

  /** Give every piece a material that writes its flame into the source of `shared`'s grid. */
  connect(shared: Uniforms): void {
    for (const piece of this.pieces) {
      const { mesh } = piece;
      const skinned = isSkinned(mesh);
      const uniforms: Uniforms = {
        ...shared, ...piece.uniforms, uPattern: { value: this.pattern },
        uYield: { value: piece.traits.yield }, uSoot: { value: piece.traits.soot },
      };
      if (isSkinned(mesh)) {
        Object.assign(uniforms, { uBones: { value: null }, uBind: { value: mesh.bindMatrix }, uBindInverse: { value: mesh.bindMatrixInverse } });
      }
      (piece.points.material as THREE.Material).dispose();
      piece.points.material = new THREE.ShaderMaterial({
        vertexShader: SOURCE_VERTEX, fragmentShader: SOURCE_FRAGMENT, uniforms, defines: skinned ? { FIRE_SKINNED: '' } : {},
        depthTest: false, depthWrite: false, toneMapped: false,
        blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      });
    }
  }

  /** Copy the current pose into the source points. */
  pose(): void {
    for (const piece of this.pieces) {
      piece.points.matrixWorld.copy(piece.mesh.matrixWorld);
      piece.points.visible = shown(piece.mesh);
      if (!isSkinned(piece.mesh)) continue;
      const { skeleton } = piece.mesh;
      if (!skeleton.boneTexture) skeleton.computeBoneTexture();
      (piece.points.material as THREE.ShaderMaterial).uniforms.uBones!.value = skeleton.boneTexture;
    }
  }

  /** World box of the object as it is now. */
  worldBounds(target: THREE.Box3): THREE.Box3 {
    target.makeEmpty();
    const box = new THREE.Box3();
    const at = new THREE.Vector3();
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
  toRest(world: THREE.Vector3): THREE.Vector3 {
    const back = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    return world.applyMatrix4(back).applyMatrix4(new THREE.Matrix4().copy(this.rootRestInverse).invert());
  }

  /** Heat rises and the wind leans it. Fixed while the char lasts, so a falling torch keeps its front. */
  setRise(wind: THREE.Vector3): void {
    const lean = new THREE.Vector3(wind.x, 0, wind.z).multiplyScalar(0.16).clampLength(0, 0.45);
    const now = new THREE.Quaternion();
    const then = new THREE.Quaternion();
    this.root.matrixWorld.decompose(new THREE.Vector3(), now, new THREE.Vector3());
    new THREE.Matrix4().copy(this.rootRestInverse).invert().decompose(new THREE.Vector3(), then, new THREE.Vector3());
    this.rise.set(0, 1, 0).add(lean).normalize().applyQuaternion(then.multiply(now.invert()));
    for (const piece of this.pieces) {
      const inverse = new THREE.Matrix3().setFromMatrix4(piece.rest).invert();
      piece.along.copy(this.rise).applyMatrix3(inverse).multiply(piece.scale).normalize();
    }
    const streaks = 1.75 * Math.pow(Math.max(0.02, this.size), -0.6);
    for (const t of this.tracked) {
      const { piece } = t;
      const g = t.local.clone().multiply(piece.scale);
      g.addScaledVector(piece.along, -0.74 * g.dot(piece.along)).multiplyScalar(streaks);
      const [x, y, z] = [g.x + piece.id.x, g.y + piece.id.y, g.z + piece.id.z];
      const broad = [patternAt(x, y, z, 0), patternAt(x, y, z, 1), patternAt(x, y, z, 2)] as const;
      const fine = patternAt(x * 2.7 + broad[1] * 0.3, y * 2.7 + broad[2] * 0.3, z * 2.7 + broad[0] * 0.3, 1);
      const facing = 1 + 0.16 * Math.max(0, t.normal.y) - 0.12 * Math.max(0, -t.normal.y);
      t.drag = facing * piece.id.w * (0.32 + 1.34 * (broad[0] * 0.64 + fine * 0.36)) * this.hemAt(piece, t.rest);
      const n = patternAt(g.x * 1.1 + piece.id.y, g.y * 1.1 + piece.id.z, g.z * 1.1 + piece.id.x, 1);
      t.pocket = THREE.MathUtils.smoothstep(n, 0.47, 0.6);
    }
  }

  /** As hem() in FireShaders.ts. */
  private hemAt(piece: FirePiece, rest: THREE.Vector3): number {
    const hem = piece.uniforms.uHem!.value as THREE.Vector4;
    if (hem.w <= 0) return 1;
    const d = new THREE.Vector3(rest.x - hem.x, rest.y - hem.y, rest.z - hem.z).divideScalar(hem.w);
    const at = d.clone().multiplyScalar(0.43).add(new THREE.Vector3(piece.id.x, piece.id.y, piece.id.z));
    const ragged = 0.55 * (patternAt(at.x, at.y, at.z, 0) - 0.5) + 0.25 * (patternAt(at.x, at.y, at.z, 1) - 0.5);
    return 1 + 40 * THREE.MathUtils.smoothstep(d.length() + ragged, 0.52, 1) ** 2;
  }

  /** World box of everything the fronts have reached. Smaller than the object while a fire is young. */
  reached(fronts: readonly Front[], target: THREE.Box3): THREE.Box3 {
    target.makeEmpty();
    const at = new THREE.Vector3();
    const reach = fronts.map((f) => (f.life > 0 ? this.band(f).reach : -1));
    for (let i = 0; i < this.tracked.length; i++) {
      if (fronts.some((f, k) => f.distance[i]! < reach[k]!)) target.expandByPoint(this.sampleWorld(i, at));
    }
    const forth = new THREE.Matrix4().multiplyMatrices(this.root.matrixWorld, this.rootRestInverse);
    for (const f of fronts) if (f.life > 0) target.expandByPoint(at.copy(f.at).applyMatrix4(forth));
    return target.isEmpty() ? target : target.expandByScalar(0.06 * this.size);
  }

  /** The surface sample nearest to a rest point, or null when none lies within `radius`. */
  nearest(rest: THREE.Vector3, radius: number): THREE.Vector3 | null {
    let best = Infinity;
    const found = new THREE.Vector3();
    const at = new THREE.Vector3();
    for (const piece of this.pieces) {
      if (!shown(piece.mesh)) continue;
      const position = piece.points.geometry.getAttribute('position');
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
  reachOf(front: Pick<Front, 'at' | 'spread'>, spread = front.spread): number {
    const d = new THREE.Vector3();
    const { min, max } = this.bounds;
    let far = 0;
    for (let i = 0; i < 8; i++) {
      d.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).sub(front.at);
      far = Math.max(far, route(d, this.rise, this.size));
    }
    const whole = far * 1.12 * this.slowest + this.size * 0.05;
    return THREE.MathUtils.lerp(this.size * 0.05, whole, Math.pow(THREE.MathUtils.clamp(spread, 0, 1), 1.5));
  }

  createFront(at: THREE.Vector3): Front {
    const d = new THREE.Vector3();
    const distance = Float32Array.from(this.tracked, (t) => route(d.subVectors(t.rest, at), this.rise, this.size) * t.drag);
    const front: Front = { at, spread: 0.02, whole: 0, life: 1, burning: true, held: false, glow: 0, distance };
    front.whole = this.reachOf(front, 1);
    return front;
  }

  /** Width of the burning band behind a front, and how far the front has come. */
  band(front: Front): { width: number; reach: number } {
    const width = 0.13 * front.whole + 0.05 * this.size;
    return { width, reach: this.reachOf(front) + width * 1.1 * front.spread * front.spread };
  }

  /** Visit tracked samples that are flaming now. `heat` is 0 to 1. */
  eachFlame(fronts: readonly Front[], visit: (sample: number, heat: number) => void): void {
    const bands = fronts.map((f) => this.band(f));
    for (let i = 0; i < this.tracked.length; i++) {
      let heat = 0;
      fronts.forEach((f, k) => {
        if (f.life <= 0) return;
        const { width, reach } = bands[k]!;
        heat = Math.max(heat, flameAt((reach - f.distance[i]!) / width, this.tracked[i]!.pocket) * f.life);
      });
      if (heat > 0.04) visit(i, heat);
    }
  }

  /** Share of the surface that is burnt or burning. */
  burnt(fronts: readonly Front[]): number {
    const reach = fronts.map((f) => this.band(f).reach);
    let n = 0;
    for (let i = 0; i < this.tracked.length; i++) if (fronts.some((f, k) => f.distance[i]! < reach[k]!)) n++;
    return n / this.tracked.length;
  }

  /** World position of a tracked sample in the current pose. */
  sampleWorld(sample: number, target: THREE.Vector3): THREE.Vector3 {
    const { piece, local, vertex } = this.tracked[sample]!;
    if (isSkinned(piece.mesh)) return piece.mesh.getVertexPosition(vertex, target).applyMatrix4(piece.mesh.matrixWorld);
    return target.copy(local).applyMatrix4(piece.mesh.matrixWorld);
  }

  dispose(): void {
    for (const { points } of this.pieces) {
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
    }
  }
}

/** Centre and radius of a patch made by cutPatch(), at rest. */
function hemOf(mesh: THREE.Mesh, rest: THREE.Matrix4): THREE.Vector4 {
  const cut = mesh.userData.firePatch as { center: THREE.Vector3; radius: number } | undefined;
  if (!cut || !Number.isFinite(cut.radius)) return new THREE.Vector4(0, 0, 0, 0);
  const at = cut.center.clone().applyMatrix4(rest);
  return new THREE.Vector4(at.x, at.y, at.z, cut.radius);
}

/** Visible itself and through all its parents. */
function shown(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function vertexOf(geometry: THREE.BufferGeometry, corner: number): number {
  return geometry.index ? geometry.index.getX(corner) : corner;
}

/** Running total of triangle areas in square metres. */
function measure(piece: FirePiece): { cumulative: Float32Array; area: number } {
  const { geometry } = piece.mesh;
  const position = geometry.getAttribute('position');
  const triangles = Math.floor((geometry.index ? geometry.index.count : position.count) / 3);
  const cumulative = new Float32Array(Math.max(1, triangles));
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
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

/** Uniforms of the fronts, shared by the flame source and the char of one fire. */
export function frontUniforms(surface: FireSurface): Uniforms {
  return {
    uFronts: { value: Array.from({ length: MAX_FRONTS }, () => new THREE.Vector4()) },
    uFrontState: { value: Array.from({ length: MAX_FRONTS }, () => new THREE.Vector4()) },
    uFrontCount: { value: 0 },
    uRise: { value: surface.rise },
    uSize: { value: surface.size },
    uFireTime: { value: 0 },
    uSustain: { value: 0 },
  };
}
