uniform sampler2D tex;
uniform float opacity_factor;

vec3 hsl_to_rgb(vec3 hsl) {
    float h = fract(hsl.x);
    float s = clamp(hsl.y, 0.0, 1.0);
    float l = clamp(hsl.z, 0.0, 1.0);
    vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
    return l + s * (rgb - 0.5) * (1.0 - abs(2.0 * l - 1.0));
}

void main(void) {
    vec2 uv = cogl_tex_coord_in[0].xy;
    vec4 hsla = bms_texture2D(tex, uv);
    if (hsla.a <= 0.0) {
        cogl_color_out = hsla;
        return;
    }

    vec4 rgba = vec4(hsl_to_rgb(clamp(hsla.rgb / hsla.a, 0.0, 1.0)) * hsla.a, hsla.a);
    cogl_color_out = mix(hsla, rgba, opacity_factor);
}
