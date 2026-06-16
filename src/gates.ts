// Human-gate policy engine. Decides whether a proposed action is safe to
// take autonomously or must be escalated to a human with full context.

import type { ExecutionPlan } from './types.ts';

export interface ChangeProposal {
  /** Files the change would touch. */
  files: string[];
  /** Free-form summary of the change. */
  summary: string;
  /** How many fix attempts have already been made this tick. */
  attempt: number;
}

export interface GateDecision {
  allow: boolean;
  reason: string;
}

export interface GateConfig {
  /** Substrings that, if matched in a gate keyword or path, force escalation. */
  denylist: string[];
  maxAttempts: number;
}

const DEFAULT_DENY = ['security', 'auth', 'payments', 'secret', 'credential'];

export function defaultGateConfig(plan: ExecutionPlan): GateConfig {
  return {
    denylist: [...new Set([...DEFAULT_DENY, ...plan.pattern.humanGates])],
    maxAttempts: 3,
  };
}

export function evaluateGate(
  plan: ExecutionPlan,
  change: ChangeProposal,
  config: GateConfig = defaultGateConfig(plan),
): GateDecision {
  if (!plan.allowActions) {
    return { allow: false, reason: `level ${plan.level} is report-only` };
  }
  if (change.attempt > config.maxAttempts) {
    return { allow: false, reason: `max fix attempts (${config.maxAttempts}) exceeded` };
  }
  const haystacks = [change.summary.toLowerCase(), ...change.files.map((f) => f.toLowerCase())];
  for (const term of config.denylist) {
    const t = term.toLowerCase();
    if (haystacks.some((h) => h.includes(t))) {
      return { allow: false, reason: `denylisted topic "${term}" — escalate to human` };
    }
  }
  return { allow: true, reason: 'safe + allowlisted' };
}
