// The night scene with something in it that burns. No page elements in here, so it can be reused elsewhere:
//
//   import { createStage } from './stage.js';
//   const stage = createStage(document.querySelector('#stage'));
//   await stage.ready;
//   stage.ignite();          stage.burn = 0.5;
//   stage.extinguish();      stage.reset();
//
// Give the canvas a size in the page's styles, such as width: 100% and height: 100%.
// The fire itself is vendor/dynamic-fire.js, the three.js version of Dynamic Fire.
import * as THREE from 'three';
import { FireSystem } from './vendor/dynamic-fire.js';
import { PROPS, modelLoader, noise } from './props.js';

const NIGHT = new THREE.Color(0x0b111b);

/** What the component shows in Unity, with its defaults there. */
export const DEFAULTS = {
  height: 1, flames: 1, smoke: 1, sparks: 1, bloom: 1, charring: 1, turbulence: 1, speed: 1, light: 0.7, sound: 0.55, crackle: 1,
  spreadSeconds: 3.4, quenchSeconds: 1.1, windX: 0.3,
};

export function createStage(host, { prop = 'logs', quality, onIgnite, onFrame } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  if (!FireSystem.supported(renderer)) {
    renderer.dispose();
    return null;
  }
  const canvas = renderer.domElement;
  host.prepend(canvas);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = NIGHT;
  scene.fog = new THREE.FogExp2(NIGHT, 0.062);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
  scene.add(sky(), ground(), forest(), stones(), new THREE.HemisphereLight(0x7f9cc8, 0x2b231d, 0.62));
  const moon = new THREE.DirectionalLight(0xa9c3ef, 1.5);
  moon.position.set(-3.5, 6, 3.2);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.radius = 5;
  Object.assign(moon.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2, near: 1, far: 14 });
  moon.shadow.normalBias = 0.02;
  scene.add(moon);
  // The fire's own lights reach as far as the prop. This one carries its glow into the trees.
  const reach = new THREE.PointLight(0xff9a48, 0, 30, 1.1);
  reach.position.set(0, 1.7, 0);
  scene.add(reach);

  const settings = { ...DEFAULTS };
  let level = quality ?? FireSystem.suggestQuality(renderer);
  let system, fire, current, name, listener;
  const view = { yaw: 0, pitch: 0.16, distance: 4, y: 0.8 };

  function dress() {
    const s = settings, { look } = fire;
    for (const key of ['height', 'flames', 'smoke', 'sparks', 'charring', 'turbulence', 'speed', 'sound', 'crackle']) look[key] = s[key];
    look.glow = s.bloom;
    // The web version has its own brightness and pace. These factors line its defaults up with Unity's.
    look.light = s.light / DEFAULTS.light;
    look.spreadSeconds = s.spreadSeconds * 1.6;
    look.quenchSeconds = s.quenchSeconds;
    system.wind.set(s.windX, 0, 0.12);
  }

  function build() {
    system?.dispose();
    system = new FireSystem(renderer, scene, camera, { quality: level, sky: 0x2c3646, listener });
    fire = system.add(current.object, { fuel: current.fuel ?? 'wood', seed: 3 });
    dress();
  }

  function place(next, thing) {
    system?.dispose();
    system = null;
    if (current) scene.remove(current.object);
    name = next;
    current = thing;
    scene.add(current.object);
    Object.assign(view, current.view);
    build();
  }

  /** Put one of the props in the scene. The one before it stays until this one has arrived. */
  let asked = 0;
  async function show(next) {
    const mine = ++asked;
    const thing = await PROPS[next]();
    if (mine === asked) place(next, thing);
  }
  // Without a connection to the model's file there is still a crate, which is drawn in code.
  const ready = show(prop).catch(() => show('crate'));

  /** Put a visitor's own model on the ground, about as tall as the crate. Nothing leaves the browser. */
  async function open(file) {
    const mine = ++asked;
    const loader = await modelLoader();
    const { scene: model } = await loader.parseAsync(await file.arrayBuffer(), '');
    if (mine !== asked) return;
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
    const scale = 1.35 / Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(scale)) throw new Error('nothing to see in this file');
    const object = new THREE.Group();
    model.position.sub(new THREE.Vector3(middle.x, box.min.y, middle.z));
    object.scale.setScalar(scale);
    object.add(model);
    model.traverse((part) => { part.castShadow = part.receiveShadow = true; });
    const tall = size.y * scale, wide = Math.max(size.x, size.z) * scale;
    place('own', {
      object, fuel: 'auto', contact: [0, size.y * 0.12, size.z / 2],
      view: { y: 0.3 + tall * 0.58, distance: 2.6 + 1.25 * Math.max(tall, wide), yaw: 0.35, pitch: 0.16 },
    });
  }

  // Size follows the canvas as the page's styles lay it out. `shift` moves the prop left to leave room for a panel.
  let shift = 0;
  const resize = () => {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, level === 'low' ? 1.25 : 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  resize();

  function frame() {
    // Step back on a narrow screen, so that the prop always fits.
    const far = view.distance * Math.max(1, 0.86 / camera.aspect);
    const { yaw, pitch } = view;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const at = new THREE.Vector3(0, view.y, 0).addScaledVector(right, shift * far * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far).add(at);
    camera.lookAt(at);
  }

  // A tap lights the spot, a drag looks around. Up and down stays with the page, so a phone can scroll on.
  const ray = new THREE.Raycaster();
  const pick = (event) => {
    if (!current) return null;
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), camera);
    return ray.intersectObject(current.object, true).find((hit) => !hit.object.userData.dynamicFire);
  };
  let drag = null;
  canvas.style.touchAction = 'pan-y';
  const events = {
    pointerdown(e) {
      drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false };
    },
    pointermove(e) {
      if (!drag) {
        if (e.pointerType === 'mouse') canvas.style.cursor = pick(e) ? 'pointer' : 'grab';
        return;
      }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 7) return;
      drag.moved = true;
      canvas.setPointerCapture?.(e.pointerId);
      view.yaw = drag.yaw - dx * 0.006;
      if (e.pointerType === 'mouse') view.pitch = THREE.MathUtils.clamp(drag.pitch + dy * 0.004, 0.02, 0.9);
    },
    pointerup(e) {
      const tapped = drag && !drag.moved;
      drag = null;
      if (!tapped) return;
      const hit = pick(e);
      if (hit && fire.ignite(hit.point)) onIgnite?.(hit.point, true);
    },
    pointercancel() {
      drag = null;
    },
  };
  for (const [type, run] of Object.entries(events)) canvas.addEventListener(type, run);

  // Only draw while someone can see it.
  let seen = true, last = 0, request = 0, heat = 0;
  const loop = (now) => {
    request = 0;
    if (!seen || document.hidden) return;
    step(Math.min(0.1, last ? (now - last) / 1000 : 1 / 60));
    last = now;
    request = requestAnimationFrame(loop);
  };
  const wake = () => {
    last = 0;
    if (!request && seen && !document.hidden) request = requestAnimationFrame(loop);
  };
  function step(dt) {
    if (!system) return;
    frame();
    system.update(dt);
    // 0 to 1, falling as the last flames die.
    heat += (fire.heat * Math.min(1.6, settings.light / DEFAULTS.light) - heat) * Math.min(1, dt * 6);
    reach.intensity = heat * 9 * (1 + 0.1 * Math.sin(fire.clock * 11) * Math.sin(fire.clock * 4.3));
    renderer.render(scene, camera);
    onFrame?.(stage, dt);
  }
  const sight = new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    wake();
  });
  sight.observe(canvas);
  document.addEventListener('visibilitychange', wake);

  const stage = {
    canvas, view, step, show, open,
    /** Settles when the first prop stands in the scene. */
    ready,
    get prop() { return name; },
    get quality() { return level; },
    set quality(next) { level = next; resize(); if (current) build(); },
    get burning() { return Boolean(fire?.burning); },
    get burn() { return fire?.burn ?? 0; },
    set burn(value) { if (fire) fire.burn = value; },
    /** Share of the width by which the prop stands left of the middle. */
    set shift(value) { shift = value; },
    /** Light the prop where the demo suggests, or at a world position. */
    ignite(point) {
      if (!fire) return false;
      const at = point ?? current.object.localToWorld(new THREE.Vector3(...current.contact));
      const lit = fire.ignite(at, 0.6);
      if (lit) onIgnite?.(at, false);
      return lit;
    },
    extinguish() { fire?.extinguish(); },
    reset() { fire?.reset(); },
    set(key, value) { settings[key] = value; if (fire) dress(); },
    /** For pictures: a fixed size in place of the host's. */
    hold(w, h) { renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); },
    /** Browsers allow sound only after a click, so call this from one. */
    listen(on) {
      if (on && !listener) {
        listener = new THREE.AudioListener();
        camera.add(listener);
        system?.listen(listener);
      }
      if (on) listener.context.resume();
      listener?.setMasterVolume(on ? 1 : 0);
    },
    dispose() {
      seen = false;
      cancelAnimationFrame(request);
      sizes.disconnect();
      sight.disconnect();
      document.removeEventListener('visibilitychange', wake);
      asked++;
      system?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
  wake();
  return stage;
}

/** A dome that is darkest overhead and meets the fog at the horizon. */
function sky() {
  const geometry = new THREE.SphereGeometry(60, 32, 24);
  const p = geometry.attributes.position, color = [], top = new THREE.Color(0x020306), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) color.push(...c.copy(NIGHT).lerp(top, THREE.MathUtils.smoothstep(p.getY(i) / 60, 0.02, 0.45)).toArray());
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  const dome = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }));
  dome.raycast = () => {};
  return dome;
}

/** Random numbers that come out the same on every visit. */
const dice = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Pines around the clearing. They stay dark until the fire reaches them with its light. */
function forest() {
  const unit = dice(11), trunks = [], trunk = new THREE.CylinderGeometry(0.1, 0.17, 12, 9, 1, true).translate(0, 6, 0);
  while (trunks.length < 120) {
    const a = unit() * Math.PI * 2, r = 6.5 + 17 * unit() ** 0.8;
    const at = new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r);
    // The camera walks around in front, so that side stays open.
    if (at.z > 1.5 && r < 13 || trunks.some((t) => t.distanceTo(at) < 0.9)) continue;
    trunks.push(at);
  }
  const mesh = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x4a3c33, roughness: 1 }), trunks.length);
  const pose = new THREE.Object3D();
  trunks.forEach((at, i) => {
    pose.position.copy(at);
    pose.rotation.set((unit() - 0.5) * 0.07, unit() * 6, (unit() - 0.5) * 0.07);
    pose.scale.setScalar(0.75 + 0.75 * unit());
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  });
  mesh.raycast = () => {};
  return mesh;
}

/** A few stones and twigs for scale. */
function stones() {
  const unit = dice(5), count = 70, shape = new THREE.IcosahedronGeometry(1, 1), p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.82 + 0.3 * noise(p.getX(i) * 2 + 9, p.getY(i) * 2 + p.getZ(i) * 3 + 9);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.62, p.getZ(i) * k);
  }
  shape.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(shape, new THREE.MeshStandardMaterial({ color: 0x6d665f, roughness: 0.95 }), count);
  const pose = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = unit() * Math.PI * 2, r = 1.25 + 5 * unit() ** 1.4, s = 0.018 + 0.085 * unit() ** 4;
    pose.position.set(Math.sin(a) * r, s * 0.2, Math.cos(a) * r);
    pose.rotation.set(unit(), unit() * 6, unit());
    pose.scale.setScalar(s);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.raycast = () => {};
  return mesh;
}

/** Trodden earth. */
function ground() {
  const size = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = '#57503f';
  context.fillRect(0, 0, size, size);
  const unit = dice(7);
  // Every mark is drawn nine times, so that the picture tiles without a seam.
  const mark = (r, style) => {
    const x = unit() * size, y = unit() * size;
    context.fillStyle = style;
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      context.beginPath();
      context.ellipse(x + dx, y + dy, r, r * (0.5 + 0.5 * unit()), 0, 0, 7);
      context.fill();
    }
  };
  for (let i = 0; i < 260; i++) mark(18 + 46 * unit(), unit() > 0.5 ? 'rgba(112,100,88,.07)' : 'rgba(38,32,28,.08)');
  for (let i = 0; i < 2600; i++) mark(0.6 + 1.8 * unit() ** 3, unit() > 0.45 ? 'rgba(150,138,122,.35)' : 'rgba(24,20,18,.42)');
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(34, 34);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 2, roughness: 1 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  return mesh;
}
