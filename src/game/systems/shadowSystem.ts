import Phaser from 'phaser';
import { computeShadowProjection, DEFAULT_LIGHT_ANGLE } from './shadowProjection';

export { computeShadowProjection, DEFAULT_LIGHT_ANGLE };
export type { ShadowProjection } from './shadowProjection';

export const GROUND_SHADOW_DEPTH = -100000;
export const SHADOW_COLOR = 0x090d14;
export const SHADOW_ALPHA = 0.28;

export interface ProjectedShadowConfig {
  x: number;
  y: number;
  texture: string;
  frame?: string | number;
  originX: number;
  originY: number;
  baseScale: number;
  heightFactor: number;
  contactWidth: number;
  contactHeight?: number;
  trunkWidth?: number;
  staticShift?: number;
  bridgeLength?: number;
  shadowLayer?: Phaser.GameObjects.Layer;
}

/**
 * Creates a single composited shadow layer so the static shadow silhouette,
 * base contact ellipse, and tangent bridge fuse cleanly with uniform opacity.
 */
export function createShadowLayer(scene: Phaser.Scene): Phaser.GameObjects.Layer {
  const layer = scene.add.layer().setDepth(GROUND_SHADOW_DEPTH);
  if (scene.renderer.type === Phaser.WEBGL && typeof layer.enableFilters === 'function') {
    layer.enableFilters();
    const cm = layer.filters?.external.addColorMatrix();
    if (cm) {
      cm.colorMatrix.set([
        1, 0, 0, 0, 0,
        0, 1, 0, 0, 0,
        0, 0, 1, 0, 0,
        0, 0, 0, SHADOW_ALPHA, 0,
      ]);
      layer.setAlpha(1);
      return layer;
    }
  }
  layer.setAlpha(SHADOW_ALPHA);
  return layer;
}

export class ProjectedShadow {
  readonly root: Phaser.GameObjects.Container;
  readonly baseScale: number;
  readonly heightFactor: number;
  private readonly staticSprite: Phaser.GameObjects.Sprite;
  private readonly contactEllipse: Phaser.GameObjects.Ellipse;
  private readonly bridgeGraphics: Phaser.GameObjects.Graphics;
  private readonly halfBaseWidth: number;
  private readonly trunkHalfWidth: number;
  private readonly staticShift: number;
  private readonly bridgeLength: number;

  constructor(scene: Phaser.Scene, config: ProjectedShadowConfig) {
    this.baseScale = config.baseScale;
    this.heightFactor = config.heightFactor;
    this.halfBaseWidth = config.contactWidth * 0.5;
    this.trunkHalfWidth = (config.trunkWidth ?? config.contactWidth * 0.78) * 0.5;
    this.staticShift = config.staticShift ?? Math.max(2, this.halfBaseWidth * 0.35);
    this.bridgeLength = config.bridgeLength ?? Math.max(6, this.staticShift + this.halfBaseWidth * 0.55);

    this.root = scene.add.container(config.x, config.y).setDepth(GROUND_SHADOW_DEPTH);
    if (config.shadowLayer) {
      config.shadowLayer.add(this.root);
    }

    this.staticSprite = scene.add
      .sprite(0, 0, config.texture, config.frame)
      .setOrigin(config.originX, config.originY)
      .setTint(SHADOW_COLOR)
      .setTintMode(Phaser.TintModes.FILL);

    const contactHeight = config.contactHeight ?? Math.max(4, config.contactWidth * 0.36);
    this.contactEllipse = scene.add.ellipse(0, 0, config.contactWidth, contactHeight, SHADOW_COLOR, 1);
    this.bridgeGraphics = scene.add.graphics();

    this.root.add([this.staticSprite, this.bridgeGraphics, this.contactEllipse]);
  }

  get active(): boolean {
    return this.root.active;
  }

  setPosition(x: number, y: number): this {
    this.root.setPosition(x, y);
    return this;
  }

  setFrame(frame: string | number): this {
    this.staticSprite.setFrame(frame);
    return this;
  }

  setTexture(textureKey: string, frame?: string | number): this {
    this.staticSprite.setTexture(textureKey, frame);
    return this;
  }

  setOrigin(x: number, y: number): this {
    this.staticSprite.setOrigin(x, y);
    return this;
  }

  setVisible(visible: boolean): this {
    this.root.setVisible(visible);
    return this;
  }

  setAlpha(alpha: number): this {
    this.root.setAlpha(alpha);
    return this;
  }

  applyProjection(lightAngle: number, cameraRotation: number): this {
    const projection = computeShadowProjection({
      lightAngle,
      cameraRotation,
      baseScale: this.baseScale,
      heightFactor: this.heightFactor,
      halfBaseWidth: this.halfBaseWidth,
      trunkHalfWidth: this.trunkHalfWidth,
      staticShift: this.staticShift,
      bridgeLength: this.bridgeLength,
    });

    this.staticSprite
      .setPosition(projection.staticOffsetX, projection.staticOffsetY)
      .setRotation(projection.staticRotation)
      .setScale(projection.staticScaleX, projection.staticScaleY);

    this.contactEllipse.setRotation(projection.contactRotation);

    this.bridgeGraphics.clear();
    if (projection.bridgePolygon.length >= 3) {
      this.bridgeGraphics.fillStyle(SHADOW_COLOR, 1);
      this.bridgeGraphics.beginPath();
      this.bridgeGraphics.moveTo(projection.bridgePolygon[0].x, projection.bridgePolygon[0].y);
      for (let i = 1; i < projection.bridgePolygon.length; i++) {
        this.bridgeGraphics.lineTo(projection.bridgePolygon[i].x, projection.bridgePolygon[i].y);
      }
      this.bridgeGraphics.closePath();
      this.bridgeGraphics.fillPath();
    }

    return this;
  }

  destroy(): void {
    if (this.root.active) {
      this.root.scene?.tweens.killTweensOf(this.root);
      this.root.destroy(true);
    }
  }
}
