Shader "Hidden/GenesisDynamicFire/FireSource"
{
    Properties
    {
        _FireMask("Opacity", 2D) = "white" {}
        [HideInInspector] _Pattern ("Thermal eddies", 3D) = "" {}
    }
    SubShader
    {
        Pass
        {
            Cull Off ZTest Always ZWrite Off ColorMask 0
            HLSLPROGRAM
            #pragma target 5.0
            #pragma vertex vert
            #pragma fragment frag
            #include "FireSkin.cginc"

            float4 _Grid, _Lower, _Extent;
            float _GenesisDynamicFireProjection, _FlowTime, _HeatYield;
            sampler3D _Pattern;
            RWTexture3D<uint> _FuelVolume : register(u1);
            struct Screen { float4 position : SV_POSITION; float3 world : TEXCOORD0; float2 uv : TEXCOORD1; float3 normal : TEXCOORD2; };
            Screen vert(float4 vertex : POSITION, float2 uv : TEXCOORD0, float3 normal : NORMAL)
            {
                Screen o;
                o.world = mul(unity_ObjectToWorld,vertex).xyz;
                float3 q = (o.world-_Lower.xyz)/_Extent.xyz;
                float2 plane = _GenesisDynamicFireProjection<.5 ? q.xy : _GenesisDynamicFireProjection<1.5 ? q.zy : q.xz;
                o.position = float4(plane*2-1,.5,1);
                o.uv = uv;
                o.normal = UnityObjectToWorldNormal(normal);
                return o;
            }

            float4 frag(Screen i) : SV_Target
            {
                respectCutout(i.uv);
                float3 q = (i.world-_Lower.xyz)/_Extent.xyz;
                if (any(q<0) || any(q>=1)) discard;
                float active = smoothstep(-.05,.36,burnDistance(i.world));
                if (active>.01)
                {
                    uint weight = (uint)(65534 * active * _HeatYield);
                    uint soot = (uint)round(_FuelType.y*128);
                    InterlockedMax(_FuelVolume[(uint3)(q*_Grid.xyz)],(weight<<16)|soot);
                    // Gas escapes the open side of an upright face before it rolls up.
                    // Only real lit triangles can feed a jet. Horizontal decks stay flat.
                    if (dot(i.normal.xz,i.normal.xz) > .45)
                    {
                        float3 p = (q-.5)*_Extent.xyz / _Burn.w;
                        float4 pulse = tex3Dlod(_Pattern,float4(p*.51-float3(-.06,.19,.067)*_FlowTime,0));
                        float jet = smoothstep(.32,.73,pulse.x*.68+pulse.z*.32);
                        float3 lift = float3(i.normal.x,.42+(pulse.w-.5),i.normal.z);
                        float3 reach = lift*((.046+.174*jet)*_Burn.w*_HeatYield)/_Extent.xyz;
                        [unroll]
                        for (int k=1;k<=4;++k)
                        {
                            float3 tip = q+reach*(k*.25);
                            if (all(tip>0) && all(tip<1))
                            {
                                uint energy = (uint)(weight*(.42+.58*jet)*(1-k*.056));
                                InterlockedMax(_FuelVolume[(uint3)(tip*_Grid.xyz)],(energy<<16)|soot);
                            }
                        }
                    }
                }
                return 0;
            }
            ENDHLSL
        }
    }
}
