Shader "Hidden/GenesisDynamicFire/FireBody"
{
    Properties
    {
        [HideInInspector] _State ("Heat and soot", 3D) = "" {}
        [HideInInspector] _Shade ("Light in the smoke", 3D) = "" {}
        [HideInInspector] _Pattern ("Turbulence", 3D) = "" {}
        [HideInInspector] _Weave ("Strands and billows", 3D) = "" {}
    }
    SubShader
    {
        // Compose over weather and sky layers while keeping the opaque scene depth.
        Tags { "Queue"="Transparent+40" "RenderType"="Transparent" "DisableBatching"="True" }
        Pass
        {
            Cull Front ZWrite Off ZTest LEqual
            Blend One OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "FireAir.cginc"

            CBUFFER_START(UnityPerMaterial)
                float4 _Lower, _Extent, _Anchor, _Grid, _Burn, _Look, _FireTint;
                float _FlowTime, _Turbulence, _Layers, _NearSmokeFade, _Structure;
            CBUFFER_END
            sampler3D _State, _Shade, _Pattern, _Weave;
            UNITY_DECLARE_DEPTH_TEXTURE(_CameraDepthTexture);
            float4 _CameraDepthTexture_TexelSize;
            // First and last cell that holds any gas, found while the grid was blended.
            StructuredBuffer<uint> _Span;

            struct Box { float4 vertex : POSITION; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Screen
            {
                float4 position : SV_POSITION;
                float3 world : TEXCOORD0;
                float4 screen : TEXCOORD1;
                nointerpolation float3 low : TEXCOORD2;
                nointerpolation float3 high : TEXCOORD3;
                UNITY_VERTEX_OUTPUT_STEREO
            };
            Screen vert(Box v)
            {
                Screen o;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                // Shrink the box to the gas inside it. A young fire fills a small part of its grid.
                float3 first = float3(_Span[0],_Span[1],_Span[2]), last = float3(_Span[3],_Span[4],_Span[5]);
                o.low = saturate((first-2)/_Grid.xyz);
                o.high = saturate((last+4)/_Grid.xyz);
                float3 uv = lerp(o.low,o.high,saturate(v.vertex.xyz+.5));
                o.world = _Lower.xyz+uv*_Extent.xyz;
                o.position = UnityWorldToClipPos(o.world);
                if (any(last<first)) o.position = float4(-2,-2,0,1);
                o.screen = ComputeScreenPos(o.position);
                return o;
            }

            // Colour of soot by how much of it glows along the ray: thin edges red, the core pale.
            float3 radiance(float glow, float heat)
            {
                float3 red = float3(.80,.075,.006);
                float3 orange = float3(2.1,.43,.036);
                float3 gold = float3(3.3,1.18,.17);
                float3 white = float3(5.0,2.9,1.05);
                float k = glow*lerp(.48,1.16,heat);
                float3 c = lerp(red,orange,smoothstep(.04,.40,k));
                c = lerp(c,gold,smoothstep(.34,.98,k));
                return lerp(c,white,smoothstep(.96,1.75,k));
            }

            // Integral of smoothstep(0,1,x).
            float area(float x) { return x<=0 ? 0 : x>=1 ? x-.5 : x*x*x*(1-.5*x); }

            float4 frag(Screen input, out float depth : SV_Depth) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                float3 dir = normalize(input.world-_WorldSpaceCameraPos);
                float3 eye = _WorldSpaceCameraPos;
                if (unity_OrthoParams.w>.5)
                {
                    dir = -UNITY_MATRIX_V[2].xyz;
                    eye = input.world-dir*dot(dir,input.world-eye);
                }
                float size = _Burn.w;
                float3 inv = rcp(lerp(dir,float3(1e-6,1e-6,1e-6),1-step(1e-6,abs(dir))));
                float3 a = (_Lower.xyz+input.low*_Extent.xyz-eye)*inv;
                float3 b = (_Lower.xyz+input.high*_Extent.xyz-eye)*inv;
                float3 nearT = min(a,b), farT = max(a,b);
                float t0 = max(_ProjectionParams.y,max(nearT.x,max(nearT.y,nearT.z)));
                float t1 = min(farT.x,min(farT.y,farT.z));
                float scene = 1e6;
                if (_CameraDepthTexture_TexelSize.z>8)
                {
                    float raw = SAMPLE_DEPTH_TEXTURE_PROJ(_CameraDepthTexture,UNITY_PROJ_COORD(input.screen));
                    scene = LinearEyeDepth(raw) / max(.001,-dot(UNITY_MATRIX_V[2].xyz,dir));
                    if (unity_OrthoParams.w>.5)
                    {
                        #if UNITY_REVERSED_Z
                            raw = 1-raw;
                        #endif
                        scene = lerp(_ProjectionParams.y,_ProjectionParams.z,raw);
                    }
                    t1 = min(t1,scene);
                }
                clip(t1-t0);

                // Spend the steps where there is gas: long strides through clear air, short ones in flame.
                float fine = max((t1-t0)/_Layers,.009*size);
                // A grid-free offset hides the slices. Fine detail below is never thinner than a step,
                // so the offset itself does not show as a pattern.
                float grain = frac(52.9829189*frac(dot(floor(input.position.xy),float2(.06711056,.00583715))));
                float walk = t0+fine*(.25+.5*grain);
                float first = t1;
                float trans = 1, glow = 0, heatSum = 0, haze = 0, clearSmoke = 0;
                float3 lit = 0;
                float time = _FlowTime+_Structure*frac(dot(_Lower.xz,float2(.14317,.7351)))*4.63;
                // Squeeze the detail along the ray to what a step can resolve. Across the ray it stays sharp.
                float narrow = saturate(.04*size/fine);
                float3 shrink = dir*(1-.2*narrow);
                float mid = dot(_Anchor.xyz-eye,dir);
                int budget = (int)(_Layers*1.25);
                // Where the last step stood between clear air and full flame.
                const float outside = -1.2;
                float before = outside;
                [loop]
                for (int j=0; j<budget && walk<t1; ++j)
                {
                    float3 world = eye+walk*dir;
                    float3 uv = (world-_Lower.xyz)/_Extent.xyz;
                    float4 v = tex3Dlod(_State,float4(uv,0));
                    // Thinner smoke than this disappears in the hollows of its noise.
                    if (v.x<.03 && v.y+v.z<.07 && before<=outside) { walk += fine*1.9; continue; }
                    float stride = fine*(v.x>.06 ? .95 : 1.7);
                    float dt = min(stride,t1-walk+.3*stride)/size;
                    float3 p = (world-_Anchor.xyz)/size;
                    float3 thin = p-shrink*((walk-mid)/size);

                    // The air folds the flame more the further it has come from the wood.
                    float3 drift = lerp(p,thin,.75)*float3(.82,.55,.82)-float3(-.03,.60,.02)*time;
                    float4 warp = tex3Dlod(_Pattern,float4(drift,0))-.5;
                    float loose = saturate(1.1-v.x);
                    float3 bend = (warp.xyz*float3(1,.5,1))*(.06+.20*loose)*_Turbulence;
                    float4 gas = tex3Dlod(_State,float4(saturate(uv+bend*size/_Extent.xyz),0));

                    float body = 0, heat = gas.x, full = outside, form = .6;
                    if (max(v.x,gas.x)>.05)
                    {
                        // Long strands that scroll with the updraft. Two scales, the smaller carried by the larger.
                        float3 q = thin+warp.yzx*(.10+.10*loose)*_Turbulence;
                        float3 strand = q*float3(1.55,.50,1.55)-float3(0,.98,0)*time;
                        float4 wide = tex3Dlod(_Weave,float4(strand,0));
                        float3 tip = q*float3(3.9,1.32,3.9)+(wide.wxz-.5)*.34-float3(.05,2.15,-.04)*time;
                        float4 slim = tex3Dlod(_Weave,float4(tip,0));
                        float weft = wide.z*.60+slim.z*.40;
                        // Cool gas survives only in the strands, so the top splits into tongues and the tongues taper.
                        float bite = lerp(.20,1.02,smoothstep(1.0,.18,heat));
                        float h = heat*1.12-(1-weft)*bite+.10*(wide.w-.5);
                        full = max(outside,(h-.03)/.31);
                        form = .22+1.75*weft*weft*weft;
                        heat = saturate(heat+.25*(weft-.5));
                    }
                    // All the flame between the last step and this one, not only what this one meets. A wisp
                    // thinner than a step would otherwise show the offset as a comb in the air.
                    if (max(before,full)>0)
                        body = form*(abs(full-before)>.02 ? (area(full)-area(before))/(full-before) : smoothstep(0,1,full));
                    before = full;
                    float flame = body*_Look.x*5.6;
                    float amber = max(0,lerp(v.x,gas.x,.6)-.07)*_Look.w;

                    float extinction = 0;
                    float3 scatter = 0;
                    if (_Look.y>.001 && max(v.y+v.z,gas.y+gas.z)>.07)
                    {
                        float soot = lerp(v.y,gas.y,.7), ash = lerp(v.z,gas.z,.5);
                        // Billows roll outward: the noise climbs slower than the gas and turns over on itself.
                        float3 roll = p+warp.zxy*.30*_Turbulence;
                        float4 big = tex3Dlod(_Weave,float4(roll*float3(.78,.68,.78)-float3(.02,.33,-.015)*time,0));
                        float4 small = tex3Dlod(_Weave,float4(roll*float3(2.3,2.0,2.3)+(big.wxy-.5)*.34-float3(.05,.84,.03)*time,0));
                        float billow = big.x*.64+small.x*.36;
                        float lifted = big.y*.64+small.y*.36;
                        float rim = min(min(uv.x,1-uv.x),min(uv.z,1-uv.z));
                        float edge = smoothstep(.01,.20,rim+.12*(big.w-.5))*(1-smoothstep(.48,.97,uv.y+.30*(big.w-.5)));
                        // Hollow out the thin parts first. What is left are puffs with a soft skin.
                        // Close to the flame the carbon still burns. It turns dark on its way up.
                        float mass = soot*1.05*(1-.55*saturate(gas.x*1.5))+ash*1.15;
                        float hole = (1-billow)*lerp(.82,.56,saturate(mass*1.2));
                        float smoke = max(0,mass-hole)*lerp(1.1,2.9,billow);
                        extinction = edge*_Look.y*smoke*(1-.86*saturate(body*1.5))*lerp(2.7,1.7,_Structure);
                        if (extinction>.01)
                        {
                            float4 shade = tex3Dlod(_Shade,float4(uv,0));
                            float relief = saturate(.44+(billow-lifted)*3.4+.55*(billow-.42));
                            // Light bounces on inside a cloud, so its depth never goes fully black.
                            float sky = sqrt(shade.x);
                            float cool = saturate(ash/max(ash+soot*.8,.001));
                            float3 charcoal = float3(.007,.006,.005)+float3(.135,.140,.152)*sky*relief;
                            float3 silver = float3(.285,.298,.318)*(.08+.92*sky)*(.10+1.45*relief);
                            scatter = lerp(charcoal,silver,cool);
                            // Fire lights the folds that face it, red where the smoke is deep.
                            float under = shade.y*(.35+1.1*(1-relief))*_Look.w;
                            scatter += _FireTint.rgb*lerp(float3(.95,.115,.012),float3(1.9,.52,.11),saturate(shade.y*1.3))*under;
                        }
                    }

                    // A tongue in front covers the ones behind it, so depth does not add up to a white sheet.
                    float density = extinction+flame*.72;
                    float opacity = 1-exp(-density*dt);
                    float weight = trans*(density>.01 ? opacity/density : dt);
                    // Thin the foreground smoke layer in premultiplied colour and
                    // coverage together. Its own flame and spark emission stays intact.
                    float fade = _NearSmokeFade*(1-smoothstep(2*size,4*size,walk));
                    clearSmoke += weight*extinction*fade;
                    lit += weight*(scatter*(extinction*(1-fade)) + _FireTint.rgb*float3(1.15,.20,.026)*amber*.55);
                    glow += weight*flame;
                    heatSum += weight*flame*heat;
                    if (density+amber>.12) first = min(first,walk-.37*stride);
                    trans *= 1-opacity;
                    if (trans<.035) break;
                    walk += stride;
                }
                float mean = heatSum/max(glow,1e-4);
                float3 fire = _FireTint.rgb*radiance(glow,saturate(mean))*(1-exp(-glow*3.1));
                lit += fire;
                clip(1-trans+lit.r-.006);
                // Hardware tests the front of the actual smoke, not the far face of its proxy. Gas that
                // only glows has no front of its own: keep it before the surface the ray ended on.
                first = max(_ProjectionParams.y,min(first,scene-.002*size-.0015*scene));
                float4 front = UnityWorldToClipPos(eye+dir*first);
                depth = front.z/front.w;
                #if !defined(UNITY_REVERSED_Z)
                    depth = depth*.5+.5;
                #endif
                // Fog lies between the eye and the smoke. What the smoke covers turns into fog colour.
                float cover = saturate(1-trans-clearSmoke), air = airAt(eye+dir*first);
                return float4(lit*air+unity_FogColor.rgb*cover*(1-air),cover);
            }
            ENDHLSL
        }
    }
}
