using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.RenderGraphModule;
using UnityEngine.Rendering.Universal;

namespace Genesis.Flame
{
    // The flame has to know how far away the surface behind it is. Without that it burns through
    // solid objects and breaks off in teeth where they come forward. A pass that draws nothing but
    // names depth as its input makes URP copy the depth before transparents, for this camera and
    // this frame, whatever the pipeline asset, the camera and the renderer are set to.
    internal sealed class FireDepth : ScriptableRenderPass
    {
        static FireDepth pass;
        static int wanted = -2;
        internal static bool Enabled = true;

        internal static void Open()
        {
            pass = new FireDepth { renderPassEvent = RenderPassEvent.BeforeRenderingTransparents };
            pass.ConfigureInput(ScriptableRenderPassInput.Depth);
            RenderPipelineManager.beginCameraRendering += Ask;
        }

        internal static void Close()
        {
            RenderPipelineManager.beginCameraRendering -= Ask;
            pass = null;
        }

        // Something that reads depth is drawn in this frame.
        internal static void Want() => wanted = Time.frameCount;

        static void Ask(ScriptableRenderContext context, Camera camera)
        {
            if (!Enabled || Application.isPlaying && wanted < Time.frameCount-1) return;
            if (!(GraphicsSettings.currentRenderPipeline is UniversalRenderPipelineAsset asset)) return;
            var renderer = camera.cameraType != CameraType.SceneView &&
                camera.TryGetComponent<UniversalAdditionalCameraData>(out var data) ? data.scriptableRenderer : null;
            (renderer ?? asset.scriptableRenderer)?.EnqueuePass(pass);
        }

        public override void RecordRenderGraph(RenderGraph renderGraph, ContextContainer frameData) { }
    }
}
