using System.Collections.Generic;
using UnityEngine;

namespace Genesis.Flame
{
    internal static class FireContactPoint
    {
        // Unity's ClosestPoint API supports convex colliders. Compound timbers can have a concave surface.
        static readonly List<Vector3> vertices=new List<Vector3>();
        static readonly List<int> indices=new List<int>();

        public static bool TryFind(Collider collider,Vector3 point,out Vector3 hit)
        {
            hit=point;
            if(!collider||!collider.enabled||!collider.gameObject.activeInHierarchy)return false;
            if(!(collider is MeshCollider mesh)||mesh.convex){hit=collider.ClosestPoint(point);return true;}
            Mesh shape=mesh.sharedMesh;
            if(!shape)return false;
            if(!shape.isReadable)return TryRaySurface(collider,point,out hit);
            shape.GetVertices(vertices);
            var transform=collider.transform.localToWorldMatrix;
            for(int i=0;i<vertices.Count;i++)vertices[i]=transform.MultiplyPoint3x4(vertices[i]);
            float best=float.PositiveInfinity;
            for(int sub=0;sub<shape.subMeshCount;sub++)
            {
                if(shape.GetTopology(sub)!=MeshTopology.Triangles)continue;
                shape.GetTriangles(indices,sub);
                for(int j=0;j<indices.Count;j+=3)
                {
                    var a=vertices[indices[j]];var b=vertices[indices[j+1]];var c=vertices[indices[j+2]];
                    Vector3 normal=Vector3.Cross(b-a,c-a);
                    if(normal.sqrMagnitude>1e-12f)
                    {
                        var plane=point-normal*(Vector3.Dot(point-a,normal)/normal.sqrMagnitude);
                        if(Vector3.Dot(Vector3.Cross(b-a,plane-a),normal)>=0 &&
                           Vector3.Dot(Vector3.Cross(c-b,plane-b),normal)>=0 &&
                           Vector3.Dot(Vector3.Cross(a-c,plane-c),normal)>=0)
                        { Keep(plane,point,ref best,ref hit);continue; }
                    }
                    Edge(a,b,point,ref best,ref hit);Edge(b,c,point,ref best,ref hit);Edge(c,a,point,ref best,ref hit);
                }
            }
            return best<float.PositiveInfinity;
        }

        static void Edge(Vector3 a,Vector3 b,Vector3 p,ref float best,ref Vector3 hit)
        {
            Vector3 ab=b-a;
            float t=Mathf.Clamp01(Vector3.Dot(p-a,ab)/Mathf.Max(ab.sqrMagnitude,1e-12f));
            Keep(a+ab*t,p,ref best,ref hit);
        }
        static void Keep(Vector3 candidate,Vector3 p,ref float best,ref Vector3 hit)
        {
            float d=(candidate-p).sqrMagnitude;if(d>=best)return;best=d;hit=candidate;
        }
        static bool TryRaySurface(Collider c,Vector3 p,out Vector3 hit)
        {
            float best=float.PositiveInfinity;hit=p;
            float span=c.bounds.size.magnitude+Vector3.Distance(c.bounds.center,p)+.1f;
            for(int i=0;i<6;i++)
            {
                Vector3 dir=Vector3.zero;dir[i/2]=i%2==0?1:-1;
                if(c.Raycast(new Ray(p-dir*span,dir),out var h,span*2))Keep(h.point,p,ref best,ref hit);
            }
            return best<float.PositiveInfinity;
        }
    }
}
