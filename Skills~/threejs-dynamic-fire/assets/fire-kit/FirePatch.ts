import * as THREE from 'three';

type Corner = { p: THREE.Vector3; n: THREE.Vector3; uv: THREE.Vector2 };

/** Keep the part of a polygon on one side of a plane across an axis. */
function clip(polygon: Corner[], axis: 0 | 1 | 2, at: number, sign: 1 | -1): Corner[] {
  const kept: Corner[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    const da = sign * (at - a.p.getComponent(axis));
    const db = sign * (at - b.p.getComponent(axis));
    if (da >= 0) kept.push(a);
    if (da >= 0 === db >= 0) return;
    const t = da / (da - db);
    kept.push({ p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t), uv: a.uv.clone().lerp(b.uv, t) });
  });
  return kept;
}

/**
 * Cut the surface around a point into a mesh of its own that can burn, and lay it over the original.
 *
 * Use it where the whole mesh must not burn or cannot: a building merged into one geometry, a lawn
 * or a floor, and one instance of an InstancedMesh. The original is not changed. The patch is
 * invisible until it burns, and moves with its source.
 *
 * @param source the large mesh
 * @param center world position of the contact
 * @param radius half the side of the region in metres. The fire burns to a ragged edge inside it. Infinity takes the whole mesh or instance
 * @param instance which instance of an InstancedMesh, such as the instanceId of a raycast hit
 */
export function cutPatch(source: THREE.Mesh, center: THREE.Vector3, radius: number, instance = 0): THREE.Mesh {
  source.updateWorldMatrix(true, false);
  const { geometry } = source;
  const local = new THREE.Matrix4();
  if ((source as THREE.InstancedMesh).isInstancedMesh) (source as THREE.InstancedMesh).getMatrixAt(instance, local);
  const world = source.matrixWorld.clone().multiply(local);
  const back = world.clone().invert();
  const turned = new THREE.Matrix3().getNormalMatrix(world);
  const upright = new THREE.Matrix3().getNormalMatrix(back);

  const points = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const uvs = geometry.getAttribute('uv');
  const { index } = geometry;
  const total = index ? index.count : points.count;
  const first = Math.max(0, geometry.drawRange.start);
  const last = Math.min(total, first + geometry.drawRange.count);
  const position: number[] = [], normal: number[] = [], uv: number[] = [];
  const box = new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3().setScalar(radius * 2));
  const reach = new THREE.Box3();
  for (let i = first; i + 2 < last; i += 3) {
    const face: Corner[] = [0, 1, 2].map((c) => {
      const v = index ? index.getX(i + c) : i + c;
      return {
        p: new THREE.Vector3().fromBufferAttribute(points, v).applyMatrix4(world),
        n: normals ? new THREE.Vector3().fromBufferAttribute(normals, v).applyMatrix3(turned) : new THREE.Vector3(),
        uv: uvs ? new THREE.Vector2(uvs.getX(v), uvs.getY(v)) : new THREE.Vector2(),
      };
    });
    if (!normals) {
      const n = face[1]!.p.clone().sub(face[0]!.p).cross(face[2]!.p.clone().sub(face[0]!.p));
      for (const corner of face) corner.n.copy(n);
    }
    let polygon = face;
    if (Number.isFinite(radius)) {
      if (!reach.setFromPoints(face.map((f) => f.p)).intersectsBox(box)) continue;
      for (const axis of [0, 1, 2] as const) {
        polygon = clip(polygon, axis, box.max.getComponent(axis), 1);
        polygon = clip(polygon, axis, box.min.getComponent(axis), -1);
      }
    }
    for (let k = 1; k + 1 < polygon.length; k++) {
      for (const corner of [polygon[0]!, polygon[k]!, polygon[k + 1]!]) {
        position.push(...corner.p.clone().applyMatrix4(back).toArray());
        normal.push(...corner.n.clone().applyMatrix3(upright).normalize().toArray());
        uv.push(corner.uv.x, corner.uv.y);
      }
    }
  }
  if (!position.length) throw new Error(`Dynamic Fire: "${source.name}" has no surface within ${radius} m of that point.`);

  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  cut.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  cut.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const original = (Array.isArray(source.material) ? source.material[0] : source.material) as THREE.MeshStandardMaterial | undefined;
  // The patch itself draws nothing. The char layer that fires.add() puts on it does.
  const patch = new THREE.Mesh(cut, new THREE.MeshBasicMaterial({
    name: original?.name ?? '', side: original?.side ?? THREE.FrontSide, colorWrite: false, depthWrite: false,
    map: original?.map ?? null, alphaMap: original?.alphaMap ?? null, alphaTest: original?.alphaTest ?? 0,
  }));
  patch.name = `${source.name} patch`;
  patch.userData.firePatch = { center: center.clone().applyMatrix4(back), radius };
  patch.raycast = () => {};
  patch.receiveShadow = source.receiveShadow;
  patch.matrixAutoUpdate = false;
  patch.matrix.copy(local);
  source.add(patch);
  patch.updateWorldMatrix(true, false);
  return patch;
}
