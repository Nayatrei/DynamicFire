using NUnit.Framework;
using UnityEngine;
using Fuel = Genesis.Flame.FireSpread.Fuel;

namespace Genesis.Flame.Tests
{
    public sealed class FireSpreadTests
    {
        static FireSpread Map(int width, int depth, Fuel fuel, int seed = 7)
        {
            var map = new FireSpread(Vector3.zero,width,depth,1f,seed);
            for (int i=0;i<map.Count;i++) map.Set(i,fuel,0f);
            return map;
        }

        static void Run(FireSpread map, int steps, Vector3 wind)
        {
            for (int i=0;i<steps;i++) map.Step(.1f,wind,0f,1f);
        }

        // The example in the README, on many patches of ground.
        [Test]
        public void AGapInTheFuelStopsTheFront()
        {
            for (int seed=0;seed<200;seed++)
            {
                var map = Map(12,1,Fuel.Brush,seed);
                map.Set(6,Fuel.None,0f);
                map.Ignite(0,0f);
                Run(map,120,Vector3.right);
                Assert.That(map[5].wear,Is.GreaterThan(0f),"seed "+seed);
                Assert.That(map[7].wear,Is.Zero,"seed "+seed);
            }
        }

        [Test]
        public void TheFrontMovesOneCellAStepAtMost()
        {
            var map = Map(20,1,Fuel.Brush);
            map.Ignite(0,0f);
            int front = 0;
            for (int step=0;step<200;step++)
            {
                map.Step(.1f,Vector3.right,0f,1f);
                int reach = front;
                for (int i=0;i<map.Count;i++) if (map[i].Lit || map[i].wear > 0) reach = Mathf.Max(reach,i);
                Assert.That(reach-front,Is.LessThanOrEqualTo(1));
                front = reach;
            }
            Assert.That(front,Is.EqualTo(map.Count-1));
        }

        [Test]
        public void TheSameSeedBurnsTheSameWay()
        {
            FireSpread a = Map(15,15,Fuel.Wood,31), b = Map(15,15,Fuel.Wood,31);
            a.Ignite(112,0f); b.Ignite(112,0f);
            Run(a,150,Vector3.right); Run(b,150,Vector3.right);
            for (int i=0;i<a.Count;i++) Assert.That(a[i].wear,Is.EqualTo(b[i].wear));
        }

        [Test]
        public void ALittleWaterDoesNotPutOutABurningCell()
        {
            var map = Map(1,1,Fuel.Wood);
            map.Ignite(0,0f);
            Assert.That(map.Wet(map.Position(0),.2f,.01f),Is.Zero);
            Assert.That(map[0].Lit,Is.True);
            Run(map,20,Vector3.zero);
            Assert.That(map[0].Lit,Is.True);
        }

        [Test]
        public void WaterAddsUpUntilTheCellGoesOut()
        {
            var map = Map(1,1,Fuel.Wood);
            map.Ignite(0,0f);
            int spray = 0, quenched = 0;
            while (quenched == 0 && spray < 20) { quenched = map.Wet(map.Position(0),.2f,.05f); spray++; }
            Assert.That(quenched,Is.EqualTo(1));
            Assert.That(spray*.05f,Is.EqualTo(FireSpread.Douse).Within(.051f));
            Assert.That(map.Active,Is.Zero);
            Run(map,50,Vector3.zero);
            Assert.That(map[0].Lit,Is.False);
        }

        [Test]
        public void ASoakedPatchHoldsTheFront()
        {
            var map = Map(12,1,Fuel.Brush);
            map.Wet(map.Position(6),.2f,1f);
            map.Ignite(0,0f);
            Run(map,40,Vector3.right);
            Assert.That(map[5].wear,Is.GreaterThan(0f));
            Assert.That(map[6].wear,Is.Zero);
        }
    }
}
