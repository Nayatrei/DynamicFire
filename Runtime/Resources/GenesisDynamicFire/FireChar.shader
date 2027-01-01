Shader "Hidden/GenesisDynamicFire/FireChar"
{
    Properties
    {
        _FireMask("Opacity", 2D) = "white" {}
        [HideInInspector] _Pattern ("Char and embers", 3D) = "" {}
    }
    SubShader
    {
        Tags { "Queue"="Transparent-40" "RenderType"="Transparent" }
        Pass
        {
            Cull Off ZWrite Off ZTest LEqual Offset -1,-1
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #include "FireSkin.cginc"

            sampler3D _Pattern;
            CBUFFER_START(UnityPerMaterial)
                float4 _Look, _FireTint;
                float _FlowTime, _Coals;
            CBUFFER_END
            float _CutFace;
            struct Screen
            {
                float4 position : SV_POSITION;
                float3 world : TEXCOORD0;
                float3 anchor : TEXCOORD1;
                float2 uv : TEXCOORD2;
            };
            Screen vert(float4 vertex : POSITION, float2 uv : TEXCOORD0)
            {
                Screen o;
                o.position = UnityObjectToClipPos(vertex);
                o.world = mul(unity_ObjectToWorld,vertex).xyz;
                // Grain stays pinned when a body rotates or the deck moves.
                o.anchor = vertex.xyz * float3(length(unity_ObjectToWorld._m00_m10_m20),
                                                length(unity_ObjectToWorld._m01_m11_m21),
                                                length(unity_ObjectToWorld._m02_m12_m22));
                o.uv = uv;
                return o;
            }
            float4 frag(Screen i) : SV_Target
            {
                respectCutout(i.uv);
                float3 p = i.anchor / max(.03,_Head.w*7.4);
                float4 knots = tex3D(_Pattern,p*1.43);
                float4 split = tex3D(_Pattern,p*.627+knots.xzy*.158);
                float3 streak = p*float3(10.3,lerp(9.4,2.86,_FuelType.z),9.1)+knots.xyz*.41+split.zxy*.22;
                float4 ash = tex3D(_Pattern,streak);
                float pores = tex3D(_Pattern,streak*3.37).r;
                float edge = burnDistance(i.world) + (knots.r-.5)*1.29 + (ash.b-.5)*.35;
                float burn = saturate(_Burn.y*3.5) * smoothstep(-.84,.2,edge);
                burn = lerp(burn,1,saturate(_Coals*4));
                clip(burn-.004);
                float grain = ash.r*.54 + pores*.23 + knots.g*.23;
                float black = saturate(_FuelType.x*_Burn.z*(1.25-.64*grain));
                float3 coal = float3(.044,.032,.026)*grain*grain + .003;
                float phase = _FlowTime*4.5 + knots.g*16;
                float ember = smoothstep(.63,.78,ash.g*.52 + knots.z*.24 + pores*.24 + sin(phase)*.08);
                float band = saturate(1-abs(edge-.2)*1.6);
                float fire = (band*(.06+.27*grain*ash.r)+ember*(.62+.3*sin(phase*2.13)))*_Burn.x*_Look.w;
                // The fracture plane is hotter. Break up its advancing red seams with
                // fine grain fixed to the moving piece, not the world-space smoke.
                float rift = 1-smoothstep(.009,.058,abs(ash.g*.60+knots.r*.25+pores*.15-.55));
                float remnant = _Coals*_FuelType.x*(.085+.915*_CutFace)*(.85+.15*sin(phase*1.7));
                float pocket = smoothstep(.31,.68,split.g*.68+knots.a*.32);
                fire = fire*(1-saturate(_Coals*4)) + remnant*(.045*grain+pocket*(rift*1.32+ember*2.04))*_Look.w;
                float3 light = _FireTint.rgb*float3(2.32,.3,.035)*fire;
                return float4(coal+light,burn*max(black,saturate(fire)));
            }
            ENDHLSL
        }
    }
}
