// The engine: one tick = the loop-engineering "Anatomy of a Loop" turned into
// code. discover/triage -> (act -> implement -> verify -> gate) -> commit or
// escalate, all under a budget circuit breaker, persisting to durable state.

import { BudgetBreaker } from './budget.ts';
import { evaluateGate, type ChangeProposal } from './gates.ts';
import type { StateWriter } from './state.ts';
import type {
  AgentBackend,
  AgentContext,
  ExecutionPlan,
  TickResult,
} from './types.ts';

export interface EngineDeps {
  backend: AgentBackend;
  state: StateWriter;
  budget: BudgetBreaker;
  /** Performs the side-effecting action when a change is approved. */
  commit?: (change: ChangeProposal) => Promise<void>;
}

export class LoopEngine {
  private readonly plan: ExecutionPlan;
  private readonly deps: EngineDeps;
  private readonly cwd: string;
  constructor(plan: ExecutionPlan, deps: EngineDeps, cwd: string = process.cwd()) {
    this.plan = plan;
    this.deps = deps;
    this.cwd = cwd;
  }

  private ctx(role: AgentContext['role'], prompt: string): AgentContext {
    return { role, plan: this.plan, prompt, cwd: this.cwd };
  }

  /** Run a single loop tick. Returns a structured, loggable result. */
  async tick(): Promise<TickResult> {
    const { backend, state, budget } = this.deps;
    const notes: string[] = [];
    let tokensSpent = 0;

    // Budget pre-check using the pattern's report-tier estimate.
    const estimate = this.plan.pattern.cost?.tokensReport ?? 50_000;
    const pre = budget.canSpend(estimate);
    if (!pre.ok) {
      const result: TickResult = {
        pattern: this.plan.pattern.id,
        decision: 'halted',
        tokensSpent: 0,
        notes: [`halted: ${pre.reason}`],
        escalated: false,
      };
      await state.appendRunLog(result);
      return result;
    }

    // Phase: discover + triage.
    const triage = await backend.invoke(this.ctx('triager', this.plan.pattern.goal));
    tokensSpent += triage.usage.total;
    notes.push(triage.summary);
    const decision = triage.decision ?? 'report';

    if (decision === 'noop' || decision === 'report') {
      budget.record(tokensSpent);
      const result: TickResult = {
        pattern: this.plan.pattern.id,
        decision,
        tokensSpent,
        notes,
        escalated: false,
      };
      await state.writeState(notes.join('\n'));
      await state.appendRunLog(result);
      return result;
    }

    // decision === 'act'
    if (!this.plan.allowActions) {
      notes.push(`level ${this.plan.level} is report-only — action suppressed`);
      budget.record(tokensSpent);
      const result: TickResult = {
        pattern: this.plan.pattern.id,
        decision: 'report',
        tokensSpent,
        notes,
        escalated: false,
      };
      await state.writeState(notes.join('\n'));
      await state.appendRunLog(result);
      return result;
    }

    // Phase: implement (in an isolated worktree, conceptually).
    const impl = await backend.invoke(this.ctx('implementer', 'apply minimal fix'));
    tokensSpent += impl.usage.total;
    notes.push(impl.summary);

    // Phase: verify (maker/checker split).
    const verify = await backend.invoke(this.ctx('verifier', 'run tests + gates'));
    tokensSpent += verify.usage.total;
    notes.push(verify.summary);
    budget.record(tokensSpent);

    if (verify.verdict === 'reject') {
      const result: TickResult = {
        pattern: this.plan.pattern.id,
        decision: 'act',
        verdict: 'reject',
        tokensSpent,
        notes: [...notes, 'verifier rejected — worktree discarded'],
        escalated: false,
      };
      await state.writeState(result.notes.join('\n'));
      await state.appendRunLog(result);
      return result;
    }

    // Phase: human gate.
    const change: ChangeProposal = {
      files: this.changedFiles(impl.summary),
      summary: impl.summary,
      attempt: 1,
    };
    const gate = evaluateGate(this.plan, change);
    if (!gate.allow) {
      const result: TickResult = {
        pattern: this.plan.pattern.id,
        decision: 'escalated',
        verdict: 'accept',
        tokensSpent,
        notes: [...notes, `escalated: ${gate.reason}`],
        escalated: true,
      };
      await state.writeState(result.notes.join('\n'));
      await state.appendRunLog(result);
      return result;
    }

    // Phase: commit / PR / action.
    if (this.deps.commit) await this.deps.commit(change);
    const result: TickResult = {
      pattern: this.plan.pattern.id,
      decision: 'act',
      verdict: 'accept',
      tokensSpent,
      notes: [...notes, `committed: ${gate.reason}`],
      escalated: false,
    };
    await state.writeState(result.notes.join('\n'));
    await state.appendRunLog(result);
    return result;
  }

  private changedFiles(summary: string): string[] {
    const m = /touching (.+)$/.exec(summary);
    return m ? m[1].split(',').map((s) => s.trim()) : [];
  }
}
