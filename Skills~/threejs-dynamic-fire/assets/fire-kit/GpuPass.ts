import * as THREE from 'three';

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
let triangle: THREE.BufferGeometry | undefined;

function fullTriangle(): THREE.BufferGeometry {
  if (!triangle) {
    triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  }
  return triangle;
}

export type Uniforms = Record<string, THREE.IUniform>;

/** A fragment shader drawn over a whole render target, or over one layer of a 3D one. */
export class GpuPass {
  readonly uniforms: Uniforms;
  private readonly material: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();

  constructor(fragmentShader: string, uniforms: Uniforms) {
    this.uniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(fullTriangle(), this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(mesh);
  }

  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, layer = 0): void {
    renderer.setRenderTarget(target, layer);
    renderer.render(this.scene, camera);
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** Run GPU work without disturbing the caller's renderer state. */
export function isolated(renderer: THREE.WebGLRenderer, work: () => void): void {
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
