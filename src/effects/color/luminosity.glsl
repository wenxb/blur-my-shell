uniform sampler2D tex;
uniform float brightness_shift;
uniform float brightness_multiplicator;
uniform float contrast;
uniform float contrast_center;
uniform float saturation_multiplicator;
uniform float opacity_factor;

float bms_lum_y(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 bms_lum_clip(vec3 c) {
    float l = bms_lum_y(c);
    float n = min(min(c.r, c.g), c.b);
    float x = max(max(c.r, c.g), c.b);
    if (n < 0.0)
        c = vec3(l) + ((c - vec3(l)) * l) / max(l - n, 1e-5);
    if (x > 1.0)
        c = vec3(l) + ((c - vec3(l)) * (1.0 - l)) / max(x - l, 1e-5);
    return clamp(c, 0.0, 1.0);
}

vec4 bms_luminosity(
    vec4 c,
    float b_shift,
    float b_mul,
    float c_factor,
    float c_center,
    float sat_mul,
    float op_factor
) {
    if (c.a <= 0.0)
        return c;

    vec3 rgb = clamp(c.rgb / c.a, 0.0, 1.0);

    // Perceptual luminance adjustment preserving hue and clean gamut bounds.
    float y0 = bms_lum_y(rgb);
    float y1 = clamp(y0 * b_mul, 0.0, 1.0);
    y1 = clamp((y1 - c_center) * c_factor + c_center + b_shift, 0.0, 1.0);
    vec3 toned = bms_lum_clip(rgb + vec3(y1 - y0));

    // Rec.709 luminance-preserving saturation (CoreAnimation colorSaturate matrix).
    float yt = bms_lum_y(toned);
    toned = bms_lum_clip(mix(vec3(yt), toned, sat_mul));

    vec4 effect_color = vec4(toned * c.a, c.a);
    return mix(c, effect_color, clamp(op_factor, 0.0, 1.0));
}

void main() {
    cogl_color_out = bms_luminosity(
        bms_texture2D(tex, cogl_tex_coord_in[0].st),
        brightness_shift,
        brightness_multiplicator,
        contrast,
        contrast_center,
        saturation_multiplicator,
        opacity_factor
    );
}
