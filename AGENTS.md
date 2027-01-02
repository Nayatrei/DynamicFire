# Dynamic Fire: notes for AI assistants

Three readers: someone adding fire **to a Unity project**, someone adding it **to a three.js project**, and someone changing **this package**. Start with the part that fits.

## Adding fire to a Unity project

1. Check that the project uses Unity 6000.3 or newer and URP. Built-in, HDRP and WebGL builds can't run it. Say so and stop if that is the case. A web page or game in three.js has its own version, see below.
2. Add to `Packages/manifest.json` under `dependencies`:
   `"com.genesisframeworks.dynamicfire": "https://github.com/Nayatrei/DynamicFire.git"`
3. Add `Genesis.Flame.DynamicFire` to the object, or to a parent of its meshes. One component covers all children, up to the next one.
4. If the project uses assembly definitions, reference `Genesis.DynamicFire`.

```csharp
fire.TryIgnite(hit.point, 0.3f, null);  // world position, reach in metres. Play mode only
fire.Extinguish();                      // heat 0 at once, flames fade, char stays
fire.ResetFire();                       // clean surface
```

Rules that save a wrong turn:

- A fire in play starts with `TryIgnite`. `Burn` is a reversible look for previews and cutscenes: it causes no damage and warms nothing.
- `TryIgnite` returns false if the surface is further away than the radius, or if the object burns already.
- Damage is the game's job. Read `fire.Heat` (0 to 1), `fire.HeatAt(point, reach)`, or `FireTarget.SampleHeat(gameObject, point, reach)` for all fires nearby.
- Rain or a bucket: call `Extinguish()` on objects and `FireSpread.Wet(point, radius, amount)` on the ground.
- Fire doesn't jump between objects by itself. Call `TryIgnite` on the neighbour when its `HeatAt` is high enough, or give the burning object a `FireIgniter`.
- No code wanted: a trigger collider, a kinematic Rigidbody and `FireIgniter` on the torch, a collider on the target.
- Check `DynamicFire.Supported` before you spawn many. Use `quality = DynamicFire.Detail.Low` for groups.
- Call `Refresh()` after you swap a mesh or material at run time.
- Dispose `FireField`, `FireFront` and `Firebrands` in `OnDisable`.
- Ground fire needs steps of 0.1 seconds. `Step` ignores steps over 0.25.

The full sample for ground fire, every setting and a table of problems are in [README.md](README.md).

## Adding fire to a three.js project

1. Check that the project draws with `THREE.WebGLRenderer` and three.js 0.170 or newer. `WebGPURenderer` can't run it.
2. Read [Skills~/threejs-dynamic-fire/SKILL.md](https://raw.githubusercontent.com/Nayatrei/DynamicFire/main/Skills~/threejs-dynamic-fire/SKILL.md) and follow it. It names the code to copy from `assets`, the calls to wire and what to look at afterwards. Nothing of the Unity part above applies.
3. To keep the skill in the project: `npx skills add https://github.com/Nayatrei/DynamicFire --skill threejs-dynamic-fire`, or copy the folder into the tool's skills folder.

## Changing this package

- The package is the repository root. `Runtime` holds the code, `Runtime/Resources/GenesisDynamicFire` the shaders, `Samples~/Hearth` the sample, `Tests/Editor` the tests.
- Unity ignores `Demo~`, `Documentation~`, `Samples~`, `Skills~` and names that start with a dot. **Every other file or folder needs its `.meta`**, or Unity ignores it in an installed package and prints a warning.
- Everything in `Runtime` is made in code. Don't add textures, models or sound files to it. The only ones in the package are the oak logs of the sample, which our own scripts computed.
- Keep public members and serialized names as they are. People's scenes depend on them.
- Motion must look the same at 30 and 240 frames a second. The simulation has a fixed rate per quality level.
- Say what you ran. Compiling a shader is not the same as having seen it in Unity, on a Mac or in a headset.
- `README.md` and `Documentation~/README.ko.md` say the same things in the same order. Change both.
- `Skills~/threejs-dynamic-fire` is the three.js version, a skill with its own version number in `SKILL.md`. The source is `assets/fire-kit` and `assets/firewood`. The two `.js` files beside them are built from it, so build them again after a change, as `references/how-it-works.md` describes.
- `Demo~` is the browser demo: plain files, no build. It runs on `assets/dynamic-fire.js` of the skill, which the workflow copies to `Demo~/vendor`. Git ignores that copy, so change the skill. `models/logs.glb` holds the sample's logs, packed for the web. GitHub Pages publishes the folder from `main`.
- A release changes the version in `package.json` and gets its heading in `CHANGELOG.md`. Publish a GitHub release with the tag `v<version>` as well, so that people can stay on it by adding `#v<version>` to the install address.
