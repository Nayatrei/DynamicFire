using System;
using System.Collections.Generic;
using UnityEngine;

namespace Genesis.Flame
{
    /// <summary>Presentation for a simulation which already owns contacts, time and damage.
    /// Nearby contacts share one volume. No colliders or ignition receivers are added.</summary>
    public sealed class FireField : IDisposable
    {
        readonly Vector4[] sites = new Vector4[48];
        // Four local strengths per register. A dying patch must not borrow
        // the hottest neighbour's fuel just because it shares a volume.
        readonly Vector4[] strengths = new Vector4[12];
        readonly List<FireSkin> faces = new List<FireSkin>(1);
        FireVolume volume;
        FireSound sound;
        Bounds region;
        Vector3 wind;
        float heat;
        int count;
        public long VolumeBytes => volume?.Bytes ?? 0;

        public bool Add(Vector3 point, float radius, Vector3 velocity, float strength)
        {
            if (count == sites.Length || strength <= 0 || radius <= 0) return false;
            var area = new Bounds(point, new Vector3(radius*2,radius*.32f,radius*2));
            if (count == 0) region = area;
            else
            {
                area.Encapsulate(region);
                if (area.size.x > 5.2f || area.size.z > 5.2f || area.size.y > 1.8f) return false;
                region = area;
            }
            strengths[count >> 2][count & 3] = strength;
            sites[count++] = new Vector4(point.x,point.y,point.z,radius);
            wind += velocity;
            heat = Mathf.Max(heat,strength);
            return true;
        }

        public void Show(int layer, float height, DynamicFire.Look detail, float dt, Transform emitter = null)
        {
            if (count == 0 || !DynamicFire.Supported) { Dispose(); return; }
            volume ??= new FireVolume();
            volume.Display(null,region,layer,new FireVolume.Blaze { start = region.center, front = region.center,
                rise = Vector3.up, drift = wind/count, size = height, heat = heat, glow = heat, spread = 1, feed = 1,
                sites = sites, count = count, strengths = strengths, adaptive = true },DynamicFire.Detail.Low,detail,dt);
            if (emitter && detail.sound > 0)
            {
                sound ??= new FireSound(emitter.gameObject);
                sound.Play(region.center,height,heat,detail,.86f,dt);
            }
            else sound?.Silence();
            ClearSites();
        }

        /// <summary>Restrict combustion to the specified region of a large moving mesh.</summary>
        public bool Show(Renderer target, Vector3 root, Vector3 top, Vector3 velocity,
            float height, float strength, float charred, DynamicFire.Look detail, float dt)
        {
            if (strength<=0) { Dispose(); return false; }
            var bounds = new Bounds(root,Vector3.one*.14f);
            bounds.Encapsulate(top);
            bounds.Expand(new Vector3(1.32f,.23f,1.32f));
            return Surface(target,bounds,root,top,velocity,height,strength,charred,.86f,detail,dt);
        }

        /// <summary>Drive one complete building mesh from an external fire front. Damage remains with its owner.</summary>
        public bool ShowStructure(Renderer target, Vector3 root, Vector3 top, Vector3 velocity,
            float height, float strength, float charred, float spread, DynamicFire.Look detail, float dt)
        {
            if (!target) { Dispose(); return false; }
            // A whole district shares the front's spatial audio and real-time lights.
            return Surface(target,target.bounds,root,top,velocity,height,strength,charred,spread,detail,dt,true);
        }

        bool Surface(Renderer target, Bounds bounds, Vector3 root, Vector3 top, Vector3 velocity, float height,
            float strength, float charred, float spread, DynamicFire.Look detail, float dt, bool structure = false)
        {
            if (!target || !DynamicFire.Supported || (strength <= 0 && charred <= 0)) { Dispose(); return false; }
            if (faces.Count == 0 || faces[0].target != target)
            {
                Dispose();
                var face = new FireSkin(target,DynamicFire.Surface.Auto);
                if (!face.Valid) { face.Dispose(); return false; }
                faces.Add(face);
            }
            if (!faces[0].Ready) { Dispose(); return false; }
            volume ??= new FireVolume();
            volume.Display(faces,bounds,target.gameObject.layer,new FireVolume.Blaze { start = root, front = top,
                rise = Vector3.up, drift = velocity, size = height, heat = strength, glow = strength, wear = charred,
                spread = spread, feed = 1, structure = structure, adaptive = true },DynamicFire.Detail.Low,detail,dt);
            return true;
        }

        /// <summary>Keep the smoke column while the supporting mesh gives way. No new heat contact.</summary>
        public void Cool(Vector3 point, int layer, float height, float age, Vector3 velocity, DynamicFire.Look detail,
            float dt, Vector4[] timber = null, int count = 0)
        {
            if (volume==null) return;
            float duration=timber!=null?7f:5f;
            if (VolumeBytes==0 || age>=duration) { Dispose();return; }
            if (timber!=null && count>0)
            {
                float progress=Mathf.SmoothStep(0,1,Mathf.Clamp01(age/5.1f));
                float remaining=Mathf.Clamp01(1-age/duration);
                if(age<=dt) volume.Scatter(point,5.1f);
                Fall(.61f*(1-progress),timber,count,remaining);
                return;
            }
            float coal=Mathf.Clamp01(1-age/5f);
            float strength=.49f*Mathf.Clamp01(1-age/3f);
            if (age<=dt) volume.Scatter(point,6.2f);
            // The roof has lost support. Keep a few separate pockets in the fallen wood.
            var radius=height*.24f;
            sites[0]=new Vector4(point.x-.92f*radius,point.y,point.z+.32f*radius,radius);
            sites[1]=new Vector4(point.x+.86f*radius,point.y,point.z+.71f*radius,.83f*radius);
            sites[2]=new Vector4(point.x+.14f*radius,point.y,point.z-.74f*radius,.92f*radius);
            Fall(strength,sites,3,coal);

            void Fall(float strong, Vector4[] hot, int pieces, float embers) =>
                volume.Display(faces,new Bounds(point,Vector3.one*.4f),layer,new FireVolume.Blaze { start = point,
                    front = point, rise = Vector3.up, drift = velocity, size = height, heat = strong, glow = strong,
                    wear = 1, spread = 1, feed = 1, sites = hot, count = pieces, coals = embers, structure = true,
                    adaptive = true },DynamicFire.Detail.Low,detail,dt);
        }

        void ClearSites() { count=0; heat=0; wind=Vector3.zero; }
        public void Dispose()
        {
            ClearSites();
            sound?.Dispose();
            sound = null;
            volume?.Dispose();
            volume = null;
            foreach (var skin in faces) skin.Dispose();
            faces.Clear();
        }
    }
}
