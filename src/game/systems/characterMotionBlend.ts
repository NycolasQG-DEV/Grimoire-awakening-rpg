import Phaser from 'phaser';

export interface CharacterMotionBlendConfig {
  characterTextureKey: string;
  scale: number;
  characterOriginX: number;
  characterOriginY: number;
  attackOriginX: number;
  attackOriginY: number;
  directionCount: number;
  overlayDepthOffset?: number;
}

export interface MotionBlendShadowFrame {
  textureKey: string;
  frame: string | number;
}

/** Composes attack upper-body frames with matching locomotion lower-body frames. */
export class CharacterMotionBlend {
  private attackOverlay: Phaser.GameObjects.Sprite | null = null;
  private lowerBodyTextureKey: string | null = null;
  private shadowTextureKey: string | null = null;
  private attackDirectionIndex: number | null = null;
  private walkPhaseHorizontalOffsetsByDirection: number[][] = [];
  private readonly config: CharacterMotionBlendConfig;

  constructor(config: CharacterMotionBlendConfig) {
    this.config = config;
  }

  setWalkPhaseHorizontalOffsetsByDirection(offsets: number[][] | undefined): void {
    this.walkPhaseHorizontalOffsetsByDirection = offsets ?? [];
  }

  get active(): boolean {
    return Boolean(this.attackOverlay?.active);
  }

  get animationSprite(): Phaser.GameObjects.Sprite | null {
    return this.attackOverlay;
  }

  get shadowFrame(): MotionBlendShadowFrame | null {
    if (!this.attackOverlay?.active || !this.shadowTextureKey) return null;
    return {
      textureKey: this.shadowTextureKey,
      frame: this.attackOverlay.frame.name,
    };
  }

  begin(
    scene: Phaser.Scene,
    character: Phaser.GameObjects.Sprite,
    lowerBodyTextureKey: string,
    overlayTextureKey: string,
    shadowTextureKey: string,
    overlayFrameIndex: number,
    lowerBodyFrameIndex: number,
    attackDirectionIndex: number,
    rotation: number,
    depth: number,
  ): Phaser.GameObjects.Sprite {
    this.dispose();
    this.lowerBodyTextureKey = lowerBodyTextureKey;
    this.shadowTextureKey = shadowTextureKey;
    this.attackDirectionIndex = attackDirectionIndex;
    const walkPhase = Math.floor(lowerBodyFrameIndex / this.config.directionCount);
    const alignedLowerFrame = walkPhase * this.config.directionCount + attackDirectionIndex;

    character
      .setTexture(lowerBodyTextureKey, alignedLowerFrame)
      .setOrigin(this.config.characterOriginX, this.config.characterOriginY)
      .setScale(this.config.scale)
      .setVisible(true);

    this.attackOverlay = scene.add.sprite(character.x, character.y, overlayTextureKey, overlayFrameIndex)
      .setOrigin(this.config.attackOriginX, this.config.attackOriginY)
      .setScale(this.config.scale)
      .setRotation(rotation)
      .setDepth(depth + (this.config.overlayDepthOffset ?? 0.01));
    this.attackOverlay.x += this.getWalkPhaseOffset(attackDirectionIndex, walkPhase) * this.config.scale;

    return this.attackOverlay;
  }

  sync(
    character: Phaser.GameObjects.Sprite,
    locomotionFrame: number,
    rotation: number,
    depth: number,
  ): void {
    if (
      !this.active
      || !this.attackOverlay
      || !this.lowerBodyTextureKey
      || this.attackDirectionIndex === null
    ) return;

    const walkPhase = Math.floor(locomotionFrame / this.config.directionCount);
    const alignedLowerFrame = walkPhase * this.config.directionCount + this.attackDirectionIndex;

    character
      .setTexture(this.lowerBodyTextureKey, alignedLowerFrame)
      .setOrigin(this.config.characterOriginX, this.config.characterOriginY)
      .setScale(this.config.scale)
      .setVisible(true);

    this.attackOverlay
      .setPosition(
        character.x + this.getWalkPhaseOffset(this.attackDirectionIndex, walkPhase) * this.config.scale,
        character.y,
      )
      .setRotation(rotation)
      .setDepth(depth + (this.config.overlayDepthOffset ?? 0.01));
  }

  finish(character: Phaser.GameObjects.Sprite, locomotionFrame: number): void {
    this.dispose();
    character
      .setTexture(this.config.characterTextureKey, locomotionFrame)
      .setOrigin(this.config.characterOriginX, this.config.characterOriginY)
      .setScale(this.config.scale)
      .setVisible(true);
  }

  dispose(): void {
    if (this.attackOverlay?.active) this.attackOverlay.destroy();
    this.attackOverlay = null;
    this.lowerBodyTextureKey = null;
    this.shadowTextureKey = null;
    this.attackDirectionIndex = null;
  }

  private getWalkPhaseOffset(directionIndex: number, walkPhase: number): number {
    return this.walkPhaseHorizontalOffsetsByDirection[directionIndex]?.[walkPhase] ?? 0;
  }
}
