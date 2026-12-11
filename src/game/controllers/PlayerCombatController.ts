import Phaser from 'phaser';
import type { EnemyActor } from '../entities/EnemyActor';
import type { ProjectedShadow } from '../systems/shadowSystem';
import { AttackComboQueue } from '../systems/attackComboQueue';
import {
  ATTACK_PRESENTATIONS,
  chooseBasicPunchVariant,
  getAttackAnimationKey,
  getBasicPunchComboFollowup,
  getStationaryAttackAnimationKey,
  type BasicPunchVariantId,
} from '../config/attackPresentations';
import { CameraShakeSystem } from '../systems/cameraShakeSystem';
import { CharacterMotionBlend } from '../systems/characterMotionBlend';
import { CombatSystem } from '../systems/combatSystem';
import type { AbilityDefinition, AttackResult } from '../types/combat';
import { DIRECTIONAL_FRAME_ORDER, type PlayerDirection } from '../systems/movementControls';
import { PlayerAttackController } from '../systems/playerAttackController';
import type { PlayerProgression } from '../systems/playerProgression';
import { computeScreenDepth } from '../systems/movementControls';

export interface PlayerCombatPose {
  direction: PlayerDirection;
  directionX: number;
  directionY: number;
  cameraRotation: number;
  frameIndex: number;
}

export interface PlayerCombatContext {
  scene: Phaser.Scene;
  combat: CombatSystem;
  progression: PlayerProgression;
  cameraShake: CameraShakeSystem;
  motionBlend: CharacterMotionBlend;
  getPlayer: () => Phaser.GameObjects.Sprite;
  getPlayerShadow: () => ProjectedShadow;
  getPose: () => PlayerCombatPose;
  getEnemies: () => readonly EnemyActor[];
  isDialogueOpen: () => boolean;
  isPlayerMoving: () => boolean;
  stopDash: () => void;
  restorePlayer: () => void;
  resolveImpact: (result: AttackResult) => boolean;
  emitGameState: (force?: boolean) => void;
  spawnPunchShockwave: (
    direction: { x: number; y: number },
    shockwave: NonNullable<(typeof ATTACK_PRESENTATIONS)[string]['shockwave']>,
  ) => void;
  spawnSwingEffect: (ability: AbilityDefinition) => void;
}

/** Owns player attack input flow, combo queue, animation timing, and hit resolution. */
export class PlayerCombatController {
  private readonly context: PlayerCombatContext;
  private readonly attackController = new PlayerAttackController();
  private readonly basicPunchQueue = new AttackComboQueue<BasicPunchVariantId>(2);
  private basicPunchComboFirstSide: BasicPunchVariantId | null = null;
  private lastBasicPunchSide: BasicPunchVariantId | null = null;

  constructor(context: PlayerCombatContext) {
    this.context = context;
  }

  get active(): boolean {
    return this.attackController.active;
  }

  get locked(): boolean {
    return this.attackController.locked;
  }

  cancel(): void {
    this.attackController.cancel();
    this.basicPunchQueue.clear();
    this.basicPunchComboFirstSide = null;
    this.lastBasicPunchSide = null;
  }

  releaseCharge(): void {
    this.attackController.releaseCharge();
  }

  basicAttackClick(): void {
    if (this.context.isDialogueOpen() || this.context.combat.activeStyleId === null) return;
    if (!this.attackController.active && this.basicPunchQueue.pendingCount === 0) {
      this.basicPunchQueue.finishAttack();
      this.basicPunchComboFirstSide = null;
    }

    const variant = this.basicPunchQueue.clicksInCombo === 0
      ? this.lastBasicPunchSide
        ? getBasicPunchComboFollowup(this.lastBasicPunchSide)
        : chooseBasicPunchVariant()
      : this.basicPunchComboFirstSide
        ? getBasicPunchComboFollowup(this.basicPunchComboFirstSide)
        : chooseBasicPunchVariant();
    if (!this.basicPunchQueue.enqueue(variant, this.attackController.active)) return;
    if (this.basicPunchQueue.clicksInCombo === 1) this.basicPunchComboFirstSide = variant;
    this.processBasicPunchQueue();
  }

  startChargedPunch(): void {
    const { combat, scene } = this.context;
    if (this.context.isDialogueOpen() || combat.activeStyleId === null || this.attackController.active) return;
    const abilityIndex = combat.findAbilityIndexByKey('z');
    const presentation = ATTACK_PRESENTATIONS.punch;
    const charge = presentation?.charge;
    if (abilityIndex < 0 || !presentation || !charge) return;

    const pose = this.context.getPose();
    const player = this.context.getPlayer();
    const playerShadow = this.context.getPlayerShadow();
    const worldDirection = { x: pose.directionX, y: pose.directionY };
    const directionIndex = DIRECTIONAL_FRAME_ORDER.indexOf(pose.direction);
    const frameIndex = directionIndex * presentation.framesPerDirection
      + (presentation.animationFrames[0] ?? 0);
    this.context.stopDash();
    player
      .setTexture(presentation.textureKey, frameIndex)
      .setOrigin(0.5, 0.85)
      .setScale(0.5)
      .setVisible(true)
      .setRotation(-pose.cameraRotation);
    playerShadow
      .setTexture(presentation.textureKey, frameIndex)
      .setOrigin(0.5, 0.85)
      .setPosition(player.x, player.y);

    let result: AttackResult | null = null;
    let chargeRatio = 0;
    const started = this.attackController.startCharged(
      scene,
      player,
      'punch',
      getAttackAnimationKey(presentation, pose.direction),
      charge.holdFrameIndex,
      presentation.impactFrameIndices,
      presentation.animationFrameRate ?? 12,
      presentation.durationMs,
      charge.maxChargeMs,
      {
        onRelease: (chargeMs) => {
          chargeRatio = Phaser.Math.Clamp(chargeMs / Math.max(1, charge.maxChargeMs), 0, 1);
          const knockbackForce = charge.minimumKnockbackForce
            + (charge.maximumKnockbackForce - charge.minimumKnockbackForce) * chargeRatio;
          result = combat.tryAttack(
            abilityIndex,
            scene.time.now,
            this.context.progression,
            { x: player.x, y: player.y },
            worldDirection,
            this.context.getEnemies(),
            {
              rangeBonus: charge.maxRangeBonus * chargeRatio,
              knockbackForce,
              maxKnockbackDistance: charge.maximumKnockbackDistance,
            },
          );
          this.context.emitGameState(true);
        },
        onImpact: (hitIndex) => {
          const attackExecuted = result !== null && result.status !== 'blocked';
          if (attackExecuted && presentation.shockwave && hitIndex === 0) {
            this.context.spawnPunchShockwave(worldDirection, {
              ...presentation.shockwave,
              travelDistance: presentation.shockwave.travelDistance + charge.maxRangeBonus * chargeRatio,
            });
          }
          if (result?.status === 'hit') this.context.resolveImpact(result);
          else this.context.emitGameState(true);
          if (attackExecuted) this.context.cameraShake.trigger(scene.cameras.main, presentation.cameraShake);
        },
        onComplete: () => this.completeAttackAnimation(),
      },
      { frameIndex: charge.postReleaseHoldFrameIndex, durationMs: charge.postReleaseHoldMs },
    );

    if (!started) this.context.restorePlayer();
    this.context.emitGameState(true);
  }

  attackAbility(skillIndex: number): void {
    if (this.context.isDialogueOpen() || this.attackController.active) return;
    const pose = this.context.getPose();
    const result = this.context.combat.tryAttack(
      skillIndex,
      this.context.scene.time.now,
      this.context.progression,
      { x: this.context.getPlayer().x, y: this.context.getPlayer().y },
      { x: pose.directionX, y: pose.directionY },
      this.context.getEnemies(),
    );
    this.handleAttackResult(result);
  }

  private processBasicPunchQueue(): void {
    const { combat, scene, progression } = this.context;
    if (this.context.isDialogueOpen() || this.attackController.active) return;
    if (this.basicPunchQueue.pendingCount === 0) {
      this.basicPunchQueue.finishAttack();
      if (this.basicPunchQueue.clicksInCombo === 0) this.basicPunchComboFirstSide = null;
      return;
    }
    if (combat.activeStyleId === null) {
      this.basicPunchQueue.clear();
      this.basicPunchComboFirstSide = null;
      return;
    }

    const fullComboRequested = this.basicPunchQueue.clicksInCombo >= 2;
    const variant = fullComboRequested ? 'basic-punch-full-combo' : this.basicPunchQueue.dequeue();
    if (!variant) return;
    if (fullComboRequested) {
      this.basicPunchQueue.clear();
      this.basicPunchComboFirstSide = null;
      this.lastBasicPunchSide = 'basic-punch-left';
    }

    const pose = this.context.getPose();
    const player = this.context.getPlayer();
    const result = combat.tryBasicAttack(
      scene.time.now,
      progression,
      { x: player.x, y: player.y },
      { x: pose.directionX, y: pose.directionY },
      this.context.getEnemies(),
      {
        knockbackForce: fullComboRequested ? 4.5 : 2.5,
        maxKnockbackDistance: fullComboRequested ? 8 : 4,
      },
    );
    if (result.status === 'blocked') {
      this.basicPunchQueue.clear();
      this.basicPunchComboFirstSide = null;
      this.context.emitGameState(true);
      return;
    }
    this.handleAttackResult(result, variant);
  }

  private completeAttackAnimation(): void {
    this.context.restorePlayer();
    const completedClickCount = this.basicPunchQueue.clicksInCombo;
    this.basicPunchQueue.finishAttack();
    if (completedClickCount === 1 && this.basicPunchComboFirstSide) {
      this.lastBasicPunchSide = this.basicPunchComboFirstSide;
    }
    if (this.basicPunchQueue.clicksInCombo === 0) this.basicPunchComboFirstSide = null;
    this.processBasicPunchQueue();
  }

  private handleAttackResult(
    result: AttackResult,
    presentationId = result.status === 'blocked' ? undefined : result.ability.id,
  ): void {
    if (result.status === 'blocked') return;
    const presentation = presentationId ? ATTACK_PRESENTATIONS[presentationId] : undefined;
    if (presentation) {
      const { scene, motionBlend } = this.context;
      const pose = this.context.getPose();
      const player = this.context.getPlayer();
      const playerShadow = this.context.getPlayerShadow();
      const worldDirection = { x: pose.directionX, y: pose.directionY };
      const directionIndex = DIRECTIONAL_FRAME_ORDER.indexOf(pose.direction);
      const frameIndex = directionIndex * presentation.framesPerDirection
        + (presentation.animationFrames[0] ?? 0);
      const shouldBlendWalkingAttack = Boolean(presentation.motionBlend) && this.context.isPlayerMoving();
      const attackTextureKey = shouldBlendWalkingAttack
        ? presentation.textureKey
        : presentation.stationaryTextureKey ?? presentation.textureKey;
      if (presentation.lockMovement) this.context.stopDash();

      const attackSprite = shouldBlendWalkingAttack && presentation.motionBlend
        ? motionBlend.begin(
          scene,
          player,
          presentation.motionBlend.lowerBodyTextureKey,
          presentation.motionBlend.overlayTextureKey,
          presentation.textureKey,
          frameIndex,
          pose.frameIndex,
          directionIndex,
          -pose.cameraRotation,
          computeScreenDepth(player.x, player.y, pose.cameraRotation),
        )
        : player
          .setTexture(attackTextureKey, frameIndex)
          .setOrigin(0.5, 0.85)
          .setScale(0.5)
          .setVisible(true)
          .setRotation(-pose.cameraRotation);
      playerShadow
        .setTexture(attackTextureKey, frameIndex)
        .setOrigin(0.5, 0.85)
        .setPosition(player.x, player.y);

      const animationKey = shouldBlendWalkingAttack || !presentation.stationaryTextureKey
        ? getAttackAnimationKey(presentation, pose.direction)
        : getStationaryAttackAnimationKey(presentation, pose.direction);
      const started = this.attackController.start(
        scene,
        attackSprite,
        result.ability.id,
        presentation.impactFrameIndices,
        presentation.animationFrameRate ?? 12,
        presentation.durationMs,
        presentation.lockMovement,
        {
          onImpact: (hitIndex) => {
            if (presentation.shockwave && hitIndex === 0) {
              this.context.spawnPunchShockwave(worldDirection, presentation.shockwave);
            }
            if (this.context.resolveImpact(result)) {
              this.context.cameraShake.trigger(scene.cameras.main, presentation.cameraShake);
            }
          },
          onComplete: () => this.completeAttackAnimation(),
        },
        animationKey,
      );
      if (!started) {
        this.context.restorePlayer();
        this.processBasicPunchQueue();
      }
      this.context.emitGameState(true);
      return;
    }

    this.context.spawnSwingEffect(result.ability);
    this.context.resolveImpact(result);
    this.context.emitGameState(true);
  }
}
