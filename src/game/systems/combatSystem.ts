import type { PlayerProgression } from './playerProgression.ts';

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
  | { status: 'hit'; ability: AbilityDefinition; targetId: string; damage: number };

export const DEFAULT_ABILITIES: readonly AbilityDefinition[] = [
  { id: 'punch', styleId: 'unarmed', name: 'Soco', key: 'Z', icon: '/assets/ui/skills/soco.png', unlockAtMastery: 0, staminaCost: 12, baseDamage: 18, range: 50, cooldownMs: 480, damageType: 'physical' },
  { id: 'hook', styleId: 'unarmed', name: 'Gancho', key: 'X', icon: '/assets/ui/skills/gancho.png', unlockAtMastery: 5, staminaCost: 12, baseDamage: 22, range: 56, cooldownMs: 520, damageType: 'physical' },
  { id: 'kick', styleId: 'unarmed', name: 'Chute', key: 'C', icon: '/assets/ui/skills/chute.png', unlockAtMastery: 10, staminaCost: 12, baseDamage: 16, range: 56, cooldownMs: 420, damageType: 'physical' },
  { id: 'uppercut', styleId: 'unarmed', name: 'Uppercut', key: 'V', icon: '/assets/ui/skills/uppercut.png', unlockAtMastery: 15, staminaCost: 12, baseDamage: 26, range: 66, cooldownMs: 600, damageType: 'physical' },
  { id: 'hammer', styleId: 'unarmed', name: 'Martelo', key: 'F', icon: '/assets/ui/skills/martelo.png', unlockAtMastery: 20, staminaCost: 12, baseDamage: 34, range: 76, cooldownMs: 720, damageType: 'physical' },
];

export const DEFAULT_BASIC_PUNCH: AbilityDefinition = {
  id: 'basic-punch',
  styleId: 'unarmed',
  name: 'Soco',
  key: 'CLIQUE',
  icon: '/assets/ui/skills/soco.png',
  unlockAtMastery: 0,
  staminaCost: 6,
  baseDamage: 10,
  range: 48,
  cooldownMs: 360,
  damageType: 'physical',
};

export const DEFAULT_COMBAT_STYLES: readonly CombatStyleDefinition[] = [
  {
    id: 'unarmed',
    name: 'Soco',
    hotkey: '1',
    icon: '/assets/ui/skills/soco.png',
    basicAttack: DEFAULT_BASIC_PUNCH,
    abilities: DEFAULT_ABILITIES,
  },
];

export class CombatSystem {
  readonly styles: readonly CombatStyleDefinition[];
  private readonly cooldowns = new Map<string, number>();
  private activeStyleIdValue: string | null = null;
  private selectedAbilityIndexValue: number | null = null;

  constructor(styles: readonly CombatStyleDefinition[] = DEFAULT_COMBAT_STYLES) {
    this.styles = styles;
  }

  get activeStyleId(): string | null {
    return this.activeStyleIdValue;
  }

  get selectedAbilityIndex(): number | null {
    return this.selectedAbilityIndexValue;
  }

  get activeStyle(): CombatStyleDefinition | null {
    if (!this.activeStyleIdValue) return null;
    return this.styles.find((style) => style.id === this.activeStyleIdValue) ?? null;
  }

  get abilities(): readonly AbilityDefinition[] {
    return this.activeStyle?.abilities ?? [];
  }

  reset(): void {
    this.cooldowns.clear();
    this.activeStyleIdValue = null;
    this.selectedAbilityIndexValue = null;
  }

  toggleStyle(styleId: string): boolean {
    const style = this.styles.find((item) => item.id === styleId);
    if (!style) return false;

    if (this.activeStyleIdValue === styleId) {
      this.activeStyleIdValue = null;
      this.selectedAbilityIndexValue = null;
      return false;
    }

    this.activeStyleIdValue = styleId;
    this.selectedAbilityIndexValue = style.abilities.length > 0 ? 0 : null;
    return true;
  }

  toggleStyleByHotkey(hotkey: string): boolean {
    const normalized = hotkey.trim().toLowerCase();
    const style = this.styles.find((item) => item.hotkey.toLowerCase() === normalized);
    if (!style) return false;
    return this.toggleStyle(style.id);
  }

  selectAbility(index: number, progression: PlayerProgression): boolean {
    const style = this.activeStyle;
    if (!style) return false;
    const ability = style.abilities[index];
    if (!ability || progression.totalMastery < ability.unlockAtMastery) return false;
    this.selectedAbilityIndexValue = index;
    return true;
  }

  findAbilityIndexByKey(key: string): number {
    const style = this.activeStyle;
    if (!style) return -1;
    const normalized = key.trim().toLowerCase();
    return style.abilities.findIndex((ability) => ability.key.toLowerCase() === normalized);
  }

  findUnlockedAbilityAtMastery(totalMastery: number): AbilityDefinition | undefined {
    return this.styles
      .flatMap((style) => style.abilities)
      .find((ability) => ability.unlockAtMastery === totalMastery && totalMastery > 0);
  }

  getStyleHudStates(): CombatStyleHudState[] {
    return this.styles.map((style) => ({
      id: style.id,
      name: style.name,
      hotkey: style.hotkey,
      icon: style.icon,
      active: style.id === this.activeStyleIdValue,
    }));
  }

  getAbilityStates(progression: PlayerProgression, now = 0): AbilityHudState[] {
    const style = this.activeStyle;
    if (!style) return [];
    return style.abilities.map((ability) => {
      const cooldownEnd = this.cooldowns.get(ability.id) ?? 0;
      return {
        id: ability.id,
        styleId: ability.styleId,
        name: ability.name,
        key: ability.key,
        icon: ability.icon,
        mastery: progression.masteryFor(ability.id),
        unlockAtMastery: ability.unlockAtMastery,
        unlocked: progression.totalMastery >= ability.unlockAtMastery,
        cooldownRemainingMs: Math.max(0, cooldownEnd - now),
        cooldownDurationMs: ability.cooldownMs,
      };
    });
  }

  tryBasicAttack(
    now: number,
    progression: PlayerProgression,
    origin: { x: number; y: number },
    facing: { x: number; y: number },
    targets: readonly CombatTarget[],
  ): AttackResult {
    const style = this.activeStyle;
    if (!style) {
      return { status: 'blocked', reason: 'no-selection' };
    }
    return this.executeAbilityAttack(style.basicAttack, now, progression, origin, facing, targets);
  }

  trySelectedAttack(
    now: number,
    progression: PlayerProgression,
    origin: { x: number; y: number },
    facing: { x: number; y: number },
    targets: readonly CombatTarget[],
  ): AttackResult {
    return this.tryAttack(this.selectedAbilityIndexValue, now, progression, origin, facing, targets);
  }

  tryAttack(
    abilityIndex: number | null,
    now: number,
    progression: PlayerProgression,
    origin: { x: number; y: number },
    facing: { x: number; y: number },
    targets: readonly CombatTarget[],
  ): AttackResult {
    const style = this.activeStyle;
    if (!style || abilityIndex === null) {
      return { status: 'blocked', reason: 'no-selection' };
    }

    const ability = style.abilities[abilityIndex];
    if (!ability) {
      return { status: 'blocked', reason: 'invalid' };
    }

    const result = this.executeAbilityAttack(ability, now, progression, origin, facing, targets);
    if (result.status !== 'blocked') {
      this.selectedAbilityIndexValue = abilityIndex;
    }
    return result;
  }

  private executeAbilityAttack(
    ability: AbilityDefinition,
    now: number,
    progression: PlayerProgression,
    origin: { x: number; y: number },
    facing: { x: number; y: number },
    targets: readonly CombatTarget[],
  ): AttackResult {
    if (progression.totalMastery < ability.unlockAtMastery) {
      return { status: 'blocked', reason: 'locked', ability };
    }
    if (!progression.canSpendStamina(ability.staminaCost)) {
      return { status: 'blocked', reason: 'stamina', ability };
    }
    if (now < (this.cooldowns.get(ability.id) ?? 0)) {
      return { status: 'blocked', reason: 'cooldown', ability };
    }

    progression.spendStamina(ability.staminaCost);
    this.cooldowns.set(ability.id, now + ability.cooldownMs);

    const target = targets
      .filter((candidate) => candidate.alive)
      .map((candidate) => ({
        candidate,
        dx: candidate.x - origin.x,
        dy: candidate.y - origin.y,
      }))
      .filter(({ dx, dy }) => Math.hypot(dx, dy) <= ability.range && dx * facing.x + dy * facing.y >= -8)
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0]?.candidate;

    if (!target) {
      return { status: 'miss', ability };
    }

    const damage = progression.calculateDamage(ability.baseDamage, ability.damageType);
    return { status: 'hit', ability, targetId: target.id, damage };
  }
}
