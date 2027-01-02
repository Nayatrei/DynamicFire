# How it works

This is a port of Dynamic Fire, a Unity 6 URP package by Genesis Frameworks (MIT), as of version 1.1, with the charcoal of 1.2. Same look, same behaviour, other means, because a browser has no compute shaders in WebGL2.

## One frame

1. **Front** (`FireSurface`, `FRONT_GLSL`). Each contact is a front. The distance a flame has to travel is short upwards, longer sideways and longest down. Noise along the grain slows it here and there, so it arrives as tongues. A band at its head flames, pockets behind it wander, the rest is char.
2. **Source.** A few thousand points on the surface are drawn into a flat atlas, one tile for each layer of the grid. Blending with MAX keeps the hottest. Points on upright faces are drawn six more times, scattered outwards, which is the gas that leaves the wood before it burns.
3. **Air** (`FireVolume`, `TRANSPORT_FRAGMENT`). A half-float 3D texture holds heat, soot, ash and fuel. Each step moves it along buoyancy, swirl and wind, cools it and adds the source. The box follows the part that has caught, and grows with it. The gas stays where it is in the world.
4. **Light in the smoke** at half resolution: sky from above, glow from the flames.
5. **Depth.** What can stand in front of a fire is drawn once more as view distance, so flames end softly at surfaces.
6. **Flames** (`BODY_FRAGMENT`). Rays march through the grid. Three octaves of stretched noise, carried by the same motion, cut the flame into threads. The result goes into a picture of its own, at the size of the tier.
7. **The picture enters the scene** as one mesh, drawn last.
8. **Char** (`FireChar`). A standard material on a copy of the mesh, drawn over it. It takes the colour and normal maps of the original, so bark stays bark when it is burnt. A third noise volume splits wood into the blocks of real charcoal, and the glow sits in the cracks between them.
9. **Sparks, light, sound** on the processor, from 320 points that follow the same rule as the shader. That rule exists twice: `route()` in `FireSurface.ts` and in `FireShaders.ts`. Change both.

## What came across and how

| In Unity | Here | Why |
| --- | --- | --- |
| Compute shaders on a 3D texture | Fragment shaders, one slice at a time | WebGL2 has no compute |
| Atomic writes from surface points | Points into an atlas, MAX blending | No atomics |
| Min and max of each column by atomics | Two small reduction passes | The same |
| Camera depth texture of the pipeline | A depth pass of its own | `three` offers none that is always there |
| Light bounced in screen space | Point lights from a fixed pool | Works with every material, costs less |
| Char as a second pass | A `MeshStandardMaterial` patched with `onBeforeCompile` | Keeps the scene's lights, shadows, fog, skinning |
| Recorded noise assets | Drawn on the GPU at the start | Nothing to download |

## What is not here

- Breaking and falling pieces, the vent and impact helpers. Leaves that burn away: a crown turns black and stays whole.
- Fire that runs over terrain or through a village (`FireSpread`, `FireField`, firebrands). Here fire passes between objects, and `cutPatch` burns a piece of ground.
- Light bounced off nearby surfaces. The point lights do not know about walls.
- VR. The flame picture is made for one view.
- Levels of detail, and a preview in an editor.

## If you edit the shaders

- Sample the grid and the noise with `textureLod(..., 0.0)` outside the char. Inside loops the automatic level is undefined.
- New terms in the front belong in `drag()` or `pockets()`, which the char, the flame and the sparks share. Otherwise the flame leaves the track of the char.
- Keep the half-cell damping in `TRANSPORT_FRAGMENT`. Without it a comb pattern appears beside thin upright edges.
- After a change run the checks in `SKILL.md` again, on `low` too.
- Rebuild the single files, from inside `assets`:
  `npx esbuild fire-kit/index.ts --bundle --format=esm --target=es2022 --external:three --outfile=dynamic-fire.js`
  `npx esbuild firewood/index.ts --bundle --format=esm --target=es2022 --external:three --external:three/addons/* --outfile=firewood.js`
