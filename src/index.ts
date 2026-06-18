// Public library surface for embedding loop-runtime in your own tooling.
export * from './types.ts';
export { LoopEngine, type EngineDeps } from './engine.ts';
export { BudgetBreaker, type BudgetState } from './budget.ts';
export {
  buildPlan,
  planFor,
  loadRegistry,
  parseRegistry,
  cadenceToMs,
  type PlanOptions,
} from './planner.ts';
export { evaluateGate, defaultGateConfig, type ChangeProposal, type GateDecision, type GateConfig } from './gates.ts';
export { FileStateWriter, MemoryStateWriter, type StateWriter } from './state.ts';
export { MockBackend, type MockScript } from './backends/mock.ts';
export { ClaudeBackend, type ClaudeBackendOptions } from './backends/claude.ts';
export {
  GitWorktreeManager,
  NoopWorktreeManager,
  type Worktree,
  type WorktreeManager,
} from './worktree.ts';
export { parseYaml } from './yaml.ts';
