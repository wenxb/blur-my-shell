import GObject from 'gi://GObject';

import * as utils from '../../conveniences/utils.js';
import * as uniforms from '../../render/shader/uniforms.js';
const Shell = await utils.import_in_shell_only('gi://Shell');

const SHADER_FILENAME = 'luminosity.glsl';
const SHADER_SOURCE = utils.get_shader_source(Shell, SHADER_FILENAME, import.meta.url);
const DEFAULT_PARAMS = {
    brightness_shift: 0., brightness_multiplicator: 1., contrast: 1., contrast_center: 0.5, saturation_multiplicator: 1., opacity_factor: 1.
};
const FUSED_PASS = utils.IS_IN_PREFERENCES ? null : {
    functions: utils.get_shader_functions(SHADER_SOURCE),
    uniforms: [
        'brightness_shift',
        'brightness_multiplicator',
        'contrast',
        'contrast_center',
        'saturation_multiplicator',
        'opacity_factor',
    ],
    call: prefix => `bms_luminosity(color, ${prefix}brightness_shift, `
        + `${prefix}brightness_multiplicator, ${prefix}contrast, `
        + `${prefix}contrast_center, ${prefix}saturation_multiplicator, `
        + `${prefix}opacity_factor)`,
};


const LUMINOSITY_EFFECT_META = {
        GTypeName: "LuminosityEffect",
        Properties: {
            'brightness_shift': GObject.ParamSpec.double(
                `brightness_shift`,
                `Brightness shift`,
                `Brightness shift value in shader`,
                GObject.ParamFlags.READWRITE,
                -1.0, 1.0,
                0.0,
            ),
            'brightness_multiplicator': GObject.ParamSpec.double(
                `brightness_multiplicator`,
                `Brightness multiplicator`,
                `Brightness multiplicator value in shader`,
                GObject.ParamFlags.READWRITE,
                0.0, 2.0,
                1.0,
            ),
            'contrast': GObject.ParamSpec.double(
                `contrast`,
                `Contrast`,
                `Contrast value in shader`,
                GObject.ParamFlags.READWRITE,
                0.0, 2.0,
                1.0,
            ),
            'contrast_center': GObject.ParamSpec.double(
                `contrast_center`,
                `Contrast center`,
                `Contrast center value in shader`,
                GObject.ParamFlags.READWRITE,
                0.0, 1.0,
                0.5,
            ),
            'saturation_multiplicator': GObject.ParamSpec.double(
                `saturation_multiplicator`,
                `Saturation multiplicator`,
                `Saturation multiplicator value in shader`,
                GObject.ParamFlags.READWRITE,
                0.0, 2.0,
                1.0,
            ),
            'opacity_factor': GObject.ParamSpec.double(
                `opacity_factor`,
                `Opacity factor`,
                `Opacity factor`,
                GObject.ParamFlags.READWRITE,
                0.0, 1.0,
                1.0,
            ),
        }
};

const LuminosityEffectClass = utils.IS_IN_PREFERENCES ? null : class LuminosityEffect extends utils.ShaderEffect {

        constructor(params) {
            super();

            utils.initialize_shader_effect(this, SHADER_SOURCE);


            utils.setup_params(this, params);
        }

        static get default_params() {
            return DEFAULT_PARAMS;
        }

        static get fused_pass() {
            return FUSED_PASS;
        }

        get brightness_shift() {
            return this._brightness_shift;
        }

        set brightness_shift(value) {
            const brightnessShift = utils.clamp(
                value, -1, 1, DEFAULT_PARAMS.brightness_shift
            );
            if (this._brightness_shift !== brightnessShift) {
                this._brightness_shift = brightnessShift;

                uniforms.set_uniform(this, 'brightness_shift', parseFloat(this._brightness_shift));
            }
        }


        get brightness_multiplicator() {
            return this._brightness_multiplicator;
        }

        set brightness_multiplicator(value) {
            const brightnessMultiplicator = utils.clamp(
                value, 0, 2, DEFAULT_PARAMS.brightness_multiplicator
            );
            if (this._brightness_multiplicator !== brightnessMultiplicator) {
                this._brightness_multiplicator = brightnessMultiplicator;

                uniforms.set_uniform(this, 'brightness_multiplicator', parseFloat(this._brightness_multiplicator));
            }
        }

        get contrast() {
            return this._contrast;
        }

        set contrast(value) {
            const contrast = utils.clamp(value, 0, 2, DEFAULT_PARAMS.contrast);
            if (this._contrast !== contrast) {
                this._contrast = contrast;

                uniforms.set_uniform(this, 'contrast', parseFloat(this._contrast));
            }
        }

        get contrast_center() {
            return this._contrast_center;
        }

        set contrast_center(value) {
            const contrastCenter = utils.clamp(
                value, 0, 1, DEFAULT_PARAMS.contrast_center
            );
            if (this._contrast_center !== contrastCenter) {
                this._contrast_center = contrastCenter;

                uniforms.set_uniform(this, 'contrast_center', parseFloat(this._contrast_center));
            }
        }

        get saturation_multiplicator() {
            return this._saturation_multiplicator;
        }

        set saturation_multiplicator(value) {
            const saturationMultiplicator = utils.clamp(
                value, 0, 2, DEFAULT_PARAMS.saturation_multiplicator
            );
            if (this._saturation_multiplicator !== saturationMultiplicator) {
                this._saturation_multiplicator = saturationMultiplicator;

                uniforms.set_uniform(this, 'saturation_multiplicator', parseFloat(this._saturation_multiplicator));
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

export const LuminosityEffect = utils.IS_IN_PREFERENCES
    ? { default_params: DEFAULT_PARAMS }
    : GObject.registerClass(LUMINOSITY_EFFECT_META, LuminosityEffectClass);
