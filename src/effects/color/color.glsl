uniform sampler2D tex;
uniform float red;
uniform float green;
uniform float blue;
uniform float blend;
uniform float opacity_factor;
uniform int mode;

const int BMS_COLOR_NORMAL = 0;
const int BMS_COLOR_MULTIPLY = 1;
const int BMS_COLOR_SCREEN = 2;
const int BMS_COLOR_OVERLAY = 3;
const int BMS_COLOR_DARKEN = 4;
const int BMS_COLOR_LIGHTEN = 5;
const int BMS_COLOR_PLUS_DARKER = 6;
const int BMS_COLOR_PLUS_LIGHTER = 7;
const int BMS_COLOR_COLOR_DODGE = 8;
const int BMS_COLOR_COLOR_BURN = 9;
const int BMS_COLOR_HARD_LIGHT = 10;
const int BMS_COLOR_SOFT_LIGHT = 11;
const int BMS_COLOR_DIFFERENCE = 12;
const int BMS_COLOR_EXCLUSION = 13;
const int BMS_COLOR_HUE = 14;
const int BMS_COLOR_SATURATION = 15;
const int BMS_COLOR_COLOR = 16;
const int BMS_COLOR_LUMINOSITY = 17;

float bms_color_lum(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 bms_color_clip(vec3 c) {
    float l = bms_color_lum(c);
    float n = min(min(c.r, c.g), c.b);
    float x = max(max(c.r, c.g), c.b);
    if (n < 0.0)
        c = vec3(l) + ((c - vec3(l)) * l) / max(l - n, 1e-5);
    if (x > 1.0)
        c = vec3(l) + ((c - vec3(l)) * (1.0 - l)) / max(x - l, 1e-5);
    return clamp(c, 0.0, 1.0);
}

vec3 bms_color_set_lum(vec3 c, float l) {
    float d = l - bms_color_lum(c);
    return bms_color_clip(c + vec3(d));
}

float bms_color_sat(vec3 c) {
    return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
}

vec3 bms_color_set_sat(vec3 c, float s) {
    float cmin = min(min(c.r, c.g), c.b);
    float cmax = max(max(c.r, c.g), c.b);
    float d = cmax - cmin;
    if (d <= 1e-5)
        return vec3(0.0);
    return (c - vec3(cmin)) * (s / d);
}

float bms_color_dodge_ch(float base, float _blend) {
    if (base <= 0.0)
        return 0.0;
    if (_blend >= 1.0)
        return 1.0;
    return min(1.0, base / (1.0 - _blend));
}

float bms_color_burn_ch(float base, float _blend) {
    if (base >= 1.0)
        return 1.0;
    if (_blend <= 0.0)
        return 0.0;
    return 1.0 - min(1.0, (1.0 - base) / _blend);
}

float bms_color_soft_light_ch(float base, float _blend) {
    if (_blend < 0.5) {
        return base - (1.0 - 2.0 * _blend) * base * (1.0 - base);
    } else {
        float d = (base < 0.25)
            ? ((16.0 * base - 12.0) * base + 4.0) * base
            : sqrt(max(base, 0.0));
        return base + (2.0 * _blend - 1.0) * (d - base);
    }
}

vec3 bms_color_get_blend(vec3 base, vec3 _blend, int mode) {
    if (mode == BMS_COLOR_MULTIPLY) return base * _blend;
    if (mode == BMS_COLOR_SCREEN) return 1.0 - (1.0 - base) * (1.0 - _blend);
    if (mode == BMS_COLOR_OVERLAY) {
        vec3 result;
        result.r = base.r < 0.5 ? (2.0 * base.r * _blend.r) : (1.0 - 2.0 * (1.0 - base.r) * (1.0 - _blend.r));
        result.g = base.g < 0.5 ? (2.0 * base.g * _blend.g) : (1.0 - 2.0 * (1.0 - base.g) * (1.0 - _blend.g));
        result.b = base.b < 0.5 ? (2.0 * base.b * _blend.b) : (1.0 - 2.0 * (1.0 - base.b) * (1.0 - _blend.b));
        return result;
    }
    if (mode == BMS_COLOR_DARKEN) return min(base, _blend);
    if (mode == BMS_COLOR_LIGHTEN) return max(base, _blend);
    if (mode == BMS_COLOR_PLUS_DARKER) return clamp(base + _blend - vec3(1.0), 0.0, 1.0);
    if (mode == BMS_COLOR_PLUS_LIGHTER) return clamp(base + _blend, 0.0, 1.0);
    if (mode == BMS_COLOR_COLOR_DODGE) {
        return vec3(
            bms_color_dodge_ch(base.r, _blend.r),
            bms_color_dodge_ch(base.g, _blend.g),
            bms_color_dodge_ch(base.b, _blend.b)
        );
    }
    if (mode == BMS_COLOR_COLOR_BURN) {
        return vec3(
            bms_color_burn_ch(base.r, _blend.r),
            bms_color_burn_ch(base.g, _blend.g),
            bms_color_burn_ch(base.b, _blend.b)
        );
    }
    if (mode == BMS_COLOR_HARD_LIGHT) {
        vec3 result;
        result.r = _blend.r < 0.5 ? (2.0 * base.r * _blend.r) : (1.0 - 2.0 * (1.0 - base.r) * (1.0 - _blend.r));
        result.g = _blend.g < 0.5 ? (2.0 * base.g * _blend.g) : (1.0 - 2.0 * (1.0 - base.g) * (1.0 - _blend.g));
        result.b = _blend.b < 0.5 ? (2.0 * base.b * _blend.b) : (1.0 - 2.0 * (1.0 - base.b) * (1.0 - _blend.b));
        return result;
    }
    if (mode == BMS_COLOR_SOFT_LIGHT) {
        return vec3(
            bms_color_soft_light_ch(base.r, _blend.r),
            bms_color_soft_light_ch(base.g, _blend.g),
            bms_color_soft_light_ch(base.b, _blend.b)
        );
    }
    if (mode == BMS_COLOR_DIFFERENCE) return abs(base - _blend);
    if (mode == BMS_COLOR_EXCLUSION) return base + _blend - 2.0 * base * _blend;
    if (mode == BMS_COLOR_HUE)
        return bms_color_set_lum(bms_color_set_sat(_blend, bms_color_sat(base)), bms_color_lum(base));
    if (mode == BMS_COLOR_SATURATION)
        return bms_color_set_lum(bms_color_set_sat(base, bms_color_sat(_blend)), bms_color_lum(base));
    if (mode == BMS_COLOR_COLOR)
        return bms_color_set_lum(_blend, bms_color_lum(base));
    if (mode == BMS_COLOR_LUMINOSITY)
        return bms_color_set_lum(base, bms_color_lum(_blend));
    return _blend;
}

vec4 bms_color(vec4 c, vec3 color, float amount, int mode) {
    if (c.a <= 0.0)
        return c;

    vec3 pix_color = clamp(c.rgb / c.a, 0.0, 1.0);
    vec3 blended = clamp(bms_color_get_blend(pix_color, clamp(color, 0.0, 1.0), mode), 0.0, 1.0);
    return vec4(mix(pix_color, blended, clamp(amount, 0.0, 1.0)) * c.a, c.a);
}

void main() {
    cogl_color_out = bms_color(bms_texture2D(tex, cogl_tex_coord_in[0].st),
        vec3(red, green, blue), blend * opacity_factor, mode);
}
