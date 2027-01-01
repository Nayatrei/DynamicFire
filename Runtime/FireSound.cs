using System;
using System.Threading.Tasks;
using UnityEngine;

namespace Genesis.Flame
{
    // Only two shared, procedurally made mono loops. The short transients are mixed separately
    // so a hot metal sheet and dry timber don't have the same sound.
    internal sealed class FireSound : IDisposable
    {
        const int Rate = 24000;
        static readonly Unity.Profiling.ProfilerMarker AudioMarker = new Unity.Profiling.ProfilerMarker("Genesis.DynamicFire.Audio");
        static int users;
        static AudioClip air, pops;
        static Task<(float[] air, float[] pops)> pending;
        readonly GameObject foot;
        readonly int variation;
        AudioSource bed, wood;
        Light glow;
        float phase, level;

        internal FireSound(GameObject owner)
        {
            variation = users++;
            foot = new GameObject("Dynamic Fire • light and sound") {hideFlags = HideFlags.HideAndDontSave};
            foot.transform.SetParent(owner.transform,false);
            phase = .97f*variation;
        }

        // Do the sample synthesis once, away from the first ignition frame. Unity objects
        // and the audio API always stay on the main thread.
        static float[] Samples(bool crackle)
        {
            int n = (crackle ? 11 : 7)*Rate;
            var wave = new float[n];
            uint seed = crackle ? 121u : 203u;
            float Unit()
            {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                return (seed & 0xffffff) * (1f/16777216);
            }
            float Noise() => Unit()*2-1;
            if (crackle)
            {
                for (int k=0;k<184;k++)
                {
                    int at = (int)(Unit()*n);
                    float amp = .035f+.50f*(float)Math.Pow(Unit(),4);
                    float damp = .989f + .008f*Noise();
                    float step = .21f+.16f*Noise();
                    for (int j=0;j<1050;j++)
                    {
                        int index = (at+j)%n;
                        wave[index] += amp*(.79f*Noise() + .47f*(float)Math.Sin(step*j));
                        amp *= damp;
                    }
                }
            }
            else
            {
                float bass = 0, middle = 0, low = 0, deep = 0, swell = 0, gust = 0;
                for (int i=0;i<n;i++)
                {
                    float sample = Noise();
                    middle += (sample-middle)*.21f;
                    bass += (middle-bass)*.067f;
                    low += (bass-low)*.039f;
                    deep += (low-deep)*.014f;
                    swell += (Noise()-swell)*.0012f;
                    gust += (swell-gust)*.00092f;
                    float airFlow = Math.Clamp(.93f+24*gust,.38f,1.54f);
                    float roar = 1.94f*(low-deep)+.49f*bass+.12f*middle;
                    wave[i] = roar*airFlow*Math.Min(1f,Math.Min(i,n-1-i)/750f);
                }
            }
            for (int j=0;j<n;j++) wave[j] = Math.Clamp(wave[j],-.96f,.96f);
            return wave;
        }

        static AudioClip Loop(float[] wave, string label)
        {
            var loop = AudioClip.Create("Dynamic Fire • "+label,wave.Length,1,Rate,false);
            loop.hideFlags = HideFlags.HideAndDontSave;
            loop.SetData(wave,0);
            return loop;
        }

        AudioSource Emitter(AudioClip clip, float pitch)
        {
            var a = foot.AddComponent<AudioSource>();
            a.clip = clip;
            a.volume = 0;
            a.playOnAwake = false;
            a.loop = true;
            a.dopplerLevel = 0;
            a.spatialBlend = 1;
            a.pitch = pitch;
            a.timeSamples = (variation*24137)%clip.samples;
            a.Play();
            return a;
        }

        internal void Play(Vector3 point, float height, float heat, DynamicFire.Look look, float noise, float dt)
        {
            using var marker = AudioMarker.Auto();
            phase += dt;
            var source = point + Vector3.up*(height*.21f);
            // The flame front can jump from the standing face to a falling piece in one tick.
            foot.transform.position = bed || glow ?
                Vector3.Lerp(foot.transform.position,source,1f-Mathf.Exp(-dt*11f)) : source;
            float swell = .72f+.28f*Mathf.PerlinNoise(phase*3.86f,13f) +.086f*Mathf.Sin(phase*23.2f);
            if (look.light>0 && !glow)
            {
                glow = foot.AddComponent<Light>();
                glow.type = LightType.Point;
                glow.shadows = LightShadows.None;
            }
            if (glow)
            {
                glow.enabled = look.light>0;
                glow.color = new Color(1,.565f,.213f) * look.tint;
                glow.range = Mathf.Clamp(height*2.45f,.6f,10f);
                glow.intensity = heat*look.light*Mathf.Clamp(height*height*2.18f,.36f,25f)*swell;
            }
            if (look.sound>0 && !bed)
            {
                if (!air)
                {
                    pending ??= Task.Run(() => (Samples(false),Samples(true)));
                    if (!pending.IsCompleted) return;
                    var wave = pending.GetAwaiter().GetResult();
                    pending = null;
                    air = Loop(wave.air,"breath");
                    pops = Loop(wave.pops,"wood");
                }
                bed = Emitter(air,.91f+.06f*(variation%4));
                wood = Emitter(pops,.95f+.07f*(variation%3));
            }
            if (!bed) return;
            level = Mathf.MoveTowards(level,heat,7f*dt);
            bed.minDistance = wood.minDistance = Mathf.Clamp(height*.76f,.5f,3.2f);
            bed.maxDistance = wood.maxDistance = Mathf.Max(7,height*9);
            bed.volume = look.sound*level*swell;
            wood.volume = Mathf.Min(1,look.sound*level*noise*look.crackle*1.41f);
        }

        internal void Silence()
        {
            if (glow) glow.enabled = false;
            if (bed) bed.volume = wood.volume = 0;
            level = 0;
        }

        public void Dispose()
        {
            if (bed) { bed.Stop(); wood.Stop(); }
            if (foot) foot.SetActive(false);
            FireVolume.Free(foot);
            if (--users != 0) return;
            FireVolume.Free(air); FireVolume.Free(pops);
            air = pops = null;
            pending = null;
        }
    }
}
