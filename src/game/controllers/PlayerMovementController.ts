import Phaser from 'phaser';
import { PLAYER_MOVEMENT_CONFIG } from '../config/playerMovement';
import type { WorldPoint } from '../types/world';
import { FootstepEmitter } from '../systems/footstepEmitter';
import { KnockbackMotion } from '../systems/knockbackSystem';
import { computeRelativeMoveVector, screenOffsetToWorld, worldVectorToScreenDirection, type PlayerDirection } from '../systems/movementControls';
import type { PlayerProgression } from '../systems/playerProgression';

export interface PlayerMovementInput {
  forward: number;
  strafe: number;
  sprint: boolean;
  dialogueOpen: boolean;
  attackLocked: boolean;
  rightMouseMode: boolean;
}

export interface PlayerMovementFrame {
  frameIndex: number;
  moveX: number;
  moveY: number;
  hasMoveVector: boolean;
}

export interface PlayerMovementContext {
  scene: Phaser.Scene;
  getPlayer: () => Phaser.GameObjects.Sprite;
  getIdleFrame: (direction: PlayerDirection) => number;
  progression: PlayerProgression;
  moveWithCollision: (dx: number, dy: number) => WorldPoint;
}

/** Owns player locomotion state; scene supplies input and world collision. */
export class PlayerMovementController {
  private readonly context: PlayerMovementContext;
  private readonly footsteps: FootstepEmitter;
  private readonly knockback = new KnockbackMotion();
  private facingX = 0;
  private facingY = -1;
  private facingDirection: PlayerDirection = 'south';
  private dashRemaining = 0;
  private dashDirectionX = 0;
  private dashDirectionY = 0;
  private dashCooldownAt = 0;
  private movedThisFrame = false;

  constructor(context: PlayerMovementContext) {
    this.context = context;
    this.footsteps = new FootstepEmitter(context.scene, {
      alpha: 0.28,
      lifetimeMs: 1600,
      sideOffset: 2.8,
    });
  }

  get facing(): { direction: PlayerDirection; x: number; y: number } {
    return { direction: this.facingDirection, x: this.facingX, y: this.facingY };
  }

  get isMoving(): boolean {
    return this.movedThisFrame || this.dashRemaining > 0;
  }

  get isDashing(): boolean {
    return this.dashRemaining > 0;
  }

  reset(): void {
    this.facingX = 0;
    this.facingY = -1;
    this.facingDirection = 'north';
    this.dashRemaining = 0;
    this.dashDirectionX = 0;
    this.dashDirectionY = 0;
    this.dashCooldownAt = 0;
    this.movedThisFrame = false;
    this.footsteps.reset();
    this.knockback.reset();
  }

  stopDash(): void {
    this.dashRemaining = 0;
  }

  resetKnockback(): void {
    this.knockback.reset();
  }

  applyKnockback(directionX: number, directionY: number, distance: number): void {
    this.knockback.start(directionX, directionY, distance);
  }

  startDash(
    forwardInput: number,
    strafeInput: number,
    nowMs: number,
    cameraRotation: number,
    rightMouseMode: boolean,
  ): boolean {
    if (nowMs < this.dashCooldownAt) return false;
    if (!this.context.progression.spendStamina(this.context.progression.dashStaminaCost)) return false;

    const forwardX = rightMouseMode ? this.facingX : -Math.sin(cameraRotation);
    const forwardY = rightMouseMode ? this.facingY : -Math.cos(cameraRotation);
    const movement = computeRelativeMoveVector(forwardX, forwardY, forwardInput, strafeInput);
    this.dashDirectionX = movement.moveX !== 0 || movement.moveY !== 0 ? movement.moveX : this.facingX;
    this.dashDirectionY = movement.moveX !== 0 || movement.moveY !== 0 ? movement.moveY : this.facingY;
    this.dashRemaining = PLAYER_MOVEMENT_CONFIG.dashDurationSeconds;
    this.dashCooldownAt = nowMs + this.context.progression.dashCooldownMs;
    return true;
  }

  updateFacing(
    pointer: Phaser.Input.Pointer,
    cameraRotation: number,
    rightMouseMode: boolean,
    movementInput: boolean,
    dialogueOpen: boolean,
  ): void {
    if (dialogueOpen) return;
    if (rightMouseMode) {
      this.alignToCameraNorth(cameraRotation);
    } else if (!movementInput) {
      this.facePointer(pointer, cameraRotation);
    }
    this.facingDirection = worldVectorToScreenDirection(this.facingX, this.facingY, cameraRotation);
  }

  alignToCameraNorth(cameraRotation: number): void {
    this.facingX = -Math.sin(cameraRotation);
    this.facingY = -Math.cos(cameraRotation);
    this.facingDirection = 'north';
  }

  facePointer(pointer: Phaser.Input.Pointer, cameraRotation: number): void {
    const player = this.context.getPlayer();
    const centerOffset = screenOffsetToWorld(0, -16, cameraRotation);
    const worldPoint = this.context.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const dx = worldPoint.x - (player.x + centerOffset.x);
    const dy = worldPoint.y - (player.y + centerOffset.y);
    const distance = Math.hypot(dx, dy);
    if (distance <= 4) return;

    this.facingX = dx / distance;
    this.facingY = dy / distance;
    this.facingDirection = worldVectorToScreenDirection(this.facingX, this.facingY, cameraRotation);
  }

  update(
    deltaMs: number,
    timeMs: number,
    cameraRotation: number,
    input: PlayerMovementInput,
  ): PlayerMovementFrame {
    const { progression } = this.context;
    const dt = deltaMs / 1000;
    const isDashing = !input.attackLocked && this.dashRemaining > 0;
    const isRunning = Boolean(
      !input.attackLocked
      && input.sprint
      && progression.stamina > 0
      && !input.dialogueOpen
      && !isDashing,
    );
    const speed = isDashing
      ? PLAYER_MOVEMENT_CONFIG.speed.dash
      : isRunning
        ? PLAYER_MOVEMENT_CONFIG.speed.sprint
        : PLAYER_MOVEMENT_CONFIG.speed.walk;
    let moveX = 0;
    let moveY = 0;

    if (!input.dialogueOpen && !input.attackLocked) {
      const forwardX = input.rightMouseMode ? this.facingX : -Math.sin(cameraRotation);
      const forwardY = input.rightMouseMode ? this.facingY : -Math.cos(cameraRotation);
      const movement = computeRelativeMoveVector(forwardX, forwardY, input.forward, input.strafe);
      moveX = movement.moveX;
      moveY = movement.moveY;
    }
    if (isDashing) {
      moveX = this.dashDirectionX;
      moveY = this.dashDirectionY;
    }

    this.movedThisFrame = false;
    if (moveX !== 0 || moveY !== 0) {
      if (isRunning) progression.spendStamina(dt * 20);
      const moved = this.context.moveWithCollision(moveX * speed * dt, moveY * speed * dt);
      this.movedThisFrame = Math.hypot(moved.x, moved.y) > 0.05;
      if (this.movedThisFrame && !input.rightMouseMode) {
        const length = Math.hypot(moveX, moveY) || 1;
        this.facingX = moveX / length;
        this.facingY = moveY / length;
        this.facingDirection = worldVectorToScreenDirection(this.facingX, this.facingY, cameraRotation);
      }
    }

    const player = this.context.getPlayer();
    if (this.knockback.active) {
      const startX = player.x;
      const startY = player.y;
      this.knockback.update(deltaMs, (stepX, stepY) => this.context.moveWithCollision(stepX, stepY));
      this.movedThisFrame = this.movedThisFrame
        || Math.hypot(player.x - startX, player.y - startY) > 0.05;
    }

    this.footsteps.update({
      x: player.x,
      y: player.y,
      directionX: this.facingX,
      directionY: this.facingY,
      cameraRotation,
      spacing: isRunning
        ? PLAYER_MOVEMENT_CONFIG.footsteps.sprintSpacing
        : PLAYER_MOVEMENT_CONFIG.footsteps.walkSpacing,
      enabled: this.movedThisFrame && !isDashing,
    });

    const frameDuration = isRunning
      ? PLAYER_MOVEMENT_CONFIG.animationFrameMs.sprint
      : PLAYER_MOVEMENT_CONFIG.animationFrameMs.walk;
    const walkPhase = this.movedThisFrame ? 1 + (Math.floor(timeMs / frameDuration) % 8) : 0;
    const frameIndex = walkPhase * 8 + this.context.getIdleFrame(this.facingDirection);
    if (!input.attackLocked) this.dashRemaining = Math.max(0, this.dashRemaining - dt);

    return {
      frameIndex,
      moveX,
      moveY,
      hasMoveVector: moveX !== 0 || moveY !== 0,
    };
  }
}
