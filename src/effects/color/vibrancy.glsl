uniform sampler2D tex;
uniform float saturation;
uniform float brightness;
uniform float contrast;
uniform float luminance_min;
uniform float luminance_max;
uniform float tint_r;
uniform float tint_g;
uniform float tint_b;
uniform float tint_a;
uniform float blend_r;
uniform float blend_g;
uniform float blend_b;
uniform float blend_a;
uniform int mode;
uniform float grain;
uniform float opacity_factor;

const int BMS_VIB_NORMAL = 0;
const int BMS_VIB_LIGHTEN = 1;
const int BMS_VIB_DARKEN = 2;
const int BMS_VIB_PLUS_LIGHTER = 3;
const int BMS_VIB_PLUS_DARKER = 4;
const int BMS_VIB_SOFT_LIGHT = 5;
const int BMS_VIB_OVERLAY = 6;
const int BMS_VIB_SCREEN = 7;
const int BMS_VIB_MULTIPLY = 8;
const int BMS_VIB_LUMINOSITY = 9;

float bms_vib_lum(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 bms_vib_clip(vec3 c) {
    float l = bms_vib_lum(c);
    float n = min(min(c.r, c.g), c.b);
    float x = max(max(c.r, c.g), c.b);
    if (n < 0.0)
        c = vec3(l) + ((c - vec3(l)) * l) / max(l - n, 1e-5);
    if (x > 1.0)
        c = vec3(l) + ((c - vec3(l)) * (1.0 - l)) / max(x - l, 1e-5);
    return clamp(c, 0.0, 1.0);
}

vec3 bms_vib_set_lum(vec3 c, float l) {
    float d = l - bms_vib_lum(c);
    return bms_vib_clip(c + vec3(d));
}

float bms_vib_soft_light_ch(float base, float _blend) {
    if (_blend < 0.5)
        return base - (1.0 - 2.0 * _blend) * base * (1.0 - base);
    float d = (base < 0.25)
        ? ((16.0 * base - 12.0) * base + 4.0) * base
        : sqrt(max(base, 0.0));
    return base + (2.0 * _blend - 1.0) * (d - base);
}

vec3 bms_vib_blend(vec3 base, vec3 _blend, int blend_mode) {
    if (blend_mode == BMS_VIB_LIGHTEN) return max(base, _blend);
    if (blend_mode == BMS_VIB_DARKEN) return min(base, _blend);
    if (blend_mode == BMS_VIB_PLUS_LIGHTER) return clamp(base + _blend, 0.0, 1.0);
    if (blend_mode == BMS_VIB_PLUS_DARKER) return clamp(base + _blend - vec3(1.0), 0.0, 1.0);
    if (blend_mode == BMS_VIB_SOFT_LIGHT) {
        return vec3(
            bms_vib_soft_light_ch(base.r, _blend.r),
            bms_vib_soft_light_ch(base.g, _blend.g),
            bms_vib_soft_light_ch(base.b, _blend.b)
        );
    }
    if (blend_mode == BMS_VIB_OVERLAY) {
        vec3 res;
        res.r = base.r < 0.5 ? (2.0 * base.r * _blend.r) : (1.0 - 2.0 * (1.0 - base.r) * (1.0 - _blend.r));
        res.g = base.g < 0.5 ? (2.0 * base.g * _blend.g) : (1.0 - 2.0 * (1.0 - base.g) * (1.0 - _blend.g));
        res.b = base.b < 0.5 ? (2.0 * base.b * _blend.b) : (1.0 - 2.0 * (1.0 - base.b) * (1.0 - _blend.b));
        return res;
    }
    if (blend_mode == BMS_VIB_SCREEN) return 1.0 - (1.0 - base) * (1.0 - _blend);
    if (blend_mode == BMS_VIB_MULTIPLY) return base * _blend;
    if (blend_mode == BMS_VIB_LUMINOSITY) return bms_vib_set_lum(base, bms_vib_lum(_blend));
    return _blend;
}

float bms_vib_hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec4 bms_vibrancy(
    vec4 c,
    vec2 pixel,
    float sat,
    float bright,
    float cont,
    float lum_min,
    float lum_max,
    vec4 tint,
    vec4 blend_layer,
    int blend_mode,
    float grain_amount,
    float op_factor
) {
    if (c.a <= 0.0 || op_factor <= 0.0)
        return c;

    vec3 rgb = clamp(c.rgb / c.a, 0.0, 1.0);

    // 1. CoreAnimation colorSaturate: Rec.709 luminance-preserving saturation boost
    // with gamut-safe clipping so vivid colors stay luminous instead of hue-shifting.
    float y0 = bms_vib_lum(rgb);
    vec3 saturated = bms_vib_clip(mix(vec3(y0), rgb, sat));

    // 2. Luminance curve remap (luminanceCurveMap + colorBrightness + contrast):
    // compresses extreme darks/highlights into a readable glass range while keeping hue intact.
    float ys = bms_vib_lum(saturated);
    float y_adj = clamp((ys - 0.5) * cont + 0.5 + bright, 0.0, 1.0);
    float lo = min(lum_min, lum_max);
    float hi = max(lum_min, lum_max);
    float y_target = mix(lo, hi, y_adj);
    vec3 toned = bms_vib_clip(saturated + vec3(y_target - ys));

    // 3. Primary translucent glass fill (CoreUI backgroundColor layer).
    toned = mix(toned, clamp(tint.rgb, 0.0, 1.0), clamp(tint.a, 0.0, 1.0));

    // 4. Secondary adaptive vibrancy blend layer (CoreUI tintColor + compositingFilter).
    if (blend_layer.a > 0.0) {
        vec3 blended = clamp(bms_vib_blend(toned, clamp(blend_layer.rgb, 0.0, 1.0), blend_mode), 0.0, 1.0);
        toned = mix(toned, blended, clamp(blend_layer.a, 0.0, 1.0));
    }

    // 5. Optional subtle zero-mean frosted glass micro-grain.
    if (grain_amount > 0.0) {
        float g = bms_vib_hash12(pixel) + bms_vib_hash12(pixel + vec2(17.0, 53.0)) - 1.0;
        toned = clamp(toned + vec3(g * grain_amount * 0.25), 0.0, 1.0);
    }

    vec4 out_color = vec4(clamp(toned, 0.0, 1.0) * c.a, c.a);
    return mix(c, out_color, clamp(op_factor, 0.0, 1.0));
}

void main() {
    cogl_color_out = bms_vibrancy(
        bms_texture2D(tex, cogl_tex_coord_in[0].st),
        gl_FragCoord.xy,
        saturation,
        brightness,
        contrast,
        luminance_min,
        luminance_max,
        vec4(tint_r, tint_g, tint_b, tint_a),
        vec4(blend_r, blend_g, blend_b, blend_a),
        mode,
        grain,
        opacity_factor
    );
}
