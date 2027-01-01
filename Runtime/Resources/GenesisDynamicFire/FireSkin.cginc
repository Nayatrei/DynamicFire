#include "UnityCG.cginc"
sampler2D _FireMask;
float4 _FuelType, _MaskUV, _Ignition, _Head, _Burn;
float _ClipAt;

void respectCutout(float2 uv)
{
    if (_ClipAt > 0)
        clip(tex2D(_FireMask,uv * _MaskUV.xy+_MaskUV.zw).a - _ClipAt);
}

// Positive on the burnt side. Keep the new front alive on wind-driven surfaces.
float burnDistance(float3 world)
{
    return max(_Ignition.w-length(world-_Ignition.xyz),
               _Head.w-length(world-_Head.xyz)) / max(.01,_Head.w);
}
