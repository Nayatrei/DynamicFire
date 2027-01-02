# Performance

## Tiers

| | low | balanced | high |
| --- | --- | --- | --- |
| Grid of the air, each fire | 28 x 36 x 28 | 44 x 56 x 44 | 64 x 80 x 64 |
| Steps a second | 15 | 30 | 40 |
| Samples along a ray | 26 | 44 | 64 |
| Flame picture against the canvas | 45% | 66% | 100% |
| Sparks, each fire | 44 | 80 | 128 |
| Fires simulated at once | 3 | 5 | 8 |
| GPU memory, each fire | about 0.8 MiB | about 3 MiB | about 9 MiB |

On top come 3.4 MiB of shared noise and two targets of the size of the flame picture. Read the sum for grids and noise from `fires.bytes`.

`quality` is fixed for the life of a system. To change it, dispose and build again, or reload.

## Where the time goes

1. **Ray marching.** Grows with the screen area that flame and smoke cover. Nothing else comes near it when the camera is close.
2. **The simulation.** Fixed per fire and step, whatever the distance. Small ones on screen step less often. The grid covers only what has caught so far, so a young fire on a large object is as detailed as one on a small object.
3. **The depth of the scene.** One more geometry pass, only while something burns, at the size of the flame picture, and only of the meshes that can stand in front of a fire. In a heavy scene this can still be a large part: one huge merged mesh, one InstancedMesh over the whole map or a mesh with `frustumCulled = false` is drawn whole. Split it, or take it out with `userData.fireIgnoresDepth = true`.
4. **Char.** One more draw call for each burning mesh.
5. **The processor.** Light, sparks, contagion and queries together stay small: 320 followed points for each fire.

## Turn down in this order

1. `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`. Helps everything.
2. `quality: 'low'` on phones and integrated graphics.
3. Leave small things out of the depth pass: `grass.userData.fireIgnoresDepth = true` for grass, leaves and far trees. Flames then draw over them.
4. `smoke: 0.5`. Smoke covers far more of the screen than flame.
5. `maxActive: 2`, and merge what burns together into one fire. Fires beyond the number show char and glow only.
6. `lights: 0` or `1`. Forward rendering pays for a light on every pixel of every lit material, burning or not.
7. Merge the meshes of a burning object that share a material.

## Measuring

Measure on the real device with the fire filling half the screen, once all of it has caught. `performance.now()` around `update()` measures only the processor. Use `EXT_disjoint_timer_query_webgl2`, a browser profile, or compare frame times with and without the fire.

What was measured while the kit was written: a software renderer on a cloud machine with 4 cores and no graphics card (ANGLE on SwiftShader), at 640 x 480, with a burning fence filling the picture, took about 130 ms a frame on low, 290 on balanced and 700 on high. That shows how the tiers compare, and that the kit runs without a graphics card. It says nothing about the speed of a phone or a desktop card. No such number was measured.

## Hitches

- `add()` samples the surface on the processor. Large meshes take tens of milliseconds, so call it while loading.
- The first fire compiles the shaders. Call `fires.warmUp(render)` behind the loading screen, see `references/integration.md`.
- Adding a light to a scene recompiles its materials. The system makes its lights at once for that reason, so build it while loading too.
