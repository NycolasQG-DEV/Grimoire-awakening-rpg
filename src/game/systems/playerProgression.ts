export type AttributeId = 'defense' | 'stamina' | 'strength' | 'magic';

export interface AttributeDefinition {
  id: AttributeId;
  name: string;
}

export const ATTRIBUTE_DEFINITIONS: readonly AttributeDefinition[] = [
  { id: 'defense', name: 'Defesa' },
  { id: 'stamina', name: 'Estamina' },
  { id: 'strength', name: 'Força' },
  { id: 'magic', name: 'Magia' },
];

export type Attributes = Record<AttributeId, number>;

export interface ProgressionSnapshot {
  level: number;
  xp: number;
  nextXp: number;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  mana: number;
  maxMana: number;
  skillPoints: number;
  totalMastery: number;
  masteryByAbility: Record<string, number>;
  stats: Attributes;
}

function createEmptyAttributes(): Attributes {
  return { defense: 0, stamina: 0, strength: 0, magic: 0 };
}

export class PlayerProgression {
  private levelValue = 1;
  private xpValue = 0;
  private nextXpValue = 100;
  private healthValue = 100;
  private staminaValue = 100;
  private manaValue = 100;
  private skillPointsValue = 0;
  private totalMasteryValue = 0;
  private readonly masteryByAbility = new Map<string, number>();
  private attributesValue: Attributes = createEmptyAttributes();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.levelValue = 1;
    this.xpValue = 0;
    this.nextXpValue = 100;
    this.skillPointsValue = 0;
    this.totalMasteryValue = 0;
    this.masteryByAbility.clear();
    this.attributesValue = createEmptyAttributes();
    this.healthValue = this.maxHealth;
    this.staminaValue = this.maxStamina;
    this.manaValue = this.maxMana;
  }

  get level(): number { return this.levelValue; }
  get xp(): number { return this.xpValue; }
  get nextXp(): number { return this.nextXpValue; }
  get health(): number { return this.healthValue; }
  get stamina(): number { return this.staminaValue; }
  get mana(): number { return this.manaValue; }
  get skillPoints(): number { return this.skillPointsValue; }
  get totalMastery(): number { return this.totalMasteryValue; }
  get maxHealth(): number { return 100 + (this.levelValue - 1) * 10 + this.attributesValue.defense * 20; }
  get maxStamina(): number { return 100 + this.attributesValue.stamina * 25; }
  get maxMana(): number { return 100 + this.attributesValue.magic * 25; }
  get staminaRegenPerSecond(): number { return 13 + this.attributesValue.stamina * 1.5; }
  get manaRegenPerSecond(): number { return 4 + this.attributesValue.magic * 0.5; }
  get dashStaminaCost(): number { return 35; }
  get dashCooldownMs(): number { return Math.max(450, 800 - this.attributesValue.stamina * 40); }
  get attributes(): Attributes { return { ...this.attributesValue }; }

  masteryFor(abilityId: string): number {
    return this.masteryByAbility.get(abilityId) ?? 0;
  }

  gainAbilityMastery(abilityId: string): number {
    const next = (this.masteryByAbility.get(abilityId) ?? 0) + 1;
    this.masteryByAbility.set(abilityId, next);
    this.totalMasteryValue++;
    return this.totalMasteryValue;
  }

  calculateDamage(baseDamage: number, damageType: 'physical' | 'magic'): number {
    const bonus = damageType === 'physical'
      ? this.attributesValue.strength * 5
      : this.attributesValue.magic * 6;
    return baseDamage + bonus;
  }

  addExperience(amount: number): number[] {
    this.xpValue += Math.max(0, amount);
    const gainedLevels: number[] = [];
    while (this.xpValue >= this.nextXpValue) {
      this.xpValue -= this.nextXpValue;
      this.levelValue++;
      this.nextXpValue = Math.floor(this.nextXpValue * 1.35);
      this.skillPointsValue++;
      this.healthValue = this.maxHealth;
      this.staminaValue = this.maxStamina;
      this.manaValue = this.maxMana;
      gainedLevels.push(this.levelValue);
    }
    return gainedLevels;
  }

  rewardSkillPoints(amount: number): void {
    this.skillPointsValue += Math.max(0, amount);
  }

  spendAttribute(attribute: AttributeId): boolean {
    if (!Object.hasOwn(this.attributesValue, attribute) || this.skillPointsValue <= 0) return false;
    this.skillPointsValue--;
    this.attributesValue[attribute]++;
    if (attribute === 'defense') this.healthValue = Math.min(this.maxHealth, this.healthValue + 20);
    if (attribute === 'stamina') this.staminaValue = Math.min(this.maxStamina, this.staminaValue + 20);
    if (attribute === 'magic') this.manaValue = Math.min(this.maxMana, this.manaValue + 25);
    return true;
  }

  canSpendStamina(amount: number): boolean {
    return this.staminaValue >= amount;
  }

  spendStamina(amount: number): boolean {
    if (!this.canSpendStamina(amount)) return false;
    this.staminaValue -= amount;
    return true;
  }

  recoverStamina(amount: number): void {
    this.staminaValue = Math.min(this.maxStamina, this.staminaValue + Math.max(0, amount));
  }

  canSpendMana(amount: number): boolean {
    return this.manaValue >= amount;
  }

  spendMana(amount: number): boolean {
    if (!this.canSpendMana(amount)) return false;
    this.manaValue -= amount;
    return true;
  }

  recoverMana(amount: number): void {
    this.manaValue = Math.min(this.maxMana, this.manaValue + Math.max(0, amount));
  }

  takeDamage(amount: number): boolean {
    const mitigated = Math.max(1, amount - this.attributesValue.defense);
    this.healthValue = Math.max(0, this.healthValue - mitigated);
    if (this.healthValue > 0) return false;
    this.healthValue = this.maxHealth;
    return true;
  }

  snapshot(): ProgressionSnapshot {
    return {
      level: this.levelValue,
      xp: this.xpValue,
      nextXp: this.nextXpValue,
      health: this.healthValue,
      maxHealth: this.maxHealth,
      stamina: this.staminaValue,
      maxStamina: this.maxStamina,
      mana: this.manaValue,
      maxMana: this.maxMana,
      skillPoints: this.skillPointsValue,
      totalMastery: this.totalMasteryValue,
      masteryByAbility: Object.fromEntries(this.masteryByAbility),
      stats: this.attributes,
    };
  }
}
