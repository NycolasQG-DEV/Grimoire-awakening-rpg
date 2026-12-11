import Phaser from 'phaser';

export interface FootstepEmitterOptions {
  textureKey?: string;
  sideOffset?: number;
  alpha?: number;
  lifetimeMs?: number;
  scale?: number;
  depth?: number;
}

export interface FootstepMotion {
  x: number;
  y: number;
  directionX: number;
  directionY: number;
  cameraRotation?: number;
  spacing: number;
  enabled: boolean;
}

/** Emits alternating footprints at distance intervals for any moving actor. */
export class FootstepEmitter {
  private readonly scene: Phaser.Scene;
  private readonly options: Required<FootstepEmitterOptions>;
  private previousPosition: { x: number; y: number } | null = null;
  private distanceSinceStep = 0;
  private leftFoot = false;

  constructor(scene: Phaser.Scene, options: FootstepEmitterOptions = {}) {
    this.scene = scene;
    this.options = {
      textureKey: options.textureKey ?? 'footprint',
      sideOffset: options.sideOffset ?? 2.8,
      alpha: options.alpha ?? 0.28,
      lifetimeMs: options.lifetimeMs ?? 1600,
      scale: options.scale ?? 1,
      depth: options.depth ?? -100000.5,
    };
  }

  update(motion: FootstepMotion): void {
    const current = { x: motion.x, y: motion.y };
    if (!motion.enabled || motion.spacing <= 0) {
      this.previousPosition = current;
      this.distanceSinceStep = 0;
      return;
    }

    if (!this.previousPosition) {
      this.previousPosition = current;
      return;
    }

    const start = this.previousPosition;
    const deltaX = current.x - start.x;
    const deltaY = current.y - start.y;
    const segmentLength = Math.hypot(deltaX, deltaY);
    this.previousPosition = current;
    if (segmentLength <= 0.01) return;

    const requestedDirectionLength = Math.hypot(motion.directionX, motion.directionY);
    const directionX = requestedDirectionLength > 0.001
      ? motion.directionX / requestedDirectionLength
      : deltaX / segmentLength;
    const directionY = requestedDirectionLength > 0.001
      ? motion.directionY / requestedDirectionLength
      : deltaY / segmentLength;

    let consumed = 0;
    while (this.distanceSinceStep + segmentLength - consumed >= motion.spacing) {
      const needed = Math.max(0, motion.spacing - this.distanceSinceStep);
      consumed += needed;
      const progress = Phaser.Math.Clamp(consumed / segmentLength, 0, 1);
      this.emit(
        start.x + deltaX * progress,
        start.y + deltaY * progress,
        directionX,
        directionY,
        motion.cameraRotation ?? 0,
      );
      this.distanceSinceStep = 0;
    }
    this.distanceSinceStep += segmentLength - consumed;
  }

  reset(): void {
    this.previousPosition = null;
    this.distanceSinceStep = 0;
  }

  private emit(x: number, y: number, directionX: number, directionY: number, cameraRotation: number): void {
    this.leftFoot = !this.leftFoot;
    const side = this.leftFoot ? -this.options.sideOffset : this.options.sideOffset;
    const footprint = this.scene.add
      .image(x - directionY * side, y + directionX * side, this.options.textureKey)
      .setAlpha(this.options.alpha)
      .setScale(this.options.scale)
      .setFlipX(this.leftFoot)
      .setRotation(Math.atan2(directionY, directionX) + Math.PI / 2 - cameraRotation)
      .setDepth(this.options.depth);

    this.scene.tweens.add({
      targets: footprint,
      alpha: 0,
      duration: this.options.lifetimeMs,
      ease: 'Quad.easeOut',
      onComplete: () => footprint.destroy(),
    });
  }
}
