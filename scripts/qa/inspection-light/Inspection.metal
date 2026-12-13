#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal;
using namespace raytracing;

// All geometry and light positions use the same glTF metre frame. Each sample
// integrates one neutral area emitter. Keep geometric distance independent of
// the ray offset and use the same deterministic sequence across the three rigs.
struct Probe { float3 p; float3 n; };
struct Rect { float3 c; float3 u; float3 v; };

bool visible(primitive_acceleration_structure scene, float3 p, float3 direction, float distance) {
    intersector<triangle_data> test;
    test.accept_any_intersection(true);
    test.assume_geometry_type(geometry_type::triangle);
    return test.intersect(ray(p, direction, 0.0f, distance), scene).type == intersection_type::none;
}

kernel void bake(primitive_acceleration_structure scene [[buffer(0)]],
                 device const Probe *points [[buffer(1)]],
                 constant Rect *lights [[buffer(2)]],
                 device float4 *output [[buffer(3)]],
                 constant uint &count [[buffer(4)]],
                 uint id [[thread_position_in_grid]]) {
    Probe probe = points[id];
    float3 p = probe.p, n = probe.n;
    float3 origin = p + n * 0.00001f;
    float3 tangent = normalize(cross(abs(n.y) < 0.95f ? float3(0,1,0) : float3(1,0,0), n));
    float3 bitangent = cross(n, tangent);
    float4 sum = 0;
    for (uint k = 0; k < count; ++k) {
        float2 uv = float2((float(k) + 0.5f) / count, float(reverse_bits(k)) * 0x1p-32f);
        for (uint j = 0; j < 3; ++j) {
            Rect e = lights[j];
            float3 q = e.c + e.u * (uv.x - 0.5f) + e.v * (uv.y - 0.5f);
            float3 d = q - p;
            float r2 = dot(d, d);
            float3 wi = normalize(d);
            float weight = max(0.0f, dot(n, wi)) * max(0.0f, dot(cross(e.u, e.v), -wi)) / r2;
            if (weight > 0 && visible(scene, origin, normalize(q-origin), length(q-origin)))
                sum[j] += weight;
        }
        // Cosine-distributed hemisphere. Visibility within 5 mm is a separate
        // local occlusion measurement used only for the stationary face tile.
        float a = 2 * M_PI_F * uv.y;
        float3 dir = sqrt(uv.x) * (cos(a) * tangent + sin(a) * bitangent) + sqrt(1-uv.x) * n;
        sum.w += visible(scene, origin, dir, 0.005f) ? 1.0f : 0.0f;
    }
    output[id] = sum / count;
}
