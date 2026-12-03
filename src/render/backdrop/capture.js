import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';
import St from 'gi://St';
import { DelayedRelease } from '../delayed_release.js';
import { BackdropOutputEffect } from './output.js';
import { registerBackdrop, unregisterBackdrop, queueBackdropRedraw } from './damage.js';
import { get_painted_view, get_view_framebuffer, get_view_paint } from './painted_view.js';
import { get_snippet } from '../shader/snippet_cache.js';
import {
    getTextureCapacity,
    largestViewSize,
    TEXTURE_REGION_SOURCE,
    TextureRegion,
    textureFits,
    textureRegionDeclarations,
} from '../shader/texture_region.js';

const PIXEL_EPSILON = 1 / 1024;
const MAX_BLEED_LOGICAL = 76;
// a clone that stopped being painted, like a workspace thumbnail once the overview closes
const CLONE_TARGET_LIFETIME_US = 1000000;
const CAPTURE_TEXTURE_REGION = 'bms_capture_region';

function getCaptureSnippet() {
    return get_snippet(CAPTURE_TEXTURE_REGION, () => {
        const snippet = Cogl.Snippet.new(
            Cogl.SnippetHook.TEXTURE_LOOKUP,
            `${textureRegionDeclarations(CAPTURE_TEXTURE_REGION)}\n${TEXTURE_REGION_SOURCE}`,
            null
        );
        snippet.set_replace(
            `cogl_texel = bms_sample_region(cogl_sampler, cogl_tex_coord.st, ${CAPTURE_TEXTURE_REGION});`
        );
        return snippet;
    });
}

// Mutter 48 renamed `cogl_blit_framebuffer()` to `cogl_framebuffer_blit()`
const blitFramebuffer = Cogl.Framebuffer.prototype.blit
    ? (source, ...args) => source.blit(...args)
    : Cogl.blit_framebuffer;

function captureGeometry(actor, framebuffer, bleedPx = 0) {
    // rows of the modelview-projection matrix, which transforms row vectors
    const m = framebuffer.get_modelview_matrix()
        .multiply(framebuffer.get_projection_matrix())
        .to_float();
    const viewportX = framebuffer.get_viewport_x();
    const viewportY = framebuffer.get_viewport_y();
    const halfW = framebuffer.get_viewport_width() * 0.5;
    const halfH = framebuffer.get_viewport_height() * 0.5;
    const aw = actor.width;
    const ah = actor.height;
    const m0 = m[0], m1 = m[1], m3 = m[3];
    const m4 = m[4], m5 = m[5], m7 = m[7];
    const m12 = m[12], m13 = m[13], m15 = m[15];

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < 4; i++) {
        const x = (i & 1) ? aw : 0;
        const y = (i & 2) ? ah : 0;
        const w = x * m3 + y * m7 + m15;
        const px = viewportX + ((x * m0 + y * m4 + m12) / w + 1) * halfW;
        const py = viewportY + (1 - (x * m1 + y * m5 + m13) / w) * halfH;
        if (!Number.isFinite(px) || !Number.isFinite(py))
            return null;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
    }
    return geometryFromExtents(minX, minY, maxX, maxY, framebuffer, bleedPx);
}

/// The geometry of the actor in a stage view's framebuffer, from its position on the stage.
function viewCaptureGeometry(actor, view, bleedPx = 0) {
    const layout = view.layout;
    const scale = view.get_scale();
    const vertices = actor.get_abs_allocation_vertices();
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < vertices.length; i++) {
        const v = vertices[i];
        const px = (v.x - layout.x) * scale;
        const py = (v.y - layout.y) * scale;
        if (!Number.isFinite(px) || !Number.isFinite(py))
            return null;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
    }
    return geometryFromExtents(minX, minY, maxX, maxY, view.get_framebuffer(), bleedPx);
}

/// Mirrors when Clutter paints an actor offscreen for its offscreen redirect. Its paint opacity is
/// overridden to opaque while that happens, so the opacity is computed from its parent instead.
function isRedirectedOffscreen(actor) {
    const redirect = actor.offscreen_redirect;
    if (redirect & (Clutter.OffscreenRedirect.ALWAYS | Clutter.OffscreenRedirect.ON_IDLE))
        return true;
    if (!(redirect & Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY))
        return false;
    const parentOpacity = actor.get_parent().get_paint_opacity();
    return actor.opacity * parentOpacity < 255 * 255 && actor.has_overlaps();
}

function isPaintedOffscreen(actor) {
    return isRedirectedOffscreen(actor) || actor.get_effects()
        .some(effect => effect instanceof Clutter.OffscreenEffect && effect.enabled);
}

/// Like a window dimmed by GNOME Shell while it has an attached modal dialog, whose offscreen holds
/// none of what is behind it. An offscreen around the windows too, like the grayscale of screen time
/// limits, already holds what is behind, while the stage view only has the last frame.
function isBackdropOutsideOffscreen(actor) {
    let outermost = null;
    for (let ancestor = actor.get_parent(); ancestor; ancestor = ancestor.get_parent()) {
        if (isPaintedOffscreen(ancestor))
            outermost = ancestor;
    }
    return outermost !== null && !outermost.contains(global.window_group);
}

function geometryFromExtents(minX, minY, maxX, maxY, framebuffer, bleedPx = 0) {
    const fbWidth = framebuffer.get_width();
    const fbHeight = framebuffer.get_height();

    const actorSourceX = Math.floor(minX + PIXEL_EPSILON);
    const actorSourceY = Math.floor(minY + PIXEL_EPSILON);
    const actorWidth = Math.max(1, Math.ceil(maxX - PIXEL_EPSILON) - actorSourceX);
    const actorHeight = Math.max(1, Math.ceil(maxY - PIXEL_EPSILON) - actorSourceY);

    const actorClippedX = Math.max(0, actorSourceX);
    const actorClippedY = Math.max(0, actorSourceY);
    const destinationX = actorClippedX - actorSourceX;
    const destinationY = actorClippedY - actorSourceY;
    const actorCopyWidth = Math.max(0, Math.min(
        actorWidth - destinationX,
        fbWidth - actorClippedX
    ));
    const actorCopyHeight = Math.max(0, Math.min(
        actorHeight - destinationY,
        fbHeight - actorClippedY
    ));

    // Extend sampling beyond the actor bounds inside the framebuffer so blur taps
    // near thin edges (panel, dock, popups) see real surrounding pixels instead of clamping.
    const bleed = Math.max(0, Math.round(bleedPx));
    const padLeft = actorSourceX >= 0 && actorCopyWidth > 0
        ? Math.min(bleed, actorClippedX) : 0;
    const padTop = actorSourceY >= 0 && actorCopyHeight > 0
        ? Math.min(bleed, actorClippedY) : 0;
    const actorRight = actorSourceX + actorWidth;
    const actorBottom = actorSourceY + actorHeight;
    const padRight = actorRight <= fbWidth && actorCopyWidth > 0
        ? Math.min(bleed, fbWidth - actorRight) : 0;
    const padBottom = actorBottom <= fbHeight && actorCopyHeight > 0
        ? Math.min(bleed, fbHeight - actorBottom) : 0;

    return {
        sourceX: actorClippedX - padLeft,
        sourceY: actorClippedY - padTop,
        destinationX,
        destinationY,
        copyWidth: actorCopyWidth + padLeft + padRight,
        copyHeight: actorCopyHeight + padTop + padBottom,
        width: actorWidth + padLeft + padRight,
        height: actorHeight + padTop + padBottom,
        actorSourceX: actorClippedX,
        actorSourceY: actorClippedY,
        actorCopyWidth,
        actorCopyHeight,
        actorDestX: destinationX + padLeft,
        actorDestY: destinationY + padTop,
        actorWidth,
        actorHeight,
    };
}

function captureRectangles(paintContext, view, geometry) {
    const { sourceX, sourceY, copyWidth, copyHeight } = geometry;
    const full = { x: sourceX, y: sourceY, width: copyWidth, height: copyHeight };
    const damage = paintContext.get_redraw_clip();
    if (!damage || !view)
        return [full];

    const layout = view.layout;
    const scale = view.get_scale();
    // Mutter only repaints its framebuffer clip, and hands us that clip grown out to logical pixels.
    // At fractional scales its edges can cover pixels left over from an older frame, so an edge
    // inside the capture steps in by a logical pixel.
    const inset = Number.isInteger(scale) ? 0 : 1;
    const start = (logical, limit) => Math.floor(logical * scale) <= limit
        ? limit : Math.ceil((logical + inset) * scale);
    const end = (logical, limit) => Math.ceil(logical * scale) >= limit
        ? limit : Math.floor((logical - inset) * scale);

    const rectangles = [];
    const iterator = new Mtk.RegionIterator();
    for (iterator.init(damage); !iterator.at_end(); iterator.next()) {
        const rect = iterator.rectangle;
        const x = start(rect.x - layout.x, sourceX);
        const y = start(rect.y - layout.y, sourceY);
        const right = end(rect.x + rect.width - layout.x, sourceX + copyWidth);
        const bottom = end(rect.y + rect.height - layout.y, sourceY + copyHeight);
        if (right > x && bottom > y)
            rectangles.push({ x, y, width: right - x, height: bottom - y });
    }
    return rectangles;
}

function coversCapture(rectangles, geometry) {
    const targetX = geometry.actorSourceX;
    const targetY = geometry.actorSourceY;
    const targetW = geometry.actorCopyWidth;
    const targetH = geometry.actorCopyHeight;
    if (targetW <= 0 || targetH <= 0)
        return true;
    if (rectangles.length === 1) {
        const rect = rectangles[0];
        return rect.x <= targetX && rect.y <= targetY
            && rect.x + rect.width >= targetX + targetW
            && rect.y + rect.height >= targetY + targetH;
    }
    const bounds = new Mtk.Rectangle({
        x: targetX,
        y: targetY,
        width: targetW,
        height: targetH,
    });
    const uncovered = Mtk.Region.create_rectangle(bounds);
    for (const rect of rectangles)
        uncovered.subtract_rectangle(new Mtk.Rectangle(rect));
    return uncovered.is_empty();
}

export const BackdropCaptureEffect = GObject.registerClass({
    GTypeName: 'BmsBackdropCaptureEffect',
}, class BackdropCaptureEffect extends Clutter.Effect {
    _init(contentActor, hiddenRelease) {
        super._init();
        this.contentActor = contentActor;
        this.hiddenRelease = hiddenRelease;
        this.cloneRelease = new DelayedRelease(() => this.releaseClones());
        this.target = null;
        this.targets = new Map();
        this.cloneTargets = new Map();
        this.cloneViewPaint = -1;
        this.clonesPainted = 0;
        this.viewDestroyIds = new Map();
        this.actorGeometry = null;
        this.blurEffect = null;
        this.output = new St.Widget();
        this.output.add_constraint(new Clutter.BindConstraint({
            source: contentActor,
            coordinate: Clutter.BindCoordinate.SIZE,
        }));
        this.output.add_effect(new BackdropOutputEffect(this));
        this.output.connect('destroy', () => this.output = null);
        contentActor.add_child(this.output);
    }

    getBleedPixels(view) {
        const blur = this.blurEffect;
        const maxRadius = blur?.enabled ? (blur.unscaled_radius ?? 0) : 0;
        if (maxRadius <= 0)
            return 0;

        const actor = this.get_actor();
        const stage = actor?.get_stage();
        const themeScale = stage ? St.ThemeContext.get_for_stage(stage).scale_factor : 1;
        const scale = view ? view.get_scale() : (actor?.get_resource_scale() ?? 1);
        const logicalBleed = Math.min(MAX_BLEED_LOGICAL, Math.ceil(maxRadius * themeScale * 0.75));
        return Math.ceil(logicalBleed * scale);
    }

    ensureFramebuffer(targets, key, width, height, sourceFramebuffer, view) {
        const context = sourceFramebuffer.get_context();
        const cached = targets.get(key);
        const reusable = cached?.context === context
            && (!view || cached.sourceFramebuffer === sourceFramebuffer);
        if (reusable && textureFits(cached, width, height, cached.width, cached.height)) {
            if (cached.usedWidth !== width || cached.usedHeight !== height) {
                cached.usedWidth = width;
                cached.usedHeight = height;
                cached.framebuffer.clear4f(Cogl.BufferBit.COLOR, 0, 0, 0, 0);
                cached.region.update(cached);
                cached.needsFullCapture = true;
            }
            this.target = cached;
            return;
        }

        let textureWidth = width;
        let textureHeight = height;
        if (reusable) {
            const limit = largestViewSize();
            textureWidth = getTextureCapacity(width, cached.width, limit.width);
            textureHeight = getTextureCapacity(height, cached.height, limit.height);
        }
        const texture = Cogl.Texture2D.new_with_size(context, textureWidth, textureHeight);
        texture.set_components(Cogl.TextureComponents.RGBA);
        texture.allocate();

        const framebuffer = Cogl.Offscreen.new_with_texture(texture);
        framebuffer.allocate();
        framebuffer.clear4f(Cogl.BufferBit.COLOR, 0, 0, 0, 0);

        const pipeline = Cogl.Pipeline.new(context);
        pipeline.set_layer_texture(0, texture);
        pipeline.set_layer_filters(
            0,
            Cogl.PipelineFilter.LINEAR,
            Cogl.PipelineFilter.LINEAR
        );
        pipeline.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
        pipeline.add_layer_snippet(0, getCaptureSnippet());

        this.target = {
            texture, framebuffer, pipeline, context,
            width: textureWidth,
            height: textureHeight,
            usedWidth: width,
            usedHeight: height,
            region: new TextureRegion(pipeline, CAPTURE_TEXTURE_REGION),
            sourceFramebuffer: view ? sourceFramebuffer : null,
            needsFullCapture: true,
        };
        this.target.region.update(this.target);
        targets.set(key, this.target);
        if (view && !this.viewDestroyIds.has(view))
            this.viewDestroyIds.set(view, view.connect('destroy', () => this.releaseView(view)));
    }

    /// Clones are painted at their own size and place, like window previews in the overview and
    /// their workspace thumbnails, so each keeps its own capture instead of overwriting another's.
    /// They are painted in the same order every time, which keeps a clone on the same capture while
    /// it animates.
    cloneTargetsFor(view) {
        let targets = this.cloneTargets.get(view);
        if (!targets) {
            targets = new Map();
            this.cloneTargets.set(view, targets);
        }

        const now = GLib.get_monotonic_time();
        for (const [key, target] of targets) {
            if (now - target.lastUsed > CLONE_TARGET_LIFETIME_US)
                targets.delete(key);
        }
        return targets;
    }

    releaseView(view) {
        if (this.target && [this.targets.get(view), ...this.cloneTargets.get(view)?.values() ?? []]
            .includes(this.target))
            this.target = null;
        this.targets.delete(view);
        this.cloneTargets.delete(view);
        view.disconnect(this.viewDestroyIds.get(view));
        this.viewDestroyIds.delete(view);
    }

    vfunc_paint_node(node, paintContext) {
        const actor = this.get_actor();
        let sourceFramebuffer = get_view_framebuffer(paintContext);
        if (!sourceFramebuffer) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }

        const painted_view = get_painted_view();
        let view = painted_view.get_framebuffer() === sourceFramebuffer ? painted_view : null;
        const inClone = actor.is_in_clone_paint();
        // a clone still shows a hidden surface, like a window of another workspace in the overview
        if (!actor.mapped)
            this.hiddenRelease.queue();
        let geometry;
        const bleedPx = inClone ? 0 : this.getBleedPixels(view ?? painted_view);
        if (!view && !inClone && isBackdropOutsideOffscreen(actor)) {
            // an ancestor is painted offscreen, so capture what is behind it from the stage view
            view = painted_view;
            sourceFramebuffer = view.get_framebuffer();
            geometry = viewCaptureGeometry(actor, view, bleedPx);
        } else {
            geometry = captureGeometry(actor, sourceFramebuffer, bleedPx);
        }
        if (!geometry)
            return;
        if (inClone) {
            this.cloneRelease.queue();
            if (this.cloneViewPaint !== get_view_paint()) {
                this.cloneViewPaint = get_view_paint();
                this.clonesPainted = 0;
            }
            this.ensureFramebuffer(this.cloneTargetsFor(view), this.clonesPainted++,
                geometry.width, geometry.height, sourceFramebuffer, view);
        } else {
            const vertices = actor.get_abs_allocation_vertices();
            let moved = !this.actorGeometry;
            if (!moved) {
                const prev = this.actorGeometry;
                for (let i = 0; i < 4; i++) {
                    const v = vertices[i];
                    const base = i * 3;
                    if (prev[base] !== v.x || prev[base + 1] !== v.y || prev[base + 2] !== v.z) {
                        moved = true;
                        break;
                    }
                }
            }
            if (moved) {
                for (const target of this.targets.values()) {
                    target.geometry = null;
                    target.needsFullCapture = true;
                }
                const store = this.actorGeometry ?? (this.actorGeometry = new Float64Array(12));
                for (let i = 0; i < 4; i++) {
                    const v = vertices[i];
                    const base = i * 3;
                    store[base] = v.x;
                    store[base + 1] = v.y;
                    store[base + 2] = v.z;
                }
            }
            this.ensureFramebuffer(this.targets, view,
                geometry.width, geometry.height, sourceFramebuffer, view);
        }

        const prevGeometry = this.target.geometry;
        if (!prevGeometry
            || prevGeometry.sourceX !== geometry.sourceX
            || prevGeometry.sourceY !== geometry.sourceY
            || prevGeometry.copyWidth !== geometry.copyWidth
            || prevGeometry.copyHeight !== geometry.copyHeight)
            this.target.needsFullCapture = true;

        this.target.geometry = geometry;
        this.target.inClone = inClone;
        this.target.lastUsed = GLib.get_monotonic_time();
        const rectangles = captureRectangles(paintContext, view, geometry);
        const fullCovered = coversCapture(rectangles, geometry);
        const blitRects = this.target.needsFullCapture && fullCovered
            && geometry.copyWidth > 0 && geometry.copyHeight > 0
            ? [{ x: geometry.sourceX, y: geometry.sourceY, width: geometry.copyWidth, height: geometry.copyHeight }]
            : rectangles;
        for (const rect of blitRects) {
            if (rect.width <= 0 || rect.height <= 0)
                continue;
            blitFramebuffer(sourceFramebuffer,
                this.target.framebuffer,
                rect.x,
                rect.y,
                geometry.destinationX + rect.x - geometry.sourceX,
                geometry.destinationY + rect.y - geometry.sourceY,
                rect.width,
                rect.height
            );
        }
        if (fullCovered)
            this.target.needsFullCapture = false;

        node.add_child(new Clutter.ActorNode(actor, -1));
        if (rectangles.length > 0 && !fullCovered)
            queueBackdropRedraw(actor);
    }

    vfunc_set_actor(actor) {
        if (!actor)
            this.release();

        super.vfunc_set_actor(actor);
        if (actor)
            registerBackdrop(this);
    }

    /// The captures the surface is drawn from: clones and paints outside a stage view, like
    /// screencasts, only show their own, while each view only captures its part of the surface.
    outputTargets() {
        const current = this.target;
        if (!current)
            return [];
        if (current.inClone || current === this.targets.get(null))
            return [current];
        return [...this.targets.entries()]
            .filter(([view, target]) => view && target.geometry)
            .map(([, target]) => target);
    }

    /// The capture, when it alone holds the whole surface and can stand for its drawing.
    wholeTarget() {
        const targets = this.outputTargets();
        if (targets.length !== 1)
            return null;

        const [target] = targets;
        const geometry = target.geometry;
        const whole = geometry?.destinationX === 0 && geometry.destinationY === 0
            && geometry.copyWidth === geometry.width && geometry.copyHeight === geometry.height;
        return whole ? target : null;
    }

    /// The clones that showed the surface are gone, like the window previews of a closed overview.
    releaseClones() {
        if (this.target?.inClone)
            this.target = null;
        this.cloneTargets.clear();
    }

    releaseTargets() {
        this.cloneRelease.cancel();
        for (const view of [...this.viewDestroyIds.keys()])
            this.releaseView(view);
        this.targets.clear();
        this.cloneTargets.clear();
        this.target = null;
        this.actorGeometry = null;
    }

    release() {
        unregisterBackdrop(this);
        if (this.output)
            this.output.destroy();
        this.releaseTargets();
    }
});
