Shader "Hidden/GenesisDynamicFire/FireSparks"
{
    SubShader
    {
        Tags { "Queue"="Transparent+46" "RenderType"="Transparent" "DisableBatching"="True" }
        Pass
        {
            Cull Off ZWrite Off ZTest LEqual
            Blend One One
            ColorMask RGB
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireAir.cginc"

            CBUFFER_START(UnityPerMaterial)
                float4 _Burn, _Look, _Drift, _FireTint, _Impact;
            CBUFFER_END
            StructuredBuffer<float4> _Embers;

            struct Fleck { float3 vertex : POSITION; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Screen { float4 position : SV_POSITION; float2 uv : TEXCOORD0; float3 light : TEXCOORD1; UNITY_VERTEX_OUTPUT_STEREO };
            float random(float p) { return frac(sin(p*23.239+3.757)*7891.432); }

            Screen strip(float2 v, float3 head, float3 tail, float width, float3 light)
            {
                Screen o;
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                float3 pose = lerp(head,tail,v.y);
                float3 axis = cross(head-tail, _WorldSpaceCameraPos-pose);
                float pixel = max(.01,UnityWorldToClipPos(pose).w)/max(1,_ScreenParams.y*abs(UNITY_MATRIX_P[1].y));
                // A distant spark keeps a pixel of width and loses brightness instead.
                float wide = max(1.35*pixel,width);
                pose += v.x*wide*axis*rsqrt(max(.00000001,dot(axis,axis)));
                o.position = UnityWorldToClipPos(pose);
                o.uv = v;
                o.light = light*_FireTint.rgb*min(1,.25+.75*width/wide)*airAt(pose);
                return o;
            }

            Screen vert(Fleck mark)
            {
                UNITY_SETUP_INSTANCE_ID(mark);
                float3 v = mark.vertex;
                float id = v.z;
                // Reuse a few strips for short ballistic streaks only at a live contact.
                if (_Impact.w > 0 && id < 26*saturate(_Look.z))
                {
                    float key = id*23.47 + dot(_Impact.xyz,float3(13,7,53));
                    float t = max(0,_Impact.w-.046*random(key));
                    float back = max(0,t-lerp(.017,.036,random(key+2)));
                    float angle = 6.283*random(key+9);
                    float2 lateral = float2(cos(angle),sin(angle))*lerp(.69,3.7,random(key+1));
                    float3 velocity = float3(lateral.x,lerp(1.6,4.28,random(key+5)),lateral.y)+_Drift.xyz*.28;
                    float3 a = _Impact.xyz+t*(velocity-float3(0,4.9*t,0));
                    float3 b = _Impact.xyz+back*(velocity-float3(0,4.9*back,0));
                    float spark = (1-smoothstep(.073,lerp(.20,.42,random(key+6)),t))*saturate(_Look.z);
                    float3 color = lerp(float3(8.8,1.44,.19),float3(14.2,7.2,1.4),random(key+11));
                    return strip(v.xy,a,b,.0041+random(key+3)*.0048,color*spark);
                }
                float4 body = _Embers[(uint)id*2], way = _Embers[(uint)id*2+1];
                if (body.w<=0)
                {
                    Screen o;
                    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                    o.position = float4(-2,-2,0,1);
                    o.uv = 0; o.light = 0;
                    return o;
                }
                // The trail is what an eye or a shutter keeps of the path.
                float3 tail = body.xyz-way.xyz*lerp(.016,.046,random(way.w*91+3));
                float heavy = way.w*way.w;
                float width = sqrt(_Burn.w)*lerp(.0017,.0062,heavy*random(way.w*57));
                float cool = saturate(body.w*1.15);
                float flash = .72+.28*sin(body.w*lerp(20,61,random(way.w*33))+way.w*40);
                // White-yellow as it leaves the fire, then orange, then a red speck.
                float3 color = lerp(float3(2.6,.19,.010),float3(9.5,2.5,.25),smoothstep(.12,.6,cool));
                color = lerp(color,float3(13,7.1,2.2),smoothstep(.72,1,cool));
                return strip(v.xy,body.xyz,tail,width,color*flash*smoothstep(0,.16,body.w));
            }

            float4 frag(Screen i) : SV_Target
            {
                float falloff = saturate(1-abs(i.uv.x));
                return float4(i.light*falloff*falloff*(3-2*falloff)*(1-i.uv.y),0);
            }
            ENDHLSL
        }
    }
}
