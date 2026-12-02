uniform sampler2D tex;
uniform float opacity_factor;

vec3 rgb_to_hsl(vec3 c) {
    float cmax = max(max(c.r, c.g), c.b);
    float cmin = min(min(c.r, c.g), c.b);
    float d = cmax - cmin;
    float l = 0.5 * (cmax + cmin);
    float s = d <= 1e-6 ? 0.0 : d / (1.0 - abs(2.0 * l - 1.0) + 1e-6);

    float h = 0.0;
    if (d > 1e-6) {
        if (cmax == c.r)
            h = mod((c.g - c.b) / d, 6.0);
        else if (cmax == c.g)
            h = (c.b - c.r) / d + 2.0;
        else
            h = (c.r - c.g) / d + 4.0;
        h /= 6.0;
        if (h < 0.0)
            h += 1.0;
    }
    return vec3(h, clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

void main(void) {
    vec2 uv = cogl_tex_coord_in[0].xy;
    vec4 rgba = bms_texture2D(tex, uv);
    if (rgba.a <= 0.0) {
        cogl_color_out = rgba;
        return;
    }

    vec4 hsla = vec4(rgb_to_hsl(clamp(rgba.rgb / rgba.a, 0.0, 1.0)) * rgba.a, rgba.a);
    cogl_color_out = mix(rgba, hsla, opacity_factor);
}
