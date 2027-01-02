using Genesis.Flame;
using UnityEngine;
using UnityEngine.Rendering;

namespace Genesis.Flame.Samples
{
    /// <summary>Add this component to an empty object on the ground and press Play.</summary>
    [AddComponentMenu("Genesis/Samples/Timber Hearth"), DisallowMultipleComponent]
    public sealed class Hearth : MonoBehaviour
    {
        public DynamicFire.Detail quality = DynamicFire.Detail.Balanced;
        public Vector3 wind = new Vector3(.32f, 0, .12f);
        DynamicFire fire;
        Mesh log;
        Material wood;
        Texture2D grain;
        Transform kindling;
        float time;
        bool lit, cooled;

        void OnEnable()
        {
            if (!DynamicFire.Supported || !GraphicsSettings.currentRenderPipeline)
            {
                Debug.LogWarning("The hearth needs a compute-capable device and the Universal Render Pipeline.", this);
                enabled = false;
                return;
            }
            // The pipeline's defaultMaterial is null in a player. This one ships with the sample,
            // so a build also keeps the URP Lit shader it needs.
            var oak = Resources.Load<Material>("HearthOak");
            if (!oak) oak = GraphicsSettings.currentRenderPipeline.defaultMaterial;
            if (!oak)
            {
                Debug.LogWarning("The hearth cannot find its HearthOak material. Import the Timber hearth sample again.", this);
                enabled = false;
                return;
            }
            wood = new Material(oak) { name = "Hearth oak" };
            grain = EndGrain();
            wood.mainTexture = grain;
            wood.SetFloat("_Smoothness", .14f);
            log = SplitLog();
            kindling = new GameObject("Timber").transform;
            kindling.SetParent(transform, false);

            // The fire is shared by six child meshes. Nothing is added to the camera or scene lighting.
            for (int i = 0; i < 6; i++)
            {
                int row = i / 2;
                var yaw = Quaternion.Euler(0, (row == 1 ? 88 : 0) + i * 2, 0);
                var stick = new GameObject("Split oak");
                stick.transform.SetParent(kindling, false);
                stick.transform.localPosition = Vector3.up * (.107f + row * .211f)
                    + yaw * Vector3.forward * ((i % 2 == 0 ? 1 : -1) * (.231f - .019f * row));
                stick.transform.localRotation = yaw * Quaternion.Euler(14 * i, 0, 0);
                stick.AddComponent<MeshFilter>().sharedMesh = log;
                stick.AddComponent<MeshRenderer>().sharedMaterial = wood;
            }
            fire = kindling.gameObject.AddComponent<DynamicFire>();
            fire.material = DynamicFire.Surface.Wood;
            fire.spreadSeconds = 3.6f;
            fire.detail.height = .82f;
            fire.detail.flames = .74f;
            fire.detail.smoke = .82f;
            fire.detail.light = 1.36f;
            fire.detail.sparks = 1.08f;
            fire.detail.nearSmokeFade = .6f;
            fire.detail.sound = .34f;
            time = 0;
            lit = cooled = false;
        }

        void Update()
        {
            time += Time.deltaTime;
            fire.quality = quality;
            fire.wind = wind;
            if (!lit && time >= .75f)
            {
                var contact = kindling.TransformPoint(new Vector3(-.54f, .12f, .23f));
                lit = fire.TryIgnite(contact, .17f, null);
            }
            if (!cooled && time >= 6.5f)
            {
                fire.Extinguish();
                cooled = true;
            }
            // The flames and then the smoke go first, and the black logs are left for a moment.
            if (time < 11f) return;
            fire.ResetFire();
            time = 0;
            lit = cooled = false;
        }

        void OnDisable()
        {
            if (kindling) Destroy(kindling.gameObject);
            if (wood) Destroy(wood);
            if (grain) Destroy(grain);
            if (log) Destroy(log);
        }

        // The left half holds bark and the right half holds cut ends.
        static Texture2D EndGrain()
        {
            var result = new Texture2D(512, 256, TextureFormat.RGBA32, true) { name = "Oak grain" };
            var pixels = new Color32[512 * 256];
            for (int y = 0; y < 256; ++y)
            for (int x = 0; x < 512; ++x)
            {
                float u = x / 256f, v = y / 256f;
                float grain = Mathf.PerlinNoise(u * 37, v * 164);
                if (x < 256)
                {
                    float streak = v * 43 + 2.5f * Mathf.PerlinNoise(u * 4, v * 9);
                    float split = Mathf.PerlinNoise(u * 7, streak);
                    pixels[y * 512 + x] = Color.Lerp(new Color(.11f, .048f, .025f), new Color(.53f, .31f, .14f),
                        Mathf.Clamp01(1.36f * split + .65f * grain - .43f));
                }
                else
                {
                    float d = new Vector2(u - 1.49f, v - .515f).magnitude + .035f * Mathf.PerlinNoise(u * 9, v * 9);
                    float rings = .54f + .16f * Mathf.Sin(d * 139) + .38f * grain;
                    pixels[y * 512 + x] = Color.Lerp(new Color(.29f, .14f, .075f), new Color(.83f, .59f, .35f), rings);
                }
            }
            result.SetPixels32(pixels);
            result.Apply(true, true);
            return result;
        }

        static Mesh SplitLog()
        {
            const int n = 12, stride = n + 1;
            var p = new Vector3[4 * stride];
            var uv = new Vector2[p.Length];
            var triangles = new int[12 * n];
            int t = 0;
            void Tri(int a, int b, int c)
            {
                triangles[t++] = a;
                triangles[t++] = b;
                triangles[t++] = c;
            }
            for (int i = 0; i <= n; ++i)
            {
                float a = i * (2 * Mathf.PI / n);
                var r = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                float radius = .11f + .008f * Mathf.Cos(5 * a) + .004f * Mathf.Sin(3 * a);
                for (int end = 0; end <= 1; ++end)
                {
                    int side = end * stride + i, cap = side + 2 * stride;
                    p[side] = new Vector3((end * 2 - 1) * (.59f + .008f * Mathf.Sin(a * 4)), r.x * radius, r.y * radius);
                    uv[side] = new Vector2(.015f + .466f * end, i / (float)n);
                    p[cap] = i == n ? new Vector3(p[side].x, 0, 0) : p[side];
                    uv[cap] = new Vector2(.75f, .5f) + (i == n ? Vector2.zero : new Vector2(.222f * r.x, .444f * r.y));
                }
                if (i == n) break;
                int next = (i + 1) % n;
                Tri(i, i + 1, i + stride);
                Tri(i + stride, i + 1, i + stride + 1);
                Tri(2 * stride + n, 2 * stride + next, 2 * stride + i);
                Tri(3 * stride + n, 3 * stride + i, 3 * stride + next);
            }
            var result = new Mesh { name = "Split oak", vertices = p, uv = uv, triangles = triangles };
            result.RecalculateNormals();
            result.RecalculateBounds();
            return result;
        }
    }
}
