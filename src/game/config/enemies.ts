import type { EnemyDefinition } from '../types/enemy';
import { getIdleFrameForDirection, type PlayerDirection } from '../systems/movementControls';

/** Balance profile shared by the current male and female bandit variants. */
function createBanditVariant(genderRow: 0 | 1, direction: PlayerDirection): EnemyDefinition {
  return {
    textureKey: 'bandits',
    targetName: 'Bandido',
    maxHealth: 50,
    moveSpeed: 34,
    aggroMode: 'whenDamaged',
    patrolRadius: 88,
    patrolSpeedFactor: 0.45,
    returnSpeedFactor: 0.65,
    footstepSpacing: 18,
    aggroRange: 180,
    perceptionIntervalMs: 120,
    loseTargetRange: 300,
    attackRange: 34,
    attackDamage: 8,
    attackKnockbackForce: 18,
    attackKnockbackDistance: 36,
    attackWindupMs: 420,
    attackCooldownMs: 1350,
    respawnDelayMs: 4500,
    xpReward: 25,
    damageResistance: 2,
    knockbackResistance: 0.2,
    scale: 0.5,
    frame: genderRow * 8 + getIdleFrameForDirection(direction),
  };
}

export const BANDIT_VARIANTS: readonly EnemyDefinition[] = [
  createBanditVariant(0, 'south'),
  createBanditVariant(0, 'east'),
  createBanditVariant(0, 'north'),
  createBanditVariant(1, 'south'),
  createBanditVariant(1, 'east'),
];
