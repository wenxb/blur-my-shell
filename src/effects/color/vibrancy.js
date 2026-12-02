import GObject from 'gi://GObject';

import * as utils from '../../conveniences/utils.js';
import * as uniforms from '../../render/shader/uniforms.js';

const Shell = await utils.import_in_shell_only('gi://Shell');

const SHADER_FILENAME = 'vibrancy.glsl';
const SHADER_SOURCE = utils.get_shader_source(Shell, SHADER_FILENAME, import.meta.url);
const DEFAULT_PARAMS = {
    saturation: 1.38,
    brightness: 0.0,
    contrast: 0.95,
    luminance_min: 0.12,
    luminance_max: 0.97,
    tint_color: [0.965, 0.965, 0.965, 0.72],
    blend_color: [0.95, 0.95, 0.95, 0.12],
    blend_mode: 2,
    grain: 0.012,
    opacity_factor: 1.0,
};

const FUSED_PASS = utils.IS_IN_PREFERENCES ? null : {
    functions: utils.get_shader_functions(SHADER_SOURCE),
    uniforms: [
        'saturation',
        'brightness',
        'contrast',
        'luminance_min',
        'luminance_max',
        'tint_r',
        'tint_g',
        'tint_b',
        'tint_a',
        'blend_r',
        'blend_g',
        'blend_b',
        'blend_a',
        'mode',
        'grain',
        'opacity_factor',
    ],
    call: prefix => `bms_vibrancy(color, pixel, ${prefix}saturation, ${prefix}brightness, `
        + `${prefix}contrast, ${prefix}luminance_min, ${prefix}luminance_max, `
        + `vec4(${prefix}tint_r, ${prefix}tint_g, ${prefix}tint_b, ${prefix}tint_a), `
        + `vec4(${prefix}blend_r, ${prefix}blend_g, ${prefix}blend_b, ${prefix}blend_a), `
        + `${prefix}mode, ${prefix}grain, ${prefix}opacity_factor)`,
};

const VIBRANCY_EFFECT_META = {
    GTypeName: 'BmsVibrancyEffect',
    Properties: {
        'saturation': GObject.ParamSpec.double(
            'saturation', 'Saturation', 'Luminance-preserving saturation multiplier',
            GObject.ParamFlags.READWRITE, 0.0, 2.5, DEFAULT_PARAMS.saturation
        ),
        'brightness': GObject.ParamSpec.double(
            'brightness', 'Brightness', 'Perceptual luminance offset',
            GObject.ParamFlags.READWRITE, -0.5, 0.5, DEFAULT_PARAMS.brightness
        ),
        'contrast': GObject.ParamSpec.double(
            'contrast', 'Contrast', 'Perceptual luminance contrast',
            GObject.ParamFlags.READWRITE, 0.5, 1.5, DEFAULT_PARAMS.contrast
        ),
        'luminance_min': GObject.ParamSpec.double(
            'luminance_min', 'Luminance min', 'Minimum output luminance',
            GObject.ParamFlags.READWRITE, 0.0, 1.0, DEFAULT_PARAMS.luminance_min
        ),
        'luminance_max': GObject.ParamSpec.double(
            'luminance_max', 'Luminance max', 'Maximum output luminance',
            GObject.ParamFlags.READWRITE, 0.0, 1.0, DEFAULT_PARAMS.luminance_max
        ),
        'blend_mode': GObject.ParamSpec.int(
            'blend_mode', 'Blend mode', 'Secondary vibrancy blend mode',
            GObject.ParamFlags.READWRITE, 0, 9, DEFAULT_PARAMS.blend_mode
        ),
        'grain': GObject.ParamSpec.double(
            'grain', 'Grain', 'Subtle zero-mean frosted glass micro-grain',
            GObject.ParamFlags.READWRITE, 0.0, 0.2, DEFAULT_PARAMS.grain
        ),
        'opacity_factor': GObject.ParamSpec.double(
            'opacity_factor', 'Opacity factor', 'Opacity factor',
            GObject.ParamFlags.READWRITE, 0.0, 1.0, DEFAULT_PARAMS.opacity_factor
        ),
    },
};

const VibrancyEffectClass = utils.IS_IN_PREFERENCES ? null : class VibrancyEffect extends utils.ShaderEffect {
    constructor(params) {
        super();

        utils.initialize_shader_effect(this, SHADER_SOURCE);

        this._tint_r = null;
        this._tint_g = null;
        this._tint_b = null;
        this._tint_a = null;
        this._blend_r = null;
        this._blend_g = null;
        this._blend_b = null;
        this._blend_a = null;

        utils.setup_params(this, params);
    }

    static get default_params() {
        return DEFAULT_PARAMS;
    }

    static get fused_pass() {
        return FUSED_PASS;
    }

    set(params) {
        utils.setup_params(this, params);
    }

    get saturation() {
        return this._saturation;
    }

    set saturation(value) {
        const saturation = utils.clamp(value, 0, 2.5, DEFAULT_PARAMS.saturation);
        if (this._saturation !== saturation) {
            this._saturation = saturation;
            uniforms.set_uniform(this, 'saturation', parseFloat(this._saturation));
        }
    }

    get brightness() {
        return this._brightness;
    }

    set brightness(value) {
        const brightness = utils.clamp(value, -0.5, 0.5, DEFAULT_PARAMS.brightness);
        if (this._brightness !== brightness) {
            this._brightness = brightness;
            uniforms.set_uniform(this, 'brightness', parseFloat(this._brightness));
        }
    }

    get contrast() {
        return this._contrast;
    }

    set contrast(value) {
        const contrast = utils.clamp(value, 0.5, 1.5, DEFAULT_PARAMS.contrast);
        if (this._contrast !== contrast) {
            this._contrast = contrast;
            uniforms.set_uniform(this, 'contrast', parseFloat(this._contrast));
        }
    }

    get luminance_min() {
        return this._luminance_min;
    }

    set luminance_min(value) {
        const luminanceMin = utils.clamp(value, 0, 1, DEFAULT_PARAMS.luminance_min);
        if (this._luminance_min !== luminanceMin) {
            this._luminance_min = luminanceMin;
            uniforms.set_uniform(this, 'luminance_min', parseFloat(this._luminance_min));
        }
    }

    get luminance_max() {
        return this._luminance_max;
    }

    set luminance_max(value) {
        const luminanceMax = utils.clamp(value, 0, 1, DEFAULT_PARAMS.luminance_max);
        if (this._luminance_max !== luminanceMax) {
            this._luminance_max = luminanceMax;
            uniforms.set_uniform(this, 'luminance_max', parseFloat(this._luminance_max));
        }
    }

    get tint_color() {
        return [this._tint_r, this._tint_g, this._tint_b, this._tint_a];
    }

    set tint_color(rgba) {
        const [r, g, b, a] = Array.isArray(rgba) ? rgba : DEFAULT_PARAMS.tint_color;
        const nr = utils.clamp(r, 0, 1, DEFAULT_PARAMS.tint_color[0]);
        const ng = utils.clamp(g, 0, 1, DEFAULT_PARAMS.tint_color[1]);
        const nb = utils.clamp(b, 0, 1, DEFAULT_PARAMS.tint_color[2]);
        const na = utils.clamp(a, 0, 1, DEFAULT_PARAMS.tint_color[3]);
        if (this._tint_r !== nr) {
            this._tint_r = nr;
            uniforms.set_uniform(this, 'tint_r', parseFloat(nr));
        }
        if (this._tint_g !== ng) {
            this._tint_g = ng;
            uniforms.set_uniform(this, 'tint_g', parseFloat(ng));
        }
        if (this._tint_b !== nb) {
            this._tint_b = nb;
            uniforms.set_uniform(this, 'tint_b', parseFloat(nb));
        }
        if (this._tint_a !== na) {
            this._tint_a = na;
            uniforms.set_uniform(this, 'tint_a', parseFloat(na));
        }
    }

    get blend_color() {
        return [this._blend_r, this._blend_g, this._blend_b, this._blend_a];
    }

    set blend_color(rgba) {
        const [r, g, b, a] = Array.isArray(rgba) ? rgba : DEFAULT_PARAMS.blend_color;
        const nr = utils.clamp(r, 0, 1, DEFAULT_PARAMS.blend_color[0]);
        const ng = utils.clamp(g, 0, 1, DEFAULT_PARAMS.blend_color[1]);
        const nb = utils.clamp(b, 0, 1, DEFAULT_PARAMS.blend_color[2]);
        const na = utils.clamp(a, 0, 1, DEFAULT_PARAMS.blend_color[3]);
        if (this._blend_r !== nr) {
            this._blend_r = nr;
            uniforms.set_uniform(this, 'blend_r', parseFloat(nr));
        }
        if (this._blend_g !== ng) {
            this._blend_g = ng;
            uniforms.set_uniform(this, 'blend_g', parseFloat(ng));
        }
        if (this._blend_b !== nb) {
            this._blend_b = nb;
            uniforms.set_uniform(this, 'blend_b', parseFloat(nb));
        }
        if (this._blend_a !== na) {
            this._blend_a = na;
            uniforms.set_uniform(this, 'blend_a', parseFloat(na));
        }
    }

    get blend_mode() {
        return this._blend_mode;
    }

    set blend_mode(value) {
        const blendMode = utils.clamp_integer(value, 0, 9, DEFAULT_PARAMS.blend_mode);
        if (this._blend_mode !== blendMode) {
            this._blend_mode = blendMode;
            uniforms.set_uniform(this, 'mode', this._blend_mode);
        }
    }

    get grain() {
        return this._grain;
    }

    set grain(value) {
        const grain = utils.clamp(value, 0, 0.2, DEFAULT_PARAMS.grain);
        if (this._grain !== grain) {
            this._grain = grain;
            uniforms.set_uniform(this, 'grain', parseFloat(this._grain));
        }
    }

    get opacity_factor() {
        return this._opacity_factor;
    }

    set opacity_factor(value) {
        const opacityFactor = utils.clamp(value, 0, 1, DEFAULT_PARAMS.opacity_factor);
        if (this._opacity_factor !== opacityFactor) {
            this._opacity_factor = opacityFactor;
            uniforms.set_uniform(this, 'opacity_factor', parseFloat(this._opacity_factor));
        }
    }

    vfunc_paint_target(paint_node, paint_context) {
        uniforms.upload_uniforms(this);
        super.vfunc_paint_target(paint_node, paint_context);
    }
};

export const VibrancyEffect = utils.IS_IN_PREFERENCES
    ? { default_params: DEFAULT_PARAMS }
    : GObject.registerClass(VIBRANCY_EFFECT_META, VibrancyEffectClass);
