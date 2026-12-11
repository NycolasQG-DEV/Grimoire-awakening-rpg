/** Buffers deliberate inputs into a bounded, sequential attack combo. */
export class AttackComboQueue<T> {
  private readonly pending: T[] = [];
  private acceptedClicks = 0;
  readonly maxClicksPerCombo: number;

  constructor(maxClicksPerCombo = 2) {
    if (!Number.isInteger(maxClicksPerCombo) || maxClicksPerCombo < 1) {
      throw new RangeError('maxClicksPerCombo must be a positive integer.');
    }
    this.maxClicksPerCombo = maxClicksPerCombo;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  get clicksInCombo(): number {
    return this.acceptedClicks;
  }

  enqueue(attack: T, attackAlreadyRunning: boolean): boolean {
    if (!attackAlreadyRunning && this.pending.length === 0) this.acceptedClicks = 0;
    if (this.acceptedClicks >= this.maxClicksPerCombo) return false;
    this.acceptedClicks += 1;
    this.pending.push(attack);
    return true;
  }

  dequeue(): T | undefined {
    return this.pending.shift();
  }

  finishAttack(): void {
    if (this.pending.length === 0) this.acceptedClicks = 0;
  }

  clear(): void {
    this.pending.length = 0;
    this.acceptedClicks = 0;
  }
}
