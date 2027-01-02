using System;
using UnityEngine;

namespace Genesis.Flame.Samples
{
    /// <summary>Reads the six oak logs in HearthLogs.bytes and the way they lie on each other.</summary>
    static class OakLogs
    {
        const int Magic = 0x53474F4C; // "LOGS"

        public static Mesh[] Read(byte[] data, out Pose[] poses)
        {
            int at = 0;
            int Int() { int value = BitConverter.ToInt32(data, at); at += 4; return value; }
            float Float() { float value = BitConverter.ToSingle(data, at); at += 4; return value; }
            float Unit() { float value = BitConverter.ToUInt16(data, at) / 65535f; at += 2; return value; }
            float Signed() => (sbyte)data[at++] / 127f;
            Vector3 Vector() => new Vector3(Float(), Float(), Float());

            if (Int() != Magic || Int() != 1) throw new FormatException("HearthLogs is not a version 1 log file.");
            var meshes = new Mesh[Int()];
            poses = new Pose[meshes.Length];
            for (int i = 0; i < meshes.Length; i++)
            {
                int vertices = Int(), corners = Int();
                poses[i] = new Pose(Vector(), new Quaternion(Float(), Float(), Float(), Float()).normalized);
                Vector3 low = Vector(), size = Vector() - low;
                var position = new Vector3[vertices];
                var normal = new Vector3[vertices];
                var tangent = new Vector4[vertices];
                var uv = new Vector2[vertices];
                var triangles = new int[corners];
                for (int v = 0; v < vertices; v++) position[v] = low + Vector3.Scale(size, new Vector3(Unit(), Unit(), Unit()));
                for (int v = 0; v < vertices; v++) normal[v] = new Vector3(Signed(), Signed(), Signed()).normalized;
                for (int v = 0; v < vertices; v++) tangent[v] = new Vector4(Signed(), Signed(), Signed(), Signed());
                for (int v = 0; v < vertices; v++) uv[v] = new Vector2(Unit(), Unit());
                for (int t = 0; t < corners; t++, at += 2) triangles[t] = BitConverter.ToUInt16(data, at);
                meshes[i] = new Mesh { name = "Oak log " + (i + 1), vertices = position, normals = normal, tangents = tangent, uv = uv, triangles = triangles };
                meshes[i].RecalculateBounds();
            }
            return meshes;
        }
    }
}
