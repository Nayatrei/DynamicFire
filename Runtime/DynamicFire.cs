using System;
using System.Collections.Generic;
using UnityEngine;

namespace Genesis.Flame
{
    /// <summary>Author a fire on the object's actual surfaces. Burn is a reversible look control.
    /// A physical ignition is a separate request to the existing contact receiver.</summary>
    [ExecuteAlways, DefaultExecutionOrder(1200), DisallowMultipleComponent, AddComponentMenu("Genesis/Dynamic Fire")]
    public sealed class DynamicFire : FireTarget
    {
        public enum Surface { Auto, Wood, Fabric, Leaves, Oil, Stone, Metal }
        public enum Detail { Low, Balanced, High }

        [SerializeField, Range(0f,1f), Tooltip("0 restores the original surface. 1 burns across the whole mesh. Does not apply damage.")]
        float burn;
        [Tooltip("Auto reads each material separately. Choose a specific fuel to override it.")]
        public Surface material = Surface.Auto;
        public Detail quality = Detail.Balanced;

        [Serializable]
        public class Look
        {
            [Range(.15f,3f)] public float height = 1f;
            [Range(0f,2f)] public float flames = 1f;
            [Range(0f,2f)] public float smoke = 1f;
            [Range(0f,1f), Tooltip("Fade only the smoke close to the camera. Full density beyond four flame heights.")]
            public float nearSmokeFade;
            [Range(0f,2f)] public float sparks = 1f;
            [Range(0f,2f)] public float bloom = 1f;
            [Range(0f,2f)] public float charring = 1f;
            [Range(0f,2f)] public float turbulence = 1f;
            [Range(.1f,2f)] public float speed = 1f;
            [ColorUsage(false,true)] public Color tint = Color.white;
            [Range(0f,2f)] public float light = .7f;
            [Range(0f,1f)] public float sound = .55f;
            [Range(0f,2f)] public float crackle = 1f;
        }
        public Look detail = new Look();
        [Tooltip("World-space drift in metres per second. Physics can drive this from its own wind.")]
        public Vector3 wind;
        [Tooltip("Include child MeshRenderers and SkinnedMeshRenderers, stopping at other Dynamic Fire components.")]
        public bool includeChildren = true;
        [Min(.1f), Tooltip("Time for a contact to spread across a regular prop. Destructibles keep their own burn time.")]
        public float spreadSeconds = 3.4f;

        public float Burn
        {
            get => burn;
            set
            {
                burn = Mathf.Clamp01(value);
                contact = false;
                stain = 0;
                if (burn <= 0 && !driving) Stop();
            }
        }
        public float Heat => driving ? physicsHeat : burn;
        public float Char => driving ? physicsChar : Mathf.Max(burn,stain);
        public bool Rendering => volume != null && volume.Active;
        public int SurfaceCount => surfaces.Count;
        public long VolumeBytes => volume?.Bytes ?? 0;
        public static bool Supported => FireVolume.Supported;

        /// <summary>Ask URP for the depth texture of each camera while a fire is drawn, even when the
        /// pipeline asset has Depth Texture off. Without depth the flame shows through solid objects.</summary>
        public static bool RequestDepthTexture { get => FireDepth.Enabled; set => FireDepth.Enabled = value; }

        // The optional Physics assembly registers this hook. Flame has no dependency on Physics.
        public static event Action<DynamicFire> Attaching;
        FireTarget receiver;
        readonly List<Renderer> renderers = new List<Renderer>();
        readonly List<FireSkin> surfaces = new List<FireSkin>();
        FireVolume volume;
        FireSound sound;
        bool contact, dirty = true, driving;
        float stain, physicsHeat, physicsChar, previous = -1f;
        Vector3 origin, physicsFront, drift;
        Renderer drivenSurface;
        IReadOnlyList<Rigidbody> debris;
        int cutSlot = -1;
        float residual;
        Vector4[] fragments;
        int fragmentCount;
        float scale;
        double last;
        Surface appliedMaterial;
        bool loadedChildren;

        struct Near { public Renderer renderer; public Collider collider; }
        readonly List<Near> near = new List<Near>();
        int scanned = -1;

        protected override void OnEnable()
        {
            dirty = true;
            last = 0;
            if (Application.IsPlaying(gameObject))
            {
                Attaching?.Invoke(this);
                if (!receiver) base.OnEnable();
            }
#if UNITY_EDITOR
            else
            {
                UnityEditor.EditorApplication.update += Preview;
                UnityEngine.Rendering.RenderPipelineManager.beginCameraRendering += DrawPreview;
            }
#endif
        }

        protected override void OnDisable()
        {
#if UNITY_EDITOR
            UnityEditor.EditorApplication.update -= Preview;
            UnityEngine.Rendering.RenderPipelineManager.beginCameraRendering -= DrawPreview;
#endif
            Stop();
            base.OnDisable();
        }

        void OnValidate() => burn = Mathf.Clamp01(burn);
        void OnTransformChildrenChanged() => Refresh();
        /// <summary>Call after swapping a mesh, a material or a collider at runtime.</summary>
        public void Refresh() { dirty = true; scanned = -1; }

#if UNITY_EDITOR
        double repaint;
        void Preview()
        {
            if (!this || UnityEditor.EditorApplication.isPlayingOrWillChangePlaymode ||
                UnityEditor.EditorApplication.isCompiling) return;
            if (burn <= 0)
            {
                if (volume != null) Stop();
                return;
            }
            double now = UnityEditor.EditorApplication.timeSinceStartup;
            if (now-repaint < .04 && !dirty) return;
            repaint = now;
            UnityEditor.SceneView.RepaintAll();
            UnityEditor.EditorApplication.QueuePlayerLoopUpdate();
        }

        void DrawPreview(UnityEngine.Rendering.ScriptableRenderContext context, Camera camera)
        {
            if (!this || burn <= 0 || !isActiveAndEnabled || UnityEditor.EditorApplication.isPlayingOrWillChangePlaymode ||
                UnityEditor.EditorApplication.isCompiling || UnityEditor.EditorUtility.IsPersistent(this) ||
                (camera.cameraType != CameraType.SceneView && camera.cameraType != CameraType.Game)) return;
            // Scope transient draws to this camera so they expire even if the player loop is idle.
            double now = UnityEditor.EditorApplication.timeSinceStartup;
            Tick((float)Math.Min(.08,now-last),camera);
            last = now;
        }
#endif

        public override bool TryIgnite(Vector3 point, float radius, Collider source)
        {
            if (!isActiveAndEnabled || !Application.IsPlaying(gameObject)) return false;
            if (receiver) return receiver.isActiveAndEnabled && receiver.TryIgnite(point,radius,source);
            if (contact || radius <= 0 || !Reaches(point,radius)) return false;
            Gather();
            float reach = radius*radius;
            bool found = false;
            foreach (var skin in surfaces)
            {
                var target = skin.target;
                if (!target || !target.enabled || !target.gameObject.activeInHierarchy) continue;
                var at = target.bounds.ClosestPoint(point);
                if (target.TryGetComponent<Collider>(out var collider) && collider.enabled &&
                    FireIgniter.TryClosestContact(collider,point,out var hit)) at = hit;
                float d = (at-point).sqrMagnitude;
                if (d > reach) continue;
                reach = d;
                origin = transform.InverseTransformPoint(at);
                found = true;
            }
            if (!found) return false;
            contact = true;
            burn = .025f;
            return true;
        }

        static readonly Predicate<Near> Gone = n => !n.renderer;

        // Every igniter asks every fire in the scene. Compare bounds before building anything.
        bool Reaches(Vector3 point, float radius)
        {
            if (scanned != transform.hierarchyCount || near.Exists(Gone))
            {
                near.Clear();
                if (includeChildren) GetComponentsInChildren(true,renderers); else GetComponents(renderers);
                foreach (var r in renderers)
                    if (r is MeshRenderer || r is SkinnedMeshRenderer)
                        near.Add(new Near { renderer = r, collider = r.GetComponent<Collider>() });
                renderers.Clear();
                scanned = transform.hierarchyCount;
            }
            float reach = radius*radius;
            foreach (var n in near)
                if (n.renderer && n.renderer.bounds.SqrDistance(point) <= reach ||
                    n.collider && n.collider.enabled && n.collider.bounds.SqrDistance(point) <= reach) return true;
            return false;
        }

        public override float HeatAt(Vector3 point, float reach)
        {
            if (receiver && receiver.isActiveAndEnabled) return receiver.HeatAt(point,reach);
            // A preview is reversible even in Play. Only real contacts warm nearby sensors.
            return contact ? HeatNear(point,reach) : 0f;
        }

        float HeatNear(Vector3 point, float reach)
        {
            if (burn <= 0 || reach <= 0) return 0;
            float min = reach;
            foreach (var skin in surfaces)
            {
                var r = skin.target;
                if (r && r.enabled && r.gameObject.activeInHierarchy)
                    min = Mathf.Min(min, Vector3.Distance(r.bounds.ClosestPoint(point),point));
            }
            return burn * (1f-min/reach);
        }

        public void Extinguish()
        {
            if (driving) return;
            contact = false;
            stain = Mathf.Max(stain,burn);
            previous = burn = 0;
            sound?.Silence();
        }

        public void ResetFire() => Burn = 0;

        // A receiver owns lifetime, restoration, debris and heat. This only changes the presentation.
        public void Bind(FireTarget owner) => receiver = owner;
        public void Follow(Renderer target, Vector3 source, Vector3 front, float heat, float wear,
            Vector3 velocity, float size)
        {
            if (!driving || drivenSurface != target) dirty = true;
            driving = true;
            contact = false;
            drivenSurface = target;
            origin = transform.InverseTransformPoint(source);
            physicsFront = front;
            physicsHeat = Mathf.Clamp01(heat);
            physicsChar = Mathf.Clamp01(wear);
            drift = velocity;
            scale = size;
            fragmentCount = 0;
            fragments = null;
            debris = null;
            residual = 0;
        }

        public void FollowDebris(IReadOnlyList<Rigidbody> bodies, Vector4[] hot, int count,
            float heat, float coals, Vector3 velocity, float size, int interiorSlot)
        {
            if (debris == null || cutSlot != interiorSlot) dirty = true;
            cutSlot = interiorSlot;
            var at = count > 0 ? (Vector3)hot[0] : transform.position;
            Follow(null,at,at,heat,1,velocity,size);
            debris = bodies;
            fragments = hot;
            fragmentCount = Mathf.Clamp(count,0,Mathf.Min(48,hot.Length));
            residual = Mathf.Clamp01(coals);
        }

        internal void Scatter(Vector3 point, float speed)
        {
            if (driving && physicsHeat > .06f && detail.sparks > 0)
                volume?.Scatter(point,speed);
        }

        public void ReleaseSurface()
        {
            if (!driving) return;
            driving = false;
            cutSlot = -1;
            debris = null;
            residual = 0;
            fragments = null;
            fragmentCount = 0;
            drivenSurface = null;
            burn = stain = physicsHeat = physicsChar = 0;
            Stop();
        }

        void LateUpdate()
        {
            if (Application.IsPlaying(gameObject)) Tick(Time.deltaTime);
        }

        void Gather()
        {
            foreach (var skin in surfaces) skin.Dispose();
            surfaces.Clear();
            renderers.Clear();
            if (driving)
            {
                if (drivenSurface) renderers.Add(drivenSurface);
                if (debris != null)
                    for (int i=0; i<debris.Count && renderers.Count<12; i++)
                        if (debris[i] && debris[i].TryGetComponent<Renderer>(out var part))
                            renderers.Add(part);
            }
            else if (includeChildren) GetComponentsInChildren(true,renderers);
            else GetComponents(renderers);
            foreach (var r in renderers)
            {
                if (!r || !(r is MeshRenderer || r is SkinnedMeshRenderer)) continue;
                if (!driving && r.GetComponentInParent<DynamicFire>(true) != this) continue;
                var skin = new FireSkin(r,material,debris != null ? cutSlot : -1);
                if (skin.Valid) surfaces.Add(skin);
                else skin.Dispose();
            }
            renderers.Clear();
            appliedMaterial = material;
            loadedChildren = includeChildren;
            dirty = false;
        }

        void Tick(float dt, Camera preview = null)
        {
            if (contact && burn <= 0) contact = false;
            if (contact) burn = Mathf.MoveTowards(burn,1f,dt/Mathf.Max(.1f,spreadSeconds));
            if (!contact && !driving && previous != burn) stain = 0;
            previous = burn;
            if (Heat <= 0 && Char <= 0 || !Supported)
            {
                if (volume != null) Stop();
                return;
            }
            if (dirty || material != appliedMaterial || includeChildren != loadedChildren) Gather();
            bool any = false;
            Bounds bounds = default;
            float noise = 0;
            foreach (var skin in surfaces)
            {
                if (!skin.Ready) continue;
                if (any) bounds.Encapsulate(skin.Bounds); else bounds = skin.Bounds;
                any = true;
                noise = Mathf.Max(noise,skin.Crackle);
            }
            if (!any && fragmentCount <= 0)
            {
                if (volume != null) Stop();
                return;
            }
            if (fragmentCount > 0)
            {
                if (!any) bounds = new Bounds(fragments[0],Vector3.one * .18f);
                else bounds.Encapsulate((Vector3)fragments[0]);
                for (int i=1;i<fragmentCount;i++) bounds.Encapsulate((Vector3)fragments[i]);
                noise = .9f;
            }
            var size = bounds.size;
            float h = Mathf.Clamp(.76f * Mathf.Max(size.x,size.z) + .47f * size.y,.12f,4.2f);
            if (driving && scale > 0) h = scale;
            var start = contact || driving ? transform.TransformPoint(origin) :
                bounds.center - Vector3.up * bounds.extents.y;
            var focus = driving ? physicsFront : start;
            var velocity = driving ? drift : wind;
            volume ??= new FireVolume();
            volume.Display(surfaces,bounds,gameObject.layer,start,focus,h,Heat,Char,
                driving ? Mathf.Min(1f,physicsChar*1.46f) : Mathf.Max(stain,burn),
                velocity,quality,detail,dt,fragments,fragmentCount,residual,preview);
            if (Application.IsPlaying(gameObject) && Heat > 0 && (detail.sound > 0 || detail.light > 0))
            {
                sound ??= new FireSound(gameObject);
                var at = fragmentCount > 0 ? bounds.center : driving ? focus :
                    Vector3.Lerp(start,bounds.center,burn);
                sound.Play(at,volume.PlumeHeight,Heat,detail,noise,dt);
            }
            else if (sound != null)
            {
                sound.Dispose();
                sound = null;
            }
        }

        void Stop()
        {
#if UNITY_EDITOR
            if (volume != null && !Application.isPlaying)
                UnityEditor.EditorApplication.QueuePlayerLoopUpdate();
#endif
            volume?.Dispose();
            volume = null;
            sound?.Dispose();
            sound = null;
            foreach (var skin in surfaces) skin.Dispose();
            surfaces.Clear();
            dirty = true;
        }
    }
}
