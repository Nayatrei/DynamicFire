using UnityEngine;

namespace Genesis.Flame
{
    [DisallowMultipleComponent, AddComponentMenu("Celestial Cycle/Fire Igniter")]
    public sealed class FireIgniter : MonoBehaviour
    {
        [Tooltip("Collider on the held prop or interaction point. Destructible objects use its collision layer.")]
        [SerializeField] Collider contactCollider;
        [Tooltip("Enable for a held prop with a trigger. Disable to ignite only from an interaction event.")]
        public bool igniteOnContact = true;
        [Min(.01f)] public float radius = .3f;

        public Collider ContactCollider => contactCollider ? contactCollider : GetComponent<Collider>();
        public bool TryIgnite(Vector3 point) => isActiveAndEnabled && radius > 0f && FireTarget.IgniteAround(gameObject, ContactCollider, point, radius);

        // Bind to a grab/activate UnityEvent, a button, or a gameplay interaction.
        public void Ignite() => TryIgnite(transform.position);

        void OnTriggerEnter(Collider other)
        {
            if (igniteOnContact && TryClosestContact(other,transform.position,out var point))
                TryIgnite(point);
        }

        public static bool TryClosestContact(Collider collider,Vector3 point,out Vector3 hit) =>
            FireContactPoint.TryFind(collider,point,out hit);
    }
}
