import type { PlayerProgression } from './playerProgression.ts';
import { DEFAULT_COMBAT_STYLES } from '../config/combat';
import type {
  AbilityDefinition,
  AbilityHudState,
  AttackExecutionOptions,
  AttackResult,
  CombatStyleDefinition,
  CombatStyleHudState,
  CombatTarget,
} from '../types/combat';

export type {
  AbilityDefinition,
  AbilityHudState,
  AttackBlockReason,
  AttackExecutionOptions,
  AttackResult,
  CombatStyleDefinition,
  CombatStyleHudState,
  CombatTarget,
} from '../types/combat';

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
        staminaCost: ability.staminaCost,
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
    options: AttackExecutionOptions = {},
  ): AttackResult {
    const style = this.activeStyle;
    if (!style) {
      return { status: 'blocked', reason: 'no-selection' };
    }
    return this.executeAbilityAttack(style.basicAttack, now, progression, origin, facing, targets, options);
  }

  trySelectedAttack(
    now: number,
    progression: PlayerProgression,
    origin: { x: number; y: number },
    facing: { x: number; y: number },
    targets: readonly CombatTarget[],
    options: AttackExecutionOptions = {},
  ): AttackResult {
    return this.tryAttack(this.selectedAbilityIndexValue, now, progression, origin, facing, targets, options);
  }

  tryAttack(
    abilityIndex: number | null,
    now: number,
    progression: PlayerProgression,
    origin: { x: number; y: number },
    facing: { x: number; y: number },
    targets: readonly CombatTarget[],
    options: AttackExecutionOptions = {},
  ): AttackResult {
    const style = this.activeStyle;
    if (!style || abilityIndex === null) {
      return { status: 'blocked', reason: 'no-selection' };
    }

    const ability = style.abilities[abilityIndex];
    if (!ability) {
      return { status: 'blocked', reason: 'invalid' };
    }

    const result = this.executeAbilityAttack(ability, now, progression, origin, facing, targets, options);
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
    options: AttackExecutionOptions,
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
      .filter(({ dx, dy }) => Math.hypot(dx, dy) <= ability.range + Math.max(0, options.rangeBonus ?? 0) && dx * facing.x + dy * facing.y >= -8)
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0]?.candidate;

    if (!target) {
      return { status: 'miss', ability };
    }

    const damage = progression.calculateDamage(ability.baseDamage, ability.damageType);
    return {
      status: 'hit',
      ability,
      targetId: target.id,
      damage,
      knockbackForce: Math.max(0, options.knockbackForce ?? ability.knockbackForce ?? 24),
      maxKnockbackDistance: Math.max(0, options.maxKnockbackDistance ?? 80),
    };
  }
}
