export interface AbilityDefinition {
  id: string;
  styleId: string;
  name: string;
  key: string;
  icon: string;
  unlockAtMastery: number;
  staminaCost: number;
  baseDamage: number;
  range: number;
  cooldownMs: number;
  damageType: 'physical' | 'magic';
  knockbackForce?: number;
}

export interface AttackExecutionOptions {
  rangeBonus?: number;
  knockbackForce?: number;
  maxKnockbackDistance?: number;
}

export interface CombatStyleDefinition {
  id: string;
  name: string;
  hotkey: string;
  icon: string;
  basicAttack: AbilityDefinition;
  abilities: readonly AbilityDefinition[];
}

export interface AbilityHudState {
  id: string;
  styleId: string;
  name: string;
  key: string;
  icon: string;
  staminaCost: number;
  mastery: number;
  unlockAtMastery: number;
  unlocked: boolean;
  cooldownRemainingMs: number;
  cooldownDurationMs: number;
}

export interface CombatStyleHudState {
  id: string;
  name: string;
  hotkey: string;
  icon: string;
  active: boolean;
}

export interface CombatTarget {
  id: string;
  x: number;
  y: number;
  alive: boolean;
}

export type AttackBlockReason = 'no-selection' | 'invalid' | 'locked' | 'stamina' | 'cooldown';

export type AttackResult =
  | { status: 'blocked'; reason: AttackBlockReason; ability?: AbilityDefinition }
  | { status: 'miss'; ability: AbilityDefinition }
  | {
      status: 'hit';
      ability: AbilityDefinition;
      targetId: string;
      damage: number;
      knockbackForce: number;
      maxKnockbackDistance: number;
    };
