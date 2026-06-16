// Budget circuit breaker: meters token spend across a rolling day and trips
// when the daily cap is exceeded or a kill-switch is set. A first-class
// runtime guardrail, not an afterthought.

export interface BudgetState {
  spentToday: number;
  dayStart: number;
  killed: boolean;
}

export class BudgetBreaker {
  private state: BudgetState;
  private readonly dailyCap: number;
  private readonly now: () => number;
  constructor(dailyCap: number, now: () => number = Date.now) {
    this.dailyCap = dailyCap;
    this.now = now;
    this.state = { spentToday: 0, dayStart: this.now(), killed: false };
  }

  private rollDay(): void {
    if (this.now() - this.state.dayStart >= 86_400_000) {
      this.state.spentToday = 0;
      this.state.dayStart = this.now();
    }
  }

  /** Manually trip the breaker (e.g. loop-pause-all kill-switch). */
  kill(): void {
    this.state.killed = true;
  }

  /** Can the loop spend roughly `estimate` more tokens this tick? */
  canSpend(estimate: number): { ok: boolean; reason?: string } {
    this.rollDay();
    if (this.state.killed) return { ok: false, reason: 'kill-switch engaged' };
    if (this.state.spentToday + estimate > this.dailyCap) {
      return {
        ok: false,
        reason: `daily token cap reached (${this.state.spentToday}/${this.dailyCap})`,
      };
    }
    return { ok: true };
  }

  /** Record actual spend after a tick. */
  record(tokens: number): void {
    this.rollDay();
    this.state.spentToday += tokens;
  }

  snapshot(): Readonly<BudgetState> {
    this.rollDay();
    return { ...this.state };
  }
}
