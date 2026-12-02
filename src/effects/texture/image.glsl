uniform sampler2D tex;
uniform float blend;
uniform float opacity_factor;
uniform int mode;
uniform float image_width;
uniform float image_height;
uniform float target_origin_x;
uniform float target_origin_y;
uniform float target_width;
uniform float target_height;
uniform int image_mode;
uniform float monitor_origin_x;
uniform float monitor_origin_y;
uniform float monitor_width;
uniform float monitor_height;

const int NORMAL = 0;
const int MULTIPLY = 1;
const int SCREEN = 2;
const int OVERLAY = 3;
const int DARKEN = 4;
const int LIGHTEN = 5;
const int PLUS_DARKER = 6;
const int PLUS_LIGHTER = 7;
const int COLOR_DODGE = 8;
const int COLOR_BURN = 9;
const int HARD_LIGHT = 10;
const int SOFT_LIGHT = 11;
const int DIFFERENCE = 12;
const int EXCLUSION = 13;
const int HUE = 14;
const int SATURATION = 15;
const int COLOR = 16;
const int LUMINOSITY = 17;

float img_lum(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 img_clip_color(vec3 c) {
    float l = img_lum(c);
    float n = min(min(c.r, c.g), c.b);
    float x = max(max(c.r, c.g), c.b);
    if (n < 0.0)
        c = vec3(l) + ((c - vec3(l)) * l) / max(l - n, 1e-5);
    if (x > 1.0)
        c = vec3(l) + ((c - vec3(l)) * (1.0 - l)) / max(x - l, 1e-5);
    return clamp(c, 0.0, 1.0);
}

vec3 img_set_lum(vec3 c, float l) {
    float d = l - img_lum(c);
    return img_clip_color(c + vec3(d));
}

float img_sat(vec3 c) {
    return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
}

vec3 img_set_sat(vec3 c, float s) {
    float cmin = min(min(c.r, c.g), c.b);
    float cmax = max(max(c.r, c.g), c.b);
    float d = cmax - cmin;
    if (d <= 1e-5)
        return vec3(0.0);
    return (c - vec3(cmin)) * (s / d);
}

float color_dodge_channel(float base, float _blend) {
    if (base <= 0.0)
        return 0.0;
    if (_blend >= 1.0)
        return 1.0;
    return min(1.0, base / (1.0 - _blend));
}

float color_burn_channel(float base, float _blend) {
    if (base >= 1.0)
        return 1.0;
    if (_blend <= 0.0)
        return 0.0;
    return 1.0 - min(1.0, (1.0 - base) / _blend);
}

float soft_light_channel(float base, float _blend) {
    if (_blend < 0.5) {
        return base - (1.0 - 2.0 * _blend) * base * (1.0 - base);
    } else {
        float d = (base < 0.25)
            ? ((16.0 * base - 12.0) * base + 4.0) * base
            : sqrt(max(base, 0.0));
        return base + (2.0 * _blend - 1.0) * (d - base);
    }
}

vec3 get_blend(vec3 base, vec3 _blend) {
    if (mode == MULTIPLY) return base * _blend;
    if (mode == SCREEN) return 1.0 - (1.0 - base) * (1.0 - _blend);
    if (mode == OVERLAY) {
        vec3 result;
        result.r = base.r < 0.5 ? (2.0 * base.r * _blend.r) : (1.0 - 2.0 * (1.0 - base.r) * (1.0 - _blend.r));
        result.g = base.g < 0.5 ? (2.0 * base.g * _blend.g) : (1.0 - 2.0 * (1.0 - base.g) * (1.0 - _blend.g));
        result.b = base.b < 0.5 ? (2.0 * base.b * _blend.b) : (1.0 - 2.0 * (1.0 - base.b) * (1.0 - _blend.b));
        return result;
    }
    if (mode == DARKEN) return min(base, _blend);
    if (mode == LIGHTEN) return max(base, _blend);
    if (mode == PLUS_DARKER) return clamp(base + _blend - vec3(1.0), 0.0, 1.0);
    if (mode == PLUS_LIGHTER) return clamp(base + _blend, 0.0, 1.0);
    if (mode == COLOR_DODGE) {
        return vec3(
            color_dodge_channel(base.r, _blend.r),
            color_dodge_channel(base.g, _blend.g),
            color_dodge_channel(base.b, _blend.b)
        );
    }
    if (mode == COLOR_BURN) {
        return vec3(
            color_burn_channel(base.r, _blend.r),
            color_burn_channel(base.g, _blend.g),
            color_burn_channel(base.b, _blend.b)
        );
    }
    if (mode == HARD_LIGHT) {
        vec3 result;
        result.r = _blend.r < 0.5 ? (2.0 * base.r * _blend.r) : (1.0 - 2.0 * (1.0 - base.r) * (1.0 - _blend.r));
        result.g = _blend.g < 0.5 ? (2.0 * base.g * _blend.g) : (1.0 - 2.0 * (1.0 - base.g) * (1.0 - _blend.g));
        result.b = _blend.b < 0.5 ? (2.0 * base.b * _blend.b) : (1.0 - 2.0 * (1.0 - base.b) * (1.0 - _blend.b));
        return result;
    }
    if (mode == SOFT_LIGHT) {
        return vec3(
            soft_light_channel(base.r, _blend.r),
            soft_light_channel(base.g, _blend.g),
            soft_light_channel(base.b, _blend.b)
        );
    }
    if (mode == DIFFERENCE) return abs(base - _blend);
    if (mode == EXCLUSION) return base + _blend - 2.0 * base * _blend;
    if (mode == HUE)
        return img_set_lum(img_set_sat(_blend, img_sat(base)), img_lum(base));
    if (mode == SATURATION)
        return img_set_lum(img_set_sat(base, img_sat(_blend)), img_lum(base));
    if (mode == COLOR)
        return img_set_lum(_blend, img_lum(base));
    if (mode == LUMINOSITY)
        return img_set_lum(base, img_lum(_blend));
    return _blend;
}

void main() {
    vec4 c = bms_texture2D(tex, cogl_tex_coord_in[0].st);
    if (c.a <= 0.0) {
        cogl_color_out = c;
        return;
    }
    vec2 screen_position = vec2(target_origin_x, target_origin_y)
        + cogl_tex_coord_in[0].st * vec2(target_width, target_height);
    vec2 image_position;
    if (image_mode == 0) {
        image_position = screen_position / vec2(image_width, image_height);
    } else if (image_mode == 1) {
        image_position = (screen_position - vec2(monitor_origin_x, monitor_origin_y))
            / vec2(monitor_width, monitor_height);
    } else {
        float fitted_height = monitor_width * image_height / image_width;
        image_position = vec2(
            (screen_position.x - monitor_origin_x) / monitor_width,
            (screen_position.y - (monitor_origin_y + (monitor_height - fitted_height) / 2.0))
                / fitted_height
        );
        if (image_position.y < 0.0 || image_position.y > 1.0) {
            cogl_color_out = c;
            return;
        }
    }

    vec4 image = texture2D(cogl_sampler1, image_position);
    vec3 image_color = image.a > 0.0 ? clamp(image.rgb / image.a, 0.0, 1.0) : vec3(0.0);

    vec3 pix_color = clamp(c.rgb / c.a, 0.0, 1.0);
    vec3 result = clamp(get_blend(pix_color, image_color), 0.0, 1.0);
    float amount = clamp(blend * opacity_factor * image.a, 0.0, 1.0);

    cogl_color_out = vec4(mix(pix_color, result, amount) * c.a, c.a);
}
