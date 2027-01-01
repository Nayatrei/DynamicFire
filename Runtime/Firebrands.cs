using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace Genesis.Flame
{
    /// <summary>Visible airborne embers. Only the first collider reached on the actual arc receives a contact.</summary>
    public sealed class Firebrands : IDisposable
    {
        const int Limit=160;
        struct Ember { public Vector3 from, at, velocity; public float age; }
        readonly Ember[] live=new Ember[Limit];
        readonly Vector3[] points=new Vector3[Limit*4], motion=new Vector3[Limit*4];
        readonly Mesh mesh;
        readonly Material streak;
        readonly Action<RaycastHit> impact;
        readonly PhysicsScene scene;
        int count;
        public int Active => count;
        public int Released { get; private set; }
        public int Landed { get; private set; }

        public Firebrands(PhysicsScene scene,Action<RaycastHit> impact)
        {
            this.scene=scene;
            this.impact=impact;
            streak=new Material(Resources.Load<Shader>("GenesisDynamicFire/Firebrand")) {hideFlags=HideFlags.HideAndDontSave};
            mesh=new Mesh {name="Windborne embers",hideFlags=HideFlags.HideAndDontSave};
            mesh.MarkDynamic();
            var uv=new Vector2[Limit*4];
            var indices=new int[Limit*6];
            for(int i=0;i<Limit;i++)
            {
                int v=i*4,k=i*6;
                for(int j=0;j<4;j++) uv[v+j]=new Vector2(j&1,j>>1);
                indices[k]=v; indices[k+1]=v+1; indices[k+2]=v+2;
                indices[k+3]=v+2; indices[k+4]=v+1; indices[k+5]=v+3;
            }
            mesh.vertices=points; mesh.uv=uv; mesh.triangles=indices;
        }

        public void Emit(Vector3 point,Vector3 velocity)
        {
            if(count==Limit) return;
            live[count++]=new Ember {from=point,at=point,velocity=velocity};
            Released++;
        }

        public void Step(float dt, Vector3 wind)
        {
            for(int i=count-1;i>=0;i--)
            {
                ref var e=ref live[i];
                e.from=e.at;
                e.age+=dt;
                var gravity=Vector3.down*9.81f+wind*1.8f;
                var delta=(e.velocity+gravity*(.5f*dt))*dt;
                e.velocity+=gravity*dt;
                if(scene.Raycast(e.at,delta.normalized,out var hit,delta.magnitude,~0,QueryTriggerInteraction.Ignore))
                {
                    Landed++;
                    impact(hit);
                }
                else if(e.age<5) { e.at+=delta;continue; }
                e=live[--count];
            }
        }

        public void Show(float alpha,float brightness,int layer)
        {
            if(count==0 || brightness<=0) return;
            var bounds=new Bounds(live[0].at,Vector3.zero);
            for(int i=0;i<count;i++)
            {
                var p=Vector3.Lerp(live[i].from,live[i].at,alpha);
                bounds.Encapsulate(p);
                for(int k=0;k<4;k++) { points[i*4+k]=p; motion[i*4+k]=live[i].velocity; }
            }
            bounds.Expand(3);
            mesh.vertices=points; mesh.normals=motion; mesh.bounds=bounds;
            mesh.SetSubMesh(0,new SubMeshDescriptor(0,count*6),MeshUpdateFlags.DontRecalculateBounds);
            streak.SetFloat("_Brightness",brightness);
            var rp=new RenderParams(streak) { worldBounds=bounds,layer=layer,shadowCastingMode=ShadowCastingMode.Off,
                receiveShadows=false,lightProbeUsage=LightProbeUsage.Off,reflectionProbeUsage=ReflectionProbeUsage.Off };
            Graphics.RenderMesh(rp,mesh,0,Matrix4x4.identity);
        }

        public void Dispose() { FireVolume.Free(mesh); FireVolume.Free(streak); }
    }
}
