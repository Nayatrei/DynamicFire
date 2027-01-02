using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;
using Quality = Genesis.Flame.DynamicFire.Detail;

namespace Genesis.Flame
{
    // Each active object owns a small world-up volume. Only the turbulence lookup and draw
    // geometry are shared. No readback, mesh reimport or renderer feature.
    internal sealed class FireVolume : IDisposable
    {
        const int Cinders = 128;
        const string Path = "GenesisDynamicFire/";
        static readonly int Axis = Shader.PropertyToID("_GenesisDynamicFireProjection");
        static readonly int Target = Shader.PropertyToID("_GenesisDynamicFireCoverage");
        static readonly int State = Shader.PropertyToID("_State");
        static readonly int Previous = Shader.PropertyToID("_Previous");
        static readonly int Source = Shader.PropertyToID("_Source");
        static readonly int Pattern = Shader.PropertyToID("_Pattern");
        static readonly int Origins = Shader.PropertyToID("_Origins");
        static readonly int Count = Shader.PropertyToID("_Count");
        static readonly int Contacts = Shader.PropertyToID("_Contacts");
        static readonly int SiteHeat = Shader.PropertyToID("_SiteHeat");
        static readonly int Grid = Shader.PropertyToID("_Grid");
        static readonly int Lower = Shader.PropertyToID("_Lower");
        static readonly int Extent = Shader.PropertyToID("_Extent");
        static readonly int Root = Shader.PropertyToID("_Ignition");
        static readonly int Head = Shader.PropertyToID("_Head");
        static readonly int Burn = Shader.PropertyToID("_Burn");
        static readonly int Wind = Shader.PropertyToID("_Drift");
        static readonly int Clock = Shader.PropertyToID("_FlowTime");
        static readonly int Step = Shader.PropertyToID("_FlowStep");
        static readonly int Look = Shader.PropertyToID("_Look");
        static readonly int Tint = Shader.PropertyToID("_FireTint");
        static readonly int Lamp = Shader.PropertyToID("_Lamp");
        static readonly int Impact = Shader.PropertyToID("_Impact");
        static readonly int Vent = Shader.PropertyToID("_Vent");
        static readonly int Coals = Shader.PropertyToID("_Coals");
        static readonly int Layers = Shader.PropertyToID("_Layers");
        static readonly int Turbulence = Shader.PropertyToID("_Turbulence");
        static readonly int NearSmokeFade = Shader.PropertyToID("_NearSmokeFade");

        static int users;
        static RenderTexture pattern;
        static Mesh cube, sparks;
        static ComputeShader solver;
        static int clear, fill, inject;
        static bool? supported;
        internal static bool Supported => supported ??= SystemInfo.supportsComputeShaders &&
            SystemInfo.supports3DRenderTextures && SystemInfo.supportedRandomWriteTargetCount >= 2 &&
            SystemInfo.IsFormatSupported(GraphicsFormat.R8G8B8A8_UNorm,GraphicsFormatUsage.LoadStore) &&
            SystemInfo.IsFormatSupported(GraphicsFormat.R32_UInt,GraphicsFormatUsage.LoadStore) &&
            SystemInfo.IsFormatSupported(GraphicsFormat.R16G16B16A16_SFloat,GraphicsFormatUsage.LoadStore);

        readonly Vector4[] contacts = new Vector4[48];
        readonly Material projection, charred, body, fleck, bounce;
        readonly CommandBuffer commands = new CommandBuffer {name = "Dynamic Fire surface"};
        readonly ComputeBuffer origins = new ComputeBuffer(Cinders,4);
        RenderTexture source, current, previous;
        Quality quality;
        float elapsed, clock, lastHeat, solidHeight;
        Vector3 priorCenter, priorExtent, impact;
        Vector4 vent;
        float struckAt = -1, impactSpeed;
        static readonly Unity.Profiling.ProfilerMarker StepMarker = new Unity.Profiling.ProfilerMarker("Genesis.DynamicFire.Submit");
        bool primed;
        internal bool Active => primed;
        internal float PlumeHeight { get; private set; }
        internal long Bytes => current ? (long)current.width*current.height*current.volumeDepth*20+Cinders*4 : 0;

        static Material Make(string id) => new Material(Resources.Load<Shader>(Path+id))
            {name = id, hideFlags = HideFlags.HideAndDontSave};

        // The village front and the individual volumes share one turbulence map.
        internal static RenderTexture AcquirePattern()
        {
            if (users++ == 0)
            {
                FireDepth.Open();
                solver = Resources.Load<ComputeShader>(Path+"FireFlow");
                clear = solver.FindKernel("Clear");
                fill = solver.FindKernel("Transport");
                inject = solver.FindKernel("Contact");
                cube = Resources.GetBuiltinResource<Mesh>("Cube.fbx");
                sparks = SparkMesh();
                pattern = Texture(64,64,64,GraphicsFormat.R8G8B8A8_UNorm,"Fire flow noise");
                pattern.wrapMode = TextureWrapMode.Repeat;
                int noise = solver.FindKernel("Noise");
                solver.SetTexture(noise,"_WritePattern",pattern);
                solver.Dispatch(noise,16,16,16);
            }
            return pattern;
        }

        internal FireVolume()
        {
            AcquirePattern();
            projection = Make("FireSource");
            charred = Make("FireChar");
            body = Make("FireBody");
            bounce = Make("FireBounce");
            fleck = Make("FireSparks");
            projection.SetTexture(Pattern,pattern);
            charred.SetTexture(Pattern,pattern);
            body.SetTexture(Pattern,pattern);
            fleck.SetBuffer(Origins,origins);
            clock = (users * 3.717f) % 21.7f;
        }

        // One immutable strip batch. An index selects a hot voxel in the GPU reservoir.
        static Mesh SparkMesh()
        {
            var v = new Vector3[Cinders*4];
            var tris = new int[Cinders*6];
            for (int i=0;i<Cinders;i++)
            {
                int k = i*4, j = i*6;
                v[k] = new Vector3(-1,0,i); v[k+1] = new Vector3(1,0,i);
                v[k+2] = new Vector3(-1,1,i); v[k+3] = new Vector3(1,1,i);
                tris[j] = k; tris[j+1] = k+1; tris[j+2] = k+2;
                tris[j+3] = k+2; tris[j+4] = k+1; tris[j+5] = k+3;
            }
            return new Mesh { name = "Dynamic Fire cinders",hideFlags = HideFlags.HideAndDontSave,
                vertices = v, triangles = tris };
        }

        static RenderTexture Texture(int x,int y,int z,GraphicsFormat format,string label)
        {
            var descriptor = new RenderTextureDescriptor(x,y,format,0)
            {
                dimension = TextureDimension.Tex3D, volumeDepth = z,
                enableRandomWrite = true, msaaSamples = 1, useMipMap = false
            };
            var r = new RenderTexture(descriptor) { name = label, hideFlags = HideFlags.HideAndDontSave,
                filterMode = format == GraphicsFormat.R32_UInt ? FilterMode.Point : FilterMode.Bilinear,
                wrapMode = TextureWrapMode.Clamp };
            r.Create();
            return r;
        }

        void Allocate(Quality level)
        {
            ReleaseGrid();
            quality = level;
            int x = level == Quality.High ? 64 : level == Quality.Low ? 28 : 44;
            int y = level == Quality.High ? 80 : level == Quality.Low ? 36 : 56;
            source = Texture(x,y,x,GraphicsFormat.R32_UInt,"Fire fuel");
            current = Texture(x,y,x,GraphicsFormat.R16G16B16A16_SFloat,"Fire hot");
            previous = Texture(x,y,x,GraphicsFormat.R16G16B16A16_SFloat,"Fire history");
            primed = false;
        }

        internal static void ForPreview(ref RenderParams rp, Camera camera, Renderer target)
        {
#if UNITY_EDITOR
            rp.camera = camera;
            rp.overrideSceneCullingMask = true;
            rp.sceneCullingMask = UnityEditor.SceneManagement.EditorSceneManager.GetSceneCullingMask(target.gameObject.scene);
#endif
        }

        internal void Scatter(Vector3 point, float speed)
        {
            if (Time.time-struckAt < .095f && speed <= impactSpeed) return;
            impact = point;
            struckAt = Time.time;
            impactSpeed = speed;
        }

        internal void Display(List<FireSkin> skins, Bounds bounds, int layer, Vector3 start, Vector3 front,
            float size, float heat, float wear, float spread, Vector3 drift, Quality level,
            DynamicFire.Look look, float dt, Vector4[] sites = null, int count = 0, float coals = 0, Camera preview = null,
            Vector4[] strengths = null, bool structure = false)
        {
            using var profile = StepMarker.Auto();
            if (skins != null) foreach (var skin in skins) skin.Prepare();
            float height = Mathf.Max(.05f,size * look.height);
            bool debris = skins != null && count > 0 && primed;
            if (debris)
                height = Mathf.Lerp(Mathf.Max(height,.49f*solidHeight), solidHeight, heat*heat);
            else
            {
                solidHeight = height;
                vent = default;
            }
            PlumeHeight = height;
            float span = (bounds.extents + Abs(bounds.center-start)).magnitude;
            float coverage = Mathf.Lerp(size*.035f,span+size*.17f,Mathf.SmoothStep(0,1,spread));
            var root = new Vector4(start.x,start.y,start.z,coverage);
            var head = new Vector4(front.x,front.y,front.z,size*.135f);
            var burn = new Vector4(heat,wear,look.charring,height);
            var speed = Vector3.ClampMagnitude(drift,3f*height);
            var wind = new Vector4(speed.x,speed.y,speed.z,look.turbulence);
            // Bounds move with the source. The upward headroom and wake stay in world space.
            var box = bounds;
            box.Expand(new Vector3(height*1.48f,height*.17f,height*1.48f));
            var push = speed*.56f;
            box.Encapsulate(bounds.max+Vector3.up*(height*2.31f)+push+Vector3.one*(height*.29f));
            box.Encapsulate(bounds.min+Vector3.up*(height*1.56f)+push-Vector3.one*(height*.29f));
            if (debris)
            {
                // At fracture keep the existing plume in world space. Only the new
                // sources ride the falling pieces. Reuse the same grid until it cools.
                box = new Bounds(priorCenter,priorExtent);
                box.Encapsulate(bounds);
            }
            var low = box.min;
            var ext = box.size;
            bool lit = heat > 0 || (debris && coals > 0 && look.smoke > 0);
            if (lit && (!current || level != quality || !current.IsCreated())) Allocate(level);
            clock = Mathf.Repeat(clock+Mathf.Max(0,dt)*look.speed,8192f);
            elapsed += Mathf.Max(0,dt)*look.speed;
            float interval = level == Quality.High ? 1f/40f : level == Quality.Low ? 1f/15f : 1f/30f;
            bool reset = !primed || Mathf.Abs(lastHeat-heat)>.36f ||
                (priorCenter-box.center).sqrMagnitude > height*height*2.25f ||
                (priorExtent-box.size).sqrMagnitude > height*height*1.21f;
            bool advance = lit && (reset || elapsed >= interval || heat != lastHeat);
            lastHeat = heat;
            if (advance)
            {
                int w = current.width, h = current.height;
                var grid = new Vector4(w,h,w,strengths == null ? 0 : 1);
                projection.SetVector(Root,root); projection.SetVector(Head,head);
                projection.SetVector(Lower,low); projection.SetVector(Extent,ext);
                projection.SetVector(Burn,burn); projection.SetVector(Grid,grid);
                projection.SetFloat(Clock,clock);
                solver.SetVector(Grid,grid); solver.SetVector(Lower,low); solver.SetVector(Extent,ext);
                var feed=burn;
                // A large falling wall still carries a skin of flame. Let the air cool
                // it over the first second rather than clearing the outer cells on contact.
                if(structure && debris)
                    feed.x=Mathf.Lerp(heat,Mathf.Max(heat,.93f),Mathf.SmoothStep(0,1,Mathf.InverseLerp(.77f,1,coals)));
                solver.SetVector(Burn,feed); solver.SetVector(Wind,wind);
                solver.SetInt(Count,count);
                float seconds = Time.time-struckAt;
                float kick = debris && struckAt>=0 && seconds>=0 && seconds<.29f
                    ? Mathf.InverseLerp(1.2f,7f,impactSpeed)*(1f-seconds/.29f) : 0;
                solver.SetVector(Impact,new Vector4(impact.x,impact.y,impact.z,kick));
                if (debris)
                {
                    // Pin the breach while burning pieces move through it.
                    if (vent.w <= 0)
                        vent = new Vector4(sites[0].x,sites[0].y,sites[0].z,.0001f);
                    solver.SetVector(Vent,vent);
                    vent.w += elapsed;
                }
                solver.SetBuffer(clear,Origins,origins);
                solver.SetTexture(clear,Source,source);
                solver.Dispatch(clear,w/4,h/4,w/4);
                if (count > 0)
                {
                    Array.Copy(sites,contacts,count);
                    solver.SetVectorArray(Contacts,contacts);
                    if (strengths != null) solver.SetVectorArray(SiteHeat,strengths);
                    solver.SetTexture(inject,Source,source);
                    solver.Dispatch(inject,w/4,h/4,w/4);
                }
                else if (skins != null)
                {
                    commands.Clear();
                    commands.GetTemporaryRT(Target,h*2,h*2,0,FilterMode.Point,RenderTextureFormat.ARGB32);
                    commands.SetRenderTarget(Target);
                    commands.SetRandomWriteTarget(1,source);
                    for (int i=0;i<3;i++)
                    {
                        commands.SetGlobalFloat(Axis,i);
                        foreach (var skin in skins) skin.Draw(commands,projection,charred,true,false);
                    }
                    commands.ClearRandomWriteTargets();
                    commands.ReleaseTemporaryRT(Target);
                    Graphics.ExecuteCommandBuffer(commands);
                }
                solver.SetTexture(fill,Source,source);
                solver.SetTexture(fill,Pattern,pattern);
                solver.SetBuffer(fill,Origins,origins);
                float step = reset ? .05f : Mathf.Clamp(elapsed,.008f,.095f);
                int rounds = reset ? 8 : 1;
                for (int i=0;i<rounds;i++)
                {
                    solver.SetVector(Step,new Vector4(step,reset && i==0 ? 0f : 1f,clock-step*(rounds-1-i),debris ? coals : 0f));
                    solver.SetTexture(fill,Previous,previous);
                    solver.SetTexture(fill,State,current);
                    solver.Dispatch(fill,w/4,h/4,w/4);
                    (current,previous) = (previous,current);
                }
                elapsed = 0;
                primed = true;
                priorCenter = box.center;
                priorExtent = box.size;
            }
            if (skins != null && (look.charring > 0f || look.bloom > 0f))
            {
                charred.SetFloat(Coals,coals);
                charred.SetVector(Root,root); charred.SetVector(Head,head);
                charred.SetVector(Burn,burn); charred.SetVector(Lower,low);
                charred.SetFloat(Clock,clock); charred.SetColor(Tint,look.tint);
                charred.SetVector(Look,new Vector4(look.flames,look.smoke,look.sparks,look.bloom));
                foreach (var skin in skins) skin.Draw(commands,projection,charred,false,true,preview);
            }
            if (!lit) { if (current) ReleaseGrid(); return; }
            var matrix = Matrix4x4.TRS(box.center,Quaternion.identity,ext);
            FireDepth.Want();
            var rp = new RenderParams(body)
            {
                worldBounds = box, layer = layer, receiveShadows = false,
                shadowCastingMode = ShadowCastingMode.Off, lightProbeUsage = LightProbeUsage.Off,
                reflectionProbeUsage = ReflectionProbeUsage.Off
            };
            if (preview) ForPreview(ref rp,preview,skins[0].target);
            var settings = new Vector4(look.flames,look.smoke,look.sparks,look.bloom);
            if (skins == null) settings *= Mathf.Min(1,heat*2.4f);
            if (debris)
            {
                var fade = Mathf.SmoothStep(0,1,Mathf.Min(1,heat*3.4f));
                settings.x *= fade;
                settings.y *= Mathf.Sqrt(coals);
                settings.z *= fade;
                settings.w *= fade;
            }
            if (structure && debris)
            {
                settings.y*=Mathf.Lerp(.60f,1,coals);
                settings.x*=Mathf.Lerp(.33f,1,Mathf.SmoothStep(0,1,Mathf.InverseLerp(.54f,.99f,coals)));
                settings.w*=Mathf.Lerp(.47f,1,coals);
            }
            if (look.light > 0 && heat > 0)
            {
                // Illuminate from the advancing patch, then from the full, lower fuel bed.
                float open = Mathf.SmoothStep(0,1,spread);
                var at = Vector3.Lerp(start,bounds.center,open);
                at.y = Mathf.Lerp(start.y,bounds.min.y+Mathf.Min(.23f*height,bounds.extents.y),open);
                at += Vector3.up*(.26f*height);
                var radius = Mathf.Clamp(height*2.48f,.52f,10f);
                float flicker = .82f+.42f*(Mathf.PerlinNoise(17f,clock*4.14f)-.5f)+
                    .125f*Mathf.Sin(12.7f*clock)+.068f*Mathf.Sin(20.8f*clock);
                float intensity = heat*look.light*(.29f+.71f*open)*flicker;
                bounce.SetVector(Lamp,new Vector4(at.x,at.y,at.z,1f/radius));
                bounce.SetVector(Tint,new Vector4(4.15f*look.tint.r,1.60f*look.tint.g,.217f*look.tint.b,0)*intensity);
                var light = rp;
                light.material = bounce;
                light.worldBounds = new Bounds(at,Vector3.one*(2*radius));
                Graphics.RenderMesh(light,cube,0,Matrix4x4.TRS(at,Quaternion.identity,light.worldBounds.size));
            }
            body.SetVector(Burn,burn); body.SetVector(Look,settings);
            body.SetVector(Lower,low); body.SetVector(Extent,ext);
            body.SetFloat(Clock,clock); body.SetColor(Tint,look.tint);
            body.SetFloat(Turbulence,look.turbulence);
            body.SetFloat("_Structure",structure ? 1 : 0);
            body.SetFloat(NearSmokeFade,Mathf.Clamp01(look.nearSmokeFade));
            body.SetTexture(State,previous);
            body.SetFloat(Layers,level == Quality.High ? 64 : level == Quality.Low ? (structure && debris ? 36 : 24) : 44);
            Graphics.RenderMesh(rp,cube,0,matrix);
            if (look.sparks <= 0 || heat <= 0) return;
            float age = Time.time-struckAt;
            fleck.SetVector(Impact,new Vector4(impact.x,impact.y,impact.z,
                struckAt >= 0 && age < .48f ? Mathf.Max(.001f,age) : 0));
            fleck.SetVector(Burn,burn); fleck.SetVector(Wind,wind); fleck.SetVector(Look,settings);
            fleck.SetFloat(Clock,clock); fleck.SetColor(Tint,look.tint);
            fleck.SetVector(Lower,low); fleck.SetVector(Extent,ext);
            rp.material = fleck;
            Graphics.RenderMesh(rp,sparks,0,matrix);
        }

        static Vector3 Abs(Vector3 v) => new Vector3(Mathf.Abs(v.x),Mathf.Abs(v.y),Mathf.Abs(v.z));

        internal static void Free(Object item)
        {
            if (!item) return;
            if (Application.isPlaying) Object.Destroy(item); else Object.DestroyImmediate(item);
        }
        static void Release(ref RenderTexture t)
        {
            if (t) t.Release();
            Free(t);
            t = null;
        }
        void ReleaseGrid()
        {
            Release(ref source); Release(ref current); Release(ref previous);
            primed = false;
        }
        public void Dispose()
        {
            ReleaseGrid();
            commands.Release();
            origins.Release();
            Free(projection); Free(charred); Free(body); Free(fleck); Free(bounce);
            ReleasePattern();
        }

        internal static void ReleasePattern()
        {
            if (--users == 0)
            {
                FireDepth.Close();
                Free(sparks); Release(ref pattern);
                solver = null; cube = sparks = null;
            }
        }
    }
}
