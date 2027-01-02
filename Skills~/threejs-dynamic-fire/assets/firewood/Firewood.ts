import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, paintSurface, woodMaterial, type Surface } from './WoodTextures';
import { patternAt, seededRandom } from '../fire-kit/FireNoise';

type Kind = 'round' | 'half' | 'quarter';
type Strip = { bark: boolean; n: number; at: (t: number) => [y: number, z: number]; out: (t: number) => [y: number, z: number]; arc: (t: number) => number };

export interface WoodSet {
  bark: Surface; split: Surface; ends: Surface[]; plank: Surface; stone: Surface;
  materials: { bark: THREE.Material; split: THREE.Material; ends: THREE.Material[]; plank: THREE.Material; stone: THREE.Material };
}

/** Paint everything the two scenes are made of. */
export function paintWood(renderer: THREE.WebGLRenderer, size = 1024): WoodSet {
  const bark = paintSurface(renderer, 'bark', size, 2.1, 1);
  const split = paintSurface(renderer, 'split', size, 1.15, 2);
  const ends = [3, 7].map((s) => paintSurface(renderer, 'end', size, 1.2, s));
  const plank = paintSurface(renderer, 'plank', size, 1.0, 4);
  const stone = paintSurface(renderer, 'stone', size / 2, 1.4, 5);
  return {
    bark, split, ends, plank, stone,
    materials: {
      bark: woodMaterial(bark, 'Oak bark wood'), split: woodMaterial(split, 'Oak split wood'), ends: ends.map((e) => woodMaterial(e, 'Oak end wood')),
      plank: woodMaterial(plank, 'Plank wood'), stone: woodMaterial(stone, 'Field stone'),
    },
  };
}

/**
 * A piece of firewood along x: round, halved or quartered, with bark that stands out from the trunk,
 * torn fibres on the split faces, and cracked ends. Real relief in the mesh, finer relief in the normal map.
 */
export function createLog(wood: WoodSet, o: { kind: Kind; length: number; radius: number; seed: number }): THREE.Mesh {
  const random = seededRandom(o.seed * 97 + 5);
  const { length: L, radius: R } = o;
  // Kindling needs a fraction of the triangles of a log.
  const detail = THREE.MathUtils.clamp(R / 0.085, 0.24, 1);
  const phase = random() * 6.28, taper = 0.05 + 0.10 * random(), bend = (random() - 0.5) * 0.06 * L, turn = random() * 6.28;
  const lobes = (a: number): number => R * (1 + 0.045 * Math.sin(2 * a + phase) + 0.028 * Math.sin(3 * a + phase * 2.3) + 0.014 * Math.sin(5 * a + phase));
  const rim = (a: number): [number, number] => [Math.cos(a) * lobes(a), Math.sin(a) * lobes(a)];
  const arcStrip = (from: number, to: number): Strip => ({
    bark: true, n: Math.max(6, Math.round((Math.abs(to - from) / (Math.PI * 2)) * 92 * detail)),
    at: (t) => rim(from + (to - from) * t), out: (t) => [Math.cos(from + (to - from) * t), Math.sin(from + (to - from) * t)], arc: (t) => ((to - from) * t) / (Math.PI * 2),
  });
  const flat = (a: [number, number], b: [number, number]): Strip => {
    const d = [b[0] - a[0], b[1] - a[1]] as const, l = Math.hypot(d[0], d[1]);
    return { bark: false, n: Math.round(26 * detail), at: (t) => [a[0] + d[0] * t, a[1] + d[1] * t], out: () => [d[1] / l, -d[0] / l], arc: (t) => (l * t) / 0.3 };
  };
  const strips: Strip[] = [];
  if (o.kind === 'round') strips.push(arcStrip(0, Math.PI * 2));
  else {
    const open = o.kind === 'half' ? Math.PI * (0.92 + 0.12 * random()) : Math.PI * (0.50 + 0.14 * random());
    const from = -open / 2, to = open / 2;
    strips.push(arcStrip(from, to));
    if (o.kind === 'half') strips.push(flat(rim(to), rim(from)));
    else {
      const heart: [number, number] = [-0.02 * R, 0.03 * R];
      strips.push(flat(rim(to), heart), flat(heart, rim(from)));
    }
  }

  const M = Math.round(54 * detail);
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const geometry = new THREE.BufferGeometry();
  const ends: [number, number, number][][] = [[], []];
  const along = (k: number): number => { const t = k / M; return t < 0.04 ? t * 0.55 : t > 0.96 ? 1 - (1 - t) * 0.55 : t; };
  const start = (): number => position.length / 3;
  const uShift = random(), vShift = random();
  // A branch once stood here.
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
          const u = s.arc(t) * (bark ? 1 : 1) + uShift, v = (tx * L) / (bark ? 2 * Math.PI * R : 1.0) * (bark ? 0.9 : 1) + vShift;
          // Faces meet at their edges, so relief fades there. A round log closes on itself and needs no fade.
          const edge = o.kind === 'round' ? 1 : THREE.MathUtils.smoothstep(Math.min(t, 1 - t), 0, 0.05);
          const h = heightAt(bark ? wood.bark : wood.split, u, v);
          let lift = bark ? (h - 0.50) * 0.27 * R : (h - 0.5) * 0.13 * R + 0.05 * R * Math.sin(tx * 9 + t * 4 + phase) * Math.sin(t * Math.PI);
          if (bark) {
            const a = Math.atan2(z, y), da = Math.atan2(Math.sin(a - scar.a), Math.cos(a - scar.a)) * 1.1, dx = ((tx - scar.x) * L) / R;
            const d = Math.hypot(da, dx) / scar.r;
            lift += R * 0.17 * Math.exp(-d * d * 1.6) - R * 0.10 * Math.exp(-d * d * 9);
          }
          const sag = bend * Math.sin(Math.PI * tx);
          const jag = (j === 0 || j === M) ? (heightAt(wood.stone, t * 2, j) - 0.5) * 0.10 * R : 0;
          const py = (y + ny * lift * edge) * shrink + sag, pz = (z + nz * lift * edge) * shrink;
          position.push(x + jag, py, pz);
          uv.push(u, v);
          if (j === 0 || j === M) ends[j === 0 ? 0 : 1]!.push([x + jag, py, pz]);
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
  // Sawn ends: rings of vertices from the heart outwards, sunk where the wood has cracked open.
  const K = Math.round(15 * detail);
  const surface = wood.ends[o.seed % wood.ends.length]!;
  const capFirst = index.length;
  // The outline arrives strip by strip, bark first. Order it around the piece.
  ends.forEach((outline, side) => {
    const sag = 0, shrink = side ? 1 - taper : 1, cx = side ? L / 2 : -L / 2;
    const mid = outline.reduce((m, p) => [m[0]! + p[1] / outline.length, m[1]! + p[2] / outline.length], [0, 0]) as [number, number];
    const ring = [...outline].sort((p, q) => Math.atan2(p[2] - mid[1], p[1] - mid[0]) - Math.atan2(q[2] - mid[1], q[1] - mid[0]));
    const n = ring.length, base = start(), c = Math.cos(turn), q = Math.sin(turn);
    for (let k = 0; k <= K; k++) for (let i = 0; i <= n; i++) {
      const p = ring[i % n]!, f = Math.pow(k / K, 0.85);
      const y = mid[0] + (p[1] - mid[0]) * f, z = mid[1] + (p[2] - mid[1]) * f;
      const ry = (y - sag) / (R * shrink), rz = z / (R * shrink);
      const U = 0.5 + 0.475 * (ry * c - rz * q), V = 0.5 + 0.475 * (ry * q + rz * c);
      const sink = (0.55 - heightAt(surface, U, V)) * 0.16 * R * THREE.MathUtils.smoothstep(1 - f, 0, 0.10);
      const x = THREE.MathUtils.lerp(cx, p[0], f * f);
      position.push(x + (side ? -1 : 1) * sink, y, z);
      uv.push(U, V);
    }
    const w = n + 1;
    for (let k = 0; k < K; k++) for (let i = 0; i < n; i++) {
      const a = base + k * w + i, b = a + 1, e = a + w, d = e + 1;
      if (side) index.push(a, e, b, b, e, d); else index.push(a, b, e, e, b, d);
    }
  });
  geometry.addGroup(capFirst, index.length - capFirst, 2);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  if (o.kind === 'round') closeSeam(geometry, 0, strips[0]!.n, M);
  const mesh = new THREE.Mesh(geometry, [wood.materials.bark, wood.materials.split, wood.materials.ends[o.seed % wood.ends.length]!]);
  mesh.name = `Firewood ${o.kind}`;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** The first and last column of a closed strip are the same line in space. Give them one normal. */
function closeSeam(geometry: THREE.BufferGeometry, base: number, n: number, rows: number): void {
  const normal = geometry.getAttribute('normal');
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    const i = base + j * (n + 1);
    a.fromBufferAttribute(normal, i).add(b.fromBufferAttribute(normal, i + n)).normalize();
    normal.setXYZ(i, a.x, a.y, a.z); normal.setXYZ(i + n, a.x, a.y, a.z);
  }
}

/** A weathered board standing along y, with worn edges and a broken top. */
export function createPlank(wood: WoodSet, w: number, h: number, d: number, seed: number, ragged = 1): THREE.Mesh {
  const random = seededRandom(seed * 31 + 3);
  const geometry = new THREE.BoxGeometry(w, h, d, 14, Math.max(4, Math.round(h * 34)), 3);
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
  const u0 = random(), v0 = random(), flip = random() > 0.5 ? 1 : -1, lean = (random() - 0.5) * 0.02, bow = (random() - 0.5) * 0.012;
  const broken = (random() * 0.05 + 0.012) * ragged;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), t = y / h + 0.5;
    const along = Math.abs(ny) > 0.5;
    const u = (along ? x : Math.abs(nx) > 0.5 ? z + w * 0.5 : x) / 0.26 * flip + u0, v = (along ? z * 4 : y) / 1.5 + v0;
    uv.setXY(i, u, v);
    const relief = along ? 0 : (heightAt(wood.plank, u, v) - 0.56) * 0.016;
    // Round the corners and let the edges wander.
    const ex = Math.abs(x) / (w / 2), ez = Math.abs(z) / (d / 2);
    const round = 0.005 * THREE.MathUtils.smoothstep(ex, 0.86, 1) * THREE.MathUtils.smoothstep(ez, 0.6, 1);
    const wander = (heightAt(wood.stone, t * 1.7 + u0, x > 0 ? 0.2 : 0.7) - 0.45) * 0.011;
    x += Math.sign(x) * (THREE.MathUtils.smoothstep(ex, 0.6, 1) * wander - round) + nx * relief + lean * t * h * 0.4 + bow * Math.sin(t * 3.1);
    z += nz * relief - Math.sign(z) * round;
    if (t > 0.93) y -= THREE.MathUtils.smoothstep(t, 0.93, 1) * broken * (0.4 + 1.6 * heightAt(wood.stone, x * 3.1 + v0, u0));
    p.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, wood.materials.plank);
  mesh.name = 'Plank';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Lay the texture over a boulder at a slant. A wrapped one pinches at the poles. */
const slant = (p: THREE.Vector3): [number, number] => [0.42 * p.x + 0.23 * p.y + 0.1 * p.z, 0.42 * p.z - 0.27 * p.y - 0.08 * p.x];

export function createStone(wood: WoodSet, radius: number, seed: number): THREE.Mesh {
  const random = seededRandom(seed * 53 + 9);
  const geometry = new THREE.SphereGeometry(radius, 40, 28);
  const p = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  const v = new THREE.Vector3(), squash = new THREE.Vector3(0.85 + 0.4 * random(), 0.60 + 0.2 * random(), 0.75 + 0.3 * random());
  const cuts = Array.from({ length: 6 }, () => ({ n: new THREE.Vector3(random() - 0.5, random() - 0.35, random() - 0.5).normalize(), d: 0.68 + 0.2 * random() }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).divideScalar(radius);
    // Flat faces where the stone has broken, softened by wear.
    for (const c of cuts) { const over = v.dot(c.n) - c.d; if (over > 0) v.addScaledVector(c.n, -over * 0.82); }
    const k = 1 + 0.16 * (patternAt(v.x * 0.55 + seed * 0.37, v.y * 0.55, v.z * 0.55, 0) - 0.5) + 0.09 * (heightAt(wood.stone, slant(v)[0], slant(v)[1]) - 0.45);
    v.multiplyScalar(radius * k).multiply(squash);
    p.setXYZ(i, v.x, v.y, v.z);
    uv.setXY(i, ...slant(v.divideScalar(radius)));
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, wood.materials.stone);
  mesh.rotation.y = random() * 6.28;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'Stone';
  return mesh;
}

/** One mesh from many that share the same slots of material. */
function mergeMeshes(meshes: THREE.Mesh[], materials: THREE.Material[]): THREE.Mesh {
  const slots = materials.map((_, slot) => mergeGeometries(meshes.map((mesh) => {
    mesh.updateMatrix();
    const { geometry } = mesh;
    const part = geometry.clone().applyMatrix4(mesh.matrix);
    if (materials.length > 1) {
      const index = geometry.getIndex()!;
      const wanted = geometry.groups.filter((g) => g.materialIndex === slot);
      part.setIndex(wanted.flatMap((g) => Array.from(index.array.slice(g.start, g.start + g.count))));
    }
    part.clearGroups();
    return part;
  })));
  for (const mesh of meshes) mesh.geometry.dispose();
  const merged = new THREE.Mesh(slots.length > 1 ? mergeGeometries(slots, true) : slots[0]!, materials.length > 1 ? materials : materials[0]!);
  merged.castShadow = merged.receiveShadow = true;
  return merged;
}

/** A slatted crate that stands on the ground, merged into one mesh. */
export function createCrate(wood: WoodSet, size: number, seed: number): THREE.Mesh {
  const parts: THREE.Mesh[] = [];
  const board = (w: number, h: number, d: number, place: (m: THREE.Mesh) => void): void => {
    const m = createPlank(wood, w, h, d, seed * 40 + parts.length, 0.1);
    place(m);
    parts.push(m);
  };
  const half = size / 2, slat = size / 4 - 0.008, thick = size * 0.035;
  for (let side = 0; side < 4; side++) {
    const turn = new THREE.Matrix4().makeRotationY((side * Math.PI) / 2);
    const at = (x: number, y: number, z: number, roll: number) => (m: THREE.Mesh): void => {
      m.applyMatrix4(new THREE.Matrix4().makeRotationZ(roll).setPosition(x, y, z).premultiply(turn));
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
  crate.name = 'Wooden crate';
  return crate;
}

/** Firewood stacked for a campfire. Every piece touches the one below. */
export function createHearth(wood: WoodSet): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Firewood stack';
  const put = (kind: Kind, length: number, radius: number, seed: number, x: number, y: number, z: number, yaw: number, roll: number, pitch = 0): void => {
    const log = createLog(wood, { kind, length, radius, seed });
    log.rotation.set(roll, yaw, pitch, 'YZX');
    log.position.set(x, y, z);
    g.add(log);
  };
  put('round', 1.16, 0.100, 1, 0.02, 0.098, 0.27, 0.05, 0.4);
  put('half', 1.10, 0.118, 2, -0.04, 0.062, -0.26, -0.06, Math.PI / 2 + 0.05);
  put('quarter', 1.02, 0.150, 3, -0.27, 0.232, 0.0, 1.50, 2.25);
  put('round', 0.98, 0.074, 4, 0.03, 0.250, 0.02, 1.66, 1.2);
  put('half', 1.00, 0.105, 5, 0.31, 0.240, -0.01, 1.47, -0.35);
  put('quarter', 0.98, 0.135, 6, 0.0, 0.385, 0.17, 0.10, 1.9);
  put('round', 1.02, 0.082, 7, -0.03, 0.392, -0.15, -0.13, 2.0);
  put('half', 0.74, 0.066, 8, 0.05, 0.520, 0.0, 0.85, 0.7, 0.05);
  // Kindling pushed in between, merged into one mesh.
  const thin = seededRandom(77);
  const logs = g.children.length;
  for (let i = 0; i < 9; i++) put(i % 3 ? 'round' : 'quarter', 0.42 + 0.25 * thin(), 0.013 + 0.010 * thin(), 20 + i, (thin() - 0.5) * 0.34, 0.03 + 0.10 * thin(), (thin() - 0.5) * 0.26, thin() * 3.14, thin() * 6.28, (thin() - 0.5) * 0.35);
  const sticks = g.children.slice(logs) as THREE.Mesh[];
  const kindling = mergeMeshes(sticks, [wood.materials.bark, wood.materials.split, wood.materials.ends[0]!]);
  kindling.name = 'Firewood kindling';
  g.remove(...sticks);
  g.add(kindling);
  return g;
}

/** A board fence, two rails behind the boards and nails in front. */
export function createFence(wood: WoodSet): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Board fence';
  const random = seededRandom(5);
  let x = -1.26;
  for (let i = 0; x < 1.24; i++) {
    const w = 0.20 + 0.09 * random(), h = 2.02 + 0.16 * (random() - 0.3);
    const board = createPlank(wood, w, h, 0.032, i + 1);
    board.position.set(x + w / 2, h / 2 + 0.02, 0.012 * (random() - 0.5));
    board.rotation.z = (random() - 0.5) * 0.018;
    g.add(board);
    x += w + 0.006 + 0.012 * random();
  }
  for (const [y, seed] of [[0.46, 31], [1.58, 32]] as const) {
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
