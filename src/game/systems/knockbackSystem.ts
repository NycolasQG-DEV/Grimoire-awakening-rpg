export interface KnockbackBodyStats {
  health: number;
  maxHealth: number;
  resistance: number;
  knockbackResistance: number;
}

export interface KnockbackDisplacement {
  x: number;
  y: number;
}

/** Applies a quick initial impulse that eases to a stop, while the owner handles collisions. */
export class KnockbackMotion {
  private directionX = 0;
  private directionY = 0;
  private distance = 0;
  private durationMs = 0;
  private elapsedMs = 0;

  get active(): boolean {
    return this.distance > 0 && this.elapsedMs < this.durationMs;
  }

  start(directionX: number, directionY: number, distance: number, durationMs?: number): void {
    const directionLength = Math.hypot(directionX, directionY);
    if (directionLength <= 0.001 || distance <= 0.1) {
      this.reset();
      return;
    }

    this.directionX = directionX / directionLength;
    this.directionY = directionY / directionLength;
    this.distance = distance;
    this.durationMs = durationMs ?? Math.max(170, Math.min(420, distance * 4));
    this.elapsedMs = 0;
  }

  update(
    deltaMs: number,
    moveWithCollision: (x: number, y: number) => KnockbackDisplacement,
  ): boolean {
    if (!this.active) return false;
    if (deltaMs <= 0) return true;

    const before = this.elapsedMs / this.durationMs;
    this.elapsedMs = Math.min(this.durationMs, this.elapsedMs + deltaMs);
    const after = this.elapsedMs / this.durationMs;
    const easedBefore = 1 - (1 - before) ** 3;
    const easedAfter = 1 - (1 - after) ** 3;
    const stepDistance = this.distance * (easedAfter - easedBefore);
    const movement = moveWithCollision(
      this.directionX * stepDistance,
      this.directionY * stepDistance,
    );

    if (Math.hypot(movement.x, movement.y) <= 0.01 || this.elapsedMs >= this.durationMs) {
      this.reset();
    }
    return true;
  }

  reset(): void {
    this.directionX = 0;
    this.directionY = 0;
    this.distance = 0;
    this.durationMs = 0;
    this.elapsedMs = 0;
  }
}

/** Converts an attack's push force into world distance using each target's durability. */
export function calculateKnockbackDistance(
  force: number,
  body: KnockbackBodyStats,
  maximumDistance = 120,
): number {
  const healthRatio = body.maxHealth > 0
    ? Math.max(0, Math.min(1, body.health / body.maxHealth))
    : 0;
  const damageResistance = Math.max(0, body.resistance);
  const knockbackResistance = Math.max(0, Math.min(0.95, body.knockbackResistance));
  const healthFactor = 0.65 + healthRatio * 0.35;
  const durabilityFactor = 1 / (1 + damageResistance / 24);
  const distance = Math.max(0, force)
    * healthFactor
    * durabilityFactor
    * (1 - knockbackResistance);

  return Math.max(0, Math.min(maximumDistance, distance));
}
