const INTEGRAL_UNIFORMS = new Set([
    'corners_bottom',
    'corners_top',
    'divider',
    'downsampling_mode',
    'factor',
    'fresnel_two_sided',
    'image_mode',
    'mode',
    'operation',
    'straight_corners',
    'texture_repeat',
    'octaves',
    'vapor_octaves',
]);

const PIPELINE_LOCATIONS = new WeakMap();

function get_cached_location(pipeline, name) {
    let cache = PIPELINE_LOCATIONS.get(pipeline);
    if (!cache) {
        cache = new Map();
        PIPELINE_LOCATIONS.set(pipeline, cache);
    }
    let location = cache.get(name);
    if (location === undefined) {
        location = pipeline.get_uniform_location(name);
        cache.set(name, location);
    }
    return location;
}

export function uniform_type(name) {
    return INTEGRAL_UNIFORMS.has(name) ? 'int' : 'float';
}

export function set_pipeline_uniform(pipeline, location, name, value) {
    if (INTEGRAL_UNIFORMS.has(name))
        pipeline.set_uniform_1i(location, Math.trunc(value));
    else
        pipeline.set_uniform_1f(location, value);
}

export function set_uniform(effect, name, value) {
    if (!effect._bms_uniforms)
        effect._bms_uniforms = new Map();

    if (effect._bms_uniforms.get(name) === value)
        return;
    effect._bms_uniforms.set(name, value);
    if (!effect._bms_dirty_uniforms)
        effect._bms_dirty_uniforms = new Set();
    effect._bms_dirty_uniforms.add(name);
    effect._bms_uniforms_dirty = true;
    effect.queue_repaint();
}

export function mark_dirty(effect) {
    if (effect._bms_uniforms) {
        effect._bms_uploaded_pipeline = null;
        effect._bms_uniforms_dirty = true;
    }
}

/// Uploads only the uniforms changed since the last paint, using cached locations per pipeline.
export function upload_uniforms(effect) {
    if (!effect._bms_uniforms)
        return;

    const pipeline = effect.get_pipeline();
    const pipeline_changed = effect._bms_uploaded_pipeline !== pipeline;
    if (!pipeline_changed && !effect._bms_uniforms_dirty)
        return;

    if (pipeline_changed || !effect._bms_dirty_uniforms) {
        for (const [name, value] of effect._bms_uniforms)
            set_pipeline_uniform(pipeline, get_cached_location(pipeline, name), name, value);
        effect._bms_uploaded_pipeline = pipeline;
    } else {
        for (const name of effect._bms_dirty_uniforms)
            set_pipeline_uniform(
                pipeline,
                get_cached_location(pipeline, name),
                name,
                effect._bms_uniforms.get(name)
            );
    }

    effect._bms_dirty_uniforms?.clear();
    effect._bms_uniforms_dirty = false;
}
