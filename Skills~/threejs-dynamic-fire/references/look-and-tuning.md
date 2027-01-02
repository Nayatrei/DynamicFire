# Look and tuning

Options go into `fires.add(target, options)`. All but `fuel`, `seed`, `filter` and `tint` can be changed later through `fire.look`, for example `fire.look.smoke = 0.3`. Change the colour later through `fire.tint`.

## Timing

| Option | Default | Meaning |
| --- | --- | --- |
| `spreadSeconds` | by size | From the contact to the whole object, all sides. About 6 for a crate, 20 for a 3 m wall, 28 at most |
| `quenchSeconds` | 1.2 | Flames after `extinguish()`. Smoke and coals last longer |
| `burnSeconds` | never ends | Goes out by itself this long after all of it has caught |
| `speed` | 1 | Speed of the air. 0.5 is slow motion. The front keeps its own time |

## Shape

| Option | Default | Meaning |
| --- | --- | --- |
| `height` | 1 | Flame height against the size of the object |
| `sustain` | 0 | 0: after the front has passed, separate pockets go on burning. 1: the whole bed stays alight |
| `turbulence` | 1 | Below 0.6 calm like a candle, above 1.4 ragged |
| `flames` | 1 | Density of the flame. 0 leaves smoke and char |
| `smoke` | 1 | 0 to 2 |
| `sparks` | 1 | 0 to 2 |
| `tint` | white | Multiplies flame, glow, sparks and light. `0x66aaff` for gas or magic |

## Surface, light and sound

| Option | Default | Meaning |
| --- | --- | --- |
| `charring` | 1 | How dark the surface gets. 0 for magic fire that harms nothing |
| `glow` | 1 | Glow in the cracks and at the edge of the front |
| `light` | 1 | Strength of the point light. 0 when the scene has no budget for lights |
| `sound`, `crackle` | 0.55, 1 | Volume of the fire, and of its crackle |
| `catches` | true | May be lit by a burning neighbour |
| `seed` | order of adding | Repeatable variation |

## Fuel

`fuel` sets how dark the char gets, how much the fire smokes, how fast neighbours catch and how loud it crackles.

`wood`, `fabric`, `leaves`, `oil`, `stone`, `metal`, or `auto` (default). `auto` reads the material name first, then the mesh name, in English and Korean, whole words only, and falls back to wood. Models from a library often have names like `Material.001`, so set `fuel` yourself when it matters. Stone and metal burn as if something on them burned.

## System

| Option | Default | Meaning |
| --- | --- | --- |
| `quality` | by device | `low`, `balanced`, `high` |
| `sky` | white | Light of the sky on the smoke. Dusk about `0x8fa6c8`, night about `0x4a5568` |
| `lights` | 2, 1 on low | Point lights that follow the largest fires |
| `peak` | 1.25 | Brightest flame in a composer's picture |
| `maxActive` | 8, 5, 3 | Fires that flame at once. The rest show char and glow |
| `adaptive` | true | Shrinks the flame picture while frames are slow, and only if that helps |

`fires.sky` can be changed every frame, so tie it to the time of day. `fires.wind` leans the flames, carries smoke and sparks, and steers a front that starts while it blows. Up to about 4 m/s looks natural for a fire of 1 to 3 m.

## Recipes

**A wall that fire climbs.** Build the wall from separate boards in one group. Every mesh has its own grain and catches at its own pace, which breaks up the front. Light it at the foot and look after 4 s: tongues above, char below, and bare wood at the sides.

**A lawn.** `cutPatch(lawn, point, 1.5)` with `fuel: 'leaves', height: 0.4, smoke: 0.45, burnSeconds: 1`. The fire runs outwards and leaves a round, ragged scar. For a whole meadow cut the next patch where the last one reached its edge (`fire.burnt > 0.5`), up to `maxActive`. A fire line over hundreds of metres needs an effect of its own.

**A campfire that stays.** A group of logs with gaps, `sustain: 0.75`. Firewood from `assets/firewood/`:

```ts
import { createHearth, paintWood } from './firewood';
const wood = paintWood(renderer);            // textures, painted once on the GPU
const logs = createHearth(wood);
scene.add(logs);
const fire = fires.add(logs, { fuel: 'wood', sustain: 0.75, spreadSeconds: 5 });
fire.ignite(new THREE.Vector3(-0.5, 0.15, 0.35), 0.5);
```

**Daylight.** Flames look thin against a bright sky in life too. Put trees, a wall or smoke behind them. `smoke: 1.3` helps more than `flames`.

**Seen from far above.** Use `height: 1.3`, `sparks: 0` and a few larger fires rather than many small ones. A fire smaller than about 40 pixels shows as a flicker with smoke.

**Styled scenes.** With flat or toon materials set `charring: 0.7, glow: 1.4`. The flame stays realistic. If the project needs drawn flames, this is the wrong kit.
