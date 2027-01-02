<div align="center">
  <img src="Demo~/pictures/icon.svg" alt="" width="88" />
  <h1>Dynamic Fire</h1>
  <p><strong>Set any mesh on fire in Unity. One component, one slider.</strong><br/>
  A free package for Unity 6.3 and URP. Flames, smoke, sparks, char, light and sound, all made in code.</p>
  <p>
    <a href="https://nayatrei.github.io/DynamicFire/"><strong>Try it in your browser</strong></a> ·
    <a href="#quick-start">Quick start</a> ·
    <a href="#light-it-from-your-game">Code</a> ·
    <a href="#use-it-in-threejs">three.js</a> ·
    <a href="#more">More</a> ·
    <a href="LICENSE.md">MIT</a> ·
    <a href="Documentation~/README.ko.md">한국어</a>
  </p>
</div>

[![A wooden fence catches fire at one end, burns along its length, goes out and stays black](Demo~/pictures/hero.webp)](https://nayatrei.github.io/DynamicFire/)

<sub>Drawn by the package's own code outside the Unity editor, with a simple bloom. In your project, your lighting and post-processing decide the final look. Click it to light one yourself, or to try it on your own .glb.</sub>

---

## What it does

### It climbs from where you touch it
Tongues run up faster than sideways. The wood behind them turns to char.

![The same fence 0.7, 1.2, 1.9 and 4.3 seconds after a spark](Demo~/pictures/climb.webp)

### Put it out and the marks stay
The flames die down in about a second, the smoke drifts off, and the black wood remains until you reset it.

![A burning crate, then 0.6, 1.5 and 4.5 seconds after Extinguish](Demo~/pictures/quench.webp)

### Wood burns down to charcoal
It breaks into blocks that glow in the cracks while it burns. A film of ash settles as the fire dies.

![Six oak logs before the fire, 1.1 and 3.8 seconds after the spark, and burnt out](Demo~/pictures/logs.webp)

### Tune it without pressing Play
Drag **Burn** in the Inspector and watch the Scene view. At 0 the object is exactly as it was.

![The crate with Burn at 0, 0.3, 0.45 and 1](Demo~/pictures/slider.webp)

### Burn the ground and whole buildings
| ![A ring of fire runs across dry ground and stops at a path](Demo~/pictures/ground.webp) | ![Flames run up the front of a timber barn](Demo~/pictures/barn.webp) |
| --- | --- |
| **Ground fire** follows the wind, stops where nothing burns and goes out when it gets wet. [`FireSpread`](#more) | **Buildings and wreckage** burn from your own damage system. [`FireField`](#more) |

---

## Quick start

You need a **URP project in Unity 6.3** (6000.3) and [Git](https://git-scm.com/downloads) on your computer. Starting fresh? Pick **Universal 3D** in Unity Hub.

1. Open **Window → Package Management → Package Manager**, then **+ → Install package from git URL**, paste this and press **Install**:
   ```text
   https://github.com/Nayatrei/DynamicFire.git
   ```
2. Select an object with a mesh. A cube is fine: **GameObject → 3D Object → Cube**.
3. Choose **Add Component → Celestial Cycle → Dynamic Fire**.
4. Drag **Burn** to 1. It burns in the Scene view.

Want to see these logs burn from spark to ash? In the Package Manager open **Samples**, import **Timber hearth**, add **Celestial Cycle → Samples → Timber Hearth** to an empty object, aim the camera at it from about three metres and press Play.

[Something not working?](#more)

## Light it from your game

**Without code.** Give the object a collider. Then make a torch: an object with a **Sphere Collider** (tick **Is Trigger**), a **Rigidbody** (tick **Is Kinematic**) and **Celestial Cycle → Fire Igniter**. Press Play and drag the torch against the object in the Scene view.

**With code.** Put this on anything that flies and hits:

```csharp
using Genesis.Flame;
using UnityEngine;

public sealed class Torch : MonoBehaviour
{
    void OnCollisionEnter(Collision hit)
    {
        var fire = hit.collider.GetComponentInParent<DynamicFire>();
        if (fire) fire.TryIgnite(hit.GetContact(0).point, 0.3f, null);
    }
}
```

| Call | What happens |
| --- | --- |
| `fire.TryIgnite(point, radius, source)` | Starts a fire at a world position, if the surface is within `radius` metres |
| `fire.Extinguish()` | Heat is 0 at once, the flames die down, the char stays |
| `fire.ResetFire()` | A clean surface again |
| `fire.Burn = 0.5f` | Sets the look by hand, for cutscenes and previews |
| `fire.Heat`, `fire.HeatAt(point, reach)` | 0 to 1, for damage |

## Ask your AI

Any assistant that can read a file can wire this up. Paste this, and change the last sentence:

```text
Read https://raw.githubusercontent.com/Nayatrei/DynamicFire/main/AGENTS.md
Then add Dynamic Fire to my Unity project. I want the wooden crates to catch fire when a torch hits them and go out when it rains.
```

## Use it in three.js

The same fire for web games and pages. It is a skill for AI coding tools, and the code inside works without one.

![A board fence in three.js 2, 5 and 8 seconds after a spark, and after the fire is put out](Documentation~/pictures/threejs.webp)

**With an AI tool.** Run this in your project and pick your tool, or copy the folder [`Skills~/threejs-dynamic-fire`](Skills~/threejs-dynamic-fire) into its skills folder yourself.

```bash
npx skills add https://github.com/Nayatrei/DynamicFire --skill threejs-dynamic-fire
```

```text
Use the threejs-dynamic-fire skill. I want the crate to catch fire where I click it, burn upwards and go out when it rains.
```

**By hand.** Copy `assets/fire-kit` from that folder, or the single file `assets/dynamic-fire.js` if your page has no build step.

```js
import { FireSystem } from './fire-kit';                // or './dynamic-fire.js'

const fires = new FireSystem(renderer, scene, camera);  // once
const fire = fires.add(crate, { fuel: 'wood' });        // any mesh or group in your scene
fire.ignite(hit.point);                                 // where a raycast hit it

fires.update(deltaSeconds);                             // every frame, before you render
fire.extinguish();                                      // the char stays
```

It needs three.js 0.170 or newer with `WebGLRenderer`. Breaking pieces, ground fire and VR are in the Unity package only. [Full guide](Skills~/threejs-dynamic-fire/SKILL.md)

---

## More

<details>
<summary><strong>Something not working?</strong></summary>

| What you see | What to do |
| --- | --- |
| **No 'git' executable was found** | Install [Git](https://git-scm.com/downloads), then close Unity and Unity Hub and open them again |
| **Nothing burns when I raise Burn** | The object, or a child of it, needs a **Mesh Renderer** or **Skinned Mesh Renderer** |
| **Still nothing** | Check that the project uses URP: **Edit → Project Settings → Graphics** shows a Universal Render Pipeline asset. Built-in and HDRP projects can't run it |
| **The torch doesn't light it** | The object needs a collider, and **Burn** works as a look only. A fire starts through a contact, in Play mode |
| **Wood burns like metal, or the other way round** | Set **Material** in the Inspector. *Auto* goes by the names of the material and the object |
| **The flames look pale or hard** | Add **Bloom** to your scene's **Global Volume**. The pictures here have it |
| **It is slow with many fires** | Set **Quality** to *Low* for groups of props, and raise only the one the camera looks at |
| **I changed the mesh or material while playing** | Call `fire.Refresh()` |
| **I want the newest version** | Open the Package Manager, select **Dynamic Fire** and press **Update** |

</details>

<details>
<summary><strong>Every setting in the Inspector</strong></summary>

| Setting | Default | What it does |
| --- | --- | --- |
| **Burn** | 0 | How far the object burns, 0 to 1. A look only: it causes no damage and lights nothing else |
| **Material** | Auto | Wood, Fabric, Leaves, Oil, Stone or Metal. *Auto* decides for each material |
| **Quality** | Balanced | Low, Balanced or High. See the table below |
| **Detail → Height** | 1 | Flame height against the size of the object |
| **Flames, Smoke, Sparks, Bloom, Charring** | 1 | Strength of each, 0 to 2. Bloom is how brightly the burning surface glows |
| **Near Smoke Fade** | 0 | Thins out smoke right in front of the camera |
| **Turbulence, Speed** | 1 | How restless the flames are, and how fast they move |
| **Tint** | White | Colours the flame |
| **Light** | 0.7 | Light on the surroundings |
| **Sound, Crackle** | 0.55, 1 | Loudness of the fire, and of its crackle |
| **Wind** | 0, 0, 0 | Drift in metres per second |
| **Include Children** | On | Burns child objects too, up to the next Dynamic Fire component |
| **Spread Seconds** | 3.4 | Time from the first contact until the whole object burns |
| **Quench Seconds** | 1.1 | Time for the flames to die after `Extinguish` |
| **Adaptive** | On | Fewer updates for small, distant fires, none for fires no camera sees. Turn it off if a script renders the camera by hand |

| Quality | Updates a second | Graphics memory for each fire | Good for |
| --- | --- | --- | --- |
| Low | 15 | 0.8 MiB | Groups of props, distant fires |
| Balanced | 30 | 3.0 MiB | Most props |
| High | 40 | 9.1 MiB | The one the camera looks at |

All fires together share another 3 MiB.

</details>

<details>
<summary><strong>Ground fire: dry grass, paths, rain and wind</strong></summary>

`FireSpread` works out where the ground burns. `FireFront` draws it. You decide what each cell holds.

```csharp
using Genesis.Flame;
using UnityEngine;

public sealed class Meadow : MonoBehaviour
{
    public Vector3 wind = new Vector3(1f, 0f, 0f);
    FireSpread map;
    FireFront front;
    readonly DynamicFire.Look look = new DynamicFire.Look();
    float clock;

    void OnEnable()
    {
        // 40 by 40 cells of half a metre, with a bare path across the middle.
        map = new FireSpread(transform.position, 40, 40, 0.5f, 7);
        for (int i = 0; i < map.Count; i++)
            map.Set(i, i % 40 == 20 ? FireSpread.Fuel.None : FireSpread.Fuel.Brush, transform.position.y);
        front = new FireFront(map, p => transform.position.y, gameObject.layer);
        map.Ignite(map.Index(transform.position + new Vector3(3f, 0f, 10f)), 0f);
    }

    void Update()
    {
        for (clock += Time.deltaTime; clock >= 0.1f; clock -= 0.1f)
        {
            map.Step(0.1f, wind, 0f, 1f);
            front.Upload();
        }
        var ear = Camera.main ? Camera.main.transform.position : transform.position;
        front.Show(wind, look, Time.deltaTime, transform, ear);
    }

    // Call this where water lands.
    public void Splash(Vector3 point) => map.Wet(point, 1.5f, 0.4f);

    void OnDisable() => front.Dispose();
}
```

Add it to an empty object over flat ground and press Play. The fire runs with the wind and stops at the path.

</details>

<details>
<summary><strong>Use it with your own damage and destruction</strong></summary>

The package draws fire. Health, breaking and rebuilding stay with your game.

| Class | Use it for |
| --- | --- |
| `DynamicFire.Follow` | Your system says where the front is and how hot it is. The fire follows |
| `DynamicFire.FollowDebris` | Broken pieces that go on burning and cool down |
| `DynamicFire.ReleaseSurface` | Gives the object back after either of them |
| `FireField` | Several heat sources at once, large moving meshes, whole buildings (`ShowStructure`) and cooling wreckage (`Cool`) |
| `FireSpread` | Fuel, water, heat and wear on a grid. Use steps of 0.1 seconds, 0.25 at most. A burning cell goes out once it has taken `FireSpread.Douse` (0.3) of water |
| `FireFront` | Draws the ground fire of a `FireSpread`, with ash |
| `Firebrands` | Up to 160 embers in the wind. The first thing each one hits goes to your callback, and you decide whether it burns |

Call `Dispose` on `FireField`, `FireFront` and `Firebrands` when their owner is switched off.

</details>

<details>
<summary><strong>What it runs on, and what nobody has tried yet</strong></summary>

- **Needs:** Unity 6000.3, URP 17.3 and a graphics card with compute shaders. `DynamicFire.Supported` tells you at run time.
- **Doesn't run in:** the Built-in pipeline, HDRP and WebGL builds. For the web there is a [three.js version](#use-it-in-threejs), and the [browser demo](https://nayatrei.github.io/DynamicFire/) is made with it.
- **Built for, but not tried on a device yet:** VR headsets (single-pass instanced), Macs, iPhones and iPads. The shaders compile for them.
- **The three.js version** was checked with three.js 0.170, 0.184 and 0.188 in a software renderer. Its speed on phones and graphics cards has not been measured.
- **Depth Texture** may stay off in your URP asset. The package asks for depth itself while something burns. Set `DynamicFire.RequestDepthTexture = false` if your project supplies it.
- **Size:** about 13 MB to download. Nearly all of it is the sample and the browser demo, and neither goes into your game.
- **Surfaces:** cut-out leaves and cloth work. Shaders that move vertices or make their own holes need a plain mesh in the same place to burn instead.

</details>

<details>
<summary><strong>Work on the package</strong></summary>

- **Tests:** add `"testables": ["com.genesisframeworks.dynamicfire"]` to `Packages/manifest.json`, then run them in **Window → General → Test Runner**.
- **Demo page:** it is in `Demo~` and runs on the skill's code. Copy `Skills~/threejs-dynamic-fire/assets/dynamic-fire.js` to `Demo~/vendor`, run `python3 -m http.server -d Demo~` and open http://localhost:8000. Unity ignores folders that end in `~`.
- **three.js version:** it is in `Skills~/threejs-dynamic-fire`, with the TypeScript source in `assets`.
- **Notes for contributors and AI tools:** [AGENTS.md](AGENTS.md). **What changed:** [CHANGELOG.md](CHANGELOG.md).

</details>

---

## License

[MIT](LICENSE.md), © 2027 Genesis Frameworks. Use it in free and paid games, keep the licence text with your copy.

The oak logs in the sample and the demo were computed by our own scripts. There is no photo, scan or outside asset in them, so the same licence covers them.

The browser demo also contains [three.js](https://threejs.org) (MIT) and the typeface [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL Open Font License 1.1). Neither is part of the Unity package's code.
