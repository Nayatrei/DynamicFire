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
            #include "UnityCG.cginc"
            sampler3D _Pattern;
            sampler2D _BurnMap;
            float4 _Look, _Wind, _Tint;
            float _Clock, _Spacing, _Rise;
            struct Varyings
            {
                float4 pos:SV_POSITION;
                float2 uv:TEXCOORD0;
                float4 energy:TEXCOORD1;
                float3 noise:TEXCOORD2;
                float fade:TEXCOORD3;
            };
            Varyings vert(float4 vertex:POSITION,float2 uv:TEXCOORD0,float2 cell:TEXCOORD1)
            {
                Varyings o=(Varyings)0;
                float4 e=tex2Dlod(_BurnMap,float4(cell,0,0));
                if(e.z<.002) { o.pos=float4(0,0,-2,1);return o; }
                e.w=e.w>.85?2:e.w*2;
                float3 toEye=_WorldSpaceCameraPos-vertex.xyz;
                float distanceToEye=length(toEye);
                float3 axis=normalize(cross(float3(0,1,0),toEye)+float3(1e-4,0,0));
                float seed=frac(dot(vertex.xz,float2(3.10991,6.7303)));
                float t=uv.y;
                float width=_Spacing*(1.32+.85*seed);
                float flicker=sin(3.1*_Clock+seed*69)*.12;
                float body=lerp(1.63,1.18,saturate(e.w))*(.63+.8*seed+flicker)*_Spacing*_Rise;
                float3 offset=axis*((uv.x-.5)*width);
                // Fan back on the ground when looking down from the village overview.
                offset+=normalize(cross(toEye,axis)+1e-5)*t*body*.22;
                offset.y+=(t-.14)*body;
                offset.xz+=(frac(seed*float2(7.15,3.3))-.5)*_Spacing*.79;
                offset+=_Wind.xyz*t*t*body*.6;
                offset+=axis*sin(_Clock*2.3+seed*24)*.105*t*body;
                o.pos=UnityWorldToClipPos(vertex.xyz+offset);
                o.uv=uv;
                o.noise=vertex.xyz*.47+offset*.29;
                o.energy=e;
                o.fade=smoothstep(.38,1.82,distanceToEye)*(e.w>1.5?1:lerp(.83,.12,e.w));
                return o;
            }
            float4 frag(Varyings i):SV_Target
            {
                float h=i.uv.y;
                float x=i.uv.x*2-1;
                float3 p=i.noise;
                p.y-=_Clock*.38;
                float4 eddy=tex3D(_Pattern,p*.58);
                float4 grain=tex3D(_Pattern,p*1.14+eddy.yzx*.26+float3(.1,-_Clock*.24,0));
                float4 sparks=tex3D(_Pattern,p*2.95+grain.xyz*.31);
                float wisp=eddy.y*.46+grain.g*.35+sparks.x*.19;
                float flank=abs(x+(eddy.x-.5)*.67*h+(grain.r-.5)*.33);
                float mask=smoothstep(.0,.085,h)*(1-smoothstep(.65,.99,abs(x)));
                float wick=saturate(1.18-h*1.76-flank*.94+(wisp-.52)*2.05);
                float heat=wick*i.energy.x;
                float fire=mask*smoothstep(.19,.78,heat)*saturate(1.49-1.98*h);
                float3 orange=lerp(float3(.82,.068,.01),float3(3.24,.68,.043),smoothstep(.21,.73,heat));
                orange=lerp(orange,float3(5.52,2.71,.65),smoothstep(.8,1.1,heat+.35*(sparks.g-.53)));
                float vapor=mask*smoothstep(.09,.51,h)*(1-smoothstep(.47,1,h))*i.energy.z;
                float smoke=saturate((wisp-.18-flank*.37)*vapor*1.5*_Look.y);
                if(i.energy.w>1.5)
                {
                    float steam=saturate((wisp-.24-flank*.24)*vapor*4.5*_Look.y);
                    return float4(float3(.65,.75,.81)*steam,steam)*i.fade;
                }
                float3 c=orange*(fire*_Look.x+mask*.075*i.energy.x*_Look.z)*_Tint.rgb;
                c+=lerp(float3(.058,.047,.042),float3(.21,.175,.152),saturate(h+grain.g-.46))*smoke;
                return float4(c,saturate(smoke+fire*_Look.x))*i.fade;
            }
            ENDHLSL
        }
    }
}
