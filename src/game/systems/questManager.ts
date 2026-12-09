export interface QuestReward {
  experience: number;
  skillPoints: number;
}

export interface QuestDefinition {
  id: string;
  title: string;
  targetName: string;
  targetAliases?: readonly string[];
  goal: number;
  intro: string;
  completionText: string;
  reward: QuestReward;
}

export interface QuestSnapshot {
  status: 'inactive' | 'active' | 'complete';
  id: string;
  title: string;
  targetName: string;
  goal: number;
  progress: number;
  reward: QuestReward;
}

export interface DialoguePayload {
  questId: string;
  speaker: string;
  speakerIcon: string;
  text: string;
  canAccept: boolean;
}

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

export class QuestManager {
  private readonly definitions: readonly QuestDefinition[];
  private readonly progress = new Map<string, number>();
  private readonly completed = new Set<string>();
  private activeQuestId: string | null = null;

  constructor(definitions: readonly QuestDefinition[] = [STARTER_QUEST]) {
    this.definitions = definitions;
  }

  reset(): void {
    this.progress.clear();
    this.completed.clear();
    this.activeQuestId = null;
  }

  get current(): QuestSnapshot {
    const definition = this.getCurrentDefinition();
    const status = this.activeQuestId === definition.id
      ? 'active'
      : this.completed.has(definition.id)
        ? 'complete'
        : 'inactive';
    return {
      status,
      id: definition.id,
      title: definition.title,
      targetName: definition.targetName,
      goal: definition.goal,
      progress: this.progress.get(definition.id) ?? 0,
      reward: { ...definition.reward },
    };
  }

  get dialogueText(): string {
    const snapshot = this.current;
    const definition = this.getCurrentDefinition();
    if (snapshot.status === 'inactive') return definition.intro;
    if (snapshot.status === 'active') return `${definition.targetName} derrotados: ${snapshot.progress} de ${definition.goal}.`;
    return definition.completionText;
  }

  getDialogue(speaker: string, speakerIcon: string, questId?: string): DialoguePayload {
    const definition = questId
      ? (this.definitions.find((item) => item.id === questId) ?? this.getCurrentDefinition())
      : this.getCurrentDefinition();
    const isActive = this.activeQuestId === definition.id;
    const isCompleted = this.completed.has(definition.id);
    const currentProgress = this.progress.get(definition.id) ?? 0;
    const text = isActive
      ? `${definition.targetName} derrotados: ${currentProgress} de ${definition.goal}.`
      : isCompleted
        ? definition.completionText
        : definition.intro;

    return {
      questId: definition.id,
      speaker,
      speakerIcon,
      text,
      canAccept: !isActive && !isCompleted && this.activeQuestId === null,
    };
  }

  accept(questId?: string): QuestDefinition | null {
    const targetId = questId ?? this.getCurrentDefinition().id;
    const definition = this.definitions.find((item) => item.id === targetId);
    if (!definition || this.activeQuestId || this.completed.has(targetId)) return null;
    this.activeQuestId = targetId;
    this.progress.set(targetId, 0);
    return definition;
  }

  recordDefeat(targetName: string): { quest: QuestDefinition; reward: QuestReward } | null {
    if (!this.activeQuestId) return null;
    const definition = this.definitions.find((item) => item.id === this.activeQuestId);
    if (!definition || !this.matchesTarget(definition, targetName)) return null;
    const nextProgress = (this.progress.get(definition.id) ?? 0) + 1;
    this.progress.set(definition.id, Math.min(definition.goal, nextProgress));
    if (nextProgress < definition.goal) return null;
    this.activeQuestId = null;
    this.completed.add(definition.id);
    return { quest: definition, reward: { ...definition.reward } };
  }

  private matchesTarget(definition: QuestDefinition, defeatedName: string): boolean {
    const normalized = defeatedName.trim().toLocaleLowerCase('pt-BR');
    if (definition.targetName.trim().toLocaleLowerCase('pt-BR') === normalized) return true;
    return Boolean(
      definition.targetAliases?.some((alias) => alias.trim().toLocaleLowerCase('pt-BR') === normalized),
    );
  }

  private getCurrentDefinition(): QuestDefinition {
    if (this.activeQuestId) {
      const active = this.definitions.find((item) => item.id === this.activeQuestId);
      if (active) return active;
    }
    const nextPending = this.definitions.find((item) => !this.completed.has(item.id));
    if (nextPending) return nextPending;
    return this.definitions[this.definitions.length - 1];
  }
}
