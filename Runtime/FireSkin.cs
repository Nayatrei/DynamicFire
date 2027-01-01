using UnityEngine;
using UnityEngine.Rendering;
using Fuel = Genesis.Flame.DynamicFire.Surface;

namespace Genesis.Flame
{
    // Project the real triangles from the three cardinal axes. This also works on imported
    // meshes with Read/Write disabled and on separate material slots with unrelated shaders.
    internal sealed class FireSkin
    {
        public readonly Renderer target;
        readonly SkinnedMeshRenderer skinned;
        readonly MeshFilter filter;
        readonly Mesh baked;
        readonly MaterialPropertyBlock[] slots;
        public readonly float Crackle;
        public bool Valid => slots != null;
        public bool Ready => target && target.enabled && !target.forceRenderingOff &&
            target.gameObject.activeInHierarchy && (skinned ? skinned.sharedMesh != null : filter && filter.sharedMesh);
        public Bounds Bounds => target.bounds;

        public FireSkin(Renderer r, Fuel preset, int interiorSlot = -1)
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
            slots = new MaterialPropertyBlock[mesh.subMeshCount];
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
            var slot = DetectLabel(m ? m.name.ToLowerInvariant() : "");
            if (slot != Fuel.Auto) return slot;
            if (m && m.HasProperty("_Metallic") && m.GetFloat("_Metallic")>.65f) return Fuel.Metal;
            var owner = DetectLabel(r.name.ToLowerInvariant());
            return owner == Fuel.Auto ? Fuel.Wood : owner;
        }

        static Fuel DetectLabel(string label)
        {
            if (label.Contains("wood") || label.Contains("timber") || label.Contains("oak") ||
                label.Contains("나무") || label.Contains("목재")) return Fuel.Wood;
            if (label.Contains("oil") || label.Contains("pitch") || label.Contains("기름")) return Fuel.Oil;
            if (label.Contains("cloth") || label.Contains("fabric") || label.Contains("paper") ||
                label.Contains("sail") || label.Contains("천막") || label.Contains("종이")) return Fuel.Fabric;
            if (label.Contains("leaf") || label.Contains("leaves") || label.Contains("grass") ||
                label.Contains("foliage") || label.Contains("잎")) return Fuel.Leaves;
            if (label.Contains("stone") || label.Contains("brick") || label.Contains("rock") ||
                label.Contains("concrete") || label.Contains("석재")) return Fuel.Stone;
            if (label.Contains("metal") || label.Contains("iron") || label.Contains("steel") ||
                label.Contains("brass") || label.Contains("금속"))
                return Fuel.Metal;
            return Fuel.Auto;
        }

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
            if (skinned && Ready) skinned.BakeMesh(baked);
        }

        public void Draw(CommandBuffer buffer, Material capture, Material charred, bool sample, bool stain, Camera preview = null)
        {
            if (!Ready) return;
            var mesh = skinned ? baked : filter.sharedMesh;
            var pose = skinned ? skinned.localToWorldMatrix : target.localToWorldMatrix;
            int count = Mathf.Min(slots.Length,mesh.subMeshCount);
            for (int i=0;i<count;i++)
            {
                if (mesh.GetTopology(i) != MeshTopology.Triangles) continue;
                if (sample) buffer.DrawMesh(mesh,pose,capture,i,0,slots[i]);
                if (!stain) continue;
                var rp = new RenderParams(charred)
                {
                    layer = target.gameObject.layer, worldBounds = target.bounds, matProps = slots[i],
                    shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false,
                    lightProbeUsage = LightProbeUsage.Off, reflectionProbeUsage = ReflectionProbeUsage.Off
                };
                if (preview) FireVolume.ForPreview(ref rp,preview,target);
                Graphics.RenderMesh(rp,mesh,i,pose);
            }
        }
        public void Dispose() => FireVolume.Free(baked);
    }
}
