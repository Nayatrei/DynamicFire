# Changelog

## 1.2.2

- A fire that has just caught is finer and stays on the wood. The simulated air and the height of the flame grow with the part that burns, so a small fire on a wall or a gate has as much detail as a fire on a small prop. On a large object it also costs a third to a half less to draw until it has spread.
- A flame that climbs a post or a wall reads as one flame from the first moment. Before, loose pieces of it hung beside the object.
- The comb pattern in thin flames, seen in the air beside planks and posts, is gone but for a trace close up.
- The round hot spot on the surface at the contact is gone. The light of a fire stands in front of the surface it burns on.
- The fire for three.js is in the repository as a skill for AI coding tools: `Skills~/threejs-dynamic-fire`, version 1.0.0. Unity skips the folder, so nothing changes for a Unity project.

`Follow` and `FireField` keep the flame height you pass them. The light and the sound of a young fire start smaller, with its flame. A full fire takes about as much work to draw as in 1.2.1.

## 1.2.1

- The components are under **Add Component → Celestial Cycle** now: **Dynamic Fire**, **Fire Igniter** and **Samples → Timber Hearth**. They were under **Genesis**. Scenes, prefabs and scripts that use them need no change.

## 1.2.0

- The Timber hearth sample has real firewood: six different oak logs, whole, halved and split into wedges, with bark, torn grain, knots, year rings and drying cracks. They rest on each other.
- Burnt wood breaks into blocks of charcoal with depth of their own, the cracks between them glow while it burns, and a film of ash settles as the fire dies. Planks, gates and broken beams char the same way.
- Char takes the light of the scene. It follows the sun, the shadows and the normal map of the surface below instead of having one fixed colour.

The sample grows by about 8 MB. All fires together share one more 1 MB texture.

## 1.1.0

Look

- A fire climbs in separate tongues, fastest upward. Flames burn in a band at the front, break up into pockets behind it and leave coals.
- Flames have strands, torn tips and loose licks. The crosshatch and the fur-like surface are gone.
- Smoke has billows, is lit by the flame below and keeps its place in the world while the object moves.
- Sparks are particles that ride the hot gas. Char follows the grain and each piece of a prop chars in its own pattern.
- `FireFront` draws a ground fire as tongues of flame instead of triangles. The leading edge stands tall and older ground sinks to embers. The tiles that showed from above are gone.
- The coals of a broken prop glow in the cracks of the wood instead of in flat orange spots.
- Smoke no longer covers the flames of a burning building seen from above.

Fixed

- `Extinguish` no longer removes flame, smoke, light and sound in one frame. Gameplay heat is zero at once and the flames die down over **Quench Seconds**.
- Char stays where it burned when a fire is put out early. A later contact starts its own front.
- Flames are no longer cut off in teeth in front of objects when **Depth Texture** is off. The package asks URP for depth itself.
- A prop in a static batch no longer blackens the whole batch.
- Char fits a skinned character whose scale is not 1.
- Only the level of an LODGroup that is in view is darkened.
- Automatic surfaces read whole words. `Environment`, `Soil` and `Cloak` are no longer iron, oil and oak.
- Several fires side by side no longer bleach the ground. Their bounce light is shared instead of multiplied.
- A little water slows a `FireSpread` cell. Amounts given to `Wet` add up, and a cell goes out at `FireSpread.Douse`.
- The sample ships its own material and shows its logs in a player build.
- The fuel grid is a buffer, because Metal has no atomic writes to textures.
- All shaders fade in scene fog and draw to both eyes in single-pass instanced VR.

Faster

- The simulation runs at 15, 30 or 40 steps a second for Low, Balanced and High at any frame rate. Before, it ran once a frame.
- A fire that no camera sees stops its simulation. A small, distant one runs fewer steps. Turn **Adaptive** off for a camera that a script renders by hand.
- The flame needs about a third fewer texture reads per pixel.
- A contact no longer rebuilds the surfaces of every fire in the scene.

Changed

- The package is now under the MIT License.
- Each fire uses more graphics memory: about 0.8 MiB on Low, 3.0 on Balanced and 9.1 on High. It was 0.5, 2.1 and 6.3.
- Inspector values and the public API of 1.0.0 are kept. New are `quenchSeconds`, `adaptive`, `DynamicFire.RequestDepthTexture` and `FireSpread.Douse`.
- The Add Component menu calls the igniter **Fire Igniter**, as the README does. It was **Contact Igniter**.
- The sample repeats every eleven seconds instead of nine.

## 1.0.0

- Attach a reversible fire preview to a mesh or a skinned character.
- Ignite an object by contact, preserve its char when quenched and restore it on reset.
- Drive surface fire, windborne embers and a finite ground fire from a simulation.
- Try the included timber hearth in a Universal Render Pipeline scene.
