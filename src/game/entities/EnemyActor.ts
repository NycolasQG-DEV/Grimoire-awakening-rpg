import Phaser from 'phaser';
import type { CombatTarget } from '../systems/combatSystem';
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

export interface EnemyDefinition {
  textureKey: string;
  targetName: string;
  maxHealth: number;
  moveSpeed: number;
  aggroRange: number;
  attackRange: number;
  attackDamage: number;
  attackCooldownMs: number;
  respawnDelayMs: number;
  xpReward: number;
  scale: number;
  frame: number;
  tint?: number;
}

export class EnemyActor extends WorldActor implements CombatTarget {
  readonly definition: EnemyDefinition;
  private readonly scene: Phaser.Scene;
  private healthValue: number;
  private aliveValue = true;
  private aggroValue = false;
  private nextAttackAt = 0;
  private facingX: number;
  private facingY: number;
  private readonly shadow: ProjectedShadow;
  private bar: Phaser.GameObjects.Rectangle | null = null;
  private fill: Phaser.GameObjects.Rectangle | null = null;
  private respawnTimer: Phaser.Time.TimerEvent | null = null;
  private tintTimer: Phaser.Time.TimerEvent | null = null;

  constructor(
    scene: Phaser.Scene,
    id: string,
    x: number,
    y: number,
    definition: EnemyDefinition,
    shadowLayer?: Phaser.GameObjects.Layer,
  ) {
    const sprite = configureCharacterSprite(
      scene.add.sprite(x, y, definition.textureKey, definition.frame),
      definition.scale,
    )
      .setTint(definition.tint ?? 0xffffff)
      .setDepth(y);

    super(id, definition.targetName, sprite);
    this.scene = scene;
    this.definition = definition;
    this.healthValue = definition.maxHealth;
    const initialDir = frameToVector(definition.frame);
    this.facingX = initialDir.x;
    this.facingY = initialDir.y;

    this.shadow = new ProjectedShadow(scene, {
      x,
      y,
      texture: definition.textureKey,
      frame: definition.frame,
      originX: 0.5,
      originY: CHARACTER_ORIGIN_Y,
      baseScale: definition.scale,
      heightFactor: 0.52,
      contactWidth: 12 * (definition.scale / 0.5),
      contactHeight: 5 * (definition.scale / 0.5),
      trunkWidth: 9 * (definition.scale / 0.5),
      staticShift: 2,
      bridgeLength: 7,
      shadowLayer,
    });
    this.createHealthBar(x, y);
  }

  get alive(): boolean {
    return this.aliveValue;
  }

  get targetName(): string {
    return this.definition.targetName;
  }

  get xpReward(): number {
    return this.definition.xpReward;
  }

  private createHealthBar(x: number, y: number): void {
    this.destroyHealthBar();
    this.bar = this.scene.add.rectangle(x, y - 40, 26, 4, 0x342831).setDepth(y + 1);
    this.fill = this.scene.add.rectangle(x - 12, y - 40, 24, 2, 0xd75055).setOrigin(0, 0.5).setDepth(y + 2);
  }

  private destroyHealthBar(): void {
    if (this.fill?.active) this.fill.destroy();
    if (this.bar?.active) this.bar.destroy();
    this.fill = null;
    this.bar = null;
  }

  syncCameraTransform(cameraRotation: number, lightAngle: number): void {
    if (!this.aliveValue) return;

    const screenDir = worldVectorToScreenDirection(this.facingX, this.facingY, cameraRotation);
    this.sprite.setFrame(this.frameForDirection(screenDir));

    const depth = computeScreenDepth(this.sprite.x, this.sprite.y, cameraRotation);
    this.sprite.setRotation(-cameraRotation).setDepth(depth);

    if (this.shadow.active) {
      this.shadow
        .setPosition(this.sprite.x, this.sprite.y)
        .setFrame(this.sprite.frame.name)
        .applyProjection(lightAngle, cameraRotation);
    }

    if (!this.bar || !this.fill) return;
    const barCenterOffset = screenOffsetToWorld(0, -40, cameraRotation);
    const barX = this.sprite.x + barCenterOffset.x;
    const barY = this.sprite.y + barCenterOffset.y;
    const fillLeftOffset = screenOffsetToWorld(-12, 0, cameraRotation);

    this.bar.setPosition(barX, barY).setRotation(-cameraRotation).setDepth(depth + 1);
    this.fill
      .setPosition(barX + fillLeftOffset.x, barY + fillLeftOffset.y)
      .setRotation(-cameraRotation)
      .setDepth(depth + 2);
    this.fill.width = Math.max(0, (24 * this.healthValue) / this.definition.maxHealth);
  }

  private frameForDirection(direction: Parameters<typeof getIdleFrameForDirection>[0]): number {
    const directionRow = Math.floor(this.definition.frame / 8) * 8;
    return directionRow + getIdleFrameForDirection(direction);
  }

  receiveDamage(amount: number): boolean {
    if (!this.aliveValue) return false;
    this.healthValue = Math.max(0, this.healthValue - Math.max(1, amount));
    this.aggroValue = true;
    if (this.fill) {
      this.fill.width = Math.max(0, (24 * this.healthValue) / this.definition.maxHealth);
    }

    this.sprite.setTint(0xffaaaa);
    this.tintTimer?.remove(false);
    this.tintTimer = this.scene.time.delayedCall(90, () => {
      if (this.sprite.active) this.sprite.setTint(this.definition.tint);
    });

    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.definition.scale + 0.06,
      scaleY: this.definition.scale + 0.06,
      duration: 70,
      yoyo: true,
    });

    return this.healthValue <= 0;
  }

  defeat(findRespawnSpot: () => { x: number; y: number }): void {
    if (!this.aliveValue) return;
    this.aliveValue = false;
    this.aggroValue = false;
    this.sprite.stop();
    this.destroyHealthBar();
    this.scene.tweens.add({
      targets: this.shadow.root,
      alpha: 0,
      duration: 220,
      onComplete: () => {
        if (this.shadow.active) this.shadow.setVisible(false);
      },
    });

    this.scene.tweens.add({
      targets: this.sprite,
      alpha: 0,
      duration: 220,
      onComplete: () => {
        if (!this.sprite.active) return;
        this.sprite.setVisible(false);
        this.respawnTimer?.remove(false);
        this.respawnTimer = this.scene.time.delayedCall(this.definition.respawnDelayMs, () => {
          if (!this.scene.scene.isActive() || !this.sprite.active) return;
          this.respawn(findRespawnSpot());
        });
      },
    });
  }

  respawn(spot: { x: number; y: number }): void {
    this.healthValue = this.definition.maxHealth;
    this.aliveValue = true;
    this.aggroValue = false;
    this.nextAttackAt = 0;
    const initialDir = frameToVector(this.definition.frame);
    this.facingX = initialDir.x;
    this.facingY = initialDir.y;
    this.sprite
      .setPosition(spot.x, spot.y)
      .setAlpha(1)
      .setVisible(true)
      .setScale(this.definition.scale)
      .setTint(this.definition.tint ?? 0xffffff)
      .setDepth(spot.y);
    if (this.shadow.active) {
      this.shadow
        .setPosition(spot.x, spot.y)
        .setVisible(true)
        .setAlpha(1);
    }
    this.createHealthBar(spot.x, spot.y);
  }

  updateAI(
    dt: number,
    clockMs: number,
    playerX: number,
    playerY: number,
    cameraRotation: number,
    lightAngle: number,
    canStepTo: (wx: number, wy: number) => boolean,
    onAttackPlayer: (damage: number) => void,
  ): void {
    if (!this.aliveValue) return;

    if (this.aggroValue) {
      const dx = playerX - this.sprite.x;
      const dy = playerY - this.sprite.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 1) {
        this.facingX = dx / distance;
        this.facingY = dy / distance;
      }

      if (distance < this.definition.aggroRange && distance > 30) {
        const stepX = this.sprite.x + (dx / distance) * this.definition.moveSpeed * dt;
        const stepY = this.sprite.y + (dy / distance) * this.definition.moveSpeed * dt;
        const movedX = canStepTo(stepX, this.sprite.y);
        if (movedX) this.sprite.x = stepX;
        const movedY = canStepTo(this.sprite.x, stepY);
        if (movedY) this.sprite.y = stepY;
      } else if (distance <= this.definition.attackRange && clockMs >= this.nextAttackAt) {
        this.nextAttackAt = clockMs + this.definition.attackCooldownMs;
        onAttackPlayer(this.definition.attackDamage);
      }
    }

    this.syncCameraTransform(cameraRotation, lightAngle);
  }

  override destroy(): void {
    this.respawnTimer?.remove(false);
    this.tintTimer?.remove(false);
    this.respawnTimer = null;
    this.tintTimer = null;
    if (this.shadow.active) {
      this.shadow.destroy();
    }
    this.destroyHealthBar();
    super.destroy();
  }
}
