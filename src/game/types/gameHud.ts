import type { AbilityHudState, CombatStyleHudState } from './combat';
import type { Attributes } from '../systems/playerProgression';
import type { QuestSnapshot } from './quest';
import type { MinimapSnapshot } from './minimap';

export interface HudNpcTarget {
  id: string;
  name: string;
  icon: string;
}

export interface GameHudState {
  level: number;
  xp: number;
  nextXp: number;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  mana: number;
  maxMana: number;
  quest: QuestSnapshot;
  styles: CombatStyleHudState[];
  selectedStyleId: string | null;
  skills: AbilityHudState[];
  selectedSkill: number | null;
  skillPoints: number;
  stats: Attributes;
  nearNpc: HudNpcTarget | null;
  minimap: MinimapSnapshot;
}
