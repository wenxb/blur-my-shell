import { set_pipeline_uniform, uniform_type } from '../../render/shader/uniforms.js';

/// The per-pixel effects drawn right after a blur, which its last pass draws as well so that they
/// don't need a texture and a full-size pass each. Every effect gets uniforms of its own, prefixed
/// with its place in the list.
export class FusedEffects {
    constructor(effects = []) {
        this.effects = effects;
        this.passes = effects.map(effect => effect.constructor.fused_pass);
        this.pipeline = null;
        this.applied = [];
        this.bindings = [];
    }

    get declarations() {
        const functions = [...new Set(this.passes.map(pass => pass.functions))];
        const uniforms = this.passes.flatMap((pass, index) => [
            `uniform float fused${index}_enabled;`,
            ...pass.uniforms.map(name => `uniform ${uniform_type(name)} fused${index}_${name};`),
        ]);
        return [...functions, ...uniforms].join('\n');
    }

    get code() {
        return this.passes.map((pass, index) =>
            `if (fused${index}_enabled > 0.5)\n    color = ${pass.call(`fused${index}_`)};`
        ).join('\n');
    }

    /// Uploads only the uniforms that changed since the last paint, using cached locations.
    upload(pipeline) {
        const count = this.effects.length;
        if (count === 0)
            return;

        if (this.pipeline !== pipeline) {
            this.pipeline = pipeline;
            this.applied = new Array(count);
            this.bindings = new Array(count);
            for (let i = 0; i < count; i++) {
                this.applied[i] = new Map();
                const names = this.passes[i].uniforms;
                const locations = new Int32Array(names.length);
                for (let j = 0; j < names.length; j++)
                    locations[j] = pipeline.get_uniform_location(`fused${i}_${names[j]}`);
                this.bindings[i] = {
                    enabledLoc: pipeline.get_uniform_location(`fused${i}_enabled`),
                    names,
                    locations,
                };
            }
        }

        for (let i = 0; i < count; i++) {
            const effect = this.effects[i];
            const applied = this.applied[i];
            const binding = this.bindings[i];

            const enabled = effect.enabled ? 1 : 0;
            if (applied.get('enabled') !== enabled) {
                set_pipeline_uniform(pipeline, binding.enabledLoc, 'enabled', enabled);
                applied.set('enabled', enabled);
            }

            const uniforms = effect._bms_uniforms;
            if (!uniforms)
                continue;

            const names = binding.names;
            const locations = binding.locations;
            for (let j = 0; j < names.length; j++) {
                const name = names[j];
                const value = uniforms.get(name);
                if (applied.get(name) !== value) {
                    set_pipeline_uniform(pipeline, locations[j], name, value);
                    applied.set(name, value);
                }
            }
        }
    }
}
