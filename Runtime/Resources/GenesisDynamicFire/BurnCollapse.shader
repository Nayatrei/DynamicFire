Shader "Hidden/GenesisDynamicFire/BurnCollapse"
{
    Properties
    {
        [HideInInspector] _Wood ("Wood under ash", 2D) = "gray" {}
    }
    SubShader
    {
        Tags { "RenderType"="Transparent" "Queue"="Transparent-46" "DisableBatching"="True" }
        Pass
        {
            Cull Off ZWrite On ZTest LEqual
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "UnityCG.cginc"

            float4 _Fall, _Split;
            sampler3D _Pattern;
            sampler2D _Wood;
            struct Beam { float4 vertex:POSITION; float3 normal:NORMAL; float2 uv:TEXCOORD0; float4 beam:TEXCOORD2; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings
            {
                float4 pos:SV_POSITION;
                float3 grain:TEXCOORD0;
                float3 normal:TEXCOORD1;
                float side:TEXCOORD2;
                UNITY_FOG_COORDS(3)
                float4 timber:TEXCOORD4;
                float2 uv:TEXCOORD5;
                UNITY_VERTEX_OUTPUT_STEREO
            };
            Varyings vert(Beam b)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(b);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                float4 v=b.vertex;
                float3 p=mul(unity_ObjectToWorld,v).xyz;
                o.grain=v.xyz*float3(length(unity_ObjectToWorld._m00_m10_m20),
                                     length(unity_ObjectToWorld._m01_m11_m21),
                                     length(unity_ObjectToWorld._m02_m12_m22));
                o.normal=UnityObjectToWorldNormal(b.normal);
                o.timber=b.beam;
                o.uv=b.uv;
                o.side=dot(_Split,v);
                o.pos=UnityWorldToClipPos(p);
                UNITY_TRANSFER_FOG(o,o.pos);
                return o;
            }
            float4 frag(Varyings i):SV_Target
            {
                bool timber=_Fall.z<0;
                float3 p=timber?i.timber.xyz:i.grain;
                float3 grainUV=timber?p*float3(7.7,8.3,1.6)+i.timber.w:p*float3(2.8,5.1,2.29);
                float4 knot=tex3D(_Pattern,grainUV*.13);
                clip(i.side+_Fall.y*(knot.g-.5)*.68);
                float4 smoke=tex3D(_Pattern,p*.93+knot.zxy*.135);
                float3 streak=grainUV+knot.yxz*.26+smoke.zxy*.28;
                float4 growth=tex3D(_Pattern,streak);
                float4 pore=tex3D(_Pattern,streak*3.52+growth.zyx*.11);
                float age=max(0,_Time.y-_Fall.z)*_Fall.w;
                clip(1+(.58*smoke.g+.32*knot.r+.1*pore.x-1)*.72-smoothstep(4.6,6.92,age));
                // Retain the actual plank grain under a matte shell. Fine fissures and
                // isolated pockets keep their own pulse and cool into dark fibres.
                float wood=timber?tex2D(_Wood,i.uv).r:.15;
                float phase=_Time.y*3.26+knot.x*17+smoke.b*13;
                float grain=saturate(.55*growth.r+.31*pore.b+.14*knot.g);
                float light=.42+.58*saturate(i.normal.y)+.26*abs(i.normal.x);
                float ash=saturate(2.8*grain-1.27+wood*.93);
                float pocket=smoothstep(.43,.79,smoke.r*.57+knot.g*.43);
                float spark=smoothstep(.60,.81,.49*growth.y+.30*pore.w+.21*knot.z+.093*sin(phase));
                float edge=abs(.68*growth.b+.20*knot.r+.12*pore.x-.55);
                float crack=1-smoothstep(.007,.044+fwidth(edge)*.27,edge);
                float gloss=1-.57*saturate(4.2*wood);
                float heat=pocket*(.82*crack+2.04*spark)*(.78+.22*sin(phase*1.18));
                float3 c=(float3(.096,.083,.074)*ash*ash+.005)*light*gloss;
                c*=lerp(.87,1.37,grain)*(1-.52*crack);
                c+=float3(2.84,.37,.029)*_Fall.x*saturate(1-age*.18)*(.013*grain+heat);
                UNITY_APPLY_FOG(i.fogCoord,c);
                return float4(c,1);
            }
            ENDHLSL
        }
    }
}
