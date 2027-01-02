# Troubleshooting

| What you see | Cause | Fix |
| --- | --- | --- |
| Nothing at all, `ignite()` returned false | The point is not near the surface, it is alight there already, or four contacts burn on this object | Use a world position. Pass a larger `radius`. Move the object before `ignite()` |
| Nothing, `ignite()` returned true | `update()` is not called, or gets milliseconds and not seconds, or comes after the render | Call it each frame with seconds, before the render |
| Char and glow, no flames | More fires than `maxActive`, another camera renders the scene, or a second copy of `three` | Raise `maxActive`. Set `fires.camera`. Check the import map or `npm ls three` |
| `needs THREE.WebGLRenderer on WebGL2` | `WebGPURenderer`, WebGL1, or a very old phone | Test `FireSystem.supported(renderer)` first and skip the fire |
| Flames are cut by something in the wrong place | A custom vertex shader moves that mesh, and the depth pass does not know | `userData.fireIgnoresDepth = true` on it |
| Flames draw over an object in front | That object is transparent, has `depthWrite: false` or `userData.fireIgnoresDepth` | Intended for glass and grass. Use a solid material if it must cover the flame |
| A hole or a hard edge in the flame | A solid helper object nobody sees: a collision box with `opacity: 0` and `transparent: false` | Set `visible = false`, or `userData.fireIgnoresDepth = true` |
| The flames lag behind the picture or swim | `update()` runs before the camera moves | Move the camera first |
| Everything burns at once | `spreadSeconds` set too short, `sustain` above 0, or the contact is in the middle | Leave `spreadSeconds` out or double it, `sustain: 0`, light it at the foot |
| Fire is far too small or too large | The scene is not in metres, or the object is above 4.2 m | Set `height`. For large objects use several patches |
| Flames look cream or white | A second tone curve on top, or a low bloom threshold | Threshold near 1, `peak: 1` |
| Grey smoke shines at night, or smoke is black at dusk | `sky` does not fit the time of day | `0x4a5568` at night, `0x8fa6c8` at dusk, white by day |
| Grass burns under a dome of smoke | Flat ground gives much smoke | `smoke: 0.45, height: 0.4` |
| The char flickers on a patch | Patch and source lie in the same plane, and the camera's `near` is tiny | Raise `camera.near`, for example from 0.01 to 0.1 |
| Char on the wrong parts of a model | Meshes share one material and one name | `filter`, or separate fires |
| A neighbour will not catch | It is more than about half a flame height away, or `catches` is false | Move it closer, or raise `fires.contagion` |
| No sound | No user gesture yet, or no listener on the camera | `camera.add(listener)`, then `fires.listen(listener)` in a click handler |
| One long frame at the first fire | Shaders compile | `fires.warmUp(render)`, see `references/integration.md` |
| Flames look coarse in a test without a graphics card | The kit picks `low` and shrinks the picture | `quality: 'balanced', adaptive: false` for the test |
| Slow only while the fire fills the screen | Ray marching | `references/performance.md` |

## Look at one part at a time

```ts
fire.look.smoke = 0;       // flame only
fire.look.flames = 0;      // smoke and char only
fires.update(0);           // hold the moment and move the camera round it
```

`fire.flamePoints` holds the world positions that flame now. Draw them as `THREE.Points` to see whether the fire is where you think it is.
