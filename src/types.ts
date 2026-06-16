// Core domain types for the loop-runtime engine.
// The engine layer is deliberately I/O-free: it operates on these types and
// delegates all side effects (LLM calls, git, fs) to injected collaborators.

/** A sub-agent role within a loop tick. */
export type LoopRole = 'triager' | 'implementer' | 'verifier';

/** Phased autonomy level, mirroring loop-engineering's L0–L3 model. */
export type AutonomyLevel = 'L0' | 'L1' | 'L2' | 'L3';

/** Token accounting reported by a backend. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  /** Total billable tokens (input + output). */
  total: number;
}

/** Cost metadata for a pattern, sourced from registry.yaml. */
export interface PatternCost {
  tokensNoop: number;
  tokensReport: number;
  tokensAction: number;
  suggestedDailyCap: number;
  earlyExitRequired: boolean;
}

/** A pattern as declared in registry.yaml. */
export interface Pattern {
  id: string;
  name: string;
  goal: string;
  cadence: string;
  risk: 'low' | 'medium' | 'high';
  tools: string[];
  skills: string[];
  state: string;
  phases: string[];
  humanGates: string[];
  starter?: string;
  weekOneMode?: AutonomyLevel;
  tokenCost?: string;
  cost?: PatternCost;
}

/** A resolved, runnable plan produced by the planner. */
export interface ExecutionPlan {
  pattern: Pattern;
  level: AutonomyLevel;
  /** Resolved cadence in milliseconds. */
  cadenceMs: number;
  /** Hard token cap per day before the circuit breaker halts the loop. */
  dailyTokenCap: number;
  /** Path to the durable state file (relative to project root). */
  stateFile: string;
  /** Whether actions (commits/PRs) are permitted at this level. */
  allowActions: boolean;
}

/** Context handed to a backend when invoking a role. */
export interface AgentContext {
  role: LoopRole;
  plan: ExecutionPlan;
  /** Free-form instruction assembled by the engine for this role. */
  prompt: string;
  /** Project root the loop operates on. */
  cwd: string;
}

/** What a backend hands back after running a role. */
export interface AgentResult {
  role: LoopRole;
  /** Triager decision; only meaningful for the triager role. */
  decision?: 'noop' | 'report' | 'act';
  /** Verifier verdict; only meaningful for the verifier role. */
  verdict?: 'accept' | 'reject';
  /** Human-readable summary the engine writes into state/run-log. */
  summary: string;
  usage: TokenUsage;
}

/** Pluggable execution backend (Claude Code, mock, future Codex/Grok). */
export interface AgentBackend {
  readonly name: string;
  invoke(ctx: AgentContext): Promise<AgentResult>;
  capabilities(): { worktrees: boolean; subagents: boolean; mcp: boolean };
}

/** Outcome of a single loop tick. */
export interface TickResult {
  pattern: string;
  decision: 'noop' | 'report' | 'act' | 'halted' | 'escalated';
  verdict?: 'accept' | 'reject';
  tokensSpent: number;
  notes: string[];
  escalated: boolean;
}
