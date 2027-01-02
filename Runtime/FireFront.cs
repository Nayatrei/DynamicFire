using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace Genesis.Flame
{
    /// <summary>One terrain skin and one batch for the moving front. A single texel per cell;
    /// no particle systems, scene objects or volume allocations per patch.</summary>
    public sealed class FireFront : IDisposable
    {
        readonly FireSpread map;
        readonly Mesh land, tongues;
        readonly Material ash, flame;
        public Material Remnants { get; }
        readonly Texture2D state;
        readonly Color32[] pixels;
        readonly int layer;
        // A hot settlement may span dozens of structures. Bound local sound and lighting
        // to the closest sources on each side of the listener.
        struct Sector
        {
            public FireSound sound;
            public Vector3 point, candidate;
            public float range, strength, height, demand, candidateHeight, travel;
            public int index, candidateIndex;
        }
        readonly Sector[] sectors=new Sector[4];
        bool sourcesDirty, disposed;
        float time;
        bool visible, glowing;

        public FireFront(FireSpread map, Func<Vector3,float> ground, int layer)
        {
            this.map=map;
            this.layer=layer;
            for(int k=0;k<sectors.Length;k++) sectors[k].index=sectors[k].candidateIndex=-1;
            if (!DynamicFire.Supported) return;
            var pattern=FireVolume.AcquirePattern();
            state=new Texture2D(map.Width,map.Depth,TextureFormat.RGBA32,false,true)
                { wrapMode=TextureWrapMode.Clamp, hideFlags=HideFlags.HideAndDontSave, name="Fire front state" };
            pixels=new Color32[map.Count];
            Material Make(string key)
            {
                var m=new Material(Resources.Load<Shader>("GenesisDynamicFire/"+key)) { hideFlags=HideFlags.HideAndDontSave };
                m.SetTexture("_BurnMap",state);
                m.SetTexture("_Pattern",pattern);
                m.SetTexture("_Weave",FireVolume.Strands);
                m.SetFloat("_Spacing",map.spacing);
                return m;
            }
            ash=Make("FireAsh");
            flame=Make("FireFront");
            Remnants=new Material(Resources.Load<Shader>("GenesisDynamicFire/BurnCollapse")) { hideFlags=HideFlags.HideAndDontSave };
            Remnants.SetTexture("_Pattern",pattern);
            land=Ground(map,ground);
            tongues=Front(map);
        }

        static Mesh MeshOf(string name,Vector3[] v,Vector2[] uv,int[] indices)
        {
            var mesh=new Mesh { name=name,hideFlags=HideFlags.HideAndDontSave,
                indexFormat=v.Length>65535?IndexFormat.UInt32:IndexFormat.UInt16,
                vertices=v,uv=uv,triangles=indices };
            return mesh;
        }

        static Mesh Ground(FireSpread map,Func<Vector3,float> height)
        {
            int w=map.Width*2,d=map.Depth*2;
            var v=new Vector3[(w+1)*(d+1)];
            var uv=new Vector2[v.Length];
            var indices=new int[w*d*6];
            for(int z=0;z<=d;z++) for(int x=0;x<=w;x++)
            {
                int i=x+z*(w+1);
                var p=map.corner+new Vector3(x*.5f,0,z*.5f)*map.spacing;
                p.y=height(p)+.035f;
                v[i]=p; uv[i]=new Vector2((float)x/w,(float)z/d);
                if(x>=w || z>=d) continue;
                int a=(x+z*w)*6;
                indices[a]=i; indices[a+1]=i+w+1; indices[a+2]=i+1;
                indices[a+3]=i+1; indices[a+4]=i+w+1; indices[a+5]=i+w+2;
            }
            var mesh=MeshOf("Fire footprint",v,uv,indices);
            mesh.UploadMeshData(true);
            return mesh;
        }

        static Mesh Front(FireSpread map)
        {
            var v=new Vector3[map.Count*4];
            var uv=new Vector2[v.Length];
            var at=new Vector2[v.Length];
            var indices=new int[map.Count*6];
            for(int i=0;i<map.Count;i++)
            {
                int a=i*4, b=i*6;
                var p=map.Position(i);
                var texel=new Vector2((i%map.Width+.5f)/map.Width,(i/map.Width+.5f)/map.Depth);
                for(int k=0;k<4;k++)
                {
                    v[a+k]=p;
                    uv[a+k]=new Vector2(k&1,k>>1);
                    at[a+k]=texel;
                }
                indices[b]=a; indices[b+1]=a+2; indices[b+2]=a+1;
                indices[b+3]=a+1; indices[b+4]=a+2; indices[b+5]=a+3;
            }
            var mesh=MeshOf("Fire edge",v,uv,indices);
            mesh.uv2=at;
            var bounds=mesh.bounds;
            bounds.Expand(14);
            mesh.bounds=bounds;
            mesh.UploadMeshData(true);
            return mesh;
        }

        static byte Byte(float f) => (byte)Mathf.RoundToInt(Mathf.Clamp01(f)*255);

        public void Upload()
        {
            if (disposed || !state) return;
            visible=glowing=false;
            sourcesDirty=true;
            for (int i=0;i<map.Count;i++)
            {
                ref readonly var c=ref map[i];
                float fire=c.Lit ? c.glow*Mathf.Clamp01((1-c.wear)*4.5f) : 0;
                int cover=c.fuel==FireSpread.Fuel.Brush?0:c.fuel==FireSpread.Fuel.Wood?58:127;
                pixels[i]=new Color32(Byte(fire),Byte(c.wear),Byte(c.glow),(byte)(c.wet>.76f?255:cover));
                glowing|=c.glow>0;
                visible|=c.wear>0 || c.glow>0;
            }
            state.SetPixels32(pixels);
            state.Apply(false,false);
        }

        public void Show(Vector3 wind, DynamicFire.Look look, float dt, Transform emitter, Vector3 ear)
        {
            if (disposed || !state) return;
            if(sourcesDirty) { Listen(ear); sourcesDirty=false; }
            for(int i=0;i<sectors.Length;i++)
            {
                ref var s=ref sectors[i];
                // A new patch may be on the other side of the street. Let the old
                // light die on its own coal before the emitter follows another one.
                bool change=s.candidateIndex!=s.index;
                s.travel=Mathf.Max(0,s.travel-dt);
                s.strength=Mathf.MoveTowards(s.strength,change||s.travel>0?0:s.demand,dt*(change?1.35f:2.4f));
                if(change && s.strength<=0)
                {
                    if(s.sound!=null && (s.candidate-s.point).sqrMagnitude>6.25f) s.travel=.36f;
                    s.index=s.candidateIndex;
                    s.point=s.candidate;
                    s.height=s.candidateHeight;
                }
                if(!emitter || s.index<0 || (look.sound<=0 && look.light<=0)) { s.sound?.Silence(); continue; }
                s.sound??=new FireSound(emitter.gameObject);
                s.sound.Play(s.point,s.height,s.strength,look,1,dt);
            }
            if (!visible) return;
            time=Mathf.Repeat(time+dt*look.speed,8192);
            void Draw(Material m, Mesh mesh)
            {
                m.SetFloat("_Clock",time);
                m.SetFloat("_Rise",look.height);
                m.SetVector("_Wind",wind);
                m.SetVector("_Look",new Vector4(look.flames,look.smoke,look.bloom,look.charring));
                m.SetColor("_Tint",look.tint);
                var rp=new RenderParams(m) { layer=layer,worldBounds=mesh.bounds,receiveShadows=false,
                    shadowCastingMode=ShadowCastingMode.Off,lightProbeUsage=LightProbeUsage.Off,
                    reflectionProbeUsage=ReflectionProbeUsage.Off };
                Graphics.RenderMesh(rp,mesh,0,Matrix4x4.identity);
            }
            Draw(ash,land);
            if (glowing) Draw(flame,tongues);
        }

        void Listen(Vector3 ear)
        {
            for(int k=0;k<sectors.Length;k++)
            {
                sectors[k].range=float.MaxValue;
                sectors[k].candidateIndex=-1;
                sectors[k].demand=0;
            }
            for(int i=0;i<map.Count;i++)
            {
                ref readonly var c=ref map[i];
                if(c.glow<=0 || c.wet>=.76f) continue;
                var p=map.Position(i);
                var diff=p-ear;
                ref var s=ref sectors[(diff.x<0?0:1)+(diff.z<0?0:2)];
                float energy=c.glow*(c.Lit?Mathf.Lerp(.29f,1,Mathf.Clamp01((1-c.wear)*5)):.28f);
                float d=diff.sqrMagnitude/Mathf.Max(.12f,energy);
                if(i==s.index) d*=.48f;
                if(d>=s.range) continue;
                s.candidate=p;
                s.candidateIndex=i;
                s.range=d;
                s.demand=energy;
                s.candidateHeight=c.fuel==FireSpread.Fuel.Brush?1.48f:c.fuel==FireSpread.Fuel.Wood?2.85f:4.8f;
            }
        }

        public void Dispose()
        {
            if (disposed || !state) return;
            disposed=true;
            foreach(var sector in sectors) sector.sound?.Dispose();
            FireVolume.Free(state); FireVolume.Free(land); FireVolume.Free(tongues);
            FireVolume.Free(ash); FireVolume.Free(flame); FireVolume.Free(Remnants);
            FireVolume.ReleasePattern();
        }
    }
}
