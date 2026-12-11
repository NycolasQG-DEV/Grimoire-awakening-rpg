import Phaser from 'phaser';
import type { CombatTarget } from '../types/combat';
import {
  computeScreenDepth,
  frameToVector,
  getIdleFrameForDirection,
  worldVectorToScreenDirection,
} from '../systems/movementControls';
import { ProjectedShadow } from '../systems/shadowSystem';
import { CHARACTER_ORIGIN_Y, configureCharacterSprite } from '../systems/characterSpriteRegistration';
import { EnemyNavigator, type NavigationPoint } from '../systems/enemyNavigation';
import { EnemyStateMachine, type EnemyAIStateId } from '../systems/enemyStateMachine';
import { FootstepEmitter } from '../systems/footstepEmitter';
import { calculateKnockbackDistance, KnockbackMotion } from '../systems/knockbackSystem';
import { WorldActor } from './WorldActor';
import type { EnemyAIUpdateContext, EnemyDefinition } from '../types/enemy';

export type { EnemyAggroMode, EnemyAIUpdateContext, EnemyDefinition } from '../types/enemy';

export class EnemyActor extends WorldActor implements CombatTarget {
  readonly definition: EnemyDefinition;
  private readonly scene: Phaser.Scene;
  private healthValue: number;
  private aliveValue = true;
  private aggroValue = false;
  private readonly stateMachine = new EnemyStateMachine();
  private readonly navigator = new EnemyNavigator();
  private homeX: number;
  private homeY: number;
  private patrolTarget: NavigationPoint | null = null;
  private patrolPauseUntil = 0;
  private attackWindupUntil = 0;
  private attackTelegraphActive = false;
  private canSeePlayer = false;
  private nextPerceptionAt = 0;
  private nextAttackAt = 0;
  private facingX: number;
  private facingY: number;
  private readonly shadow: ProjectedShadow;
  private readonly footsteps: FootstepEmitter;
  private readonly knockback = new KnockbackMotion();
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
    this.homeX = x;
    this.homeY = y;
    const initialDir = frameToVector(definition.frame);
    this.facingX = initialDir.x;
    this.facingY = initialDir.y;
    this.footsteps = new FootstepEmitter(scene, {
      alpha: 0.22,
      lifetimeMs: 1450,
      scale: definition.scale / 0.5,
      sideOffset: 2.5,
    });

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

  get aiState(): EnemyAIStateId {
    return this.stateMachine.current;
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

  }

  private frameForDirection(direction: Parameters<typeof getIdleFrameForDirection>[0]): number {
    const directionRow = Math.floor(this.definition.frame / 8) * 8;
    return directionRow + getIdleFrameForDirection(direction);
  }

  receiveDamage(amount: number): boolean {
    if (!this.aliveValue) return false;
    const mitigatedDamage = Math.max(1, amount - Math.max(0, this.definition.damageResistance ?? 0));
    this.healthValue = Math.max(0, this.healthValue - mitigatedDamage);
    this.aggroValue = true;
    this.stateMachine.transitionTo('pursue');
    this.navigator.clear();
    this.patrolTarget = null;
    this.attackWindupUntil = 0;
    this.clearAttackTelegraph();
    this.sprite.setTint(0xffaaaa);
    this.tintTimer?.remove(false);
    this.tintTimer = this.scene.time.delayedCall(90, () => {
      if (this.sprite.active) this.sprite.setTint(this.definition.tint ?? 0xffffff);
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

  applyKnockback(
    directionX: number,
    directionY: number,
    force: number,
    maximumDistance: number,
  ): number {
    if (!this.aliveValue) return 0;
    const directionLength = Math.hypot(directionX, directionY);
    if (directionLength <= 0.001) return 0;

    const distance = calculateKnockbackDistance(force, {
      health: this.healthValue,
      maxHealth: this.definition.maxHealth,
      resistance: this.definition.damageResistance ?? 0,
      knockbackResistance: this.definition.knockbackResistance ?? 0,
    }, maximumDistance);
    if (distance <= 0.1) return 0;

    this.knockback.start(directionX, directionY, distance);
    return distance;
  }

  defeat(findRespawnSpot: () => { x: number; y: number }): void {
    if (!this.aliveValue) return;
    this.aliveValue = false;
    this.aggroValue = false;
    this.stateMachine.transitionTo('defeated');
    this.navigator.clear();
    this.footsteps.reset();
    this.knockback.reset();
    this.clearAttackTelegraph();
    this.sprite.stop();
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
    this.attackWindupUntil = 0;
    this.canSeePlayer = false;
    this.nextPerceptionAt = 0;
    this.stateMachine.reset();
    this.navigator.clear();
    this.footsteps.reset();
    this.knockback.reset();
    this.homeX = spot.x;
    this.homeY = spot.y;
    this.patrolTarget = null;
    this.patrolPauseUntil = 0;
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
  }

  updateAI(context: EnemyAIUpdateContext): void {
    if (!this.aliveValue) return;

    const dx = context.player.x - this.sprite.x;
    const dy = context.player.y - this.sprite.y;
    const targetDistance = Math.hypot(dx, dy);
    const homeDistance = Math.hypot(this.homeX - this.sprite.x, this.homeY - this.sprite.y);
    const sightRange = Math.max(this.definition.aggroRange, this.definition.attackRange);
    const loseTargetRange = Math.max(
      sightRange,
      this.definition.loseTargetRange ?? Math.max(sightRange + 64, sightRange * 1.6),
    );
    if (targetDistance > sightRange) {
      this.canSeePlayer = false;
    } else if (context.nowMs >= this.nextPerceptionAt) {
      this.canSeePlayer = context.hasLineOfSight(this.sprite.x, this.sprite.y, context.player.x, context.player.y);
      this.nextPerceptionAt = context.nowMs + (this.definition.perceptionIntervalMs ?? 120);
    }
    const targetDetected = this.aggroValue
      ? targetDistance <= loseTargetRange
      : this.definition.aggroMode !== 'whenDamaged'
        && this.canSeePlayer
        && targetDistance <= sightRange;
    const targetVisible = this.canSeePlayer && targetDistance <= sightRange;

    const previousState = this.stateMachine.current;
    const state = this.stateMachine.update({
      targetDetected,
      targetVisible,
      targetDistance,
      attackRange: this.definition.attackRange,
      loseTargetRange,
      homeDistance,
      returnRange: Math.max(22, (this.definition.patrolRadius ?? 80) * 1.55),
      homeArrivalRange: 12,
    });

    if (state !== previousState) this.onStateChanged(previousState, state, context.nowMs);
    if ((state === 'pursue' || state === 'attack') && targetDistance > 0.5) {
      this.facingX = dx / targetDistance;
      this.facingY = dy / targetDistance;
    }

    const previousX = this.sprite.x;
    const previousY = this.sprite.y;
    const wasKnockedBack = this.knockback.active;
    if (wasKnockedBack) this.updateKnockback(context);

    if (!wasKnockedBack) {
      const allies = context.nearbyAllies ?? [];
      if (state === 'patrol') {
        this.updatePatrol(context, allies);
      } else if (state === 'pursue') {
        this.patrolTarget = null;
        this.moveToward(context.player, this.definition.moveSpeed, context, allies);
      } else if (state === 'attack') {
        this.patrolTarget = null;
        this.updateAttack(targetDistance, context);
      } else if (state === 'return') {
        this.patrolTarget = null;
        this.moveToward(
          { x: this.homeX, y: this.homeY },
          this.definition.moveSpeed * (this.definition.returnSpeedFactor ?? 0.8),
          context,
          allies,
        );
      }
    }

    const movedX = this.sprite.x - previousX;
    const movedY = this.sprite.y - previousY;
    const movedDistance = Math.hypot(movedX, movedY);
    this.footsteps.update({
      x: this.sprite.x,
      y: this.sprite.y,
      directionX: movedDistance > 0.01 ? movedX / movedDistance : this.facingX,
      directionY: movedDistance > 0.01 ? movedY / movedDistance : this.facingY,
      cameraRotation: context.cameraRotation,
      spacing: this.definition.footstepSpacing ?? 18,
      enabled: movedDistance > 0.1,
    });

    this.syncCameraTransform(context.cameraRotation, context.lightAngle);
  }

  private onStateChanged(previous: EnemyAIStateId, next: EnemyAIStateId, nowMs: number): void {
    this.navigator.clear();
    if (previous === 'attack') {
      this.attackWindupUntil = 0;
      this.clearAttackTelegraph();
    }
    if (next === 'return') {
      this.aggroValue = false;
      this.patrolTarget = null;
    }
    if (next === 'patrol') {
      this.patrolTarget = null;
      this.patrolPauseUntil = nowMs + Phaser.Math.Between(250, 750);
    }
    if (next === 'pursue' || next === 'attack') this.patrolTarget = null;
  }

  private updatePatrol(context: EnemyAIUpdateContext, allies: readonly NavigationPoint[]): void {
    if (this.patrolTarget && this.distanceTo(this.patrolTarget.x, this.patrolTarget.y) <= 7) {
      this.patrolTarget = null;
      this.patrolPauseUntil = context.nowMs + Phaser.Math.Between(500, 1500);
      this.navigator.clear();
    }
    if (!this.patrolTarget && context.nowMs >= this.patrolPauseUntil) {
      this.patrolTarget = this.choosePatrolTarget(context.canStepTo);
    }
    if (this.patrolTarget) {
      this.moveToward(
        this.patrolTarget,
        this.definition.moveSpeed * (this.definition.patrolSpeedFactor ?? 0.52),
        context,
        allies,
      );
    }
  }

  private choosePatrolTarget(canStepTo: EnemyAIUpdateContext['canStepTo']): NavigationPoint {
    const radius = Math.max(20, this.definition.patrolRadius ?? 80);
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Phaser.Math.Between(Math.max(20, Math.floor(radius * 0.35)), radius);
      const point = {
        x: this.homeX + Math.cos(angle) * distance,
        y: this.homeY + Math.sin(angle) * distance,
      };
      if (canStepTo(point.x, point.y)) return point;
    }
    return { x: this.homeX, y: this.homeY };
  }

  private updateAttack(targetDistance: number, context: EnemyAIUpdateContext): void {
    if (targetDistance > this.definition.attackRange + 8 || context.nowMs < this.nextAttackAt) return;
    if (!context.hasLineOfSight(this.sprite.x, this.sprite.y, context.player.x, context.player.y)) {
      this.attackWindupUntil = 0;
      this.clearAttackTelegraph();
      return;
    }

    if (this.attackWindupUntil === 0) {
      this.attackWindupUntil = context.nowMs + (this.definition.attackWindupMs ?? 420);
      this.startAttackTelegraph();
      return;
    }
    if (context.nowMs < this.attackWindupUntil) return;

    this.attackWindupUntil = 0;
    this.nextAttackAt = context.nowMs + this.definition.attackCooldownMs;
    this.clearAttackTelegraph();
    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.definition.scale + 0.045,
      scaleY: this.definition.scale + 0.045,
      duration: 70,
      yoyo: true,
    });
    context.onAttackPlayer(this.definition.attackDamage);
  }

  private startAttackTelegraph(): void {
    this.attackTelegraphActive = true;
    this.sprite.setTint(0xffcf73);
    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.definition.scale + 0.025,
      scaleY: this.definition.scale + 0.025,
      duration: 120,
      yoyo: true,
    });
  }

  private clearAttackTelegraph(): void {
    if (!this.attackTelegraphActive) return;
    this.attackTelegraphActive = false;
    this.sprite.setTint(this.definition.tint ?? 0xffffff);
  }

  private moveToward(
    target: NavigationPoint,
    speed: number,
    context: EnemyAIUpdateContext,
    allies: readonly NavigationPoint[],
  ): void {
    const waypoint = this.navigator.waypointTo(
      this.sprite.x,
      this.sprite.y,
      target.x,
      target.y,
      context.nowMs,
      context.canStepTo,
    );
    if (!waypoint) return;

    let directionX = waypoint.x - this.sprite.x;
    let directionY = waypoint.y - this.sprite.y;
    const length = Math.hypot(directionX, directionY);
    if (length < 0.5) return;
    directionX /= length;
    directionY /= length;

    let separationX = 0;
    let separationY = 0;
    const separationRadius = this.definition.separationRadius ?? 24;
    for (const ally of allies) {
      const awayX = this.sprite.x - ally.x;
      const awayY = this.sprite.y - ally.y;
      const distance = Math.hypot(awayX, awayY);
      if (distance <= 0.1 || distance >= separationRadius) continue;
      const strength = (separationRadius - distance) / separationRadius;
      separationX += (awayX / distance) * strength;
      separationY += (awayY / distance) * strength;
    }

    const separationStrength = this.definition.separationStrength ?? 0.65;
    directionX += separationX * separationStrength;
    directionY += separationY * separationStrength;
    const directionLength = Math.hypot(directionX, directionY) || 1;
    const stepX = (directionX / directionLength) * speed * context.deltaSeconds;
    const stepY = (directionY / directionLength) * speed * context.deltaSeconds;
    const previousX = this.sprite.x;
    const previousY = this.sprite.y;
    let blocked = false;

    if (Math.abs(stepX) > 0.01) {
      const nextX = this.sprite.x + stepX;
      if (context.canStepTo(nextX, this.sprite.y)) this.sprite.x = nextX;
      else blocked = true;
    }
    if (Math.abs(stepY) > 0.01) {
      const nextY = this.sprite.y + stepY;
      if (context.canStepTo(this.sprite.x, nextY)) this.sprite.y = nextY;
      else blocked = true;
    }

    if (blocked && Math.hypot(this.sprite.x - previousX, this.sprite.y - previousY) < 0.1) {
      this.navigator.invalidate(context.nowMs);
    }
    const movedX = this.sprite.x - previousX;
    const movedY = this.sprite.y - previousY;
    const movedDistance = Math.hypot(movedX, movedY);
    if (movedDistance > 0.1) {
      this.facingX = movedX / movedDistance;
      this.facingY = movedY / movedDistance;
    }
  }

  private updateKnockback(context: EnemyAIUpdateContext): void {
    this.knockback.update(context.deltaSeconds * 1000, (stepX, stepY) => {
      const previousX = this.sprite.x;
      const previousY = this.sprite.y;
      const nextX = this.sprite.x + stepX;
      if (Math.abs(stepX) > 0.01 && context.canStepTo(nextX, this.sprite.y)) this.sprite.x = nextX;
      const nextY = this.sprite.y + stepY;
      if (Math.abs(stepY) > 0.01 && context.canStepTo(this.sprite.x, nextY)) this.sprite.y = nextY;

      const movedX = this.sprite.x - previousX;
      const movedY = this.sprite.y - previousY;
      const movedDistance = Math.hypot(movedX, movedY);
      if (movedDistance > 0.01) {
        this.facingX = movedX / movedDistance;
        this.facingY = movedY / movedDistance;
      }
      return { x: movedX, y: movedY };
    });
  }

  override destroy(): void {
    this.respawnTimer?.remove(false);
    this.tintTimer?.remove(false);
    this.respawnTimer = null;
    this.tintTimer = null;
    if (this.shadow.active) {
      this.shadow.destroy();
    }
    super.destroy();
  }
}
