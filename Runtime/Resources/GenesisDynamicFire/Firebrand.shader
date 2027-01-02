Shader "Hidden/GenesisDynamicFire/Firebrand"
{
    SubShader
    {
        Tags { "Queue"="Transparent+42" "RenderType"="Transparent" "DisableBatching"="True" }
        Pass
        {
            Cull Off ZWrite Off ZTest LEqual
            Blend One One
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireAir.cginc"
            float _Brightness;
            struct Quad { float4 vertex:POSITION; float3 motion:NORMAL; float2 uv:TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; float strength:TEXCOORD1; UNITY_VERTEX_OUTPUT_STEREO };
            Varyings vert(Quad v)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                float4 vertex=v.vertex;
                float3 motion=v.motion;
                float2 uv=v.uv;
                float3 eye=_WorldSpaceCameraPos-vertex.xyz;
                float3 side=normalize(cross(eye,motion)+1e-5);
                float3 back=normalize(cross(eye,side)+1e-5);
                float distance=length(eye);
                float w=clamp(distance*.0039,.032,.44);
                float travel=clamp(length(motion)*.084,.12,1.38);
                float lengthAlong=lerp(.12+travel*.22,.35+travel+w*1.55,smoothstep(9,56,distance));
                float3 p=vertex.xyz+side*((uv.x*2-1)*w)+back*((uv.y-.115)*lengthAlong);
                o.pos=UnityWorldToClipPos(p);
                o.uv=uv;
                o.strength=_Brightness*(.72+.28*sin(_Time.y*12+dot(motion,float3(1.3,1.7,1.5))))*airAt(p);
                return o;
            }
            float4 frag(Varyings i):SV_Target
            {
                float x=i.uv.x*2-1;
                float y=i.uv.y;
                float tip=smoothstep(0,.088,y);
                float halo=exp(-x*x*(4.9+8*y)-y*2.98)*tip*(1-smoothstep(.68,1,y));
                float core=exp(-x*x*21-(y-.15)*(y-.15)*35)*tip;
                float tail=exp(-x*x*(43+57*y)-y*2.1)*tip*(1-smoothstep(.65,1,y));
                return float4((float3(2.9,.39,.021)*halo+float3(5.7,2.58,.69)*core+
                     float3(3.8,1.12,.15)*tail)*i.strength,0);
            }
            ENDHLSL
        }
    }
}
