using System.Collections.Generic;
using UnityEngine;

namespace Genesis.Flame
{
    /// <summary>A scene-local receiver for a game contact, independent of the input device.</summary>
    public abstract class FireTarget : MonoBehaviour
    {
        static readonly List<FireTarget> targets = new List<FireTarget>();

        protected virtual void OnEnable()
        {
            if (!targets.Contains(this)) targets.Add(this);
        }

        protected virtual void OnDisable() => targets.Remove(this);

        public abstract bool TryIgnite(Vector3 contact, float radius, Collider source);

        public abstract float HeatAt(Vector3 point, float reach);

        public static float SampleHeat(GameObject owner, Vector3 point, float reach)
        {
            float heat = 0f;
            foreach (var target in targets)
                if (target && target.isActiveAndEnabled && target.gameObject.scene == owner.scene)
                    heat = Mathf.Max(heat, target.HeatAt(point, reach));
            return heat;
        }

        internal static bool IgniteAround(GameObject owner, Collider source, Vector3 contact, float radius, FireTarget ignore=null)
        {
            bool accepted = false;
            var scene = owner.scene;
            for (int i = targets.Count - 1; i >= 0; --i)
            {
                var target = targets[i];
                if (!target || target == ignore || target.gameObject.scene != scene || !target.isActiveAndEnabled) continue;
                accepted |= target.TryIgnite(contact, radius, source);
            }
            return accepted;
        }
    }
}
