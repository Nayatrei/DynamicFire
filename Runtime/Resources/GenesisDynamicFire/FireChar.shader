Shader "Hidden/GenesisDynamicFire/FireChar"
{
    Properties
    {
        _FireMask("Opacity", 2D) = "white" {}
        [HideInInspector] _Pattern ("Char and embers", 3D) = "" {}
        [HideInInspector] _Weave ("Cracks", 3D) = "" {}
        [HideInInspector] _Blocks ("Blocks of charred wood", 3D) = "" {}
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
            sampler3D _Weave, _Blocks;
            // Set by the Universal Render Pipeline for every camera.
            float4 _MainLightPosition, _MainLightColor, _GlossyEnvironmentColor;

            Hide vert(Mesh v)
            {
                Hide o = hide(v);
                o.position = UnityObjectToClipPos(v.vertex);
                return o;
            }

            // Light that falls on a surface facing this way: sky, sun and the fire around it.
            float3 lightOn(float3 n, float3 flames)
            {
                return _GlossyEnvironmentColor.rgb*(1+.35*n.y) +
                    _MainLightColor.rgb*saturate(dot(n,_MainLightPosition.xyz)) + flames*(.55+.45*n.y) + .002;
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

                // Charred wood shrinks into blocks: longer along the fibres, about two centimetres wide on a log.
                float3 fibre = _Fibre.xyz*_FuelType.z;
                float3 cell = i.grain/clamp(_Head.w*.145,.015,.05)+_Piece.xyz*8;
                cell += (knots.xyz-.5)*1.1-fibre*(dot(cell,fibre)*.52);
                float4 block = tex3D(_Blocks,cell/8), chip = tex3D(_Blocks,cell*.345+ash.xyz*.03);
                // Soot on stone or metal stays smooth, and from far away a block is smaller than a pixel.
                float clear = saturate(1.7-1.9*length(fwidth(cell))), cracked = clear*_FuelType.z;
                float2 gap = float2(block.w,chip.w)/(float2(.16,.20)*(.45+1.3*split.g));
                float2 wall = exp2(-gap*gap*2.2);
                float groove = max(wall.x,wall.y*.62)*cracked;
                float3 tilt = (block.xyz-.5)*wall.x*min(gap.x,1)*3.4+(chip.xyz-.5)*wall.y*min(gap.y,1)*1.7+(ash.xyz-.5)*.34;
                tilt = mul((float3x3)unity_ObjectToWorld,tilt-fibre*(dot(tilt,fibre)*.52));
                float3 facing = normalize(s.normal+(tilt-s.normal*dot(tilt,s.normal))*cracked);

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
                float charred = saturate(_FuelType.x*_Burn.z);
                float3 flames = _FireTint.rgb*float3(1,.42,.11)*(_Glow*.9*worn);
                float3 here = lightOn(s.normal,flames), there = lightOn(facing,flames);
                const float3 weigh = float3(.3,.59,.11);
                // Coal swallows more than nine tenths of the light. What comes through is the lit surface itself, so
                // its own relief, the shadows and every lamp of the scene go on working on the burnt skin.
                float relief = clamp(dot(there,weigh)/dot(here,weigh),.2,2.4)*(1-.9*max(groove,.5*smoothstep(.72,.92,crack)));
                float through = .042*relief*(.55+.9*grain);
                float3 halfway = normalize(_MainLightPosition.xyz+normalize(_WorldSpaceCameraPos-i.world)+1e-4);
                float gloss = pow(saturate(dot(facing,halfway)),26)*saturate(dot(facing,_MainLightPosition.xyz))*(1-groove)*.085;
                float3 coal = (.006+.014*grain)*there*relief+gloss*_MainLightColor.rgb;
                // A pale film of ash lies on the oldest coal, most of it on top and along the rims of the blocks.
                float rim = saturate(block.w*3.2)*exp2(-pow(block.w*2.6,2));
                float film = smoothstep(.8,2.6,age)*(1-.65*saturate(_Glow))*(.25+.75*saturate(.25+facing.y))*(1-.9*groove)*
                    smoothstep(.53,.74,split.b*.44+knots.a*.17+pores*.25+ash.r*.14+rim*.05)*_FuelType.x;
                coal = lerp(coal,there*float3(.31,.295,.28)*(.55+.9*pores),film*.54);
                through *= 1-film*.54;
                through = lerp(1,through,charred);
                coal *= charred;
                // Wood turns brown before it turns black.
                float stain = .68*scorch*charred;
                float3 brown = there*float3(.075,.034,.014)*(.5+grain);
                float cover = lerp(stain,1-through,burn);
                float3 skin = lerp(brown*stain,coal,burn);

                // Charred wood splits. The cracks show the heat inside.
                float phase = _FlowTime*4.5 + knots.g*16;
                float deep = lerp(smoothstep(.77,.96,crack),
                    lerp(.17,smoothstep(.55,.97,groove),clear)*smoothstep(.30,.62,knots.b*.6+split.r*.4),_FuelType.z);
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
                float hollow = smoothstep(.34,.72,split.g*.62+knots.a*.38);
                float hot = 1-smoothstep(.009,.058,abs(ash.g*.60+knots.r*.25+pores*.15-.55));
                float seam = lerp(smoothstep(.56,.94,crack),groove,_FuelType.z);
                fire = fire*(1-coals) + remnant*(.035*grain+hollow*(deep*1.9+seam*seam*lerp(.75,.22,_FuelType.z)+hot*.30+ember*(.25+.5*pores)))*_Look.w;
                // Dull red in the depth of a crack, orange where the air reaches it.
                float3 light = _FireTint.rgb*lerp(float3(1.5,.115,.010),float3(3.0,.72,.10),saturate(fire*fire*.9))*fire;
                float alpha = saturate(max(cover,saturate(fire)));
                // The surface under this layer is already in the fog.
                return float4(lerp(unity_FogColor.rgb,skin/max(alpha,.02)+light,airAt(i.world)),alpha);
            }
            ENDHLSL
        }
    }
}
