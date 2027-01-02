// The things that burn in the demo. Plain three.js meshes, with wood grain drawn in code.
import * as THREE from 'three';

// Small repeatable noise, so that every visitor sees the same wood.
const hash = (x, y) => {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};
export const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const clamp = (x) => Math.min(1, Math.max(0, x));

function paint(width, height, pixel) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  for (let y = 0, k = 0; y < height; y++) {
    for (let x = 0; x < width; x++, k += 4) {
      const c = pixel(x / width, y / height);
      image.data[k] = c[0] * 255;
      image.data[k + 1] = c[1] * 255;
      image.data[k + 2] = c[2] * 255;
      image.data[k + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

let planed;
/** Planed oak: long grain along u, a few knots, dark pores. */
function oak() {
  if (planed) return planed;
  const knots = [[0.21, 0.18, 0.03], [0.68, 0.57, 0.022], [0.44, 0.86, 0.034]];
  const map = paint(1024, 512, (u, v) => {
    let bend = 0, dark = 0;
    for (const [kx, ky, r] of knots) {
      const dx = (u - kx) * 2.1, dy = v - ky, d = Math.sqrt(dx * dx + dy * dy * 2.4);
      bend += Math.sign(dy) * r * Math.exp((-d * d) / (r * r * 9));
      dark = Math.max(dark, clamp(1.25 - d / r));
    }
    const edge = Math.min(1, Math.min(u, 1 - u) * 12);
    const f = v - bend + 0.012 * noise(u * 5, v * 7) * edge;
    const band = 0.5 + 0.5 * Math.sin(f * 52 + 5 * noise(u * 2.2 * edge + 3, f * 9));
    const fine = noise(u * 9 * edge + 7, f * 210), pore = noise(u * 26 + 1, f * 330);
    let t = clamp(0.36 + 0.34 * band + 0.36 * (fine - 0.5));
    t *= 1 - 0.45 * clamp((pore - 0.66) * 4);
    t *= 1 - 0.72 * dark;
    const age = 0.8 + 0.34 * noise(u * 3 + 9, v * 3 + 4);
    return [clamp((0.27 + 0.47 * t) * age), clamp((0.16 + 0.35 * t) * age), clamp((0.09 + 0.23 * t) * age)];
  });
  planed = new THREE.MeshStandardMaterial({ name: 'Oak', map, roughness: 0.86 });
  planed.bumpMap = map;
  planed.bumpScale = 1.4;
  return planed;
}

let pieces = 0;
/** One board, with its grain along the longest side and its own part of the wood. */
function board(parent, [x, y, z], size, turn = [0, 0, 0]) {
  const geometry = new THREE.BoxGeometry(...size, ...size.map((s) => Math.max(1, Math.round(s / 0.12))));
  const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
  const along = size.indexOf(Math.max(...size)), offset = pieces++ * 0.37;
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)];
    const face = Math.abs(n.getX(i)) > 0.5 ? 0 : Math.abs(n.getY(i)) > 0.5 ? 1 : 2;
    const across = face === along ? (along + 1) % 3 : 3 - along - face;
    const run = face === along ? at[(along + 2) % 3] * 0.12 : at[along] * 0.62;
    uv.setXY(i, run + offset, at[across] * 1.25 + offset * 1.7 + face * 0.31);
  }
  const mesh = new THREE.Mesh(geometry, oak());
  mesh.position.set(x, y, z);
  mesh.rotation.set(...turn);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function crate() {
  const object = new THREE.Group(), s = 0.9;
  for (let f = 0; f < 4; f++) {
    const side = new THREE.Group();
    side.rotation.y = (f * Math.PI) / 2;
    for (let b = 0; b < 5; b++) board(side, [0, s * (0.1 + 0.2 * b), s * 0.47], [s * 0.97, s * 0.188, s * 0.045]);
    for (const x of [-1, 1]) board(side, [x * s * 0.44, s * 0.5, s * 0.505], [s * 0.11, s, s * 0.04]);
    for (const y of [0.055, 0.945]) board(side, [0, s * y, s * 0.507], [s * 0.77, s * 0.11, s * 0.036]);
    board(side, [0, s * 0.5, s * 0.5], [s * 1.06, s * 0.1, s * 0.03], [0, 0, ((f % 2 ? -1 : 1) * Math.PI) / 4]);
    object.add(side);
  }
  for (let b = 0; b < 5; b++) board(object, [0, s * 0.985, s * (-0.376 + 0.188 * b)], [s * 0.97, s * 0.035, s * 0.18]);
  object.rotation.y = -0.5;
  return { object, contact: [-0.2, 0.12, 0.55], view: { y: 0.8, distance: 4.8, yaw: 0, pitch: 0.16 } };
}

function fence() {
  const object = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    const h = 1.72 + 0.07 * Math.sin(i * 2.3);
    board(object, [-1.76 + i * 0.32, h / 2, 0.012 * Math.sin(i * 1.7)], [0.295, h, 0.05], [0, 0, 0.012 * Math.sin(i * 3.1)]);
  }
  for (const y of [0.38, 1.32]) board(object, [0, y, 0.06], [3.8, 0.12, 0.06]);
  return { object, contact: [-0.9, 0.12, 0.05], view: { y: 1.05, distance: 6.2, yaw: -0.22, pitch: 0.08 } };
}

/** Reads .glb models. Their pictures load as ordinary images, which also works on pages with a strict security policy. */
export async function modelLoader() {
  const { GLTFLoader } = await import('./vendor/gltf-loader.js');
  return new GLTFLoader().register((parser) => {
    parser.textureLoader = new THREE.TextureLoader();
    return { name: 'plain images' };
  });
}

/** The oak logs of the package's Timber hearth sample, packed for the web. */
async function logs() {
  const loader = await modelLoader();
  const { scene: object } = await loader.loadAsync(new URL('./models/logs.glb', import.meta.url).href);
  object.traverse((part) => {
    part.castShadow = part.receiveShadow = true;
    if (part.material?.map) part.material.map.anisotropy = 8;
  });
  return { object, contact: [0.54, 0.12, 0.23], view: { y: 0.55, distance: 3.5, yaw: 0.3, pitch: 0.2 } };
}

/** Each prop: a group standing on the ground, where the demo lights it, and how the camera frames it. Logs arrive as a promise. */
export const PROPS = { logs, crate, fence };
