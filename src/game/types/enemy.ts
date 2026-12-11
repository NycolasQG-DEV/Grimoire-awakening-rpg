import type { WorldPoint } from './world';

export type EnemyAggroMode = 'onSight' | 'whenDamaged';

/** Data-only tuning profile shared by enemy actors and enemy configuration. */
export interface EnemyDefinition {
  textureKey: string;
  targetName: string;
  maxHealth: number;
  moveSpeed: number;
  aggroMode?: EnemyAggroMode;
  patrolRadius?: number;
  patrolSpeedFactor?: number;
  returnSpeedFactor?: number;
  separationRadius?: number;
  separationStrength?: number;
  footstepSpacing?: number;
  aggroRange: number;
  perceptionIntervalMs?: number;
  loseTargetRange?: number;
  attackRange: number;
  attackDamage: number;
  attackKnockbackForce?: number;
  attackKnockbackDistance?: number;
  attackWindupMs?: number;
  attackCooldownMs: number;
  respawnDelayMs: number;
  xpReward: number;
  damageResistance?: number;
  knockbackResistance?: number;
  scale: number;
  frame: number;
  tint?: number;
}

/** World services the actor needs to execute one AI update without owning the scene. */
export interface EnemyAIUpdateContext {
  deltaSeconds: number;
  nowMs: number;
  player: WorldPoint;
  cameraRotation: number;
  lightAngle: number;
  canStepTo: (x: number, y: number) => boolean;
  hasLineOfSight: (fromX: number, fromY: number, toX: number, toY: number) => boolean;
  nearbyAllies?: readonly WorldPoint[];
  onAttackPlayer: (damage: number) => void;
}
