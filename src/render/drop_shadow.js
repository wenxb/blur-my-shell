import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import St from 'gi://St';

import { get_view_framebuffer } from './backdrop/painted_view.js';
import { getRoundedCorners } from './corner_policy.js';
import { addTextureRectangle, setPaintOpacity } from './paint_nodes.js';
import { ROUNDED_MASK_SOURCE } from './shader/rounded_mask.js';
import { get_snippet } from './shader/snippet_cache.js';

export const SHADOW_PRESETS = {
    light: {
        keyOffsetY: 10,
        keySigma: 15,
        keyOpacity: 0.18,
        ambOffsetY: 1.5,
        ambSigma: 3.0,
        ambOpacity: 0.08,
    },
    dark: {
        keyOffsetY: 12,
        keySigma: 16,
        keyOpacity: 0.38,
        ambOffsetY: 2.0,
        ambSigma: 3.5,
        ambOpacity: 0.18,
    },
};

const DUMMY_TEXTURES = new WeakMap();

function getDummyTexture(context) {
    let texture = DUMMY_TEXTURES.get(context);
    if (!texture) {
        texture = Cogl.Texture2D.new_with_size(context, 1, 1);
        texture.set_components(Cogl.TextureComponents.RGBA);
        texture.allocate();
        DUMMY_TEXTURES.set(context, texture);
    }
    return texture;
}

const SHADOW_DECLARATIONS = `
uniform float quad_width;
uniform float quad_height;
uniform float key_offset_y;
uniform float key_sigma;
uniform float key_opacity;
uniform float amb_offset_y;
uniform float amb_sigma;
uniform float amb_opacity;
uniform float bms_resource_scale;
${ROUNDED_MASK_SOURCE}

vec4 bms_shadow_erf(vec4 x) {
    vec4 s = sign(x);
    vec4 a = abs(x);
    x = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
    x *= x;
    return s - s / (x * x);
}

float bms_shadow_x(float x, float y, float sigma, float corner, vec2 half_size) {
    float delta = min(half_size.y - corner - abs(y), 0.0);
    float curved = half_size.x - corner + sqrt(max(0.0, corner * corner - delta * delta));
    vec2 integral = 0.5 + 0.5 * bms_shadow_erf(
        vec4(x + curved, x - curved, 0.0, 0.0) * (0.70710678 / sigma)
    ).xy;
    return integral.x - integral.y;
}

float bms_rounded_box_shadow(vec2 p, vec2 half_size, float r_top, float r_bottom, float sigma) {
    float s = max(sigma, 0.5);
    float low = p.y - half_size.y;
    float high = p.y + half_size.y;
    float start = clamp(-3.0 * s, low, high);
    float end = clamp(3.0 * s, low, high);
    if (end <= start)
        return 0.0;

    float step_size = (end - start) / 6.0;
    float y = start + step_size * 0.5;
    float value = 0.0;
    for (int i = 0; i < 6; i++) {
        float box_y = p.y - y;
        float corner = box_y < 0.0 ? r_top : r_bottom;
        float weight = exp(-0.5 * (y * y) / (s * s));
        value += bms_shadow_x(p.x, box_y, s, corner, half_size) * weight;
        y += step_size;
    }
    return value * (step_size * 0.39894228 / s);
}

float bms_shadow_ign(vec2 position) {
    return fract(52.9829189 * fract(dot(position, vec2(0.06711056, 0.00583715))));
}

float bms_shadow_dither(vec2 position) {
    return bms_shadow_ign(position) + bms_shadow_ign(position + vec2(17.0, 53.0)) - 1.0;
}
`;

const SHADOW_CODE = `
vec2 position = cogl_tex_coord_in[0].xy * vec2(quad_width, quad_height);
float inside = corner_coverage(position);
float alpha = 0.0;
if (inside < 0.999) {
    vec2 half_size = vec2(mask_width, mask_height) * 0.5;
    vec2 p = position - vec2(mask_x, mask_y) - half_size;
    float r_top = corners_top != 0 ? corner_radius : 0.0;
    float r_bottom = corners_bottom != 0 ? corner_radius : 0.0;
    float key_a = key_opacity > 0.0
        ? key_opacity * bms_rounded_box_shadow(p - vec2(0.0, key_offset_y), half_size, r_top, r_bottom, key_sigma)
        : 0.0;
    float amb_a = amb_opacity > 0.0
        ? amb_opacity * bms_rounded_box_shadow(p - vec2(0.0, amb_offset_y), half_size, r_top, r_bottom, amb_sigma)
        : 0.0;
    alpha = (1.0 - (1.0 - key_a) * (1.0 - amb_a)) * (1.0 - inside) * cogl_color_in.a;
    if (alpha > 0.0) {
        float dither_amp = min(alpha, 1.0 / 255.0);
        alpha = clamp(alpha + bms_shadow_dither(position * bms_resource_scale) * dither_amp, 0.0, 1.0);
    }
}
cogl_color_out = vec4(0.0, 0.0, 0.0, alpha);
`;

function getShadowSnippet() {
    return get_snippet(`${SHADOW_DECLARATIONS}\n${SHADOW_CODE}`, () => {
        const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, SHADOW_DECLARATIONS, null);
        snippet.set_replace(SHADOW_CODE);
        return snippet;
    });
}

export function getShadowPadding(config, themeScale = 1) {
    if (!config)
        return { left: 0, right: 0, top: 0, bottom: 0 };

    const keyExtent = config.keySigma * 3;
    const ambExtent = config.ambSigma * 3;
    const left = Math.ceil(Math.max(keyExtent, ambExtent) * themeScale);
    const right = left;
    const top = Math.ceil(Math.max(
        keyExtent - config.keyOffsetY,
        ambExtent - config.ambOffsetY,
        0
    ) * themeScale);
    const bottom = Math.ceil(Math.max(
        keyExtent + config.keyOffsetY,
        ambExtent + config.ambOffsetY,
        0
    ) * themeScale);
    return { left, right, top, bottom };
}

/// Renders an analytical Gaussian outer drop shadow for a rounded surface with its interior
/// cut out, avoiding the darkening StThemeNode causes when painting box-shadow under translucent
/// glass.
export const DropShadow = GObject.registerClass({
    GTypeName: 'BmsDropShadow',
}, class DropShadow extends Clutter.Actor {
    _init({
        name = 'bms-popup-shadow',
        getRadius = () => 0,
        getCorners = () => 0,
        config = null,
    } = {}) {
        super._init({
            name,
            reactive: false,
        });
        this.getRadius = getRadius;
        this.getCorners = getCorners;
        this.config = config;
        this.straightCorners = false;
        this.surfaceX = 0;
        this.surfaceY = 0;
        this.surfaceWidth = 0;
        this.surfaceHeight = 0;
        this.boxX = 0;
        this.boxY = 0;
        this.boxWidth = 0;
        this.boxHeight = 0;
        this.coglContext = null;
        this.pipeline = null;
        this.locs = null;
        this.appliedUniforms = null;
        this.visible = Boolean(config);
    }

    setConfig(config) {
        if (this.config === config)
            return;
        this.config = config;
        this.appliedUniforms = null;
        this.syncBox(this.surfaceX, this.surfaceY, this.surfaceWidth, this.surfaceHeight);
    }

    setStraightCorners(straightCorners) {
        const value = Boolean(straightCorners);
        if (this.straightCorners === value)
            return;
        this.straightCorners = value;
        this.appliedUniforms = null;
        this.queue_redraw();
    }

    updateCorners() {
        this.appliedUniforms = null;
        this.queue_redraw();
    }

    /// Positions this actor around a surface box `(x, y, width, height)` in the parent's space.
    syncBox(x, y, width, height) {
        this.surfaceX = x;
        this.surfaceY = y;
        this.surfaceWidth = width;
        this.surfaceHeight = height;

        if (!this.config || width <= 0 || height <= 0) {
            this.boxWidth = 0;
            this.boxHeight = 0;
            this.hide();
            return;
        }

        const stage = this.get_stage();
        const themeScale = stage ? St.ThemeContext.get_for_stage(stage).scale_factor : 1;
        const pad = getShadowPadding(this.config, themeScale);
        const quadX = x - pad.left;
        const quadY = y - pad.top;
        const quadW = width + pad.left + pad.right;
        const quadH = height + pad.top + pad.bottom;

        this.boxX = pad.left;
        this.boxY = pad.top;
        this.boxWidth = width;
        this.boxHeight = height;

        if (!this.fixed_position_set || this.x !== quadX || this.y !== quadY) {
            this.set_position(quadX, quadY);
            this.fixed_position_set = true;
        }
        if (this.width !== quadW || this.height !== quadH)
            this.set_size(quadW, quadH);
        if (!this.visible)
            this.show();
        this.queue_redraw();
    }

    vfunc_paint_node(node, paintContext) {
        if (!this.config || this.boxWidth <= 0 || this.boxHeight <= 0
            || this.width <= 0 || this.height <= 0)
            return;

        const framebuffer = get_view_framebuffer(paintContext);
        const context = framebuffer ? framebuffer.get_context() : this.coglContext;
        if (!context)
            return;

        if (this.coglContext !== context) {
            this.coglContext = context;
            this.pipeline = Cogl.Pipeline.new(context);
            this.pipeline.set_layer_texture(0, getDummyTexture(context));
            this.pipeline.add_snippet(getShadowSnippet());
            this.locs = {
                quadWidth: this.pipeline.get_uniform_location('quad_width'),
                quadHeight: this.pipeline.get_uniform_location('quad_height'),
                keyOffsetY: this.pipeline.get_uniform_location('key_offset_y'),
                keySigma: this.pipeline.get_uniform_location('key_sigma'),
                keyOpacity: this.pipeline.get_uniform_location('key_opacity'),
                ambOffsetY: this.pipeline.get_uniform_location('amb_offset_y'),
                ambSigma: this.pipeline.get_uniform_location('amb_sigma'),
                ambOpacity: this.pipeline.get_uniform_location('amb_opacity'),
                cornerRadius: this.pipeline.get_uniform_location('corner_radius'),
                cornersTop: this.pipeline.get_uniform_location('corners_top'),
                cornersBottom: this.pipeline.get_uniform_location('corners_bottom'),
                maskX: this.pipeline.get_uniform_location('mask_x'),
                maskY: this.pipeline.get_uniform_location('mask_y'),
                maskWidth: this.pipeline.get_uniform_location('mask_width'),
                maskHeight: this.pipeline.get_uniform_location('mask_height'),
                resourceScale: this.pipeline.get_uniform_location('bms_resource_scale'),
                originX: this.pipeline.get_uniform_location('bms_origin_x'),
                originY: this.pipeline.get_uniform_location('bms_origin_y'),
                viewportWidth: this.pipeline.get_uniform_location('bms_viewport_width'),
                viewportHeight: this.pipeline.get_uniform_location('bms_viewport_height'),
            };
            this.appliedUniforms = null;
        }

        this.updateUniforms(framebuffer);
        setPaintOpacity(this.pipeline, this.get_paint_opacity() / 255);
        const output = new Clutter.PipelineNode(this.pipeline);
        output.set_name('BmsDropShadow');
        addTextureRectangle(output, 0, 0, this.width, this.height, 0, 0, 1, 1);
        node.add_child(output);
    }

    updateUniforms(framebuffer) {
        const stage = this.get_stage();
        const themeScale = stage ? St.ThemeContext.get_for_stage(stage).scale_factor : 1;
        const resourceScale = this.get_resource_scale();
        const { corners_top: cornersTop, corners_bottom: cornersBottom } =
            getRoundedCorners(this.getCorners());
        const radius = !this.straightCorners && (cornersTop || cornersBottom)
            ? Math.min(this.getRadius() * themeScale, this.boxWidth / 2, this.boxHeight / 2)
            : 0;
        const topInt = cornersTop ? 1 : 0;
        const bottomInt = cornersBottom ? 1 : 0;
        const vpW = framebuffer ? framebuffer.get_viewport_width() : -1;
        const vpH = framebuffer ? framebuffer.get_viewport_height() : -1;
        const cfg = this.config;
        const keyOffsetY = cfg.keyOffsetY * themeScale;
        const keySigma = cfg.keySigma * themeScale;
        const ambOffsetY = cfg.ambOffsetY * themeScale;
        const ambSigma = cfg.ambSigma * themeScale;

        let u = this.appliedUniforms;
        if (u
            && u.quadW === this.width
            && u.quadH === this.height
            && u.boxX === this.boxX
            && u.boxY === this.boxY
            && u.boxW === this.boxWidth
            && u.boxH === this.boxHeight
            && u.radius === radius
            && u.top === topInt
            && u.bottom === bottomInt
            && u.keyOffsetY === keyOffsetY
            && u.keySigma === keySigma
            && u.keyOpacity === cfg.keyOpacity
            && u.ambOffsetY === ambOffsetY
            && u.ambSigma === ambSigma
            && u.ambOpacity === cfg.ambOpacity
            && u.resourceScale === resourceScale
            && u.vpW === vpW
            && u.vpH === vpH)
            return;

        const p = this.pipeline;
        const l = this.locs;
        p.set_uniform_1f(l.quadWidth, this.width);
        p.set_uniform_1f(l.quadHeight, this.height);
        p.set_uniform_1f(l.keyOffsetY, keyOffsetY);
        p.set_uniform_1f(l.keySigma, keySigma);
        p.set_uniform_1f(l.keyOpacity, cfg.keyOpacity);
        p.set_uniform_1f(l.ambOffsetY, ambOffsetY);
        p.set_uniform_1f(l.ambSigma, ambSigma);
        p.set_uniform_1f(l.ambOpacity, cfg.ambOpacity);
        p.set_uniform_1f(l.cornerRadius, radius);
        p.set_uniform_1i(l.cornersTop, topInt);
        p.set_uniform_1i(l.cornersBottom, bottomInt);
        p.set_uniform_1f(l.maskX, this.boxX);
        p.set_uniform_1f(l.maskY, this.boxY);
        p.set_uniform_1f(l.maskWidth, this.boxWidth);
        p.set_uniform_1f(l.maskHeight, this.boxHeight);
        p.set_uniform_1f(l.resourceScale, resourceScale);
        if (l.originX >= 0)
            p.set_uniform_1f(l.originX, 0);
        if (l.originY >= 0)
            p.set_uniform_1f(l.originY, 0);
        if (framebuffer) {
            if (l.viewportWidth >= 0)
                p.set_uniform_1f(l.viewportWidth, vpW);
            if (l.viewportHeight >= 0)
                p.set_uniform_1f(l.viewportHeight, vpH);
        }

        if (!u)
            u = this.appliedUniforms = {};
        u.quadW = this.width;
        u.quadH = this.height;
        u.boxX = this.boxX;
        u.boxY = this.boxY;
        u.boxW = this.boxWidth;
        u.boxH = this.boxHeight;
        u.radius = radius;
        u.top = topInt;
        u.bottom = bottomInt;
        u.keyOffsetY = keyOffsetY;
        u.keySigma = keySigma;
        u.keyOpacity = cfg.keyOpacity;
        u.ambOffsetY = ambOffsetY;
        u.ambSigma = ambSigma;
        u.ambOpacity = cfg.ambOpacity;
        u.resourceScale = resourceScale;
        u.vpW = vpW;
        u.vpH = vpH;
    }
});
