#include "UnityCG.cginc"

// 1 in clear air and 0 where the scene's fog has swallowed everything.
float airAt(float3 world)
{
    #if defined(FOG_LINEAR) || defined(FOG_EXP) || defined(FOG_EXP2)
        UNITY_CALC_FOG_FACTOR_RAW(-mul(UNITY_MATRIX_V,float4(world,1)).z);
        return saturate(unityFogFactor);
    #else
        return 1;
    #endif
}
