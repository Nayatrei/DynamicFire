---
name: threejs-dynamic-fire
description: Set existing Three.js meshes on fire. Drop-in TypeScript (or one plain ES module) for a fire that starts where an object is hit, climbs it in separate tongues, leaves cracked glowing char, spreads to neighbours, leans with the wind and can be put out. Real flame volume with smoke, sparks, light and sound, no textures or downloads, for WebGLRenderer on WebGL2, phones included. Use for burning wood, crates, walls, trees, grass, characters and campfires, for a fire that looks flat, loops visibly, hovers in front of an object or burns everything at once, and for fire gameplay such as damage, spreading and extinguishing. Not for explosions, muzzle flashes, magic or WebGPURenderer.
license: MIT
metadata:
  author: Genesis Frameworks
  version: "1.0.0"
---

# Three.js Dynamic Fire

Burn the object that is already in the scene. The fire comes out of its surface, follows its shape and its motion, and changes how it looks afterwards. Do not write a new flame shader or place billboards: copy the kit, wire four calls, then look at the result.

## Check first

1. The renderer is `THREE.WebGLRenderer`, `three` is 0.170 or newer. With `WebGPURenderer` stop and say that this kit does not run on it.
2. Find the render loop, the place where the scene is built, and where the scene is torn down.
3. Find the mesh or group that should burn. Is it an `InstancedMesh`, a floor, or a building merged into one mesh? Then it needs `cutPatch`, see step 4.
4. Do meshes get their place or shape from a custom vertex shader, such as waving grass? Set `mesh.userData.fireIgnoresDepth = true` on them, because the fire draws the scene's depth with its own shader.
5. World units are metres. Flames scale with the object, between 0.12 and 4.2 units. In a scene with other units set `height`.

## Install

TypeScript project: copy the folder `assets/fire-kit/` of this skill into the project, for example to `src/fire-kit/`. It depends on `three` and nothing else, and passes `strict` with unused checks.

Plain JavaScript or a page without a build step: copy the single file `assets/dynamic-fire.js` instead. It is the same code.

Need something to burn? `assets/firewood/` (or `assets/firewood.js`) builds detailed logs, a stacked campfire, a board fence, crates and stones in code, with no files to download. Copy it beside `fire-kit/`, because it imports two helpers from there.

Keep the licence line: copy `LICENSE` to the kit's folder.

## Wire it

```ts
import * as THREE from 'three';
import { FireSystem } from './fire-kit';

// Once, after renderer, scene and camera exist.
const fires = new FireSystem(renderer, scene, camera);

// Once for each object that may burn, while loading. Nothing shows yet.
const crate = fires.add(crateMesh, { fuel: 'wood' });

// Still behind the loading screen: compile the shaders, so the first fire does not stall.
fires.warmUp(() => renderer.render(scene, camera));   // or composer.render()

// Where something hot touches it: a world position, such as a raycast hit.
crate.ignite(hit.point);

// Every frame, after objects and camera have moved, before rendering.
fires.update(deltaSeconds);
renderer.render(scene, camera);          // or composer.render()

// Put it out. Flames die, smoke drifts off, the char stays.
crate.extinguish();

// Clean surface again, for a restart.
crate.reset();

// fires.extinguish() and fires.reset() do the same to all of them.

// With the scene.
fires.dispose();
```

Rules that matter:

- One `FireSystem` for a scene, whatever the number of fires.
- `update()` takes **seconds**. Pass 0 while the game is paused and the picture holds.
- `add()` takes a `Mesh`, a `SkinnedMesh` or a group of them. Add a multi-part object as one group, so that the fire crosses from part to part.
- Call `add()` while loading. It samples the surface, which can cost some milliseconds on a large mesh. For a patch cut at the moment of a hit that is fine.
- `ignite()` returns false when the point is too far from the surface, already alight there, or a fifth contact while four still burn. Pass a larger `radius` as the second argument if the contact is not on the surface.
- Raycasts pass through everything the kit adds, patches included. A hit still names your own mesh.
- A group with parts that must not burn, such as a metal roof: `filter: (mesh) => mesh !== roof`.
- The object's own material is never changed. Do not replace it, and do not hide the mesh.

## Burn part of something

`InstancedMesh`, lawns, floors and merged buildings cannot burn whole. Cut the part that is hit:

```ts
import { cutPatch } from './fire-kit';

const hit = raycaster.intersectObject(trees)[0];
const tree = cutPatch(trees, hit.point, Infinity, hit.instanceId);   // one instance
fires.add(tree, { fuel: 'leaves' }).ignite(hit.point);

const turf = cutPatch(lawn, hit.point, 1.5);                         // 3 x 3 m of a lawn
fires.add(turf, { fuel: 'leaves', height: 0.4, smoke: 0.45, burnSeconds: 1 }).ignite(hit.point);
```

A patch burns to a ragged edge inside its border, is invisible until then, and moves with its source. When you are done with it call `fire.dispose()`, then `patch.removeFromParent()` and `patch.geometry.dispose()`.

## Drive it

- **A slider or a cutscene:** `fire.burn = 0.6` holds any state from 0 (clean) to 1 (all of it). `ignite()` lets it run by itself.
- **Fire that reaches the next object:** automatic between fires of one system. If only what is hit may burn, set `fires.contagion = 0`. `catches: false` protects one object.
- **Damage:** `fires.heatAt(player.position)` gives 0 to 1. `fire.burnt` is the share of the surface that has burnt.
- **Events:** `fire.onIgnite`, `fire.onOut`.
- **Wind:** `fires.wind.set(2, 0, 0)` in m/s.
- **Trees:** char blackens a crown and leaves it whole. Swap the leaves for a bare crown when `fire.burnt` passes 0.7.
- **Starting mid-fire:** `fire.ignite(point); fire.advance(3)`.
- **Sound:** pass `listener: new THREE.AudioListener()` after the first user gesture, or call `fires.listen(listener)` then. The listener sits on the camera, or under a far camera at the place the player looks at.

## Make it look right

Change the scene before the numbers. Fire needs something darker behind it. The system's `sky` lights the smoke: white by day, about `0x8fa6c8` at dusk and `0x4a5568` at night (`new FireSystem(renderer, scene, camera, { sky: 0x4a5568 })`, or `fires.sky.set(...)` later).

| Scene | Options |
| --- | --- |
| Campfire, fireplace | `sustain: 0.75, spreadSeconds: 5` on the group of logs |
| Fire climbing a wall or a curtain | defaults, lit at the foot. `spreadSeconds: 30` for a slow one |
| Crates, furniture | defaults |
| Grass, leaves on the ground | `fuel: 'leaves', height: 0.4, smoke: 0.45` |
| Oil, tar | `fuel: 'oil', spreadSeconds: 2, smoke: 1.5` |
| Torch, candle | a small mesh at the tip, `sustain: 1, smoke: 0.2`, then `fire.burn = 1` |
| Burns out by itself | `burnSeconds: 20` |

`spreadSeconds` follows the size of the object by default: about 6 for a crate, 20 for a 3 m wall. If everything seems to burn at once, it was set too short. Every option is in `references/look-and-tuning.md`.

## Budget

`quality` is `'low' | 'balanced' | 'high'` and fixed when the system is made. By default phones, tablets and software renderers get `low`, others `balanced`. Offer `high` as a setting, never as the default.

- At most 8, 5 or 3 fires flame at once (high, balanced, low), those largest on screen first. **A fire beyond that number shows char and glow and no flame.** Raise `maxActive` when the game needs four on a phone.
- A fire that fills the screen is the expensive case. The kit then shrinks the flame picture by itself when frames stay slow.
- Two point lights are made once. Adding lights later recompiles every material in the scene.

Steps for weak devices, memory and where the time goes: `references/performance.md`.

## Verify before you say it works

Run the project and look at it. A clean build proves nothing about fire.

1. Ignite one object and look after about 1, 4 and 10 seconds. Early: small flames at the contact, the rest untouched. Later: separate tongues above a dark, cracked, glowing track.
2. Put it out. Flames go within about a second, smoke thins, glow fades, char stays.
3. Walk round it. No hard line where flames meet the ground or the object, and things in front cover the flames.
4. Resize the window, switch the camera if the game does, restart the level. The console stays free of WebGL warnings.
5. In a software renderer or a headless test the kit picks `low` and shrinks the flame picture. Pass `quality: 'balanced', adaptive: false` there before you judge the look.
6. Measure frame time on the weakest device the project supports, with a fire filling half the screen. Report the device and the number. Do not quote numbers that you did not measure.

Something off? `references/troubleshooting.md` goes from what you see to the cause.

## References

- `references/integration.md`: composer and bloom, React Three Fiber, no-build pages, saving and restarting, many objects, characters. Read it when the project is more than a plain loop.
- `references/look-and-tuning.md`: every option, fuels, day and night, recipes.
- `references/performance.md`: tiers, memory, what to turn down first.
- `references/troubleshooting.md`: symptoms, causes, fixes.
- `references/how-it-works.md`: how the effect is built, what came from the Unity package Dynamic Fire, what did not. Read it before you edit a shader.
