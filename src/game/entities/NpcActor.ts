import Phaser from 'phaser';
import {
  computeScreenDepth,
  frameToVector,
  getIdleFrameForDirection,
  screenOffsetToWorld,
  worldVectorToScreenDirection,
} from '../systems/movementControls';
import { ProjectedShadow } from '../systems/shadowSystem';
import { CHARACTER_ORIGIN_Y, configureCharacterSprite } from '../systems/characterSpriteRegistration';
import { WorldActor } from './WorldActor';

export interface NpcConfig {
  id: string;
  name: string;
  labelName?: string;
  x: number;
  y: number;
  icon: string;
  questId: string;
  interactionRadius?: number;
  textureKey?: string;
  frame?: number;
  tint?: number;
  scale?: number;
  frameOffset?: number;
  shadowLayer?: Phaser.GameObjects.Layer;
}

export class NpcActor extends WorldActor {
  readonly icon: string;
  readonly questId: string;
  readonly interactionRadius: number;
  private readonly frameOffset: number;
  private readonly defaultFacing: { x: number; y: number };
  private facingX: number;
  private facingY: number;
  private readonly label: Phaser.GameObjects.Text;
  private readonly shadow: ProjectedShadow;

  constructor(scene: Phaser.Scene, config: NpcConfig) {
    const frameOffset = config.frameOffset ?? 0;
    const initialFrame = frameOffset + (config.frame ?? 0);
    const scale = config.scale ?? 0.52;
    const textureKey = config.textureKey ?? 'player';
    const sprite = configureCharacterSprite(
      scene.add.sprite(config.x, config.y, textureKey, initialFrame),
      scale,
    )
      .setTint(config.tint ?? 0xffffff)
      .setDepth(config.y);

    super(config.id, config.name, sprite);
    this.icon = config.icon;
    this.questId = config.questId;
    this.interactionRadius = config.interactionRadius ?? 76;
    this.frameOffset = frameOffset;
    this.defaultFacing = frameToVector(initialFrame);
    this.facingX = this.defaultFacing.x;
    this.facingY = this.defaultFacing.y;

    this.shadow = new ProjectedShadow(scene, {
      x: config.x,
      y: config.y,
      texture: textureKey,
      frame: initialFrame,
      originX: 0.5,
      originY: CHARACTER_ORIGIN_Y,
      baseScale: scale,
      heightFactor: 0.52,
      contactWidth: 12 * (scale / 0.5),
      contactHeight: 5 * (scale / 0.5),
      trunkWidth: 9 * (scale / 0.5),
      staticShift: 2,
      bridgeLength: 7,
      shadowLayer: config.shadowLayer,
    });

    this.label = scene.add
      .text(config.x, config.y - 42, config.labelName ?? config.name, {
        fontFamily: 'monospace',
        fontSize: '9px',
        color: '#ffe38d',
        stroke: '#211c25',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(config.y + 1);
  }

  isPlayerInRange(playerX: number, playerY: number): boolean {
    return this.distanceTo(playerX, playerY) < this.interactionRadius;
  }

  updateOrientation(playerX: number, playerY: number, cameraRotation: number, lightAngle: number): void {
    if (this.isPlayerInRange(playerX, playerY)) {
      const dx = playerX - this.sprite.x;
      const dy = playerY - this.sprite.y;
      const len = Math.hypot(dx, dy);
      if (len > 2) {
        this.facingX = dx / len;
        this.facingY = dy / len;
      }
    } else {
      this.facingX = this.defaultFacing.x;
      this.facingY = this.defaultFacing.y;
    }

    const screenDir = worldVectorToScreenDirection(this.facingX, this.facingY, cameraRotation);
    const frame = this.frameOffset + getIdleFrameForDirection(screenDir);
    this.sprite.setFrame(frame);
    this.sprite.setRotation(-cameraRotation);

    const depth = computeScreenDepth(this.sprite.x, this.sprite.y, cameraRotation);
    this.sprite.setDepth(depth);

    this.shadow
      .setPosition(this.sprite.x, this.sprite.y)
      .setFrame(frame)
      .applyProjection(lightAngle, cameraRotation);

    const labelOffset = screenOffsetToWorld(0, -42, cameraRotation);
    this.label
      .setPosition(this.sprite.x + labelOffset.x, this.sprite.y + labelOffset.y)
      .setRotation(-cameraRotation)
      .setDepth(depth + 1);
  }

  override destroy(): void {
    if (this.shadow.active) {
      this.shadow.destroy();
    }
    if (this.label.active) {
      this.label.destroy();
    }
    super.destroy();
  }
}
