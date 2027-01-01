Shader "Hidden/GenesisDynamicFire/FireBody"
{
    Properties
    {
        [HideInInspector] _State ("Heat and soot", 3D) = "" {}
        [HideInInspector] _Pattern ("Turbulence", 3D) = "" {}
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
            #include "UnityCG.cginc"

            CBUFFER_START(UnityPerMaterial)
                float4 _Lower, _Extent, _Burn, _Look, _FireTint;
                float _FlowTime, _Turbulence, _Layers, _NearSmokeFade, _Structure;
            CBUFFER_END
            sampler3D _State, _Pattern;
            UNITY_DECLARE_DEPTH_TEXTURE(_CameraDepthTexture);
            float4 _CameraDepthTexture_TexelSize;

            struct Screen { float4 position : SV_POSITION; float3 world : TEXCOORD0; float4 screen : TEXCOORD1; };
            Screen vert(float4 vertex : POSITION)
            {
                Screen o;
                o.world = mul(unity_ObjectToWorld,vertex).xyz;
                o.position = UnityObjectToClipPos(vertex);
                o.screen = ComputeScreenPos(o.position);
                return o;
            }

            float3 radiance(float heat)
            {
                float3 red = float3(.71,.082,.014);
                float3 gold = float3(2.31,.551,.094);
                float3 white = float3(5.2,2.93,1.19);
                return lerp(lerp(red,gold,smoothstep(.42,.78,heat)),white,smoothstep(.756,1.19,heat));
            }

            float4 frag(Screen input, out float depth : SV_Depth) : SV_Target
            {
                float3 dir = normalize(input.world-_WorldSpaceCameraPos);
                float3 eye = _WorldSpaceCameraPos;
                if (unity_OrthoParams.w>.5)
                {
                    dir = -UNITY_MATRIX_V[2].xyz;
                    eye = input.world-dir*dot(dir,input.world-eye);
                }
                float3 inv = rcp(lerp(dir,float3(1e-6,1e-6,1e-6),1-step(1e-6,abs(dir))));
                float3 a = (_Lower.xyz-eye)*inv;
                float3 b = (_Lower.xyz+_Extent.xyz-eye)*inv;
                float3 nearT = min(a,b), farT = max(a,b);
                float t0 = max(_ProjectionParams.y,max(nearT.x,max(nearT.y,nearT.z)));
                float t1 = min(farT.x,min(farT.y,farT.z));
                if (_CameraDepthTexture_TexelSize.z>8)
                {
                    float raw = SAMPLE_DEPTH_TEXTURE_PROJ(_CameraDepthTexture,UNITY_PROJ_COORD(input.screen));
                    float scene = LinearEyeDepth(raw) / max(.001,-dot(UNITY_MATRIX_V[2].xyz,dir));
                    if (unity_OrthoParams.w>.5)
                    {
                        #if UNITY_REVERSED_Z
                            raw = 1-raw;
                        #endif
                        scene = lerp(_ProjectionParams.y,_ProjectionParams.z,raw);
                    }
                    t1 = min(t1,scene+.005*_Burn.w);
                }
                clip(t1-t0);
                float stepLength = max((t1-t0)/_Layers,.36*_Burn.w/_Layers);
                float dt = stepLength/_Burn.w;
                float rand = frac(52.982*frac(dot(floor(input.position.xy),float2(.06711056,.00583715))));
                // Retain the fine breakup at hand distance. On buildings far from the
                // camera these octaves alias into a veil of unconnected bright points.
                float farRoof = _Structure * smoothstep(1.4,6,t0/_Burn.w);
                float walk = t0+stepLength*(.5+.2*(rand-.5)*(1-.88*farRoof));
                float first = t1;
                float3 lit = 0;
                float trans = 1;
                float clearSmoke = 0;
                // A block of roofs ignites in the same beat. Offset the fine folds on
                // each volume while keeping the lighter ground and door paths unchanged.
                float time = _FlowTime+_Structure*frac(dot(_Lower.xz,float2(.14317,.7351)))*4.63;
                float3 offset = float3(.051,-1.0,.018)*time;
                float sn, cs;
                sincos(.44*time*_Turbulence,sn,cs);
                float2x2 spin = float2x2(cs,sn,-sn,cs);
                float3 scale = _Extent.xyz/max(_Burn.w,.304*_Extent.y);
                [loop]
                for (int j=0; j<(int)_Layers && walk<t1; ++j, walk+=stepLength)
                {
                    float3 uv = (eye+walk*dir-_Lower.xyz)/_Extent.xyz;
                    float4 v = tex3Dlod(_State,float4(uv,0));
                    if (v.x+v.y+v.z < .015) continue;
                    float3 p = (uv-.5)*_Extent.xyz/_Burn.w;
                    float3 flow = p + offset*float3(1,.69,1);
                    flow *= lerp(1.0, float3(.67,.47,.67),_Structure);
                    float4 warp = tex3Dlod(_Pattern,float4(flow*.98,0))-.5;
                    float3 displace = warp.xyz * ((.29-.16*_Structure)*_Turbulence);
                    float3 billow = flow+displace;
                    billow.xz += float2(.29,-.34)*flow.y + warp.zy*.12;
                    float4 curls = tex3Dlod(_Pattern,float4(billow*2.13 + offset*.15,0))-.5;
                    float4 fibers = 0;
                    float grain = 0;
                    if (v.x>.035)
                    {
                        float3 streak = billow*float3(6.7,3.14,8.44)+curls.gbr*.72;
                        fibers = tex3Dlod(_Pattern,float4(streak+offset*.24,0))-.5;
                        float4 flecks = tex3Dlod(_Pattern,float4(streak*2.71+fibers.zxy*.6+offset*.08,0))-.5;
                        grain = lerp(.72*curls.r+.89*fibers.g+.63*flecks.a+.38*warp.b,
                                     .71*curls.r+.24*fibers.g+.07*flecks.a+.55*warp.b,
                                     .55*_Structure+.45*farRoof);
                    }
                    float3 bend = (warp.yzx*.127+curls.xyz*.047)*_Burn.w*_Turbulence/_Extent.xyz;
                    float4 parcel = tex3Dlod(_State,float4(saturate(uv+bend),0));
                    float fire = lerp(v.x,parcel.x,.82);
                    float soot = lerp(v.y,parcel.y,.74);
                    float shadow = smoothstep(.19,.84,soot)*smoothstep(-.10,.21,curls.b+warp.g*.64);
                    float h = max(0,fire*1.045 + grain*saturate(fire*3.15) - shadow*.145*_Look.y);
                    float hot = smoothstep(.44,.62,h)*_Look.x*(1-.42*_Structure);
                    float amber = max(0,fire-.075) * _Look.w;
                    float extinction = 0;
                    float3 scatter = 0;
                    if (_Look.y>.001 && soot+v.z>.012)
                    {
                        // Counter-rotate the dense updraft and the slower, expanding shell.
                        // Sample in a stable frame while the fuel falls away at fracture.
                        float3 air = (uv-.5)*scale;
                        float2 heading = mul(spin,air.xz);
                        float3 core = float3(heading.x, air.y-1.01*time, heading.y);
                        float4 puff = tex3Dlod(_Pattern,float4(core*.72+warp.zyx*.105,0))-.5;
                        float2 spiral = mul(air.xz,spin);
                        float3 drift = float3(spiral.x,air.y-.43*time,spiral.y);
                        float4 curl = tex3Dlod(_Pattern,float4(drift*.89+puff.yzx*.12,0))-.5;
                        float3 knot = drift + (.19*curl.zxy+.08*puff.xyz)*_Turbulence;
                        float4 fray = tex3Dlod(_Pattern,float4(knot*2.38 + offset*.09,0))-.5;
                        float rim = min(min(uv.x,1-uv.x),min(uv.z,1-uv.z));
                        float margin = smoothstep(.008,.158,rim+(.08*puff.b+.09*curl.r)*uv.y);
                        float crown = uv.y+.24*puff.a+.11*curl.g+.06*fray.b;
                        float edge = margin*(1-smoothstep(.59,.975,crown));
                        // A rolling front has ridges lit by the sky, with much thinner
                        // air behind them. Erode the outer folds before integrating.
                        float crest = puff.g+.43*warp.r+.29*fray.w;
                        float carbon = max(0,soot-.045+saturate(soot*3.7)*(.45*crest+.15*curls.r));
                        carbon *= .085+1.17*smoothstep(-.135,.136,crest+.11*soot);
                        float ash = lerp(v.z,parcel.z,.32);
                        float fold = curl.b+.45*fray.r+.31*fray.g+.13*puff.w;
                        float wall = ash + saturate(ash*6.9)*(.61*fold+.12*curl.a);
                        float bill = smoothstep(.115,.244,wall);
                        float shell = (bill*min(.56,ash*1.25+.073)+ash*.076)*
                            smoothstep(.022,.083,ash)*(1-.80*saturate(carbon*1.3));
                        float smoke = carbon + shell;
                        extinction = edge * _Look.y * smoke * (1-.90*saturate(hot)) * 5.46;
                        if (extinction>.012)
                        {
                            float3 probe = _Burn.w/_Extent.xyz;
                            float4 sky = tex3Dlod(_State,float4(uv+float3(-.10,.138,.058)*probe,0));
                            float4 fuel = tex3Dlod(_State,float4(uv-float3(.038,.22,.01)*probe,0));
                            float top = exp2(-3.7*sky.y-1.64*sky.z);
                            float cool = saturate(shell/max(smoke,.001));
                            float relief = saturate(.44+.85*fray.b+curl.r*.69+soot-sky.y+2.6*(ash-sky.z)+.42*bill*(1-bill));
                            float3 charcoal = float3(.006,.004,.003) + float3(.056,.059,.064)*top*relief;
                            float3 silver = float3(.232,.244,.26)*(.079+.921*top)*(.27+1.85*relief);
                            scatter = lerp(charcoal,silver,cool);
                            // Reflected fire on the underside separates a warm lower pocket
                            // from sky-lit folds without making cold smoke emit light.
                            float underneath = (.29*fire+1.01*fuel.x+.073*sky.x)*_Look.w;
                            float amberLight = underneath*(.44+relief)*exp2(-1.08*soot-.74*ash);
                            scatter += _FireTint.rgb * float3(1.18,.238,.043)*amberLight;
                        }
                    }
                    float density = extinction + hot*15.6;
                    float opacity = 1-exp2(-density*dt*1.4427);
                    float weight = trans * (density>.01 ? opacity/density : dt);
                    // Thin the foreground smoke layer in premultiplied colour and
                    // coverage together. Its own flame and spark emission stays intact.
                    float fade = _NearSmokeFade * (1-smoothstep(2*_Burn.w,4*_Burn.w,walk));
                    clearSmoke += weight * extinction * fade;
                    float3 light = scatter*(extinction*(1-fade)) + _FireTint.rgb*(radiance(h)*hot*15.6 +
                        float3(1.45,.284,.042)*amber*(.61+smoothstep(.51,1,v.x)));
                    if (density+amber>.14) first = min(first,max(t0,walk-.37*stepLength));
                    lit += weight * light;
                    trans *= 1-opacity;
                    if (trans < .014) break;
                }
                clip(1-trans+lit.r-.007);
                // Hardware tests the front of the actual smoke, not the far face of its proxy.
                float4 front = UnityWorldToClipPos(eye + dir*first);
                depth = front.z/front.w;
                #if !defined(UNITY_REVERSED_Z)
                    depth = depth*.5+.5;
                #endif
                return float4(lit,saturate(1-trans-clearSmoke));
            }
            ENDHLSL
        }
    }
}
