using UnityEngine;
using UnityEngine.Rendering;
using Fuel = Genesis.Flame.DynamicFire.Surface;

namespace Genesis.Flame
{
    // Project the real triangles from the three cardinal axes. This also works on imported
    // meshes with Read/Write disabled and on separate material slots with unrelated shaders.
    internal sealed class FireSkin
    {
        static readonly int Middle = Shader.PropertyToID("_Middle"), Half = Shader.PropertyToID("_Half"),
            Fibre = Shader.PropertyToID("_Fibre");
        public readonly Renderer target;
        readonly SkinnedMeshRenderer skinned;
        readonly MeshFilter filter;
        readonly Mesh baked;
        readonly MaterialPropertyBlock[] slots;
        readonly Bounds[] shapes;
        // The slowest slot decides how far the front has to run, the fastest how far it may have come.
        public readonly float Slowest = 1f, Fastest = 1f;
        public readonly float Crackle;
        // Levels of an LODGroup that show this renderer, one bit each. Zero without a group.
        public int Levels;
        public int Group = -1;
        public bool Feeds = true, Shown = true;
        public bool Valid => slots != null;
        public bool Ready => target && target.enabled && !target.forceRenderingOff &&
            target.gameObject.activeInHierarchy && (skinned ? skinned.sharedMesh != null : filter && filter.sharedMesh);
        public Bounds Bounds => target.bounds;
        bool Batched => !skinned && target.isPartOfStaticBatch;

        public FireSkin(Renderer r, Fuel preset, int interiorSlot = -1, int order = 0)
        {
            target = r;
            skinned = r as SkinnedMeshRenderer;
            filter = r.GetComponent<MeshFilter>();
            Mesh mesh = skinned ? skinned.sharedMesh : filter ? filter.sharedMesh : null;
            if (!mesh || mesh.subMeshCount == 0) return;
            if (skinned)
            {
                baked = new Mesh { name = "Dynamic Fire skin", hideFlags = HideFlags.HideAndDontSave };
                baked.MarkDynamic();
            }
            var mats = r.sharedMaterials;
            slots = new MaterialPropertyBlock[Batched ? Mathf.Max(1,mats.Length) : mesh.subMeshCount];
            shapes = new Bounds[slots.Length];
            for (int i=0;i<slots.Length;i++)
            {
                var m = mats.Length > 0 ? mats[Mathf.Min(i,mats.Length-1)] : null;
                var fuel = preset == Fuel.Auto ? Detect(m,r) : preset;
                var p = Properties(fuel);
                Crackle = Mathf.Max(Crackle,p.w);
                var data = slots[i] = new MaterialPropertyBlock();
                data.SetVector("_FuelType",p);
                // A burning film can skim masonry or metal without feeding a timber-sized plume.
                data.SetFloat("_HeatYield",fuel == Fuel.Metal ? .68f : fuel == Fuel.Stone ? .78f : 1f);
                // Every piece has its own grain and catches at its own pace, so a wall of planks
                // does not light as one sheet.
                var seed = new Vector3(Mathf.Repeat(order*.618f,1f),Mathf.Repeat(order*.381f+.27f,1f),Mathf.Repeat(order*.753f+.61f,1f));
                float slow = (1f+.28f*Mathf.Repeat(order*.618f+.11f,1f))/Pace(fuel);
                Slowest = i == 0 ? slow : Mathf.Max(Slowest,slow);
                Fastest = i == 0 ? slow : Mathf.Min(Fastest,slow);
                data.SetVector("_Piece",new Vector4(seed.x,seed.y,seed.z,slow));
                int part = (Batched ? ((MeshRenderer)r).subMeshStartIndex : 0)+i;
                if (!skinned && part < mesh.subMeshCount) shapes[i] = mesh.GetSubMesh(part).bounds;
                if (i == interiorSlot)
                    data.SetFloat("_CutFace",1f);
                // Respect cut-out foliage and cloth, without requiring the source to have a texture.
                string key = m && m.HasProperty("_BaseMap") ? "_BaseMap" :
                    m && m.HasProperty("_MainTex") ? "_MainTex" : null;
                bool cut = key != null && (m.IsKeywordEnabled("_ALPHATEST_ON") || m.renderQueue >= 3000);
                if (cut && m.GetTexture(key))
                {
                    data.SetTexture("_FireMask",m.GetTexture(key));
                    var size = m.GetTextureScale(key);
                    var off = m.GetTextureOffset(key);
                    data.SetVector("_MaskUV",new Vector4(size.x,size.y,off.x,off.y));
                    data.SetFloat("_ClipAt",m.HasProperty("_Cutoff") ? m.GetFloat("_Cutoff") : .03f);
                }
            }
        }

        static Fuel Detect(Material m, Renderer r)
        {
            // The slot name wins over a parent named for another material.
            var slot = DetectLabel(m ? m.name : "");
            if (slot != Fuel.Auto) return slot;
            if (m && m.HasProperty("_Metallic") && m.GetFloat("_Metallic")>.65f) return Fuel.Metal;
            var owner = DetectLabel(r.name);
            return owner == Fuel.Auto ? Fuel.Wood : owner;
        }

        // Whole words only. "Environment" holds "iron" and "Soil" holds "oil", so a plain search
        // inside the name turns props into metal or grease. A trailing star also takes longer
        // words with that start (brickwork) and a leading star those with that ending (plywood).
        static readonly (Fuel fuel, string[] words)[] Words =
        {
            (Fuel.Leaves, new[] {"*leaf","*leaves","leafy","*grass","foliage*","잎"}),
            (Fuel.Wood, new[] {"*wood","woods","wooden","woodwork","timber*","oak","oaks","oaken","나무","목재"}),
            (Fuel.Oil, new[] {"oil","oils","oily","pitch","기름"}),
            (Fuel.Fabric, new[] {"*cloth","cloths","clothes","clothing","fabric*","*paper","papers","sail","sails","천막","종이"}),
            (Fuel.Stone, new[] {"*stone","stones","stonework","brick*","rock","rocks","rocky","concrete","석재"}),
            (Fuel.Metal, new[] {"*metal","metals","metallic","iron","irons","ironwork","castiron","wroughtiron","*steel","brass","금속"}),
        };

        internal static Fuel DetectLabel(string label)
        {
            if (string.IsNullOrEmpty(label)) return Fuel.Auto;
            // The order of the table decides between two materials in one name, so Oak_Leaves is foliage.
            foreach (var (fuel,words) in Words)
                for (int i=0;i<label.Length;)
                {
                    if (!char.IsLetter(label[i])) { i++; continue; }
                    int from = i++;
                    while (i < label.Length && char.IsLetter(label[i]) && !Starts(label,i)) i++;
                    var word = label.Substring(from,i-from).ToLowerInvariant();
                    foreach (var key in words) if (Matches(word,key)) return fuel;
                }
            return Fuel.Auto;
        }

        // OakTable, URPWood and Wood나무 each hold two words.
        static bool Starts(string s, int i) =>
            (s[i] > 0x2E7F) != (s[i-1] > 0x2E7F) ||
            char.IsUpper(s[i]) && (char.IsLower(s[i-1]) || i+1 < s.Length && char.IsLower(s[i+1]));

        static bool Matches(string word, string key)
        {
            // Korean compounds are written without a gap (통나무, 나무상자).
            if (key[0] > 0x2E7F) return word.Contains(key);
            if (key[0] == '*') return word.EndsWith(key.Substring(1),System.StringComparison.Ordinal);
            if (key[key.Length-1] == '*') return word.StartsWith(key.Substring(0,key.Length-1),System.StringComparison.Ordinal);
            return word == key;
        }

        // How readily a flame runs over each fuel, against wood.
        static float Pace(Fuel fuel) => fuel switch
        {
            Fuel.Oil => 1.5f, Fuel.Leaves => 1.4f, Fuel.Fabric => 1.3f, Fuel.Stone => .85f, Fuel.Metal => .8f, _ => 1f
        };

        // Char depth, soot yield, wood-fibre anisotropy, crackle. No gameplay values.
        static Vector4 Properties(Fuel fuel) => fuel switch
        {
            Fuel.Metal => new Vector4(.22f,.24f,0f,.08f),
            Fuel.Stone => new Vector4(.48f,.53f,0f,.18f),
            Fuel.Oil => new Vector4(.66f,1.8f,0f,.4f),
            Fuel.Fabric => new Vector4(.92f,.87f,.18f,.38f),
            Fuel.Leaves => new Vector4(.86f,1.28f,.36f,1.32f),
            _ => new Vector4(1f,1f,1f,1f)
        };

        public void Prepare()
        {
            // The baked vertices already carry the Transform's scale. Draw them with its pose alone.
            if (skinned && Ready) skinned.BakeMesh(baked,false);
        }

        Matrix4x4 Pose()
        {
            if (!skinned) return target.localToWorldMatrix;
            var at = target.transform;
            return Matrix4x4.TRS(at.position,at.rotation,Vector3.one);
        }

        public void Draw(CommandBuffer buffer, Material capture, Material charred, bool sample, bool stain, Camera preview = null)
        {
            if (!Ready) return;
            var mesh = skinned ? baked : filter.sharedMesh;
            var pose = Pose();
            // Static batching replaces the mesh of every member with one combined mesh.
            // This renderer owns a run of its submeshes, one for each material.
            int first = Batched ? ((MeshRenderer)target).subMeshStartIndex : 0;
            int count = Mathf.Min(slots.Length,mesh.subMeshCount-first);
            var scale = new Vector3(pose.GetColumn(0).magnitude,pose.GetColumn(1).magnitude,pose.GetColumn(2).magnitude);
            for (int i=0;i<count;i++)
            {
                if (mesh.GetTopology(first+i) != MeshTopology.Triangles) continue;
                var half = Vector3.Scale(shapes[i].extents,scale);
                slots[i].SetVector(Middle,Vector3.Scale(shapes[i].center,scale));
                slots[i].SetVector(Half,new Vector4(half.x,half.y,half.z,skinned ? 0 : 1));
                slots[i].SetVector(Fibre,half.x > half.y && half.x > half.z ? Vector3.right :
                    half.z > half.y && half.z > half.x ? Vector3.forward : Vector3.up);
                if (sample) buffer.DrawMesh(mesh,pose,capture,first+i,0,slots[i]);
                if (!stain) continue;
                var rp = new RenderParams(charred)
                {
                    layer = target.gameObject.layer, worldBounds = target.bounds, matProps = slots[i],
                    shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false,
                    lightProbeUsage = LightProbeUsage.Off, reflectionProbeUsage = ReflectionProbeUsage.Off
                };
                if (preview) FireVolume.ForPreview(ref rp,preview,target);
                Graphics.RenderMesh(rp,mesh,first+i,pose);
            }
        }
        public void Dispose() => FireVolume.Free(baked);
    }
}
