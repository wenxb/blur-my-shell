uniform sampler2D tex;
uniform float noise;
uniform float lightness;
uniform float opacity_factor;

float bms_noise_hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec4 bms_noise(vec4 c, vec2 position, float amount, float lightness_bias) {
    if (c.a <= 0.0 || amount <= 0.0)
        return c;

    // Zero-mean triangular-distributed micro-grain (no color drift or trig banding).
    float grain = bms_noise_hash12(position)
        + bms_noise_hash12(position + vec2(17.0, 53.0)) - 1.0;
    float shift = (lightness_bias - 0.5) * 0.12;
    vec3 pix_color = clamp(c.rgb / c.a, 0.0, 1.0);
    vec3 out_rgb = clamp(pix_color + vec3((grain * 0.30 + shift) * amount), 0.0, 1.0);
    return vec4(out_rgb * c.a, c.a);
}

void main() {
    cogl_color_out = bms_noise(bms_texture2D(tex, cogl_tex_coord_in[0].st), gl_FragCoord.xy,
        noise * opacity_factor, lightness);
}
