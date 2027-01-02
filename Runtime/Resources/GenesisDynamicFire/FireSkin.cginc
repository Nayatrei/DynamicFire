#include "FireAir.cginc"
sampler2D _FireMask;
sampler3D _Pattern;
float4 _FuelType, _MaskUV, _Ignition, _Head, _Burn;
// xyz points up as it was when the fire started. w is one over the width of the burning band.
float4 _Rise;
// Seed of this piece, its bounds in object space and how readily its fuel catches.
float4 _Piece, _Middle, _Half;
float _ClipAt;

void respectCutout(float2 uv)
{
    if (_ClipAt > 0)
        clip(tex2D(_FireMask,uv * _MaskUV.xy+_MaskUV.zw).a - _ClipAt);
}

struct Skin
{
    float3 grain;   // metres on the object, so patterns stay pinned when it turns
    float3 normal;
    float edge;     // 1 along the corner edges of planks, posts and boxes
};

Skin skinAt(float3 grain, float3 along, float3 normal)
{
    Skin s;
    // Stretch along the climb. Fire draws streaks up a face.
    s.grain = grain-along*(dot(grain,along)*.74);
    s.normal = normal;
    float3 q = abs(grain-_Middle.xyz)/max(_Half.xyz,1e-4);
    float second = max(min(q.x,q.y),min(max(q.x,q.y),q.z));
    s.edge = smoothstep(.72,.98,second)*step(1e-4,_Half.w);
    return s;
}

// Metres a flame has to travel from a contact to reach this point. It runs up, creeps sideways and
// hardly goes down. Keep in step with Reach() in FireVolume.cs.
float route(float3 world, float3 from)
{
    float3 d = world-from;
    float up = dot(d,_Rise.xyz);
    float side = length(d-up*_Rise.xyz);
    // Hot gas fans out as it rises, so the front spreads wider overhead than at the contact.
    float fan = .58+.30*saturate(up/(side+.35*max(.02,_Head.w*7.4)));
    return length(float2(up>0 ? up : -up*2.3,side/fan));
}

// A large wall has more tongues than a small crate, and each of them is wider.
float streaks() { return 1.75*pow(max(.02,_Head.w*7.4),-.6); }

// The grain of the surface splits the front into tongues.
float drag(Skin s)
{
    float3 p = s.grain*streaks()+_Piece.xyz;
    float4 broad = tex3Dlod(_Pattern,float4(p,0));
    float4 fine = tex3Dlod(_Pattern,float4(p*2.7+broad.yzx*.3,0));
    // Flat tops burn slowly, undersides and edges fast.
    float facing = 1+.16*saturate(s.normal.y)-.12*saturate(-s.normal.y)-.20*s.edge;
    return facing*_Piece.w*(.32+1.34*(broad.x*.64+fine.y*.36));
}

// How far the front has passed, in widths of the burning band. Negative is unburnt.
float passed(float3 world, float slow)
{
    float main = (_Ignition.w-route(world,_Ignition.xyz)*slow)*_Rise.w;
    // A second contact given by physics stays round.
    return max(main,(_Head.w-length(world-_Head.xyz))/max(.01,_Head.w)*.35);
}

// Separate pockets that go on burning once the front has gone. They wander over a few seconds.
float pockets(Skin s, float time)
{
    float3 p = s.grain*streaks()+_Piece.yzx;
    float4 a = tex3Dlod(_Pattern,float4(p*1.1+float3(.021,-.034,.017)*time,0));
    float4 b = tex3Dlod(_Pattern,float4(p*2.9+a.zxy*.35-float3(.03,.05,-.04)*time,0));
    float n = a.w*.5+a.y*.2+b.x*.3+.05*s.edge+.03*saturate(-s.normal.y);
    return smoothstep(.47,.57,n);
}

// Strength of the flame that leaves this point: brightest at the front, then pockets, then coals.
float flaming(float front, float pocket)
{
    float lead = smoothstep(0,.10,front)*(1-smoothstep(.5,1.15,front));
    return max(lead,pocket*.88*smoothstep(.02,.3,front));
}

struct Mesh
{
    float4 vertex : POSITION;
    float2 uv : TEXCOORD0;
    float3 normal : NORMAL;
    UNITY_VERTEX_INPUT_INSTANCE_ID
};
struct Hide
{
    float4 position : SV_POSITION;
    float3 world : TEXCOORD0;
    float2 uv : TEXCOORD1;
    float3 normal : TEXCOORD2;
    float3 grain : TEXCOORD3;
    float3 along : TEXCOORD4;
    UNITY_VERTEX_OUTPUT_STEREO
};
Hide hide(Mesh v)
{
    Hide o;
    UNITY_SETUP_INSTANCE_ID(v);
    UNITY_INITIALIZE_OUTPUT(Hide,o);
    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
    o.world = mul(unity_ObjectToWorld,v.vertex).xyz;
    float3 scale = float3(length(unity_ObjectToWorld._m00_m10_m20),
                          length(unity_ObjectToWorld._m01_m11_m21),
                          length(unity_ObjectToWorld._m02_m12_m22));
    o.grain = v.vertex.xyz*scale;
    o.along = normalize(mul((float3x3)unity_WorldToObject,_Rise.xyz)*scale+1e-5);
    o.uv = v.uv;
    o.normal = UnityObjectToWorldNormal(v.normal);
    return o;
}
