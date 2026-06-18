#!/usr/bin/env node
// loop-runtime CLI — `loop plan|run|list|cost`.
// Runs with zero install on Node >= 23 (native TypeScript execution).

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BudgetBreaker } from './budget.ts';
import { LoopEngine } from './engine.ts';
import { buildPlan, loadRegistry, planFor } from './planner.ts';
import { MockBackend } from './backends/mock.ts';
import { ClaudeBackend } from './backends/claude.ts';
import { GitWorktreeManager, NoopWorktreeManager } from './worktree.ts';
import { FileStateWriter, MemoryStateWriter } from './state.ts';
import type { AgentBackend, AutonomyLevel } from './types.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REGISTRY = path.join(HERE, '..', 'registry.yaml');

interface Args {
  _: string[];
  level?: AutonomyLevel;
  registry: string;
  cwd: string;
  dryRun: boolean;
  json: boolean;
  ticks: number;
  backend: 'mock' | 'claude';
  worktree: boolean;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    _: [],
    registry: DEFAULT_REGISTRY,
    cwd: process.cwd(),
    dryRun: false,
    json: false,
    ticks: 1,
    backend: 'mock',
    worktree: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--level') out.level = argv[++i] as AutonomyLevel;
    else if (a === '--registry') out.registry = path.resolve(argv[++i]);
    else if (a === '--cwd') out.cwd = path.resolve(argv[++i]);
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--json') out.json = true;
    else if (a === '--ticks') out.ticks = Number(argv[++i]);
    else if (a === '--backend') out.backend = argv[++i] as Args['backend'];
    else if (a === '--worktree') out.worktree = true;
    else out._.push(a);
  }
  return out;
}

const HELP = `loop-runtime — an execution engine for AI agent loops

Usage:
  loop list                         List available patterns
  loop plan <pattern> [--level Lx]  Resolve and print an execution plan
  loop run  <pattern> [options]     Run loop tick(s)

Options:
  --level L0|L1|L2|L3   Autonomy level (default: pattern's week-one mode)
  --registry <path>     Path to registry.yaml (default: bundled)
  --cwd <path>          Project root the loop operates on (default: cwd)
  --ticks <n>           Number of ticks to run (default: 1)
  --backend mock|claude Execution backend (default: mock; claude shells to the CLI)
  --worktree            Isolate act-phase in a throwaway git worktree
  --dry-run             Use in-memory state, no files written (forces mock backend)
  --json                Machine-readable output

Examples:
  npx loop-runtime list
  npx loop-runtime plan daily-triage --level L1
  npx loop-runtime run daily-triage --dry-run
  npx loop-runtime run ci-sweeper --level L2 --backend claude --worktree
`;

async function cmdList(args: Args): Promise<void> {
  const patterns = await loadRegistry(args.registry);
  if (args.json) {
    console.log(JSON.stringify(patterns.map((p) => ({ id: p.id, name: p.name, cadence: p.cadence })), null, 2));
    return;
  }
  console.log('Available patterns:\n');
  for (const p of patterns) {
    console.log(`  ${p.id.padEnd(22)} ${p.cadence.padEnd(10)} ${p.goal}`);
  }
}

async function cmdPlan(args: Args): Promise<void> {
  const id = args._[1];
  if (!id) throw new Error('plan: missing <pattern>');
  const plan = await planFor(args.registry, id, { level: args.level });
  if (args.json) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  console.log(`Execution plan: ${plan.pattern.name} (${plan.pattern.id})`);
  console.log(`  level:         ${plan.level}`);
  console.log(`  cadence:       ${plan.pattern.cadence} (${plan.cadenceMs} ms)`);
  console.log(`  daily cap:     ${plan.dailyTokenCap.toLocaleString()} tokens`);
  console.log(`  state file:    ${plan.stateFile}`);
  console.log(`  allow actions: ${plan.allowActions}`);
  console.log(`  human gates:   ${plan.pattern.humanGates.join(', ') || '(none)'}`);
}

async function cmdRun(args: Args): Promise<void> {
  const id = args._[1];
  if (!id) throw new Error('run: missing <pattern>');
  const patterns = await loadRegistry(args.registry);
  const pattern = patterns.find((p) => p.id === id);
  if (!pattern) throw new Error(`run: unknown pattern "${id}"`);
  const plan = buildPlan(pattern, { level: args.level });

  const backend: AgentBackend =
    args.backend === 'claude' && !args.dryRun
      ? new ClaudeBackend()
      : new MockBackend({ decisions: ['report', 'act'], verdicts: ['accept'] });
  const state = args.dryRun
    ? new MemoryStateWriter()
    : new FileStateWriter(args.cwd, plan.stateFile);
  const budget = new BudgetBreaker(plan.dailyTokenCap);
  const worktree =
    args.worktree && !args.dryRun
      ? new GitWorktreeManager(args.cwd)
      : new NoopWorktreeManager(args.cwd);
  const engine = new LoopEngine(plan, { backend, state, budget, worktree }, args.cwd);

  const results = [];
  for (let i = 0; i < args.ticks; i++) {
    results.push(await engine.tick());
  }

  if (args.json) {
    console.log(JSON.stringify({ plan: { level: plan.level }, results, budget: budget.snapshot() }, null, 2));
    return;
  }
  console.log(`Ran ${results.length} tick(s) of ${pattern.name} [${plan.level}] via ${backend.name} backend${args.dryRun ? ' (dry-run)' : ''}:\n`);
  for (const [i, r] of results.entries()) {
    console.log(`  tick ${i + 1}: ${r.decision}${r.verdict ? ` (${r.verdict})` : ''} — ${r.tokensSpent} tokens`);
    for (const n of r.notes) console.log(`           · ${n}`);
  }
  const snap = budget.snapshot();
  console.log(`\nBudget: ${snap.spentToday.toLocaleString()} / ${plan.dailyTokenCap.toLocaleString()} tokens spent today.`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  try {
    if (!cmd || cmd === 'help' || cmd === '--help') {
      console.log(HELP);
      return;
    }
    if (cmd === 'list') return await cmdList(args);
    if (cmd === 'plan') return await cmdPlan(args);
    if (cmd === 'run') return await cmdRun(args);
    console.error(`Unknown command "${cmd}".\n`);
    console.log(HELP);
    process.exitCode = 1;
  } catch (err) {
    console.error(`error: ${(err as Error).message}`);
    process.exitCode = 1;
  }
}

main();
