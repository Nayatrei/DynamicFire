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
        const int Cinders = 128, Embers = 320;
        // Smoke that is still in the air after the fire has gone.
        const float Linger = 2.6f;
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
        static readonly int PriorLower = Shader.PropertyToID("_PriorLower");
        static readonly int PriorExtent = Shader.PropertyToID("_PriorExtent");
        static readonly int Anchor = Shader.PropertyToID("_Anchor");
        static readonly int Root = Shader.PropertyToID("_Ignition");
        static readonly int Head = Shader.PropertyToID("_Head");
        static readonly int Rise = Shader.PropertyToID("_Rise");
        static readonly int Scars = Shader.PropertyToID("_Scars");
        static readonly int ScarCount = Shader.PropertyToID("_ScarCount");
        static readonly int Burn = Shader.PropertyToID("_Burn");
        static readonly int Feed = Shader.PropertyToID("_Feed");
        static readonly int Wind = Shader.PropertyToID("_Drift");
        static readonly int Clock = Shader.PropertyToID("_FlowTime");
        static readonly int Step = Shader.PropertyToID("_FlowStep");
        static readonly int Look = Shader.PropertyToID("_Look");
        static readonly int Tint = Shader.PropertyToID("_FireTint");
        static readonly int Lamp = Shader.PropertyToID("_Lamp");
        static readonly int Impact = Shader.PropertyToID("_Impact");
        static readonly int Vent = Shader.PropertyToID("_Vent");
        static readonly int Coals = Shader.PropertyToID("_Coals");
        static readonly int Glow = Shader.PropertyToID("_Glow");
        static readonly int Layers = Shader.PropertyToID("_Layers");
        static readonly int Turbulence = Shader.PropertyToID("_Turbulence");
        static readonly int NearSmokeFade = Shader.PropertyToID("_NearSmokeFade");
        static readonly int Structure = Shader.PropertyToID("_Structure");
        static readonly int Weave = Shader.PropertyToID("_Weave");
        static readonly int Shade = Shader.PropertyToID("_Shade");
        static readonly int Span = Shader.PropertyToID("_Span");
        static readonly int Cloud = Shader.PropertyToID("_Embers");
        static readonly int Tick = Shader.PropertyToID("_Tick");
        static readonly int Flecks = Shader.PropertyToID("_Flecks");

        /// One frame of a fire as its owner describes it.
        internal struct Blaze
        {
            public Vector3 start, front, rise, drift;
            // Feed falls to zero while a quenched fire dies. Spread keeps the shape of its bed.
            public float size, heat, glow, wear, spread, feed, coals;
            public Vector4[] marks, sites, strengths;
            public int markCount, count;
            // A growing flame is as high as the part that burns makes it. Otherwise size is its height.
            public bool structure, adaptive, grows;
            public Camera preview;
        }

        static int users;
        static RenderTexture pattern, weave, blocks;
        internal static Texture Strands => weave;
        static Mesh cube, sparks;
        static ComputeShader solver;
        static int clear, fill, inject, shine, present, open, fly;
        static bool? supported;
        internal static bool Supported => supported ??= SystemInfo.supportsComputeShaders &&
            SystemInfo.supports3DRenderTextures && SystemInfo.supportedRandomWriteTargetCount >= 2 &&
            SystemInfo.maxComputeBufferInputsVertex >= 1 &&
            SystemInfo.IsFormatSupported(GraphicsFormat.R8G8B8A8_UNorm,GraphicsFormatUsage.LoadStore) &&
            SystemInfo.IsFormatSupported(GraphicsFormat.R16G16B16A16_SFloat,GraphicsFormatUsage.LoadStore);

        readonly Vector4[] contacts = new Vector4[48];
        readonly Material projection, charred, body, fleck, bounce;
        readonly CommandBuffer commands = new CommandBuffer {name = "Dynamic Fire surface"};
        readonly Vector4[] scars = new Vector4[4];
        readonly ComputeBuffer origins = new ComputeBuffer(Cinders,4), embers = new ComputeBuffer(Embers*2,16),
            span = new ComputeBuffer(6,4);
        // The fuel is a buffer because Metal has no atomic writes to textures.
        ComputeBuffer source;
        // Current and previous are the last two steps. Shown is the moment in between that is drawn.
        RenderTexture current, previous, shown, shade;
        Quality quality;
        float elapsed, clock, lastHeat, solidHeight, interval, linger;
        // The box moves with the object. The gas inside stays where it is in the world.
        Vector3 currentLow, currentExtent, previousLow, previousExtent, anchor, impact;
        // What has caught so far, measured from the middle of the object, and how far the flame has grown.
        Vector3 caughtLow, caughtHigh, seat;
        float grown;
        int ticks;
        Vector4 vent;
        float struckAt = -1, impactSpeed;
        // Where the light of this fire was drawn last, with its reach in w, and how strong it was.
        static readonly List<FireVolume> all = new List<FireVolume>();
        Vector4 lamp;
        float power;
        int shone = -2;
        static readonly Unity.Profiling.ProfilerMarker StepMarker = new Unity.Profiling.ProfilerMarker("Genesis.DynamicFire.Submit");
        bool primed;
        internal bool Active => primed;
        internal float PlumeHeight { get; private set; }
        internal long Bytes => current ? (long)current.width*current.height*current.volumeDepth*(3*8+4+1)+
            Cinders*4+Embers*32+24 : 0;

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
                shine = solver.FindKernel("Shine");
                open = solver.FindKernel("Open");
                present = solver.FindKernel("Present");
                fly = solver.FindKernel("Fly");
                cube = Resources.GetBuiltinResource<Mesh>("Cube.fbx");
                sparks = SparkMesh();
                pattern = Texture(64,64,64,GraphicsFormat.R8G8B8A8_UNorm,"Fire flow noise");
                pattern.wrapMode = TextureWrapMode.Repeat;
                int noise = solver.FindKernel("Noise");
                solver.SetTexture(noise,"_WritePattern",pattern);
                solver.Dispatch(noise,16,16,16);
                weave = Texture(64,64,64,GraphicsFormat.R8G8B8A8_UNorm,"Flame filaments");
                weave.wrapMode = TextureWrapMode.Repeat;
                int strands = solver.FindKernel("Strands");
                solver.SetTexture(strands,"_WritePattern",weave);
                solver.Dispatch(strands,16,16,16);
                blocks = Texture(64,64,64,GraphicsFormat.R8G8B8A8_UNorm,"Char blocks");
                blocks.wrapMode = TextureWrapMode.Repeat;
                int split = solver.FindKernel("Blocks");
                solver.SetTexture(split,"_WritePattern",blocks);
                solver.Dispatch(split,16,16,16);
            }
            return pattern;
        }

        internal FireVolume()
        {
            AcquirePattern();
            all.Add(this);
            projection = Make("FireSource");
            charred = Make("FireChar");
            body = Make("FireBody");
            bounce = Make("FireBounce");
            fleck = Make("FireSparks");
            projection.SetTexture(Pattern,pattern);
            charred.SetTexture(Pattern,pattern);
            charred.SetTexture(Weave,weave);
            charred.SetTexture("_Blocks",blocks);
            body.SetTexture(Pattern,pattern);
            body.SetTexture(Weave,weave);
            body.SetBuffer(Span,span);
            fleck.SetBuffer(Cloud,embers);
            clock = (users * 3.717f) % 21.7f;
        }

        // One immutable strip batch. An index selects an ember.
        static Mesh SparkMesh()
        {
            var v = new Vector3[Embers*4];
            var tris = new int[Embers*6];
            for (int i=0;i<Embers;i++)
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
                filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            r.Create();
            return r;
        }

        void Allocate(Quality level)
        {
            ReleaseGrid();
            quality = level;
            int x = level == Quality.High ? 64 : level == Quality.Low ? 28 : 44;
            int y = level == Quality.High ? 80 : level == Quality.Low ? 36 : 56;
            source = new ComputeBuffer(x*y*x,4);
            current = Texture(x,y,x,GraphicsFormat.R16G16B16A16_SFloat,"Fire hot");
            previous = Texture(x,y,x,GraphicsFormat.R16G16B16A16_SFloat,"Fire history");
            shown = Texture(x,y,x,GraphicsFormat.R16G16B16A16_SFloat,"Fire in view");
            shade = Texture(x/2,y/2,x/2,GraphicsFormat.R16G16B16A16_SFloat,"Fire light in smoke");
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

        // The flame of a contact on the side of an object stands in front of it. Light from inside the
        // surface would leave a hot spot there. Zero for a contact in the middle.
        internal static Vector3 Aside(Bounds bounds, Vector3 start)
        {
            var d = start-bounds.center;
            float x = d.x/Mathf.Max(.001f,bounds.extents.x), z = d.z/Mathf.Max(.001f,bounds.extents.z);
            return Mathf.Abs(x) > Mathf.Abs(z) ? Vector3.right*Side(x) : Vector3.forward*Side(z);

            static float Side(float a) => Mathf.Sign(a)*Mathf.Clamp01((Mathf.Abs(a)-.5f)*2.5f);
        }

        // Metres a flame covers from a contact to the far side of the object, counting its slower
        // sideways and downward creep. Matches route() and drag() in FireSkin.cginc.
        static float Reach(Bounds bounds, Vector3 start, Vector3 up, float size, float slow, float spread)
        {
            float far = 0;
            for (int i=0;i<8;i++)
            {
                var corner = bounds.center + Vector3.Scale(bounds.extents,new Vector3((i&1)*2-1,(i&2)-1,(i&4)/2-1));
                var d = corner-start;
                float rise = Vector3.Dot(d,up);
                float side = (d-up*rise).magnitude;
                side /= .58f+.30f*Mathf.Clamp01(rise/(side+.35f*size));
                rise = rise > 0 ? rise : -rise*2.3f;
                far = Mathf.Max(far,Mathf.Sqrt(rise*rise+side*side));
            }
            // The last places to catch are on the slowest piece with the densest grain.
            return Mathf.Lerp(size*.05f,far*1.12f*slow+size*.05f,Mathf.Pow(Mathf.Clamp01(spread),1.5f));
        }

        // Height of the flame that a burning object of this size feeds.
        internal static float Flame(Vector3 size) => .76f*Mathf.Max(size.x,size.z)+.47f*size.y;

        // Box of everything the front can have come to. A fire that has just caught on a large object
        // gets the whole grid, so it is as fine as a fire on a small one.
        static Bounds Caught(Bounds bounds, Vector4 root, Vector4 head, Vector3 up, float size, float fast)
        {
            float far = Mathf.Max(0,root.w)/(.7f*fast);
            // Farthest to the side of the contact, where the front fans out. See route() in FireSkin.cginc.
            float side = far*(.58f+.30f*Mathf.Clamp01(.7f*far/(.5f*far+.35f*size)));
            float below = far/2.3f, middle = .5f*(far-below), half = .5f*(far+below);
            var reach = new Vector3(Wide(up.x),Wide(up.y),Wide(up.z));
            var area = new Bounds((Vector3)root+up*middle,reach*2);
            area.Encapsulate(new Bounds(head,Vector3.one*(2*head.w)));
            var low = Vector3.Max(bounds.min,area.min);
            var high = Vector3.Min(bounds.max,area.max);
            // A contact beside the object.
            low = Vector3.Min(low,bounds.max); high = Vector3.Max(high,bounds.min);
            area.SetMinMax(Vector3.Min(low,high),Vector3.Max(low,high));
            return area;

            float Wide(float along) => half*Mathf.Abs(along)+side*Mathf.Sqrt(Mathf.Max(0,1-along*along));
        }

        // The light multiplies the colour already on screen, so three fires side by side would
        // multiply one another and bleach the ground. Share it out to what their sum would give.
        float Share()
        {
            float others = 0;
            foreach (var v in all)
            {
                if (v == this || Time.frameCount-v.shone > 1) continue;
                float gap = ((Vector3)(v.lamp-lamp)).magnitude/(.5f*(v.lamp.w+lamp.w));
                if (gap < 1) others += 2.1f*v.power*(1-gap)*(1-gap);
            }
            return others > .01f ? Mathf.Log(1+others)/others : 1;
        }

        internal void Display(List<FireSkin> skins, Bounds bounds, int layer, Blaze fire, Quality level,
            DynamicFire.Look look, float dt)
        {
            using var profile = StepMarker.Auto();
            float size = fire.size, heat = fire.heat, coals = fire.coals;
            Vector3 start = fire.start;
            int count = fire.count;
            float full = Mathf.Max(.05f,size * look.height);
            var rise = fire.rise.sqrMagnitude > .01f ? fire.rise.normalized : Vector3.up;
            float slow = 1, fast = 1;
            if (skins != null) foreach (var skin in skins) if (skin.Feeds)
            {
                slow = Mathf.Max(slow,skin.Slowest);
                fast = Mathf.Min(fast,skin.Fastest);
            }
            float whole = Reach(bounds,start,rise,size,slow,1);
            // Behind the front lies one band of full flame, then a bed of separate pockets.
            float band = .13f*whole+.05f*size;
            var root = new Vector4(start.x,start.y,start.z,Reach(bounds,start,rise,size,slow,fire.spread)+band*1.1f*fire.spread*fire.spread);
            var head = new Vector4(fire.front.x,fire.front.y,fire.front.z,size*.135f);
            var climb = new Vector4(rise.x,rise.y,rise.z,1f/band);
            var bed = skins == null || count > 0 ? bounds : Caught(bounds,root,head,rise,size,fast);
            // Smoke that is still in the air when a new fire starts gets time to leave.
            float leave = 1-Mathf.Exp(-Mathf.Max(0,dt)*look.speed*.8f);
            float target = fire.grows ? Mathf.Clamp(.12f+.95f*Flame(bed.size)/Mathf.Max(.001f,Flame(bounds.size)),.4f,1) : 1;
            grown = !primed || target > grown ? target : Mathf.Lerp(grown,target,leave);
            float height = Mathf.Max(.05f,full*grown);
            bool debris = skins != null && count > 0 && primed;
            if (debris)
                height = Mathf.Lerp(Mathf.Max(height,.49f*solidHeight), solidHeight, heat*heat);
            else
            {
                solidHeight = height;
                vent = default;
            }
            PlumeHeight = height;
            for (int i=0;i<fire.markCount;i++)
            {
                Vector3 at = fire.marks[i];
                float spread = fire.marks[i].w;
                scars[i] = at;
                // In the units of its own band, so the patch has the outline it burned with.
                scars[i].w = (Reach(bounds,at,rise,size,slow,spread)+(.13f*Reach(bounds,at,rise,size,slow,1)+.05f*size)*1.1f*spread*spread);
            }
            var burn = new Vector4(heat,fire.wear,look.charring,height);
            var speed = Vector3.ClampMagnitude(fire.drift,3f*height);
            var wind = new Vector4(speed.x,speed.y,speed.z,look.turbulence);
            // Bounds move with the source. The upward headroom and wake stay in world space.
            Vector3 reachLow = bed.min-bounds.center, reachHigh = bed.max-bounds.center;
            caughtLow = !primed ? reachLow : Vector3.Min(reachLow,Vector3.Lerp(caughtLow,reachLow,leave));
            caughtHigh = !primed ? reachHigh : Vector3.Max(reachHigh,Vector3.Lerp(caughtHigh,reachHigh,leave));
            bed.SetMinMax(bounds.center+caughtLow,bounds.center+caughtHigh);
            var box = bed;
            box.Expand(new Vector3(height*1.48f,height*.17f,height*1.48f));
            var push = speed*.56f;
            box.Encapsulate(bed.max+Vector3.up*(height*2.31f)+push+Vector3.one*(height*.29f));
            box.Encapsulate(bed.min+Vector3.up*(height*1.56f)+push-Vector3.one*(height*.29f));
            if (debris)
            {
                // At fracture keep the existing plume in world space. Only the new
                // sources ride the falling pieces. Reuse the same grid until it cools.
                box = new Bounds(currentLow+currentExtent*.5f,currentExtent);
                box.Encapsulate(bounds);
            }
            var low = box.min;
            var ext = box.size;
            float scaled = Mathf.Max(0,dt)*look.speed;
            clock = Mathf.Repeat(clock+scaled,8192f);
            elapsed += scaled;
            bool burning = heat > 0 || (debris && coals > 0 && look.smoke > 0);
            linger = burning ? Linger : linger-scaled;
            bool lit = burning || primed && linger > 0;
            float cover = fire.preview || !fire.adaptive ? 1 : FireView.Cover(box,layer,height);
            if (cover > 0 && skins != null) foreach (var skin in skins) if (skin.Feeds || skin.Shown) skin.Prepare();
            if (lit && (!current || level != quality || !current.IsCreated())) Allocate(level);
            if (lit && cover > 0) Advance();
            if (cover > 0 && skins != null && (look.charring > 0f || look.bloom > 0f))
            {
                charred.SetFloat(Coals,coals); charred.SetFloat(Glow,fire.glow);
                Front(charred);
                charred.SetVectorArray(Scars,scars); charred.SetFloat(ScarCount,fire.markCount);
                charred.SetVector(Burn,burn); charred.SetVector(Lower,low);
                charred.SetFloat(Clock,clock); charred.SetColor(Tint,look.tint);
                charred.SetVector(Look,new Vector4(look.flames,look.smoke,look.sparks,look.bloom));
                foreach (var skin in skins) if (skin.Shown) skin.Draw(commands,projection,charred,false,true,fire.preview);
            }
            if (!lit) { if (current) ReleaseGrid(); return; }
            FireDepth.Want();
            var rp = new RenderParams(body)
            {
                worldBounds = box, layer = layer, receiveShadows = false,
                shadowCastingMode = ShadowCastingMode.Off, lightProbeUsage = LightProbeUsage.Off,
                reflectionProbeUsage = ReflectionProbeUsage.Off
            };
            if (fire.preview) ForPreview(ref rp,fire.preview,skins[0].target);
            if (look.light > 0 && heat > 0)
            {
                // Illuminate from the advancing patch, then from the full, lower fuel bed.
                float open = Mathf.SmoothStep(0,1,fire.spread);
                var at = Vector3.Lerp(start,bounds.center,open);
                at.y = Mathf.Lerp(start.y,bounds.min.y+Mathf.Min(.23f*height,bounds.extents.y),open);
                at += Vector3.up*(.26f*height)+Aside(bounds,at)*(.3f*height);
                var radius = Mathf.Clamp(height*2.48f,.52f,10f);
                float flicker = .82f+.42f*(Mathf.PerlinNoise(17f,clock*4.14f)-.5f)+
                    .125f*Mathf.Sin(12.7f*clock)+.068f*Mathf.Sin(20.8f*clock);
                float intensity = heat*look.light*(.29f+.71f*open)*flicker;
                lamp = new Vector4(at.x,at.y,at.z,radius); power = intensity; shone = Time.frameCount;
                intensity *= Share();
                bounce.SetVector(Lamp,new Vector4(at.x,at.y,at.z,1f/radius));
                bounce.SetVector(Tint,new Vector4(4.15f*look.tint.r,1.60f*look.tint.g,.217f*look.tint.b,0)*intensity);
                var light = rp;
                light.material = bounce;
                light.worldBounds = new Bounds(at,Vector3.one*(2*radius));
                Graphics.RenderMesh(light,cube,0,Matrix4x4.TRS(at,Quaternion.identity,light.worldBounds.size));
            }
            if (cover <= 0 || !primed) return;
            var settings = new Vector4(look.flames,look.smoke,look.sparks,look.bloom);
            if (skins == null) settings *= Mathf.Min(1,heat*2.4f);
            if (!burning) settings.y *= Mathf.Clamp01(linger*.8f);
            if (debris)
            {
                var fade = Mathf.SmoothStep(0,1,Mathf.Min(1,heat*3.4f));
                settings.x *= fade;
                settings.y *= Mathf.Sqrt(coals);
                settings.z *= fade;
                settings.w *= fade;
            }
            if (fire.structure && debris)
            {
                settings.y*=Mathf.Lerp(.60f,1,coals);
                settings.x*=Mathf.Lerp(.33f,1,Mathf.SmoothStep(0,1,Mathf.InverseLerp(.54f,.99f,coals)));
                settings.w*=Mathf.Lerp(.47f,1,coals);
            }
            Show();
            var matrix = Matrix4x4.TRS(box.center,Quaternion.identity,ext);
            body.SetVector(Burn,burn); body.SetVector(Look,settings);
            body.SetVector(Lower,low); body.SetVector(Extent,ext); body.SetVector(Anchor,anchor);
            body.SetVector(Grid,new Vector4(current.width,current.height,current.width,0));
            body.SetFloat(Clock,clock); body.SetColor(Tint,look.tint);
            body.SetFloat(Turbulence,look.turbulence);
            body.SetFloat(Structure,fire.structure ? 1 : 0);
            body.SetFloat(NearSmokeFade,Mathf.Clamp01(look.nearSmokeFade));
            body.SetTexture(State,shown); body.SetTexture(Shade,shade);
            float layers = level == Quality.High ? 64 : level == Quality.Low ? (fire.structure && debris ? 36 : 24) : 44;
            body.SetFloat(Layers,Mathf.Round(layers*Mathf.Lerp(.5f,1,cover*3)));
            Graphics.RenderMesh(rp,cube,0,matrix);
            if (look.sparks <= 0) return;
            float age = Time.time-struckAt;
            fleck.SetVector(Impact,new Vector4(impact.x,impact.y,impact.z,
                struckAt >= 0 && age < .48f ? Mathf.Max(.001f,age) : 0));
            fleck.SetVector(Burn,burn); fleck.SetVector(Wind,wind); fleck.SetVector(Look,settings);
            fleck.SetColor(Tint,look.tint);
            rp.material = fleck;
            Graphics.RenderMesh(rp,sparks,0,matrix);

            void Front(Material m)
            {
                m.SetVector(Root,root); m.SetVector(Head,head); m.SetVector(Rise,climb);
            }

            void Advance()
            {
                float rate = level == Quality.High ? 40f : level == Quality.Low ? 15f : 30f;
                // Small on screen needs fewer steps. Motion needs more: the flame must stay on its torch.
                rate *= Mathf.Lerp(.4f,1,Mathf.InverseLerp(.03f,.22f,cover));
                var cell = new Vector3(ext.x/current.width,ext.y/current.height,ext.z/current.width);
                if (primed && (bounds.center-seat).sqrMagnitude > .2f*cell.sqrMagnitude) rate = Mathf.Min(60f,rate*2.5f);
                float wait = 1f/rate;
                bool reset = !primed || heat-lastHeat > .36f ||
                    (currentLow+currentExtent*.5f-box.center).sqrMagnitude > full*full*2.25f ||
                    (currentExtent-ext).sqrMagnitude > full*full*1.21f;
                lastHeat = heat;
                if (!reset && elapsed < wait) return;
                seat = bounds.center;
                if (reset)
                {
                    anchor = box.center;
                    currentLow = low;
                    currentExtent = ext;
                }
                int w = current.width, h = current.height;
                var grid = new Vector4(w,h,w,fire.strengths == null ? 0 : 1);
                Front(projection);
                projection.SetVector(Lower,low); projection.SetVector(Extent,ext);
                projection.SetVector(Burn,burn); projection.SetVector(Grid,grid);
                projection.SetFloat(Clock,clock);
                solver.SetVector(Grid,grid); solver.SetVector(Lower,low); solver.SetVector(Extent,ext);
                solver.SetVector(Anchor,anchor); solver.SetFloat(Feed,fire.feed);
                var feed = burn;
                // A large falling wall still carries a skin of flame. Let the air cool
                // it over the first second rather than clearing the outer cells on contact.
                if (fire.structure && debris)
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
                        vent = new Vector4(fire.sites[0].x,fire.sites[0].y,fire.sites[0].z,.0001f);
                    solver.SetVector(Vent,vent);
                    vent.w += elapsed;
                }
                solver.SetBuffer(clear,Origins,origins);
                solver.SetBuffer(clear,Source,source);
                solver.Dispatch(clear,w/4,h/4,w/4);
                if (count > 0)
                {
                    Array.Copy(fire.sites,contacts,count);
                    solver.SetVectorArray(Contacts,contacts);
                    if (fire.strengths != null) solver.SetVectorArray(SiteHeat,fire.strengths);
                    solver.SetBuffer(inject,Source,source);
                    solver.Dispatch(inject,w/4,h/4,w/4);
                }
                else if (skins != null && heat > 0)
                {
                    commands.Clear();
                    commands.GetTemporaryRT(Target,h*2,h*2,0,FilterMode.Point,RenderTextureFormat.ARGB32);
                    commands.SetRenderTarget(Target);
                    commands.SetRandomWriteTarget(1,source);
                    for (int i=0;i<3;i++)
                    {
                        commands.SetGlobalFloat(Axis,i);
                        foreach (var skin in skins) if (skin.Feeds) skin.Draw(commands,projection,charred,true,false);
                    }
                    commands.ClearRandomWriteTargets();
                    commands.ReleaseTemporaryRT(Target);
                    Graphics.ExecuteCommandBuffer(commands);
                }
                solver.SetBuffer(fill,Source,source);
                solver.SetTexture(fill,Pattern,pattern);
                solver.SetBuffer(fill,Origins,origins);
                // After a pause off screen run several steps, so the flame has caught up when it is seen.
                bool stale = !reset && elapsed > .4f;
                float step = reset ? .05f : stale ? .08f : Mathf.Min(elapsed,.095f);
                int rounds = reset || stale ? 8 : 1;
                for (int i=0;i<rounds;i++)
                {
                    (current,previous) = (previous,current);
                    previousLow = currentLow; previousExtent = currentExtent;
                    currentLow = low; currentExtent = ext;
                    solver.SetVector(PriorLower,previousLow); solver.SetVector(PriorExtent,previousExtent);
                    solver.SetVector(Step,new Vector4(step,reset && i==0 ? 0f : 1f,clock-step*(rounds-1-i),debris ? coals : 0f));
                    solver.SetTexture(fill,Previous,previous);
                    solver.SetTexture(fill,State,current);
                    solver.Dispatch(fill,w/4,h/4,w/4);
                }
                solver.SetTexture(shine,Previous,current);
                solver.SetTexture(shine,Shade,shade);
                solver.Dispatch(shine,(w/2+3)/4,(h/2+3)/4,(w/2+3)/4);
                interval = Mathf.Max(wait,step);
                elapsed = 0;
                if (!primed) { Blank(); primed = true; }
            }

            // Blend the last two steps at the time of this frame, in the box where the object is now.
            void Show()
            {
                int w = current.width, h = current.height;
                solver.SetVector(Grid,new Vector4(w,h,w,0));
                solver.SetVector(Lower,low); solver.SetVector(Extent,ext); solver.SetVector(Burn,burn);
                solver.SetVector(Wind,wind); solver.SetVector(Anchor,anchor);
                solver.SetVector(Flecks,new Vector4(currentLow.x,currentLow.y,currentLow.z,0));
                solver.SetVector("_FlecksExtent",currentExtent);
                solver.SetVector(PriorLower,previousLow); solver.SetVector(PriorExtent,previousExtent);
                float now = Mathf.Clamp01((elapsed+scaled)/Mathf.Max(.001f,interval));
                solver.SetVector(Step,new Vector4(interval,now,clock,0));
                solver.SetBuffer(open,Span,span);
                solver.Dispatch(open,1,1,1);
                solver.SetBuffer(present,Span,span);
                solver.SetTexture(present,Previous,previous);
                solver.SetTexture(present,"_Latest",current);
                solver.SetTexture(present,State,shown);
                solver.Dispatch(present,w/4,h/4,w/4);
                if (look.sparks <= 0) return;
                float more = level == Quality.High ? 1 : level == Quality.Low ? .34f : .62f;
                solver.SetVector(Tick,new Vector4(Mathf.Min(scaled,.1f),heat*fire.feed*look.sparks,Mathf.Round(Embers*more),++ticks & 0xffff));
                solver.SetBuffer(fly,Cloud,embers);
                solver.SetBuffer(fly,Origins,origins);
                solver.SetTexture(fly,Previous,shown);
                solver.SetTexture(fly,Pattern,pattern);
                solver.Dispatch(fly,Embers/32,1,1);
            }

            void Blank()
            {
                solver.SetVector(Tick,new Vector4(-1,0,0,0));
                solver.SetBuffer(fly,Cloud,embers);
                solver.SetBuffer(fly,Origins,origins);
                solver.SetTexture(fly,Previous,current);
                solver.SetTexture(fly,Pattern,pattern);
                solver.Dispatch(fly,Embers/32,1,1);
            }
        }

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
            source?.Release();
            source = null;
            Release(ref current); Release(ref previous); Release(ref shown); Release(ref shade);
            primed = false;
        }
        public void Dispose()
        {
            all.Remove(this);
            ReleaseGrid();
            commands.Release();
            origins.Release(); embers.Release(); span.Release();
            Free(projection); Free(charred); Free(body); Free(fleck); Free(bounce);
            ReleasePattern();
        }

        internal static void ReleasePattern()
        {
            if (--users == 0)
            {
                FireDepth.Close();
                Free(sparks); Release(ref pattern); Release(ref weave); Release(ref blocks);
                solver = null; cube = sparks = null;
            }
        }
    }
}
