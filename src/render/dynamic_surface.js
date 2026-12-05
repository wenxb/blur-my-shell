import Clutter from 'gi://Clutter';
import St from 'gi://St';

import { Pipeline } from '../pipelines/pipeline.js';
import { BackdropCaptureEffect } from './backdrop/capture.js';
import { DelayedRelease } from './delayed_release.js';
import { DropShadow } from './drop_shadow.js';
import { RoundedPipeline } from './rounded_pipeline.js';

export class DynamicPipeline {
    constructor(effectsManager, pipelinesManager, pipelineId, options = {}) {
        this.effectsManager = effectsManager;
        this.pipelinesManager = pipelinesManager;
        this.pipelineId = pipelineId;
        this.cornerRadius = options.corner_radius ?? null;
        this.getCorners = options.get_corners;
        this.blurOnly = Boolean(options.blur_only);
        this.maxBlurRadius = options.max_blur_radius ?? null;
        this.hasShadow = Boolean(options.shadow);
        this.shadowConfig = options.shadow_config ?? null;
        this.straightCorners = false;
        this.opacityFactor = 1;
        this.actor = null;
        this.shadowActor = null;
        this.contentActor = null;
        this.captureEffect = null;
        this.pipeline = null;
        this.roundedPipeline = null;
        this.pipelineChangedIds = [];
        this.destroyId = 0;
        this.mapId = 0;
        this.hiddenId = 0;
        this.shadowSizeId = 0;
        this.hiddenRelease = new DelayedRelease(() => this.releaseTextures());
        this.allocationId = 0;
        this.container = null;
        this.ownsActor = false;
    }

    create_actor(name) {
        this.actor = new St.Widget({
            name,
            reactive: false,
            clip_to_allocation: !this.hasShadow,
            layout_manager: this.hasShadow ? new Clutter.FixedLayout() : new Clutter.BinLayout(),
        });
        if (this.hasShadow) {
            this.shadowActor = new DropShadow({
                name: 'bms-popup-shadow',
                getRadius: () => this.cornerRadius ?? 0,
                getCorners: this.getCorners ?? (() => 0),
                config: this.shadowConfig,
            });
            this.actor.add_child(this.shadowActor);
            this.contentActor = new St.Widget({
                reactive: false,
                clip_to_allocation: true,
            });
            this.contentActor.add_constraint(new Clutter.BindConstraint({
                source: this.actor,
                coordinate: Clutter.BindCoordinate.SIZE,
            }));
            this.shadowSizeId = this.actor.connect('notify::size', () => this.syncShadowGeometry());
        } else {
            this.contentActor = new St.Widget({
                reactive: false,
                x_align: Clutter.ActorAlign.FILL,
                y_align: Clutter.ActorAlign.FILL,
                x_expand: true,
                y_expand: true,
            });
        }
        this.contentActor._bms_live_input = true;
        this.actor.add_child(this.contentActor);
        this.hiddenId = this.actor.connect('notify::mapped', () => {
            if (this.actor.mapped)
                this.hiddenRelease.cancel();
            else
                this.hiddenRelease.queue();
        });
        this.destroyId = this.actor.connect('destroy', () => {
            this.hiddenRelease.cancel();
            this.disconnectContainer();
            this.disconnectPipelineChanged();
            this.roundedPipeline?.destroy();
            this.pipeline?.destroy();
            this.roundedPipeline = null;
            this.pipeline = null;
            this.actor = null;
            this.shadowActor = null;
            this.contentActor = null;
            this.captureEffect = null;
            this.destroyId = 0;
            this.mapId = 0;
            this.hiddenId = 0;
            this.shadowSizeId = 0;
        });

        this.captureEffect = new BackdropCaptureEffect(this.contentActor, this.hiddenRelease);
        this.actor.add_effect(this.captureEffect);
        return this.actor;
    }

    syncShadowGeometry() {
        if (!this.shadowActor || !this.actor)
            return;
        this.shadowActor.syncBox(0, 0, this.actor.width, this.actor.height);
    }

    set_shadow_config(config) {
        this.shadowConfig = config;
        this.shadowActor?.setConfig(config);
        this.syncShadowGeometry();
    }

    attach_pipeline() {
        if (this.pipeline || !this.contentActor)
            return;
        if (!this.actor.get_stage()) {
            if (!this.mapId)
                this.mapId = this.actor.connect('notify::mapped', () => {
                    if (!this.actor.mapped)
                        return;
                    this.actor.disconnect(this.mapId);
                    this.mapId = 0;
                    this.attach_pipeline();
                });
            return;
        }
        this.pipeline = new Pipeline(
            this.effectsManager,
            this.pipelinesManager,
            this.pipelineId,
            this.contentActor,
            {
                on_effect_updated: () => this.set_opacity_factor(this.opacityFactor, true),
                blur_input: this.captureEffect,
                blur_only: this.blurOnly,
                max_blur_radius: this.maxBlurRadius,
            }
        );
        this.pipelineId = this.pipeline.pipeline_id;
        if (this.cornerRadius !== null) {
            this.roundedPipeline = new RoundedPipeline(
                this.effectsManager,
                () => this.cornerRadius,
                this.getCorners
            );
            this.roundedPipeline.bind(this.pipeline, this.contentActor);
            this.roundedPipeline.setStraightCorners(this.straightCorners);
        }
        this.connectPipelineChanged();
        this.syncCaptureBlur();
        this.set_opacity_factor(this.opacityFactor, true);
    }

    syncCaptureBlur() {
        if (this.captureEffect)
            this.captureEffect.blurEffect = this.pipeline?.blur_effect ?? null;
    }

    create_background_with_effect(container, name) {
        const actor = this.create_actor(name);
        const manager = new Clutter.Actor();
        manager.backgroundActor = actor;
        manager._bms_pipeline = this;
        container.insert_child_at_index(actor, 0);
        this.attach_pipeline();
        return [actor, manager];
    }

    /// The actor follows the size of the container, and is destroyed with this pipeline.
    attach_to_container(container, name) {
        const actor = this.create_actor(name);
        container.insert_child_at_index(actor, 0);
        const updateSize = () => actor.set_size(
            Math.max(1, container.width),
            Math.max(1, container.height)
        );
        this.allocationId = container.connect('notify::allocation', updateSize);
        this.container = container;
        this.ownsActor = true;
        updateSize();
        this.attach_pipeline();
        return actor;
    }

    /// Our actor is a child of the container, so this also runs when the container is destroyed.
    disconnectContainer() {
        if (this.allocationId)
            this.container.disconnect(this.allocationId);
        this.allocationId = 0;
        this.container = null;
    }

    get effects() {
        return this.pipeline?.effects ?? [];
    }

    change_pipeline_to(pipelineId) {
        this.disconnectPipelineChanged();
        this.pipeline?.change_pipeline_to(pipelineId);
        this.pipelineId = this.pipeline?.pipeline_id ?? pipelineId;
        this.roundedPipeline?.update();
        this.connectPipelineChanged();
        this.syncCaptureBlur();
        this.set_opacity_factor(this.opacityFactor, true);
    }

    connectPipelineChanged() {
        this.disconnectPipelineChanged();
        const pipelineId = this.pipeline?.pipeline_id;
        if (!pipelineId)
            return;

        this.pipelineChangedIds.push(
            this.pipelinesManager.connect(
                `${pipelineId}::pipeline-updated`,
                () => {
                    this.syncCaptureBlur();
                    this.set_opacity_factor(this.opacityFactor, true);
                }
            ),
            this.pipelinesManager.connect(
                `${pipelineId}::pipeline-destroyed`,
                () => {
                    this.pipelineId = this.pipeline.pipeline_id;
                    this.connectPipelineChanged();
                    this.syncCaptureBlur();
                    this.set_opacity_factor(this.opacityFactor, true);
                }
            )
        );
    }

    disconnectPipelineChanged() {
        this.pipelineChangedIds.forEach(id => this.pipelinesManager.disconnect(id));
        this.pipelineChangedIds = [];
    }

    /// With every effect easing towards the untouched backdrop as the factor drops, the surface frosts
    /// over while it fades in instead of showing a sharp copy of what's behind it.
    get fades_with_opacity_factor() {
        return this.effects.every(effect => 'opacity_factor' in effect);
    }

    set_opacity_factor(opacityFactor, force = false) {
        const factor = Math.max(0, Math.min(1, opacityFactor));
        if (!force && this.opacityFactor === factor)
            return;
        this.opacityFactor = factor;

        this.effects.forEach(effect => {
            const params = effect._bms_effect_params;
            if ('opacity_factor' in effect)
                effect.opacity_factor = (params.opacity_factor ?? 1) * factor;
            if (effect._bms_pixelize_role === 'refraction-blur') {
                effect.unscaled_radius = this.pipeline.get_refraction_blur_radius(
                    params.blur_radius
                ) * factor;
                effect.opacity_factor = params.opacity_factor;
            }
            if (effect._bms_effect_type === 'dual_kawase_blur') {
                effect.unscaled_radius = params.unscaled_radius * factor;
                effect.brightness = 1 + (params.brightness - 1) * factor;
                effect.opacity_factor = params.opacity_factor;
            }
        });
    }

    set_straight_corners(straightCorners) {
        this.straightCorners = straightCorners;
        this.roundedPipeline?.setStraightCorners(straightCorners);
        this.shadowActor?.setStraightCorners(straightCorners);
    }

    set_corner_radius(cornerRadius) {
        if (this.cornerRadius === null)
            return;
        this.cornerRadius = cornerRadius;
        this.roundedPipeline?.update();
        this.shadowActor?.updateCorners();
    }

    /// A hidden surface, like the blur of a window on another workspace, doesn't need its textures.
    releaseTextures() {
        this.captureEffect.releaseTargets();
        this.contentActor.get_effects().forEach(effect => effect.releaseTargets());
    }

    repaint_effect() {
        this.captureEffect?.queue_repaint();
        this.effects.forEach(effect => effect.queue_repaint());
        this.actor?.queue_redraw();
    }

    destroy() {
        this.hiddenRelease.cancel();
        this.disconnectContainer();
        if (this.mapId)
            this.actor.disconnect(this.mapId);
        this.mapId = 0;
        if (this.hiddenId)
            this.actor.disconnect(this.hiddenId);
        this.hiddenId = 0;
        if (this.shadowSizeId)
            this.actor.disconnect(this.shadowSizeId);
        this.shadowSizeId = 0;
        if (this.destroyId)
            this.actor.disconnect(this.destroyId);
        this.destroyId = 0;
        this.disconnectPipelineChanged();
        this.roundedPipeline?.destroy();
        this.roundedPipeline = null;
        this.pipeline?.destroy();
        if (this.captureEffect)
            this.captureEffect.blurEffect = null;
        this.captureEffect?.release();
        if (this.actor && this.captureEffect)
            this.actor.remove_effect(this.captureEffect);
        this.captureEffect = null;
        this.pipeline = null;
        this.shadowActor = null;
        this.contentActor = null;
        if (this.ownsActor && this.actor)
            this.actor.destroy();
        this.actor = null;
        this.ownsActor = false;
    }
}
