using NUnit.Framework;
using Fuel = Genesis.Flame.DynamicFire.Surface;

namespace Genesis.Flame.Tests
{
    public sealed class MaterialNameTests
    {
        [TestCase("Oak_Planks",Fuel.Wood)]
        [TestCase("OakTable",Fuel.Wood)]
        [TestCase("M_Plywood_02",Fuel.Wood)]
        [TestCase("통나무",Fuel.Wood)]
        [TestCase("나무상자",Fuel.Wood)]
        [TestCase("Oak_Leaves",Fuel.Leaves)]
        [TestCase("Cotton Cloth",Fuel.Fabric)]
        [TestCase("Wallpaper",Fuel.Fabric)]
        [TestCase("engine-oil",Fuel.Oil)]
        [TestCase("BrickWall",Fuel.Stone)]
        [TestCase("Limestone",Fuel.Stone)]
        [TestCase("Cast_Iron",Fuel.Metal)]
        [TestCase("stainlesssteel",Fuel.Metal)]
        public void AWordNamesTheFuel(string label, Fuel fuel) =>
            Assert.That(FireSkin.DetectLabel(label),Is.EqualTo(fuel));

        // Each of these holds a fuel's name inside another word.
        [TestCase("Environment_Props")]
        [TestCase("Soil_Ground")]
        [TestCase("Aluminum_Foil")]
        [TestCase("Wizard_Cloak")]
        [TestCase("Rocket_Body")]
        [TestCase("Pitchfork")]
        [TestCase("Toilet")]
        [TestCase("Lit")]
        [TestCase("")]
        [TestCase(null)]
        public void AFuelInsideAnotherWordIsIgnored(string label) =>
            Assert.That(FireSkin.DetectLabel(label),Is.EqualTo(Fuel.Auto));
    }
}
