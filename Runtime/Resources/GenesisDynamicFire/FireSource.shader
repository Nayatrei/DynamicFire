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
            // One cell per entry. Metal has no atomic writes to a texture.
            RWStructuredBuffer<uint> _FuelCells : register(u1);

            Hide vert(Mesh v)
            {
                Hide o = hide(v);
                float3 q = (o.world-_Lower.xyz)/_Extent.xyz;
                float2 plane = _GenesisDynamicFireProjection<.5 ? q.xy : _GenesisDynamicFireProjection<1.5 ? q.zy : q.xz;
                o.position = float4(plane*2-1,.5,1);
                return o;
            }

            void feed(float3 q, uint energy, uint soot)
            {
                uint3 p = (uint3)(q*_Grid.xyz);
                InterlockedMax(_FuelCells[p.x+(uint)_Grid.x*(p.y+(uint)_Grid.y*p.z)],(energy<<16)|soot);
            }

            float4 frag(Hide i) : SV_Target
            {
                respectCutout(i.uv);
                float3 q = (i.world-_Lower.xyz)/_Extent.xyz;
                if (any(q<0) || any(q>=1)) discard;
                Skin s = skinAt(i.grain,i.along,normalize(i.normal));
                float front = passed(i.world,drag(s));
                float active = front>0 ? flaming(front,pockets(s,_FlowTime)) : 0;
                if (active>.01)
                {
                    uint weight = (uint)(65534 * saturate(active) * _HeatYield);
                    uint soot = (uint)round(_FuelType.y*128);
                    feed(q,weight,soot);
                    // Gas escapes the open side of an upright face before it rolls up.
                    // Only real lit triangles can feed a jet. Horizontal decks stay flat.
                    if (dot(i.normal.xz,i.normal.xz) > .45)
                    {
                        float3 p = (q-.5)*_Extent.xyz / _Burn.w;
                        float4 pulse = tex3Dlod(_Pattern,float4(p*.51-float3(-.06,.19,.067)*_FlowTime,0));
                        float jet = smoothstep(.32,.73,pulse.x*.68+pulse.z*.32);
                        float3 lift = float3(i.normal.x,.42+(pulse.w-.5),i.normal.z);
                        // Scatter the gas along the jet and let it thin out, or the rows of samples
                        // stand in the air beside a narrow post.
                        float2 luck = frac(dot(floor(i.position.xy),float2(.75488,.56984))+float2(0,.5)+_FlowTime*float2(7.31,5.17));
                        [unroll]
                        for (int k=1;k<=4;++k)
                        {
                            float away = (k-frac(luck.x+k*.37))*.25;
                            float3 way = lift+float3(0,.5*(frac(luck.y+k*.57)-.5)*away,0);
                            float3 tip = q+way*((.046+.174*jet)*active*_Burn.w*_HeatYield*away)/_Extent.xyz;
                            if (all(tip>0) && all(tip<1))
                                feed(tip,(uint)(weight*(.42+.58*jet)*(1-.3*away*away)),soot);
                        }
                    }
                }
                return 0;
            }
            ENDHLSL
        }
    }
}
