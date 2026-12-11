import Phaser from 'phaser';

export interface CameraShakeRequest {
  durationMs: number;
  intensityX: number;
  intensityY?: number;
  force?: boolean;
  fadeOut?: boolean;
}

/** One reusable entry point for short impact shakes and future game events. */
export class CameraShakeSystem {
  trigger(camera: Phaser.Cameras.Scene2D.Camera, request: CameraShakeRequest): void {
    const duration = Math.max(0, Math.round(request.durationMs));
    if (duration === 0) return;

    const intensity = new Phaser.Math.Vector2(
      Phaser.Math.Clamp(request.intensityX, 0, 0.05),
      Phaser.Math.Clamp(request.intensityY ?? request.intensityX, 0, 0.05),
    );
    camera.shake(duration, intensity, request.force ?? false, (_target: Phaser.Cameras.Scene2D.Camera, progress: number) => {
      if (!request.fadeOut) return;
      const fade = (1 - progress) ** 2;
      camera.shakeEffect.intensity.set(intensity.x * fade, intensity.y * fade);
    });
  }
}
