Shader "Hidden/GenesisDynamicFire/FireFront"
{
    SubShader
    {
        Tags { "Queue"="Transparent+37" "RenderType"="Transparent" "DisableBatching"="True" }
        Pass
        {
            Cull Off ZWrite Off ZTest LEqual
            Blend One OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireAir.cginc"
            sampler3D _Weave;
            sampler2D _BurnMap;
            float4 _Look, _Wind, _Tint;
            float _Clock, _Spacing, _Rise;
            struct Patch { float4 vertex:POSITION; float2 uv:TEXCOORD0; float2 cell:TEXCOORD1; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings
            {
                float4 pos:SV_POSITION;
                float2 uv:TEXCOORD0;
                float4 energy:TEXCOORD1;
                float3 noise:TEXCOORD2;
                // Distance fade, fog, and a number of its own for each tongue.
                float3 fade:TEXCOORD3;
                UNITY_VERTEX_OUTPUT_STEREO
            };
            Varyings vert(Patch v)
            {
                Varyings o=(Varyings)0;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                float4 vertex=v.vertex;
                float2 uv=v.uv, cell=v.cell;
                float4 e=tex2Dlod(_BurnMap,float4(cell,0,0));
                if(e.z<.002) { o.pos=float4(0,0,-2,1);return o; }
                e.w=e.w>.85?2:e.w*2;
                float3 toEye=_WorldSpaceCameraPos-vertex.xyz;
                float distanceToEye=length(toEye);
                float3 axis=normalize(cross(float3(0,1,0),toEye)+float3(1e-4,0,0));
                // Cells lie on a lattice. Shake the tongues out of it, or rows show from above.
                float3 dice=frac(vertex.xzx*float3(.1031,.1030,.0973)*8.17);
                dice+=dot(dice,dice.yzx+33.33);
                dice=frac((dice.xxy+dice.yzz)*dice.zyx);
                float seed=dice.x;
                float t=uv.y;
                float width=_Spacing*(1.32+.85*seed);
                float flicker=sin(3.1*_Clock+seed*69)*.12;
                // The leading edge stands tall. What has burned for a while sinks to the ground.
                float young=1-.55*smoothstep(.10,.60,e.y);
                float body=lerp(1.63,1.18,saturate(e.w))*(.63+.8*seed+flicker)*lerp(.72,1.12,young)*_Spacing*_Rise;
                float3 offset=axis*((uv.x-.5)*width);
                // Fan back on the ground when looking down from the village overview.
                offset+=normalize(cross(toEye,axis)+1e-5)*t*body*.22;
                offset.y+=(t-.14)*body;
                offset.xz+=(dice.yz-.5)*_Spacing*1.15;
                offset+=_Wind.xyz*t*t*body*.6;
                offset+=axis*sin(_Clock*2.3+seed*24)*.105*t*body;
                o.pos=UnityWorldToClipPos(vertex.xyz+offset);
                o.uv=uv;
                o.noise=vertex.xyz*.47+offset*.29;
                o.energy=e;
                o.fade=float3(smoothstep(.38,1.82,distanceToEye)*(e.w>1.5?1:lerp(.83,.12,e.w)),airAt(vertex.xyz+offset),seed);
                return o;
            }
            float4 frag(Varyings i):SV_Target
            {
                float h=i.uv.y, x=i.uv.x*2-1, seed=i.fade.z, air=i.fade.y;
                float3 p=i.noise;
                p.y-=_Clock*.38;
                float4 billow=tex3D(_Weave,p*.40);
                // Strands run up each tongue at the scale of the tongue, whatever the cell size.
                float3 q=float3(x*.17+seed*5.3,h*.30-_Clock*(.62+.3*seed),seed*3.7+_Clock*.07);
                float4 coarse=tex3D(_Weave,q);
                float4 fine=tex3D(_Weave,q*2.3+float3((coarse.a-.5)*.22,-_Clock*.31,.37));
                float sway=x+(coarse.a-.5)*1.5*h+(fine.a-.5)*.5*h;
                // Wide at the foot, drawn out at the tip, and split by the strands on the way up.
                float girth=.58*sqrt(saturate(1.02-h))*(1-.42*h)+.02;
                float core=1-abs(sway)/girth;
                float torn=(coarse.b-.47)*(.35+1.25*h)+(fine.b-.47)*(.20+.85*h);
                // The quad starts below the ground. Fade the foot in above it, so no edge shows.
                float foot=smoothstep(.13,.34,h)*(1-smoothstep(.72,1,abs(x)));
                // Tongues take turns. Some stand tall while their neighbours only lick the ground.
                float turn=.5+.5*sin(_Clock*(1.1+1.7*seed)+seed*61);
                float old=smoothstep(.10,.60,i.energy.y);
                float heat=(core*.80+torn+.06+(turn-.55)*.44+(billow.r-.50)*(.9+.9*old)-.20*old-h*.52)*i.energy.x;
                float fire=foot*smoothstep(.12,.52,heat)*(1-smoothstep(.72,1,h));
                float3 orange=lerp(float3(.82,.068,.01),float3(3.24,.68,.043),smoothstep(.16,.66,heat));
                orange=lerp(orange,float3(5.52,2.71,.65),smoothstep(.66,1.22,heat+.35*(fine.b-.5)));
                float vapor=foot*smoothstep(.16,.56,h)*(1-smoothstep(.47,1,h))*i.energy.z;
                float wisp=billow.r*.72+coarse.b*.2;
                float smoke=saturate((wisp-.20-abs(sway)*.34)*vapor*1.5*_Look.y);
                if(i.energy.w>1.5)
                {
                    float steam=saturate((wisp-.26-abs(sway)*.22)*vapor*4.5*_Look.y);
                    return float4(lerp(unity_FogColor.rgb,float3(.65,.75,.81),air)*steam,steam)*i.fade.x;
                }
                float3 c=orange*(fire*_Look.x+foot*saturate(core)*.04*billow.r*i.energy.x*_Look.z)*_Tint.rgb;
                c+=lerp(float3(.058,.047,.042),float3(.21,.175,.152),saturate(h+(billow.g-billow.r)*2.2))*smoke;
                float cover=saturate(smoke+fire*_Look.x);
                return float4(c*air+unity_FogColor.rgb*cover*(1-air),cover)*i.fade.x;
            }
            ENDHLSL
        }
    }
}
