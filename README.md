# Dynamic Fire

[한국어 설치 안내](Documentation~/README.ko.md)

Make an existing mesh burn in Unity 6.3 URP. Move one slider to preview the effect. In Play mode, send a contact point to start a fire on one side of the object. The package draws heat, smoke and embers from the surface, shades the charred areas and synthesizes the fire sound at runtime.

![A flame spreads from one side of a stack of logs in the Unity sample](Documentation~/Hearth.jpg)

*Timber hearth from version 1.0.0 in Unity 6000.3.28f1, URP 17.3, Windows D3D12, on High with a lit ground plane. Flames, smoke and char look different since 1.1.0. The sample defaults to Balanced.*

## Try it

In a URP project, open **Window → Package Management → Package Manager**. Choose **+ → Install package from git URL** and paste the pinned release URL.

```text
https://github.com/Nayatrei/DynamicFire.git#v1.1.0
```

1. Select a prop with a Mesh Renderer or Skinned Mesh Renderer. A parent can include multiple children.
2. Add **Genesis → Dynamic Fire**. Raise **Burn** from 0 to 1 in the Inspector. Set it back to 0 to restore the surface.
3. Set **Material** if automatic detection picks the wrong surface. Open **Detail** to adjust height, smoke, sparks, glow, charring, drift turbulence, color, light and sound.
4. To try the full cycle, import **Timber hearth** from the package’s **Samples** tab. Add **Genesis → Samples → Timber Hearth** to an empty object at the origin in a lit scene. Aim the camera at the origin from about three metres away and press Play. Six logs ignite, blacken, burn out and reset every eleven seconds. The sample leaves your camera and ambient settings alone.

The slider controls appearance while you tune a prop. It does not change health or activate nearby heat sensors. Use a contact for gameplay.

## Start from a hit

```csharp
using Genesis.Flame;
using UnityEngine;

public sealed class FireHit : MonoBehaviour
{
    public DynamicFire wood;

    void OnCollisionEnter(Collision collision)
    {
        if (wood && collision.contactCount > 0)
            wood.TryIgnite(collision.GetContact(0).point, 0.2f, GetComponent<Collider>());
    }

    public void Quench() => wood.Extinguish();
    public void Restore() => wood.ResetFire();
}
```

Attach this example to a moving object with a Rigidbody and a Collider. Assign the target’s Dynamic Fire component to **Wood**. A nearby hit starts the burn. The fire climbs from there in tongues, faster upward than to the sides. **Spread Seconds** controls the time to full intensity. **Extinguish** sets the heat to zero at once, lets the flames die down over **Quench Seconds** and leaves the char where it burned. A later hit starts a new front beside the old char. **ResetFire** clears everything. After swapping a mesh or material at runtime, call **Refresh**. A **Fire Igniter** component is also available for trigger contacts.

## Spread across a surface

The host chooses what can burn and where. In this example a strip of brush faces a wind blowing toward +X. A missing strip of fuel interrupts the front.

```csharp
var map = new FireSpread(Vector3.zero, 12, 1, 1f, 42);
for (int i = 0; i < map.Count; ++i)
    map.Set(i, i == 6 ? FireSpread.Fuel.None : FireSpread.Fuel.Brush, 0f);
map.Ignite(0, 0f);

// Advance the simulation in fixed steps of 0.1 seconds.
for (int step = 0; step < 120; ++step)
    map.Step(.1f, Vector3.right, 0f, 1f);
Debug.Assert(map[5].wear > 0 && map[7].wear == 0);
```

| Class | Role |
| --- | --- |
| `FireSpread` | Stores fuel, moisture, heat and wear. Call `Wet` to add water to a patch. Amounts add up, and a burning cell goes out at `FireSpread.Douse` (0.3). Use a fixed step no larger than 0.25 seconds. |
| `FireFront` | Draws a height-sampled ground front. Upload after simulation changes and call `Show` each frame. |
| `Firebrands` | Moves up to 160 airborne embers in the supplied physics scene. The first collider hit goes to your callback. The host decides whether that contact ignites fuel. |
| `FireField` | Groups contacts or follows a moving surface. Use `Cool` for fading heat on debris. |

Dispose of the renderers and airborne simulation when their owner is disabled. Use `DynamicFire.Follow`, `FollowDebris` and `ReleaseSurface` when another system owns damage and fracture. The package does not replace your gameplay or destruction system.

## Compatibility

- Unity 6000.3, Universal Render Pipeline 17.3. The package asks URP for the depth texture while a fire is drawn, so **Depth Texture** can stay off. Set `DynamicFire.RequestDepthTexture` to false if your project supplies depth itself. Git must be available to Unity for a Git installation.
- Check `DynamicFire.Supported` before spawning effects. The GPU must support compute, writable 3D textures and fragment random writes. Begin with **Low** for groups of props. Each fire uses about 0.8 MiB of graphics memory on Low, 3.0 MiB on Balanced and 9.1 MiB on High, plus 2 MiB that all fires share.
- A fire that no camera sees stops its simulation and catches up when it comes into view. Turn **Adaptive** off on fires filmed by a camera that a script renders by hand.
- The shaders include scene fog, single-pass instanced VR and a path for Metal. These compile, but they have not been run on a headset or an Apple device yet.
- Automatic surface selection uses whole words in material and object names, then metallic values. Choose Wood, Fabric, Leaves, Oil, Stone or Metal manually when needed. Standard alpha clipping is sampled. Custom vertex displacement and procedural transparency need a matching proxy surface.
- No external textures, audio files, particle prefabs or game project are required.

## Tests

The package has edit mode tests for ground spread and material names. Add `"testables": ["com.genesisframeworks.dynamicfire"]` to your project’s `Packages/manifest.json`, then run them from **Window → General → Test Runner**.

## License

[MIT](LICENSE.md). Copyright (c) 2027 Genesis Frameworks.
