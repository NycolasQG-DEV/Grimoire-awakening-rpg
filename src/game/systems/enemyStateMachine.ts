export type EnemyAIStateId = 'patrol' | 'pursue' | 'attack' | 'return' | 'defeated';

export interface EnemyAIContext {
  targetDetected: boolean;
  targetVisible: boolean;
  targetDistance: number;
  attackRange: number;
  loseTargetRange: number;
  homeDistance: number;
  returnRange: number;
  homeArrivalRange: number;
}

export interface EnemyAIState {
  readonly id: EnemyAIStateId;
  next(context: EnemyAIContext): EnemyAIStateId | null;
}

class PatrolState implements EnemyAIState {
  readonly id = 'patrol' as const;

  next(context: EnemyAIContext): EnemyAIStateId | null {
    if (context.targetDetected) return 'pursue';
    if (context.homeDistance > context.returnRange) return 'return';
    return null;
  }
}

class PursueState implements EnemyAIState {
  readonly id = 'pursue' as const;

  next(context: EnemyAIContext): EnemyAIStateId | null {
    if (context.targetDistance > context.loseTargetRange) return 'return';
    if (context.targetVisible && context.targetDistance <= context.attackRange) return 'attack';
    return null;
  }
}

class AttackState implements EnemyAIState {
  readonly id = 'attack' as const;

  next(context: EnemyAIContext): EnemyAIStateId | null {
    if (context.targetDistance > context.loseTargetRange) return 'return';
    if (!context.targetVisible) return 'pursue';
    if (context.targetDistance > context.attackRange + 8) return 'pursue';
    return null;
  }
}

class ReturnState implements EnemyAIState {
  readonly id = 'return' as const;

  next(context: EnemyAIContext): EnemyAIStateId | null {
    if (context.targetDetected) return 'pursue';
    if (context.homeDistance <= context.homeArrivalRange) return 'patrol';
    return null;
  }
}

class DefeatedState implements EnemyAIState {
  readonly id = 'defeated' as const;

  next(): null {
    return null;
  }
}

function createDefaultStates(): readonly EnemyAIState[] {
  return [
    new PatrolState(),
    new PursueState(),
    new AttackState(),
    new ReturnState(),
    new DefeatedState(),
  ];
}

/** Reusable finite-state controller for enemy decision flow. */
export class EnemyStateMachine {
  private readonly states = new Map<EnemyAIStateId, EnemyAIState>();
  private currentStateId: EnemyAIStateId = 'patrol';

  constructor(states: readonly EnemyAIState[] = createDefaultStates()) {
    states.forEach((state) => this.register(state));
    if (!this.states.has(this.currentStateId)) {
      throw new Error('Enemy state machine requires a patrol state.');
    }
  }

  get current(): EnemyAIStateId {
    return this.currentStateId;
  }

  register(state: EnemyAIState): void {
    this.states.set(state.id, state);
  }

  transitionTo(stateId: EnemyAIStateId): void {
    if (!this.states.has(stateId)) {
      throw new Error(`Unknown enemy AI state: ${stateId}`);
    }
    this.currentStateId = stateId;
  }

  update(context: EnemyAIContext): EnemyAIStateId {
    // Resolve chained transitions in one tick, for example pursue -> attack.
    for (let count = 0; count < this.states.size; count++) {
      const next = this.states.get(this.currentStateId)?.next(context) ?? null;
      if (!next || next === this.currentStateId) break;
      this.transitionTo(next);
    }
    return this.currentStateId;
  }

  reset(): void {
    this.transitionTo('patrol');
  }
}
