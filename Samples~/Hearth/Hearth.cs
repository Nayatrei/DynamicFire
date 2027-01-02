using Genesis.Flame;
using UnityEngine;
using UnityEngine.Rendering;

namespace Genesis.Flame.Samples
{
    /// <summary>Add this component to an empty object on the ground and press Play.</summary>
    [AddComponentMenu("Celestial Cycle/Samples/Timber Hearth"), DisallowMultipleComponent]
    public sealed class Hearth : MonoBehaviour
    {
        public DynamicFire.Detail quality = DynamicFire.Detail.Balanced;
        public Vector3 wind = new Vector3(.32f, 0, .12f);
        DynamicFire fire;
        Mesh[] logs;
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
            // The material and its textures ship with the sample, so a build keeps the URP Lit variant they need.
            var oak = Resources.Load<Material>("HearthOak");
            var shapes = Resources.Load<TextAsset>("HearthLogs");
            if (!oak || !shapes)
            {
                Debug.LogWarning("The hearth cannot find its oak logs. Import the Timber hearth sample again.", this);
                enabled = false;
                return;
            }
            kindling = new GameObject("Timber").transform;
            kindling.SetParent(transform, false);

            // The fire is shared by six child meshes. Nothing is added to the camera or scene lighting.
            logs = OakLogs.Read(shapes.bytes, out var poses);
            for (int i = 0; i < logs.Length; i++)
            {
                var stick = new GameObject(logs[i].name);
                stick.transform.SetParent(kindling, false);
                stick.transform.localPosition = poses[i].position;
                stick.transform.localRotation = poses[i].rotation;
                stick.AddComponent<MeshFilter>().sharedMesh = logs[i];
                stick.AddComponent<MeshRenderer>().sharedMaterial = oak;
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
            if (logs != null)
                foreach (var log in logs)
                    if (log) Destroy(log);
            logs = null;
        }
    }
}
