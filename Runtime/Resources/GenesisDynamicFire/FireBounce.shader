Shader "Hidden/GenesisDynamicFire/FireBounce"
{
    // Short-range reflected light on nearby opaque receivers, including materials
    // that ignore additional lights. The receiver's original colour carries its grain.
    SubShader
    {
        Tags { "Queue"="Transparent-65" "RenderType"="Transparent" "DisableBatching"="True" }
        Pass
        {
            Cull Front ZWrite Off ZTest Always
            Blend DstColor One
            ColorMask RGB
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireAir.cginc"

            CBUFFER_START(UnityPerMaterial)
                float4 _Lamp, _FireTint;
            CBUFFER_END
            UNITY_DECLARE_DEPTH_TEXTURE(_CameraDepthTexture);
            float4 _CameraDepthTexture_TexelSize;
            struct Box { float4 vertex : POSITION; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Screen { float4 position : SV_POSITION; float3 world : TEXCOORD0; float4 screen : TEXCOORD1; UNITY_VERTEX_OUTPUT_STEREO };

            Screen vert(Box v)
            {
                Screen o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.world = mul(unity_ObjectToWorld,v.vertex).xyz;
                o.position = UnityObjectToClipPos(v.vertex);
                o.screen = ComputeScreenPos(o.position);
                return o;
            }

            float4 frag(Screen input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                clip(_CameraDepthTexture_TexelSize.z-8);
                float depth = SAMPLE_DEPTH_TEXTURE_PROJ(_CameraDepthTexture,UNITY_PROJ_COORD(input.screen));
                float3 ray = input.world-_WorldSpaceCameraPos;
                float3 view = -UNITY_MATRIX_V[2].xyz;
                float3 world = _WorldSpaceCameraPos + ray * (LinearEyeDepth(depth)/max(.001,dot(view,ray)));
                if (unity_OrthoParams.w>.5)
                {
                    #if UNITY_REVERSED_Z
                        depth = 1-depth;
                    #endif
                    world = input.world+view*(lerp(_ProjectionParams.y,_ProjectionParams.z,depth)-dot(view,ray));
                    ray = view;
                }
                float3 n = cross(ddx(world),ddy(world));
                n *= (dot(n,ray)>0 ? -1 : 1) * rsqrt(max(1e-18,dot(n,n)));
                float3 toFire = (_Lamp.xyz-world)*_Lamp.w;
                float d2 = dot(toFire,toFire);
                clip(1-d2);
                // Broad source: a wall beside the flame is washed by all of it, without a hot spot at the
                // nearest point. Retain some indirect light in crevices and on grazing edges.
                float cosine = saturate((dot(n,toFire)+.15)/(.3+sqrt(d2)));
                float fill = (.19+.81*sqrt(cosine))*(1-d2)*(1-d2)/(1+6.1*d2);
                // The upper flame also washes adjacent uprights. Preserve the
                // base falloff on horizontal ground and the original light radius.
                float3 high = toFire+float3(0,.29,0);
                float upper = saturate(-toFire.y*4.1)*(1-abs(n.y));
                fill += .56*upper*(.29+.71*cosine)*(1-d2)/(1+4.5*dot(high,high));
                // The receiver has taken on fog once and is multiplied by this light.
                float air = airAt(world);
                return float4(_FireTint.rgb*fill*air*air,0);
            }
            ENDHLSL
        }
    }
}
