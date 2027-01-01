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
            #include "UnityCG.cginc"

            CBUFFER_START(UnityPerMaterial)
                float4 _Lower, _Extent, _Burn, _Look, _Drift, _FireTint, _Impact;
                float _FlowTime;
            CBUFFER_END
            StructuredBuffer<uint> _Origins;

            struct Screen { float4 position : SV_POSITION; float2 uv : TEXCOORD0; float3 light : TEXCOORD1; };
            float random(float p) { return frac(sin(p*23.239+3.757)*7891.432); }
            float3 fly(float age, float seed, float speed, float heading)
            {
                float angle = age*(3.5+random(seed)*8.1) + heading;
                float2 cross = float2(cos(angle),sin(angle)) * .036 * _Drift.w;
                float2 lateral = float2(cos(heading),sin(heading)) * (.46*random(seed+11));
                float lift = max(.01,speed-.58*age);
                return _Burn.w * age * float3(lateral.x+cross.x,lift,lateral.y+cross.y) +
                    _Drift.xyz*age*.57;
            }

            Screen strip(float2 v, float3 head, float3 tail, float width, float3 light)
            {
                Screen o;
                float3 pose = lerp(head,tail,v.y);
                float3 axis = cross(head-tail, _WorldSpaceCameraPos-pose);
                float pixel = max(.01,UnityWorldToClipPos(pose).w)/max(1,_ScreenParams.y*abs(UNITY_MATRIX_P[1].y));
                pose += v.x*max(1.82*pixel,width)*axis*rsqrt(max(.00000001,dot(axis,axis)));
                o.position = UnityWorldToClipPos(pose);
                o.uv = v;
                o.light = light*_FireTint.rgb;
                return o;
            }

            Screen vert(float3 v : POSITION)
            {
                Screen o;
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
                uint origin = _Origins[(uint)id];
                float cycle = _FlowTime*lerp(.68,1.63,random(id+16))+random(id+7);
                float seed = id+floor(cycle)*193;
                float age = frac(cycle);
                float threshold = _Look.z * _Burn.x * .47;
                if (origin==0 || random(seed+31)>threshold)
                {
                    o.position = float4(-2,-2,0,1);
                    o.uv=0; o.light=0; return o;
                }
                float3 grid = float3((origin>>16)&255u,(origin>>8)&255u,origin&255u) / 255;
                float3 anchor = _Lower.xyz + grid * _Extent.xyz;
                float speed = lerp(.86,2.83,random(seed+9));
                float heading = random(seed+12)*6.283;
                float trail = .0103 + pow(random(seed+13),3)*.029;
                float3 head = anchor+fly(age,seed,speed,heading);
                float3 tail = anchor+fly(max(0,age-trail),seed,speed,heading);
                float width = _Burn.w*(.00141+.0027*pow(random(seed+8),4));
                float flash = .7+.3*sin(age*23+heading);
                float strength = smoothstep(0,.09,age)*(1-smoothstep(.49,1,age))*flash*_Burn.x;
                float3 color = lerp(float3(7.2,.91,.054),float3(10.2,4.91,1.22),random(seed+73));
                return strip(v.xy,head,tail,width,color*strength);
            }

            float4 frag(Screen i) : SV_Target
            {
                float falloff = saturate(1-abs(i.uv.x)) * (1-i.uv.y);
                return float4(i.light*falloff,0);
            }
            ENDHLSL
        }
    }
}
