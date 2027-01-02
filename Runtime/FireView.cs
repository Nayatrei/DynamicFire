using System;
using UnityEngine;

namespace Genesis.Flame
{
    // Which cameras can see a fire, and how large it is there. Read once a frame and shared by
    // every fire, so a fire behind the player costs a few plane tests.
    internal static class FireView
    {
        struct Eye
        {
            public Vector3 at;
            public float tangent, tall;
            public int mask;
            public int planes;
        }
        static Camera[] cameras = new Camera[4];
        static Eye[] eyes = new Eye[4];
        static readonly Plane[] frustum = new Plane[6];
        static Plane[] planes = new Plane[24];
        static int count, frame = -1;

        static void Look()
        {
            if (frame == Time.frameCount) return;
            frame = Time.frameCount;
            count = 0;
            int live = Camera.allCamerasCount;
            if (cameras.Length < live) cameras = new Camera[live];
            live = Camera.GetAllCameras(cameras);
            for (int i=0;i<live;i++) Add(cameras[i]);
            Array.Clear(cameras,0,live);
#if UNITY_EDITOR
            // The Scene view keeps its own cameras. A fire framed there has to keep burning too.
            foreach (var view in UnityEditor.SceneView.sceneViews)
                if (view is UnityEditor.SceneView scene && scene.camera) Add(scene.camera);
#endif
        }

        static void Add(Camera camera)
        {
            if (camera.stereoEnabled)
            {
                Add(camera,camera.GetStereoProjectionMatrix(Camera.StereoscopicEye.Left)*camera.GetStereoViewMatrix(Camera.StereoscopicEye.Left));
                Add(camera,camera.GetStereoProjectionMatrix(Camera.StereoscopicEye.Right)*camera.GetStereoViewMatrix(Camera.StereoscopicEye.Right));
            }
            else Add(camera,camera.cullingMatrix);
        }

        static void Add(Camera camera, Matrix4x4 clip)
        {
            if (count == eyes.Length)
            {
                Array.Resize(ref eyes,count*2);
                Array.Resize(ref planes,count*12);
            }
            GeometryUtility.CalculateFrustumPlanes(clip,frustum);
            Array.Copy(frustum,0,planes,count*6,6);
            eyes[count] = new Eye
            {
                at = camera.transform.position, mask = camera.cullingMask, planes = count*6,
                tangent = Mathf.Tan(camera.fieldOfView*.5f*Mathf.Deg2Rad),
                tall = camera.orthographic ? camera.orthographicSize : 0
            };
            count++;
        }

        // Share of the picture's height that a flame of this height takes up. Zero when nobody sees it.
        internal static float Cover(Bounds area, int layer, float height)
        {
            Look();
            // No enabled camera usually means that a script renders by hand.
            if (count == 0) return 1;
            float cover = 0;
            for (int i=0;i<count;i++)
            {
                ref var eye = ref eyes[i];
                if ((eye.mask & 1<<layer) == 0) continue;
                Array.Copy(planes,eye.planes,frustum,0,6);
                if (!GeometryUtility.TestPlanesAABB(frustum,area)) continue;
                float half = eye.tall > 0 ? eye.tall : eye.tangent*Mathf.Sqrt(area.SqrDistance(eye.at));
                cover = Mathf.Max(cover,height/Mathf.Max(.001f,2*half));
            }
            return Mathf.Min(1,cover);
        }

        // Relative height as LODGroup measures it, from the camera that sees the group largest.
        internal static float GroupHeight(Vector3 at, float size, Camera only)
        {
            if (only) return Size(only.transform.position,Mathf.Tan(only.fieldOfView*.5f*Mathf.Deg2Rad),
                only.orthographic ? only.orthographicSize : 0,at,size);
            Look();
            float height = count == 0 ? 1 : 0;
            for (int i=0;i<count;i++) height = Mathf.Max(height,Size(eyes[i].at,eyes[i].tangent,eyes[i].tall,at,size));
            return height;
        }

        static float Size(Vector3 eye, float tangent, float tall, Vector3 at, float size) =>
            size*.5f/Mathf.Max(.001f,tall > 0 ? tall : tangent*Vector3.Distance(eye,at))*QualitySettings.lodBias;
    }
}
