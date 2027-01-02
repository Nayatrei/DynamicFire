using System;
using UnityEngine;

namespace Genesis.Flame
{
    /// <summary>Finite ground and roof fuel. The host supplies its surface samples and a fixed tick.
    /// Heat is gathered before ignition so a front advances at most one cell per tick.</summary>
    public sealed class FireSpread
    {
        public enum Fuel : byte { None, Brush, Wood, Roof }

        public struct Cell
        {
            public Fuel fuel;
            public float ground, damp, resistance;
            public float heat, wear, wet, glow;
            public bool Lit => heat >= 1f && wear < 1f && fuel != Fuel.None;
        }

        /// <summary>Water a burning cell takes before it goes out.</summary>
        public const float Douse = .3f;

        public int Width { get; }
        public int Depth { get; }
        public int Active { get; private set; }
        public bool Settled { get; private set; } = true;
        public readonly float spacing;
        public readonly Vector3 corner;
        readonly Cell[] cells;
        readonly float[] incoming;
        readonly float[] gain = new float[8];
        static readonly int[] X = { -1, 1, 0, 0, -1, 1, -1, 1 };
        static readonly int[] Z = { 0, 0, -1, 1, -1, -1, 1, 1 };
        readonly int[] offsets = new int[8];
        public int Seed { get; private set; }
        public int Count => cells.Length;
        public ref readonly Cell this[int i] => ref cells[i];

        public FireSpread(Vector3 origin, int width, int depth, float spacing, int seed)
        {
            if (width < 1 || depth < 1 || !(spacing > 0)) throw new ArgumentOutOfRangeException();
            Width = width; Depth = depth;
            this.spacing = spacing; Seed = seed; corner = origin;
            cells = new Cell[checked(width * depth)];
            incoming = new float[cells.Length];
            for (int k=0;k<8;k++) offsets[k] = X[k]+width*Z[k];
        }

        public int Index(Vector3 p)
        {
            int x = Mathf.FloorToInt((p.x-corner.x)/spacing), z = Mathf.FloorToInt((p.z-corner.z)/spacing);
            return x < 0 || x >= Width || z < 0 || z >= Depth ? -1 : x + Width*z;
        }

        public Vector3 Position(int i) => new Vector3(corner.x + (i%Width+.5f)*spacing,
            cells[i].ground, corner.z + (i/Width+.5f)*spacing);

        // Stable per patch. Neither frame rate nor the game's random stream controls the burn.
        static float Grain(int key)
        {
            uint x = (uint)key;
            x ^= x >> 16; x *= 0x7feb352d; x ^= x >> 15; x *= 0x846ca68b; x ^= x >> 16;
            return (x & 65535) / 65535f;
        }

        /// <summary>Lay out one surface before play. Reset retains this map.</summary>
        public void Set(int index, Fuel fuel, float ground, float damp = 0)
        {
            if (cells[index].Lit) Active--;
            float grain = Grain(unchecked(index + 1891*Seed));
            cells[index] = new Cell { fuel=fuel, ground=ground, damp=Mathf.Clamp01(damp), resistance=.63f+.85f*grain };
        }

        public void Reset(int? newSeed = null)
        {
            bool change=newSeed.HasValue && newSeed.Value!=Seed;
            if(change) Seed=newSeed.Value;
            for (int i=0;i<Count;i++)
            {
                ref var c = ref cells[i];
                if (change) c.resistance=.63f+.85f*Grain(unchecked(i + 1891*Seed));
                c.heat = c.wear = c.glow = c.wet = 0;
            }
            Active = 0; Settled = true;
        }

        public bool Ignite(int i, float wetness)
        {
            if (i < 0 || i >= Count) return false;
            ref var c = ref cells[i];
            if (c.fuel==Fuel.None || c.wear>=1 || c.Lit || Moisture(c,wetness)>=.76f) return false;
            c.heat=1;
            Active++; Settled=false;
            return true;
        }

        /// <summary>Add water around a point. Amounts add up: a burning cell goes out once it has taken
        /// <see cref="Douse"/>, and less only slows it. At .76 and above nothing can light until it dries.
        /// Returns how many cells went out.</summary>
        public int Wet(Vector3 point, float radius, float amount)
        {
            if (radius<=0 || amount<=0) return 0;
            int quenched=0;
            for (int i=0;i<Count;i++)
            {
                ref var c = ref cells[i];
                if (c.fuel==Fuel.None) continue;
                var delta=Position(i)-point;
                float dx=Mathf.Max(0,Mathf.Abs(delta.x)-spacing*.5f);
                float dz=Mathf.Max(0,Mathf.Abs(delta.z)-spacing*.5f);
                if (dx*dx+dz*dz>radius*radius) continue;
                float water=Mathf.Clamp01(amount);
                c.wet=Mathf.Min(1,c.wet+water);
                if (c.Lit)
                {
                    if (c.wet>=Douse) { c.heat=1-c.wet; Active--; quenched++; }
                }
                else c.heat *= 1-water;
                Settled=false;
            }
            return quenched;
        }

        static float Moisture(in Cell c,float weather) => Mathf.Max(c.wet, c.damp+(1-c.damp)*Mathf.Clamp01(weather));

        /// <summary>Wind points downwind in world XZ. Cleared and saturated cells cannot conduct diagonally.</summary>
        public void Step(float dt, Vector3 wind, float wetness, float rate)
        {
            if (Settled || dt<=0 || dt>.25f) return;
            for (int k=0;k<8;k++)
            {
                float length = k<4 ? 1 : .7071f;
                float draft = Mathf.Clamp((wind.x*X[k]+wind.z*Z[k])*length,-1,1);
                gain[k] = (1f+draft*(draft<0?.78f:1.35f))*length;
            }
            Array.Clear(incoming,0,Count);
            for (int i=0;i<Count;i++)
            {
                ref var hot = ref cells[i];
                if (!hot.Lit || Moisture(hot,wetness)>=.76f) continue;
                float strength = (hot.fuel==Fuel.Brush ? .84f : 1.32f)*Mathf.Clamp01((1-hot.wear)*4);
                int x=i%Width, z=i/Width;
                for (int k=0;k<8;k++)
                {
                    if ((uint)(x+X[k]) >= Width || (uint)(z+Z[k]) >= Depth) continue;
                    int j=i+offsets[k];
                    ref var to=ref cells[j];
                    if (to.fuel==Fuel.None || to.Lit || to.wear>=1 || Mathf.Abs(to.ground-hot.ground)>spacing*1.45f) continue;
                    if (k>=4)
                    {
                        ref var side=ref cells[i+X[k]];
                        ref var end=ref cells[i+Width*Z[k]];
                        if (side.fuel==Fuel.None || end.fuel==Fuel.None || side.wear>=1 || end.wear>=1 ||
                            Moisture(side,wetness)>=.76f || Moisture(end,wetness)>=.76f) continue;
                    }
                    incoming[j] += strength*gain[k];
                }
            }

            Active=0; Settled=true;
            for (int i=0;i<Count;i++)
            {
                ref var c=ref cells[i];
                if (c.fuel==Fuel.None) continue;
                float water=Moisture(c,wetness);
                c.wet=Mathf.Max(0,c.wet-dt*.025f);
                if (water>=.76f || c.wear>=1) c.heat=0;
                else if (c.Lit)
                {
                    float duration=c.fuel==Fuel.Brush?2.8f:c.fuel==Fuel.Wood?10f:15f;
                    c.wear=Mathf.Min(1,c.wear+dt*(1-water*.5f)/duration);
                    if(c.wear>=1)c.heat=0;
                }
                else
                {
                    float exposure=Mathf.Sqrt(incoming[i]);
                    float dry=1-water;
                    float speed=c.fuel==Fuel.Brush?2.3f:c.fuel==Fuel.Wood?1.04f:1.42f;
                    float net=exposure*dry*dry*speed*Mathf.Max(0,rate)/(spacing*c.resistance)-.22f-water*.63f;
                    c.heat=Mathf.Clamp01(c.heat+net*dt);
                }
                if (c.Lit) Active++;
                c.glow=Mathf.MoveTowards(c.glow,c.Lit?1:0,dt*(c.Lit?3.3f:.43f));
                if (c.heat>0 || c.wet>0 || c.glow>0) Settled=false;
            }
        }
    }
}
