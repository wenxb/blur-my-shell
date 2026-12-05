import * as utils from '../../conveniences/utils.js';
import { get_snippet } from '../../render/shader/snippet_cache.js';
import { addRectangle } from '../../render/paint_nodes.js';
import { ROUNDED_MASK_SOURCE } from '../../render/shader/rounded_mask.js';
import { TEXTURE_REGION_SOURCE, textureRegionDeclarations } from '../../render/shader/texture_region.js';

const Clutter = await utils.import_in_shell_only('gi://Clutter');
const Cogl = await utils.import_in_shell_only('gi://Cogl');

export const SOURCE_REGION = 'source_region';
export const ORIGINAL_REGION = 'original_region';

const FLOAT_TARGET_SUPPORT = new WeakMap();

export function supportsLinearFloatTargets(context) {
    if (FLOAT_TARGET_SUPPORT.has(context))
        return FLOAT_TARGET_SUPPORT.get(context);

    let supported = false;
    if (typeof Cogl.Texture2D.new_with_format === 'function'
        && Cogl.PixelFormat?.RGBA_FP_16161616_PRE !== undefined) {
        try {
            const texture = Cogl.Texture2D.new_with_format(
                context, 4, 4, Cogl.PixelFormat.RGBA_FP_16161616_PRE
            );
            texture.allocate();
            const framebuffer = Cogl.Offscreen.new_with_texture(texture);
            framebuffer.allocate();
            supported = true;
        } catch (_e) {
            supported = false;
        }
    }
    FLOAT_TARGET_SUPPORT.set(context, supported);
    return supported;
}

const SRGB_TRANSFER_FUNCTIONS = `
vec3 bms_srgb_to_linear(vec3 s) {
    vec3 clamped = max(s, vec3(0.0));
    vec3 lo = clamped / 12.92;
    vec3 hi = pow((clamped + vec3(0.055)) / 1.055, vec3(2.4));
    return mix(lo, hi, step(vec3(0.04045), clamped));
}

vec3 bms_linear_to_srgb(vec3 l) {
    vec3 clamped = max(l, vec3(0.0));
    vec3 lo = clamped * 12.92;
    vec3 hi = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - vec3(0.055);
    return clamp(mix(lo, hi, step(vec3(0.0031308), clamped)), 0.0, 1.0);
}

vec4 bms_decode_srgb(vec4 c) {
    if (c.a <= 1e-5)
        return vec4(0.0);
    vec3 straight = clamp(c.rgb / c.a, 0.0, 1.0);
    return vec4(bms_srgb_to_linear(straight) * c.a, c.a);
}

vec4 bms_encode_srgb(vec4 c) {
    if (c.a <= 1e-5)
        return vec4(0.0);
    vec3 straight = max(c.rgb / c.a, vec3(0.0));
    return vec4(bms_linear_to_srgb(straight) * c.a, c.a);
}
`;

const SOURCE_SAMPLING_DECLARATIONS = `
${textureRegionDeclarations(SOURCE_REGION)}
${TEXTURE_REGION_SOURCE}
#define source_sample(uv) bms_sample_region(cogl_sampler0, uv, ${SOURCE_REGION})
`;

const ORIGINAL_SAMPLING_DECLARATIONS = `
${textureRegionDeclarations(ORIGINAL_REGION)}
#define original_sample_uv(uv) bms_sample_region(cogl_sampler1, (uv) * ${ORIGINAL_REGION}.xy, ${ORIGINAL_REGION})
#define original_sample() original_sample_uv(cogl_tex_coord1_in.xy)
`;

export const DOWNSAMPLE_DECLARATIONS = `
uniform float halfpixel_x;
uniform float halfpixel_y;
#define halfpixel vec2(halfpixel_x, halfpixel_y)
${SOURCE_SAMPLING_DECLARATIONS}
`;

export const DOWNSAMPLE_FIRST_LINEAR_DECLARATIONS = `
${DOWNSAMPLE_DECLARATIONS}
${SRGB_TRANSFER_FUNCTIONS}
vec4 bms_ds_linear_sample(vec2 uv) {
    return bms_decode_srgb(source_sample(uv));
}
`;

// Jorge Jimenez 13-tap overlapping 2x2 downsample filter (SIGGRAPH 2014):
// isotropic, alias-free, and immune to temporal shimmering on dynamic content.
function downsampleCode(sampleFn) {
    return `
vec2 uv = cogl_tex_coord_in[0].xy * ${SOURCE_REGION}.xy;
vec2 ts = halfpixel * 2.0;
vec2 ts2 = ts * 2.0;

vec4 a = ${sampleFn}(uv + vec2(-ts2.x, -ts2.y));
vec4 b = ${sampleFn}(uv + vec2(   0.0, -ts2.y));
vec4 c = ${sampleFn}(uv + vec2( ts2.x, -ts2.y));

vec4 d = ${sampleFn}(uv + vec2( -ts.x,  -ts.y));
vec4 e = ${sampleFn}(uv + vec2(  ts.x,  -ts.y));

vec4 f = ${sampleFn}(uv + vec2(-ts2.x,    0.0));
vec4 g = ${sampleFn}(uv);
vec4 h = ${sampleFn}(uv + vec2( ts2.x,    0.0));

vec4 i = ${sampleFn}(uv + vec2( -ts.x,   ts.y));
vec4 j = ${sampleFn}(uv + vec2(  ts.x,   ts.y));

vec4 k = ${sampleFn}(uv + vec2(-ts2.x,  ts2.y));
vec4 l = ${sampleFn}(uv + vec2(   0.0,  ts2.y));
vec4 m = ${sampleFn}(uv + vec2( ts2.x,  ts2.y));

vec4 sum = g * 0.125;
sum += (b + f + h + l) * 0.0625;
sum += (a + c + k + m) * 0.03125;
sum += (d + e + i + j) * 0.125;
cogl_color_out = sum;
`;
}

export const DOWNSAMPLE_CODE = downsampleCode('source_sample');
export const DOWNSAMPLE_FIRST_LINEAR_CODE = downsampleCode('bms_ds_linear_sample');

const TENT_UPSAMPLE_FUNCTION = `
vec4 bms_upsample_tent(vec2 uv) {
    vec2 ts = halfpixel * 2.0;
    vec4 sum = source_sample(uv + vec2(-ts.x, -ts.y));
    sum += source_sample(uv + vec2(  0.0, -ts.y)) * 2.0;
    sum += source_sample(uv + vec2( ts.x, -ts.y));
    sum += source_sample(uv + vec2(-ts.x,   0.0)) * 2.0;
    sum += source_sample(uv) * 4.0;
    sum += source_sample(uv + vec2( ts.x,   0.0)) * 2.0;
    sum += source_sample(uv + vec2(-ts.x,  ts.y));
    sum += source_sample(uv + vec2(  0.0,  ts.y)) * 2.0;
    sum += source_sample(uv + vec2( ts.x,  ts.y));
    return sum * (1.0 / 16.0);
}
`;

export const UPSAMPLE_DECLARATIONS = `
uniform float halfpixel_x;
uniform float halfpixel_y;
#define halfpixel vec2(halfpixel_x, halfpixel_y)
uniform float level_blend;
${SOURCE_SAMPLING_DECLARATIONS}
${ORIGINAL_SAMPLING_DECLARATIONS}
${TENT_UPSAMPLE_FUNCTION}
`;

export const UPSAMPLE_CODE = `
vec2 uv = cogl_tex_coord_in[0].xy * ${SOURCE_REGION}.xy;
vec4 color = bms_upsample_tent(uv);
if (level_blend < 1.0)
    color = mix(original_sample(), color, level_blend);
cogl_color_out = color;
`;

const OUTPUT_TENT_FUNCTION = `
// 4-tap quadratic B-spline tent reconstruction at full resolution (half the texture
// bandwidth of 9-tap on already smooth half-res mip levels, with zero bilinear blockiness).
vec4 bms_upsample_output_tent(vec2 uv) {
    vec4 sum = source_sample(uv - halfpixel);
    sum += source_sample(uv + halfpixel);
    sum += source_sample(uv + vec2(halfpixel.x, -halfpixel.y));
    sum += source_sample(uv - vec2(halfpixel.x, -halfpixel.y));
    return sum * 0.25;
}
`;

export const UPSAMPLE_OUTPUT_DECLARATIONS = `${UPSAMPLE_DECLARATIONS}
${OUTPUT_TENT_FUNCTION}
${SRGB_TRANSFER_FUNCTIONS}
uniform float opacity_factor;
uniform float brightness;
uniform float output_width;
uniform float output_height;
uniform float output_uv_offset_x;
uniform float output_uv_offset_y;
uniform float output_uv_scale_x;
uniform float output_uv_scale_y;
uniform int encode_srgb;
${ROUNDED_MASK_SOURCE}

uniform float bms_resource_scale;

// Interleaved gradient noise for triangular-PDF dithering, preventing 8-bit banding.
float dither_ign(vec2 position) {
    return fract(52.9829189 * fract(dot(position, vec2(0.06711056, 0.00583715))));
}

float dither(vec2 position) {
    return dither_ign(position) + dither_ign(position + vec2(17.0, 53.0)) - 1.0;
}
`;

/// The last pass, with the effects drawn right after the blur, which are given the color so far and
/// the position in physical pixels as `color` and `pixel`.
export function upsampleOutputCode(fusedEffects) {
    return `
vec2 sample_uv = vec2(output_uv_offset_x, output_uv_offset_y)
    + cogl_tex_coord_in[0].xy * vec2(output_uv_scale_x, output_uv_scale_y);
vec4 sourceColor = vec4(0.0);
bool needsSource = (level_blend < 1.0) || (opacity_factor < 1.0);
if (needsSource)
    sourceColor = original_sample_uv(sample_uv);
vec4 filteredColor = sourceColor;
if (level_blend > 0.0) {
    vec4 blurred = bms_upsample_output_tent(sample_uv * ${SOURCE_REGION}.xy);
    if (encode_srgb != 0) {
        if (level_blend < 1.0)
            blurred = mix(bms_decode_srgb(sourceColor), blurred, level_blend);
        filteredColor = bms_encode_srgb(blurred);
    } else if (level_blend < 1.0) {
        filteredColor = mix(sourceColor, blurred, level_blend);
    } else {
        filteredColor = blurred;
    }
}
filteredColor.rgb *= brightness;
vec4 color = (opacity_factor < 1.0 ? mix(sourceColor, filteredColor, opacity_factor) : filteredColor) * cogl_color_in.a;
vec2 position = cogl_tex_coord_in[0].xy * vec2(output_width, output_height);
vec2 pixel = position * bms_resource_scale;
${fusedEffects}
color.rgb += dither(pixel) * (1.0 / 255.0) * color.a;
if (corner_radius > 0.0)
    color *= corner_coverage(position);
cogl_color_out = color;
`;
}

function createSnippet(declarations, code) {
    return get_snippet(`${declarations}\n${code}`, () => {
        const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, declarations, null);
        snippet.set_replace(code);
        return snippet;
    });
}

export function levelSize(size, level) {
    return Math.max(1, Math.ceil(size / 2 ** level));
}

export function resizeRenderTarget(target, level, width, height) {
    target.usedWidth = levelSize(width, level);
    target.usedHeight = levelSize(height, level);
    target.framebuffer.set_viewport(0, 0, target.usedWidth, target.usedHeight);
}

export function projectRenderTarget(target, bounds) {
    target.framebuffer.orthographic(bounds.x, bounds.y,
        bounds.x + bounds.width, bounds.y + bounds.height, -1, 1);
}

export function createRenderTarget(context, width, height, { linearFloat = false } = {}) {
    let texture;
    if (linearFloat) {
        texture = Cogl.Texture2D.new_with_format(
            context, width, height, Cogl.PixelFormat.RGBA_FP_16161616_PRE
        );
    } else {
        texture = Cogl.Texture2D.new_with_size(context, width, height);
        texture.set_components(Cogl.TextureComponents.RGBA);
    }
    texture.allocate();

    const framebuffer = Cogl.Offscreen.new_with_texture(texture);
    framebuffer.allocate();
    framebuffer._bms_effect_input = true;

    const layerPipeline = Cogl.Pipeline.new(context);
    layerPipeline.set_layer_texture(0, texture);

    return { texture, framebuffer, layerPipeline, width, height, usedWidth: 0, usedHeight: 0 };
}

export function createPassPipeline(context, texture, declarations, code) {
    const pipeline = Cogl.Pipeline.new(context);
    pipeline.set_layer_texture(0, texture);
    pipeline.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
    pipeline.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
    pipeline.add_snippet(createSnippet(declarations, code));
    return pipeline;
}

export function setFloat(pipeline, name, value) {
    pipeline.set_uniform_1f(pipeline.get_uniform_location(name), value);
}

export function setInt(pipeline, name, value) {
    pipeline.set_uniform_1i(pipeline.get_uniform_location(name), value);
}

// vec2 uniforms are split into two floats, as set_uniform_float() crashes on Mutter < 48.6/49.1
// (broken array introspection)
export function setVector2(pipeline, name, x, y) {
    setFloat(pipeline, `${name}_x`, x);
    setFloat(pipeline, `${name}_y`, y);
}

export function addPassNode(parent, target, pipeline, bounds, name) {
    const layerNode = Clutter.LayerNode.new_to_framebuffer(
        target.framebuffer,
        target.layerPipeline
    );
    layerNode.set_name(name);
    parent.add_child(layerNode);

    const pipelineNode = new Clutter.PipelineNode(pipeline);
    pipelineNode.set_name(`${name} sample`);
    addRectangle(pipelineNode, bounds.x, bounds.y, bounds.width, bounds.height);
    layerNode.add_child(pipelineNode);
}
