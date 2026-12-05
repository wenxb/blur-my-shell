import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import { addTextureRectangle, setPaintOpacity } from '../paint_nodes.js';

/// Draws the captured backdrop in place of its actor. This is an effect rather than a content or an
/// actor painting itself: those are handed a root node holding the framebuffer being painted, which
/// GJS keeps alive until the next garbage collection, along with every framebuffer a screencast
/// paints the stage into.
export const BackdropOutputEffect = GObject.registerClass({
    GTypeName: 'BmsBackdropOutputEffect',
}, class BackdropOutputEffect extends Clutter.Effect {
    _init(capture) {
        super._init();
        this.capture = capture;
    }

    vfunc_paint_node(node, paintContext, _flags) {
        const actor = this.get_actor();
        // When an effect renders contentActor into its own offscreen input layer, it applies the
        // actor's paint opacity on final output; keep the captured input opaque to avoid double-fading.
        const framebuffer = paintContext.get_framebuffer?.();
        const opacity = framebuffer?._bms_effect_input ? 1 : actor.get_paint_opacity() / 255;
        const targets = this.capture.outputTargets();

        // Each view only captures its intersection with the actor. Compose those intersections
        // before filtering, so offscreen paints can reuse a complete backdrop without wrapping
        // the temporary screenshot or screencast framebuffer in JS.
        for (const target of targets) {
            const geometry = target.geometry;
            const copyWidth = geometry.actorCopyWidth ?? geometry.copyWidth;
            const copyHeight = geometry.actorCopyHeight ?? geometry.copyHeight;
            if (copyWidth <= 0 || copyHeight <= 0)
                continue;

            const destX = geometry.destinationX;
            const destY = geometry.destinationY;
            const texX = geometry.actorDestX ?? destX;
            const texY = geometry.actorDestY ?? destY;
            const actorWidth = geometry.actorWidth ?? target.usedWidth;
            const actorHeight = geometry.actorHeight ?? target.usedHeight;
            setPaintOpacity(target.pipeline, opacity);
            const textureNode = new Clutter.PipelineNode(target.pipeline);
            addTextureRectangle(textureNode,
                actor.width * destX / actorWidth,
                actor.height * destY / actorHeight,
                actor.width * (destX + copyWidth) / actorWidth,
                actor.height * (destY + copyHeight) / actorHeight,
                texX / target.width, texY / target.height,
                (texX + copyWidth) / target.width, (texY + copyHeight) / target.height);
            node.add_child(textureNode);
        }
    }
});
