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
  questStatus: QuestSnapshot['status'];
  progress: number;
  goal: number;
  reward: QuestReward;
}
