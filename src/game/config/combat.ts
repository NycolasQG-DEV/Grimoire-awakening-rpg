import type { AbilityDefinition, CombatStyleDefinition } from '../types/combat';

export const DEFAULT_ABILITIES: readonly AbilityDefinition[] = [
  { id: 'punch', styleId: 'unarmed', name: 'Soco', key: 'Z', icon: '/assets/ui/skills/soco.png', unlockAtMastery: 0, staminaCost: 12, baseDamage: 18, range: 50, cooldownMs: 480, damageType: 'physical', knockbackForce: 30 },
  { id: 'hook', styleId: 'unarmed', name: 'Gancho', key: 'X', icon: '/assets/ui/skills/gancho.png', unlockAtMastery: 5, staminaCost: 12, baseDamage: 22, range: 56, cooldownMs: 520, damageType: 'physical', knockbackForce: 38 },
  { id: 'kick', styleId: 'unarmed', name: 'Chute', key: 'C', icon: '/assets/ui/skills/chute.png', unlockAtMastery: 10, staminaCost: 12, baseDamage: 16, range: 56, cooldownMs: 420, damageType: 'physical', knockbackForce: 42 },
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
  cooldownMs: 100,
  damageType: 'physical',
  knockbackForce: 2.5,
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
