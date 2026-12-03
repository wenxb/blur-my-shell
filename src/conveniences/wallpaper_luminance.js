import Gio from 'gi://Gio';
import GdkPixbuf from 'gi://GdkPixbuf';
import { is_light_style } from './style.js';

const BRIGHT_TOP_THRESHOLD = 0.62;
const SAMPLE_WIDTH = 64;
const SAMPLE_HEIGHT = 36;
const TOP_ROWS = 3;

let background_settings = null;
let cached_key = null;
let cached_luminance = null;

export function enable_wallpaper_luminance() {
    background_settings = new Gio.Settings({ schema_id: 'org.gnome.desktop.background' });
    cached_key = null;
    cached_luminance = null;
}

export function disable_wallpaper_luminance() {
    background_settings = null;
    cached_key = null;
    cached_luminance = null;
}

function parse_color_luminance(color_str) {
    if (!color_str)
        return null;

    const hex = color_str.trim();
    if (hex.startsWith('#')) {
        let r, g, b;
        if (hex.length === 7) {
            r = parseInt(hex.slice(1, 3), 16) / 255;
            g = parseInt(hex.slice(3, 5), 16) / 255;
            b = parseInt(hex.slice(5, 7), 16) / 255;
        } else if (hex.length === 13) {
            r = parseInt(hex.slice(1, 5), 16) / 65535;
            g = parseInt(hex.slice(5, 9), 16) / 65535;
            b = parseInt(hex.slice(9, 13), 16) / 65535;
        } else {
            return null;
        }
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    const match = hex.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (match) {
        const r = parseInt(match[1], 10) / 255;
        const g = parseInt(match[2], 10) / 255;
        const b = parseInt(match[3], 10) / 255;
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    return null;
}

function sample_image_top_luminance(uri) {
    if (!uri)
        return null;

    try {
        const file = uri.includes('://')
            ? Gio.File.new_for_uri(uri)
            : Gio.File.new_for_path(uri);
        const path = file.get_path();
        if (!path || path.endsWith('.xml'))
            return null;

        const pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(
            path, SAMPLE_WIDTH, SAMPLE_HEIGHT, false
        );
        const width = pixbuf.get_width();
        const height = pixbuf.get_height();
        const channels = pixbuf.get_n_channels();
        const rowstride = pixbuf.get_rowstride();
        const pixels = pixbuf.get_pixels();
        if (!pixels || channels < 3 || width <= 0 || height <= 0)
            return null;

        const rows = Math.min(TOP_ROWS, height);
        let sum = 0;
        let count = 0;
        for (let y = 0; y < rows; y++) {
            const row_offset = y * rowstride;
            for (let x = 0; x < width; x++) {
                const i = row_offset + x * channels;
                sum += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
                count++;
            }
        }
        return count > 0 ? sum / count : null;
    } catch (_e) {
        return null;
    }
}

export function get_wallpaper_top_luminance() {
    if (!background_settings)
        return null;

    const light = is_light_style();
    const options = background_settings.get_string('picture-options') ?? '';
    const uri = background_settings.get_string(light ? 'picture-uri' : 'picture-uri-dark') ?? '';
    const primary = background_settings.get_string('primary-color') ?? '';
    const key = `${light}|${options}|${uri}|${primary}`;

    if (key === cached_key)
        return cached_luminance;

    cached_key = key;
    if (options === 'none' || !uri) {
        cached_luminance = parse_color_luminance(primary);
    } else {
        cached_luminance = sample_image_top_luminance(uri)
            ?? parse_color_luminance(primary);
    }
    return cached_luminance;
}

/// Returns true only when the top strip of the current wallpaper is genuinely bright,
/// matching macOS menu bar behavior (subtle dark-tinted bar + white text over dark/colorful
/// wallpapers even in Light Mode; subtle light bar + dark text over bright wallpapers).
export function is_wallpaper_top_bright() {
    const lum = get_wallpaper_top_luminance();
    return lum !== null && lum >= BRIGHT_TOP_THRESHOLD;
}

export function connect_wallpaper_changes(connections, callback) {
    if (!background_settings)
        return;

    let last_bright = is_wallpaper_top_bright();
    const on_change = () => {
        cached_key = null;
        const bright = is_wallpaper_top_bright();
        if (bright === last_bright)
            return;
        last_bright = bright;
        callback();
    };

    connections.connect(
        background_settings,
        [
            'changed::picture-uri',
            'changed::picture-uri-dark',
            'changed::picture-options',
            'changed::primary-color',
        ],
        on_change
    );
}
