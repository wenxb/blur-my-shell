import { ColorEffect } from './color.js';
import { LuminosityEffect } from './luminosity.js';
import { VibrancyEffect } from './vibrancy.js';
import { RgbToHslEffect } from './rgb_to_hsl.js';
import { HslToRgbEffect } from './hsl_to_rgb.js';

export function get_color_effects(_) {
    return {
        vibrancy: {
            class: VibrancyEffect,
            name: _("Vibrancy"),
            description: _("macOS-style frosted glass material with saturation boost, luminance range mapping, and layered tinting."),
            editable_params: {
                saturation: {
                    name: _("Saturation"),
                    description: _("Luminance-preserving color saturation multiplier (values around 1.6–1.9 recreate macOS vibrancy)."),
                    type: "float",
                    min: 0.0,
                    max: 2.5,
                    increment: 0.05,
                    big_increment: 0.25,
                    digits: 2
                },
                brightness: {
                    name: _("Brightness"),
                    description: _("Perceptual luminance shift applied before range mapping."),
                    type: "float",
                    min: -0.5,
                    max: 0.5,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                contrast: {
                    name: _("Contrast"),
                    description: _("Perceptual luminance contrast around mid-gray."),
                    type: "float",
                    min: 0.5,
                    max: 1.5,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                luminance_min: {
                    name: _("Luminance floor"),
                    description: _("Lifts very dark backdrops to keep frosted glass visible and readable."),
                    type: "float",
                    min: 0.0,
                    max: 1.0,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                luminance_max: {
                    name: _("Luminance ceiling"),
                    description: _("Compresses bright backdrops so foreground text stays legible."),
                    type: "float",
                    min: 0.0,
                    max: 1.0,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                tint_color: {
                    name: _("Glass tint"),
                    description: _("Primary translucent glass color fill."),
                    type: "rgba",
                    use_alpha: true
                },
                blend_color: {
                    name: _("Adaptive blend tint"),
                    description: _("Secondary color layer blended with the chosen compositing mode."),
                    type: "rgba",
                    use_alpha: true
                },
                blend_mode: {
                    name: _("Adaptive blend mode"),
                    description: _("Darken suits light glass materials; Lighten suits dark glass materials."),
                    type: "dropdown",
                    options: [
                        _("Normal"),
                        _("Lighten"),
                        _("Darken"),
                        _("Plus lighter"),
                        _("Plus darker"),
                        _("Soft light"),
                        _("Overlay"),
                        _("Screen"),
                        _("Multiply"),
                        _("Luminosity")
                    ]
                },
                grain: {
                    name: _("Frosted micro-grain"),
                    description: _("Subtle zero-mean texture that gives frosted glass tactile depth."),
                    type: "float",
                    min: 0.0,
                    max: 0.2,
                    increment: 0.005,
                    big_increment: 0.02,
                    digits: 3
                },
            }
        },
        color: {
            class: ColorEffect,
            name: _("Color"),
            description: _("An effect that blends a color into the pipeline."),
            // TODO make this RGB + blend
            editable_params: {
                color: {
                    name: _("Color"),
                    description: _("The color to blend in. The blending amount is controlled by the opacity of the color."),
                    type: "rgba",
                    use_alpha: true
                },
                blend_mode: {
                    name: _("Blend mode"),
                    description: _("How the color is blended in."),
                    type: "dropdown",
                    options: [
                        _("Normal"),
                        _("Multiply"),
                        _("Screen"),
                        _("Overlay"),
                        _("Darken"),
                        _("Lighten"),
                        _("Plus darker"),
                        _("Plus lighter"),
                        _("Color dodge"),
                        _("Color burn"),
                        _("Hard light"),
                        _("Soft light"),
                        _("Difference"),
                        _("Exclusion"),
                        _("Hue"),
                        _("Saturation"),
                        _("Color"),
                        _("Luminosity")
                    ]
                }
            }
        },
        luminosity: {
            class: LuminosityEffect,
            name: _("Luminosity"),
            description: _("An effect that affects the luminosity of the image."),
            editable_params: {
                brightness_shift: {
                    name: _("Shift brightness"),
                    description: _("The brightness to add or remove from the image."),
                    type: "float",
                    min: -1.,
                    max: 1.,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                brightness_multiplicator: {
                    name: _("Brightness multiplier"),
                    description: _("Multiplies image brightness; 0 is black and 1 leaves brightness unchanged."),
                    type: "float",
                    min: 0.,
                    max: 2.,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                contrast: {
                    name: _("Contrast"),
                    description: _("Adjusts image contrast around the selected contrast center."),
                    type: "float",
                    min: 0.,
                    max: 2.,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                contrast_center: {
                    name: _("Contrast center"),
                    description: _("The center of the contrast to use."),
                    type: "float",
                    min: 0.,
                    max: 1.,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
                saturation_multiplicator: {
                    name: _("Saturation"),
                    description: _("Multiplies image saturation; 0 removes all color and 1 leaves saturation unchanged."),
                    type: "float",
                    min: 0.,
                    max: 2.,
                    increment: 0.01,
                    big_increment: 0.1,
                    digits: 2
                },
            }
        },
        rgb_to_hsl: {
            class: RgbToHslEffect,
            name: _("RGB to HSL (advanced effect)"),
            description: _("Converts the image from RGBA color space to HSLA."),
            editable_params: {}
        },
        hsl_to_rgb: {
            class: HslToRgbEffect,
            name: _("HSL to RGB (advanced effect)"),
            description: _("Converts the image from HSLA color space to RGBA."),
            editable_params: {}
        },
    };
}
