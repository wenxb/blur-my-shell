export function getKawaseConfiguration(radius) {
    // Match Gaussian standard deviation ~ radius / 2.5 (so radius 30..45 matches
    // macOS material blur softness while keeping radius=0 crisp).
    const variance = (radius / 2.5) ** 2;
    // Effective variance of one 13-tap Jimenez downsample + 9-tap tent upsample level.
    const firstLevelVariance = 4.25;
    if (variance <= firstLevelVariance)
        return { passes: 1, blend: variance / firstLevelVariance };

    let accumulatedVariance = firstLevelVariance;
    let passes = 2;
    let levelVariance = firstLevelVariance * 4;
    while (accumulatedVariance + levelVariance < variance && passes < 7) {
        accumulatedVariance += levelVariance;
        levelVariance *= 4;
        passes++;
    }

    return {
        passes,
        blend: Math.min(1, (variance - accumulatedVariance) / levelVariance),
    };
}

export function getKawaseInputBounds(bounds, width, height, scale, passes) {
    // Cover the 13-tap downsample and 9-tap tent upsample taps, including linear filtering.
    // Align the crop to the coarsest sampling grid.
    const alignment = 2 ** passes;
    // The complete filter chain reaches less than four coarsest-level pixels.
    const padding = 4 * alignment;
    const left = Math.min(width * scale, Math.max(0,
        Math.floor((bounds.x * scale - padding) / alignment) * alignment));
    const top = Math.min(height * scale, Math.max(0,
        Math.floor((bounds.y * scale - padding) / alignment) * alignment));
    const right = Math.max(left, Math.min(width * scale,
        Math.ceil(((bounds.x + bounds.width) * scale + padding) / alignment) * alignment));
    const bottom = Math.max(top, Math.min(height * scale,
        Math.ceil(((bounds.y + bounds.height) * scale + padding) / alignment) * alignment));
    return {
        x: left / scale,
        y: top / scale,
        width: (right - left) / scale,
        height: (bottom - top) / scale,
    };
}
