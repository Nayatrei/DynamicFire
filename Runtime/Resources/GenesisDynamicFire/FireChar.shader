Shader "Hidden/GenesisDynamicFire/FireChar"
{
    Properties
    {
        _FireMask("Opacity", 2D) = "white" {}
        [HideInInspector] _Pattern ("Char and embers", 3D) = "" {}
        [HideInInspector] _Weave ("Cracks", 3D) = "" {}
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
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireSkin.cginc"

            CBUFFER_START(UnityPerMaterial)
                float4 _Look, _FireTint;
                float _FlowTime, _Coals, _Glow;
            CBUFFER_END
            // Patches that earlier, quenched fires left. w is their reach in metres.
            float4 _Scars[4];
            float _ScarCount;
            float _CutFace;
            float4 _Fibre;
            sampler3D _Weave;

            Hide vert(Mesh v)
            {
                Hide o = hide(v);
                o.position = UnityObjectToClipPos(v.vertex);
                return o;
            }

            float4 frag(Hide i) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i);
                respectCutout(i.uv);
                Skin s = skinAt(i.grain,i.along,normalize(i.normal));
                float3 p = i.grain / max(.03,_Head.w*7.4)+_Piece.xyz;
                float4 knots = tex3D(_Pattern,p*1.43);
                float4 split = tex3D(_Pattern,p*.627+knots.xzy*.158);
                // Wood is drawn out along its fibres, which run down the long side of a plank or a log.
                float3 streak = p*9.8-_Fibre.xyz*(dot(p,_Fibre.xyz)*7.1*_FuelType.z)+knots.xyz*.41+split.zxy*.22;
                float4 ash = tex3D(_Pattern,streak);
                float pores = tex3D(_Pattern,streak*3.37).r;
                // Cracks across and along the fibres.
                float3 vein = p*3.1-_Fibre.xyz*(dot(p,_Fibre.xyz)*1.3*_FuelType.z)+split.yzx*.22+ash.xyz*.05;
                float crack = tex3D(_Weave,vein).b*.62+tex3D(_Weave,vein*2.3+knots.zxy*.2).b*.38;

                float slow = drag(s);
                float ragged = (knots.r-.5)*.15+(ash.b-.5)*.10;
                float live = passed(i.world,slow)+ragged;
                float worn = saturate(_Burn.y*3.5);
                float burn = worn*smoothstep(-.10,.05,live);
                float scorch = worn*smoothstep(-.36,-.02,live+(split.r-.5)*.2);
                float age = live;
                [loop]
                for (int k=0;k<(int)_ScarCount;k++)
                {
                    float old = (_Scars[k].w-route(i.world,_Scars[k].xyz)*slow)*_Rise.w+ragged;
                    burn = max(burn,smoothstep(-.10,.05,old));
                    scorch = max(scorch,smoothstep(-.36,-.02,old+(split.r-.5)*.2));
                    age = max(age,old);
                }
                float coals = saturate(_Coals*4);
                burn = lerp(burn,1,coals);
                scorch = max(scorch,burn);
                clip(scorch-.004);

                float grain = ash.r*.54 + pores*.23 + knots.g*.23;
                float black = saturate(_FuelType.x*_Burn.z*(1.25-.64*grain));
                // Wood turns brown, then black, then a pale film of ash lies on the oldest coal.
                float3 coal = float3(.050,.039,.033)*grain*grain + .003;
                coal *= (1-.75*smoothstep(.70,.90,crack))*(.62+.38*s.normal.y);
                float film = smoothstep(.95,2.6,age)*smoothstep(.50,.70,split.b*.5+pores*.28+ash.r*.22)*_FuelType.x;
                coal = lerp(coal,float3(.092,.086,.082)*(.3+1.1*pores),film*.5*(1-smoothstep(.66,.84,crack)));
                float3 brown = float3(.060,.027,.011)*(.5+grain);
                float cover = lerp(.62*scorch*saturate(_FuelType.x*_Burn.z),black,burn);

                // Charred wood splits. The cracks show the heat inside.
                float phase = _FlowTime*4.5 + knots.g*16;
                float deep = smoothstep(.77,.96,crack);
                float ember = smoothstep(.60,.76,ash.g*.52 + knots.z*.24 + pores*.24 + sin(phase)*.05);
                float pocket = live>0 ? pockets(s,_FlowTime) : 0;
                float flame = live>0 ? flaming(live,pocket) : 0;
                float lip = exp2(-pow((live-.040)/.034,2))*smoothstep(.36,.62,ash.r*.6+pores*.4);
                float cooling = live>0 ? exp2(-1.5*live) : 0;
                float fire = lip*1.15 + flame*(.05*grain+deep*.95+ember*.45) +
                    cooling*(deep*.42+ember*.22)*(.8+.2*sin(phase*.7)) + deep*.05*step(0,live);
                fire *= worn*_Glow*_Look.w;
                // The fracture plane is hotter. Break up its advancing red seams with
                // fine grain fixed to the moving piece, not the world-space smoke.
                float remnant = _Coals*_FuelType.x*(.085+.915*_CutFace)*(.85+.15*sin(phase*1.7));
                float hollow = smoothstep(.31,.68,split.g*.68+knots.a*.32);
                float hot = 1-smoothstep(.009,.058,abs(ash.g*.60+knots.r*.25+pores*.15-.55));
                float seam = smoothstep(.56,.94,crack);
                fire = fire*(1-coals) + remnant*(.035*grain+hollow*(deep*1.9+seam*seam*.75+hot*.30+ember*(.25+.5*pores)))*_Look.w;
                // Dull red in the depth of a crack, orange where the air reaches it.
                float3 light = _FireTint.rgb*lerp(float3(1.5,.115,.010),float3(3.0,.72,.10),saturate(fire*fire*.9))*fire;
                float alpha = saturate(max(cover,saturate(fire)));
                // The surface under this layer is already in the fog.
                return float4(lerp(unity_FogColor.rgb,lerp(brown,coal,burn)+light,airAt(i.world)),alpha);
            }
            ENDHLSL
        }
    }
}
