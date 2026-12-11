import type { QuestDefinition } from '../types/quest';

export const STARTER_QUEST: QuestDefinition = {
  id: 'road-bandits',
  title: 'Bandidos',
  targetName: 'Bandidos',
  targetAliases: ['Bandido'],
  goal: 5,
  intro: 'Os bandidos estão na estrada. Derrote cinco para ajudar o vilarejo. Aceita?',
  completionText: 'Bom trabalho. O vilarejo está seguro.',
  reward: { experience: 120, skillPoints: 3 },
};
