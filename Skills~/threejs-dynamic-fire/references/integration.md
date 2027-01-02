# Integration

## The order of a frame

1. Move objects, run physics and animation mixers.
2. Move the camera.
3. `fires.update(delta)`.
4. `renderer.render(scene, camera)` or `composer.render()`.

`update()` renders into its own targets and puts every renderer setting back: target, viewport, scissor, clear colour, `autoClear`, override material. Call it outside other passes. With a fixed physics step call it once per drawn frame, not once per step.

The flames reach the screen through one mesh that the system adds to the scene (`Dynamic Fire flames`, `renderOrder` 1000). So they appear in the normal scene render, and no pass has to be added. Draw your own transparent effects that must lie over fire with a higher `renderOrder`.

## Composer, bloom and tone mapping

Nothing to wire. When the scene is drawn into a render target, the flames are written as linear light with a modest peak, and your bloom and output passes treat them like the rest.

- Keep the bloom threshold near 1. Flame cores reach `peak` (default 1.25). Raise it to 1.6 for more glow, lower it to 1 for none.
- Drawn straight to the canvas, the flames use a curve of their own, because filmic curves bleach flame to cream. They follow `toneMappingExposure`.

```ts
const fires = new FireSystem(renderer, scene, camera, { peak: 1.5 });
```

## Cameras

- Far and orthographic cameras work: depth is kept in 32-bit floats where the device has them, tested at 960 m.
- `fires.camera = otherCamera` when the game switches cameras. Orthographic cameras work.
- The flame picture belongs to that one camera. Mirrors, minimaps and split screens see the char, the light and the sparks, and no flames.

## Characters and moving objects

`SkinnedMesh` and moving groups work as they are. The flames leave the posed surface and trail behind the motion. Give a running character `height: 0.6, spreadSeconds: 3`, or the camera sees little else.

Morph targets move the char and not the flames. InstancedMesh and BatchedMesh throw in `add()`: use `cutPatch`.

## What should be one fire

- One thing that burns together is one group: a campfire, a cart, a fence panel.
- Things that should catch one after the other are separate fires: crates in a stack, trees in a row.
- Use `filter: (mesh) => mesh.name !== 'Glass'` to leave parts of a group out. Metal and stone in a group burn with it otherwise, only less.
- A house: cut the wall that was hit with `cutPatch(house, point, 2.5)` instead of adding the house. A flame larger than 4.2 m is not simulated. Use several fires side by side.

## Plain JavaScript, no build step

```html
<script type="importmap">
{ "imports": { "three": "https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.min.js",
               "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/" } }
</script>
<script type="module">
import * as THREE from 'three';
import { FireSystem } from './dynamic-fire.js';
</script>
```

There must be one copy of `three` on the page. Two copies give a scene without flames and a warning in the console.

## React Three Fiber

```tsx
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { Object3D } from 'three';
import { FireSystem } from './fire-kit';

export function Fires({ target }: { target: Object3D }) {
  const { gl, scene, camera } = useThree();
  const system = useRef<FireSystem | null>(null);
  useEffect(() => {
    const fires = new FireSystem(gl, scene, camera);
    fires.add(target);                     // ignite with fires.fires[0].ignite(event.point)
    system.current = fires;
    return () => { system.current = null; fires.dispose(); };
  }, [gl, scene, camera, target]);
  useFrame((_, delta) => system.current?.update(delta));
  return null;
}
```

Keep the system in the effect, not in `useMemo`: React's strict mode runs effects twice during development.

## Loading and restarting

- Make the system behind the loading screen. Its noise is drawn on the GPU once, and the first fire compiles the shaders. `fires.warmUp(() => composer.render())` does that early. Call it once, after the `add()` calls and while nothing burns, with the render call the game uses. It leaves no trace in the scene.
- Restart of a level: `fires.reset()`.
- Save games: store `fire.burnt`, `fire.burning` and the contact point. On load call `ignite(point)` and `advance(seconds)`, then `extinguish()` if it was out.
- `fire.dispose()` removes one fire, `fires.dispose()` all of them with the lights and targets. The objects stay as they were.

## Repeatable pictures

The kit never calls `Math.random`. With `adaptive: false`, the same `seed` and the same steps of time, two runs give the same picture, which suits screenshot tests.
