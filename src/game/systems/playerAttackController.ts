import Phaser from 'phaser';

export interface PlayerAttackCallbacks {
  onImpact: (hitIndex: number) => void;
  onComplete: () => void;
}

export interface PlayerChargeAttackCallbacks extends PlayerAttackCallbacks {
  onRelease: (chargeMs: number) => void;
}

/** Runs directional attack clips, hit frames, and optional movement locks. */
export class PlayerAttackController {
  private activeAbilityIdValue: string | null = null;
  private impactTimers: Phaser.Time.TimerEvent[] = [];
  private completionTimer: Phaser.Time.TimerEvent | null = null;
  private sprite: Phaser.GameObjects.Sprite | null = null;
  private lockMovementValue = false;
  private completeHandler: (() => void) | null = null;
  private chargeTimer: Phaser.Time.TimerEvent | null = null;
  private chargeScene: Phaser.Scene | null = null;
  private chargeCallbacks: PlayerChargeAttackCallbacks | null = null;
  private chargeFrameHandler: ((animation: Phaser.Animations.Animation, frame: Phaser.Animations.AnimationFrame) => void) | null = null;
  private chargeHoldFrameIndex = 0;
  private chargeImpactFrames: readonly number[] = [];
  private triggeredChargeImpacts = new Set<number>();
  private chargeMaxMs = 0;
  private chargeCompletionFallbackMs = 550;
  private chargeHeldAt: number | null = null;
  private chargeReleaseRequested = false;
  private chargeReleased = false;
  private postReleaseHoldFrameIndex: number | null = null;
  private postReleaseHoldMs = 0;
  private postReleaseHoldTriggered = false;

  get active(): boolean {
    return this.activeAbilityIdValue !== null;
  }

  get locked(): boolean {
    return this.active && this.lockMovementValue;
  }

  get activeAbilityId(): string | null {
    return this.activeAbilityIdValue;
  }

  start(
    scene: Phaser.Scene,
    sprite: Phaser.GameObjects.Sprite,
    abilityId: string,
    impactFrameIndices: readonly number[],
    frameRate: number,
    durationMs: number,
    lockMovement: boolean,
    callbacks: PlayerAttackCallbacks,
    animationKey: string,
  ): boolean {
    if (this.active || !sprite.active || !scene.anims.exists(animationKey)) return false;

    this.clearChargeState();
    this.activeAbilityIdValue = abilityId;
    this.sprite = sprite;
    this.lockMovementValue = lockMovement;

    const frameDurationMs = 1000 / Math.max(1, frameRate);
    impactFrameIndices.forEach((frameIndex, hitIndex) => {
      const delay = Math.max(0, frameIndex) * frameDurationMs;
      this.impactTimers.push(scene.time.delayedCall(delay, () => {
        if (this.activeAbilityIdValue === abilityId) callbacks.onImpact(hitIndex);
      }));
    });

    const complete = (): void => this.finish(callbacks.onComplete);
    this.completeHandler = complete;
    sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, complete);
    this.completionTimer = scene.time.delayedCall(Math.max(0, durationMs) + 100, () => {
      this.completionTimer = null;
      complete();
    });
    sprite.play(animationKey);
    return true;
  }

  startCharged(
    scene: Phaser.Scene,
    sprite: Phaser.GameObjects.Sprite,
    abilityId: string,
    animationKey: string,
    holdFrameIndex: number,
    impactFrameIndices: readonly number[],
    frameRate: number,
    durationMs: number,
    maxChargeMs: number,
    callbacks: PlayerChargeAttackCallbacks,
    postReleaseHold?: { frameIndex: number; durationMs: number },
  ): boolean {
    if (this.active || !sprite.active || !scene.anims.exists(animationKey)) return false;

    this.activeAbilityIdValue = abilityId;
    this.sprite = sprite;
    this.lockMovementValue = true;
    this.chargeScene = scene;
    this.chargeCallbacks = callbacks;
    this.chargeHoldFrameIndex = Math.max(0, holdFrameIndex);
    this.chargeImpactFrames = impactFrameIndices;
    this.triggeredChargeImpacts.clear();
    this.chargeMaxMs = Math.max(0, maxChargeMs);
    this.chargeCompletionFallbackMs = Math.max(
      0,
      Math.max(durationMs, (1000 / Math.max(1, frameRate)) * 8) + 150,
    );
    this.chargeHeldAt = null;
    this.chargeReleaseRequested = false;
    this.chargeReleased = false;
    this.postReleaseHoldFrameIndex = postReleaseHold?.frameIndex ?? null;
    this.postReleaseHoldMs = Math.max(0, postReleaseHold?.durationMs ?? 0);
    this.postReleaseHoldTriggered = false;

    const complete = (): void => this.finish(callbacks.onComplete);
    this.completeHandler = complete;
    sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, complete);
    this.chargeFrameHandler = (_animation, frame) => this.onChargedFrame(frame);
    sprite.on(Phaser.Animations.Events.ANIMATION_UPDATE, this.chargeFrameHandler);
    sprite.play(animationKey);
    return true;
  }

  releaseCharge(): void {
    if (!this.chargeCallbacks || !this.active) return;
    this.chargeReleaseRequested = true;
    if (this.chargeHeldAt !== null) this.resumeChargedAnimation();
  }

  cancel(): void {
    if (this.sprite && this.completeHandler) {
      this.sprite.off(Phaser.Animations.Events.ANIMATION_COMPLETE, this.completeHandler);
    }
    if (this.sprite?.active) this.sprite.anims.stop();
    this.clearTimers();
    this.clearChargeState();
    this.sprite = null;
    this.completeHandler = null;
    this.activeAbilityIdValue = null;
    this.lockMovementValue = false;
  }

  private clearTimers(): void {
    this.impactTimers.forEach((timer) => timer.remove(false));
    this.impactTimers = [];
    this.completionTimer?.remove(false);
    this.completionTimer = null;
    this.chargeTimer?.remove(false);
    this.chargeTimer = null;
  }

  private onChargedFrame(frame: Phaser.Animations.AnimationFrame): void {
    if (!this.chargeCallbacks || !this.sprite) return;

    if (this.chargeHeldAt === null && frame.index === this.chargeHoldFrameIndex) {
      this.chargeHeldAt = this.chargeScene?.time.now ?? 0;
      this.sprite.anims.pause();
      if (this.chargeReleaseRequested) {
        this.resumeChargedAnimation();
      } else if (this.chargeScene) {
        this.chargeTimer = this.chargeScene.time.delayedCall(this.chargeMaxMs, () => {
          this.chargeTimer = null;
          this.releaseCharge();
        });
      }
      return;
    }

    if (!this.chargeReleased) return;
    if (frame.index === this.postReleaseHoldFrameIndex && !this.postReleaseHoldTriggered) {
      this.postReleaseHoldTriggered = true;
      this.triggerImpactAtFrame(frame.index);
      if (this.postReleaseHoldMs > 0 && this.chargeScene) {
        this.sprite.anims.pause();
        this.chargeTimer = this.chargeScene.time.delayedCall(this.postReleaseHoldMs, () => {
          this.chargeTimer = null;
          if (this.active && this.sprite?.active) this.sprite.anims.resume();
        });
      }
      return;
    }
    this.triggerImpactAtFrame(frame.index);
  }

  private triggerImpactAtFrame(frameIndex: number): void {
    if (!this.chargeCallbacks) return;
    const hitIndex = this.chargeImpactFrames.indexOf(frameIndex);
    if (hitIndex < 0 || this.triggeredChargeImpacts.has(hitIndex)) return;
    this.triggeredChargeImpacts.add(hitIndex);
    this.chargeCallbacks.onImpact(hitIndex);
  }

  private resumeChargedAnimation(): void {
    if (!this.chargeCallbacks || !this.sprite || this.chargeReleased) return;
    this.chargeReleased = true;
    this.chargeTimer?.remove(false);
    this.chargeTimer = null;
    const now = this.chargeScene?.time.now ?? 0;
    const elapsed = this.chargeHeldAt === null ? 0 : Math.max(0, now - this.chargeHeldAt);
    this.chargeCallbacks.onRelease(Math.min(this.chargeMaxMs, elapsed));
    this.completionTimer = this.chargeScene?.time.delayedCall(this.chargeCompletionFallbackMs, () => {
      this.completionTimer = null;
      this.finish(this.chargeCallbacks?.onComplete ?? (() => undefined));
    }) ?? null;
    this.sprite.anims.resume();
  }

  private clearChargeState(): void {
    if (this.sprite && this.chargeFrameHandler) {
      this.sprite.off(Phaser.Animations.Events.ANIMATION_UPDATE, this.chargeFrameHandler);
    }
    this.chargeFrameHandler = null;
    this.chargeScene = null;
    this.chargeCallbacks = null;
    this.chargeImpactFrames = [];
    this.triggeredChargeImpacts.clear();
    this.chargeHeldAt = null;
    this.chargeReleaseRequested = false;
    this.chargeReleased = false;
    this.postReleaseHoldFrameIndex = null;
    this.postReleaseHoldMs = 0;
    this.postReleaseHoldTriggered = false;
    this.chargeMaxMs = 0;
    this.chargeCompletionFallbackMs = 550;
  }

  private finish(onComplete: () => void): void {
    if (!this.active) return;
    if (this.sprite && this.completeHandler) {
      this.sprite.off(Phaser.Animations.Events.ANIMATION_COMPLETE, this.completeHandler);
    }
    if (this.sprite?.active) this.sprite.anims.stop();
    this.clearTimers();
    this.clearChargeState();
    this.sprite = null;
    this.completeHandler = null;
    this.activeAbilityIdValue = null;
    this.lockMovementValue = false;
    onComplete();
  }
}
