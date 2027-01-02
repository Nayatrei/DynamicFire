Shader "Hidden/GenesisDynamicFire/FireAsh"
{
    SubShader
    {
        Tags { "Queue"="Transparent-45" "RenderType"="Transparent" "DisableBatching"="True" }
        Pass
        {
            Cull Off ZWrite Off ZTest LEqual Offset -1,-1
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireAir.cginc"
            sampler3D _Pattern;
            sampler2D _BurnMap;
            float4 _Look, _Tint, _BurnMap_TexelSize;
            float _Clock;
            struct Ground { float4 vertex:POSITION; float2 uv:TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 pos:SV_POSITION; float3 world:TEXCOORD0; float2 uv:TEXCOORD1; UNITY_VERTEX_OUTPUT_STEREO };
            Varyings vert(Ground v)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.world=v.vertex.xyz; o.pos=UnityWorldToClipPos(o.world); o.uv=v.uv;
                return o;
            }
            float4 frag(Varyings i):SV_Target
            {
                float4 vein=tex3D(_Pattern,i.world*.13);
                float4 fleck=tex3D(_Pattern,i.world*.88+vein.zxy*.14);
                float4 grit=tex3D(_Pattern,i.world*3.11+fleck.xyz*.18);
                // From far away the repeats of the fine noise are a few pixels wide and show as a grid. Fade them out.
                float2 far=saturate((length(fwidth(i.world))*float2(.88,3.11)-.04)*7);
                fleck=lerp(fleck,.5,far.x);
                grit=lerp(grit,.5,far.y);
                float2 torn=(vein.rg-.5)*1.15+(fleck.gb-.5)*.38;
                float4 bed=tex2D(_BurnMap,i.uv+torn*_BurnMap_TexelSize.xy);
                clip(bed.r+bed.g+bed.b-.01);
                float fuel=bed.g*1.09+bed.b*.34+vein.g*.71+fleck.x*.37-.68;
                float amount=smoothstep(.06,.66,fuel);
                float ember=pow(saturate(.42*grit.g+.31*fleck.b+.27*vein.r),6)*2.5;
                float lively=bed.x*(.048+ember*1.1+.038*sin(_Clock*7+fleck.b*16));
                float soot=saturate(.56*vein.z+.32*fleck.x+.19*grit.b);
                float3 c=lerp(float3(.009,.006,.005),float3(.076,.058,.047),soot*soot);
                c+=_Tint.rgb*float3(2.6,.48,.032)*lively*_Look.z;
                c=lerp(unity_FogColor.rgb,c,airAt(i.world));
                return float4(c,saturate(max(bed.r*.61,amount*_Look.w*(.96-.16*grit.x-.19*vein.z))));
            }
            ENDHLSL
        }
    }
}
