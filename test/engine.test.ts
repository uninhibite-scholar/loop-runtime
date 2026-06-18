import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoopEngine } from '../src/engine.ts';
import { BudgetBreaker } from '../src/budget.ts';
import { MemoryStateWriter } from '../src/state.ts';
import { MockBackend } from '../src/backends/mock.ts';
import { buildPlan } from '../src/planner.ts';
import type { Pattern } from '../src/types.ts';

function pattern(over: Partial<Pattern> = {}): Pattern {
  return {
    id: 'test-loop',
    name: 'Test Loop',
    goal: 'do the thing',
    cadence: '1d',
    risk: 'low',
    tools: ['mock'],
    skills: ['loop-triage'],
    state: 'STATE.md',
    phases: ['report'],
    humanGates: ['payments'],
    cost: {
      tokensNoop: 1000,
      tokensReport: 5000,
      tokensAction: 20000,
      suggestedDailyCap: 100000,
      earlyExitRequired: false,
    },
    ...over,
  };
}

function harness(opts: { level?: any; script?: any; cap?: number } = {}) {
  const plan = buildPlan(pattern(), { level: opts.level ?? 'L2', dailyTokenCap: opts.cap });
  const state = new MemoryStateWriter();
  const budget = new BudgetBreaker(plan.dailyTokenCap);
  const backend = new MockBackend(opts.script ?? {});
  const engine = new LoopEngine(plan, { backend, state, budget }, '/tmp');
  return { engine, state, budget, plan };
}

test('L1 report-only suppresses actions even when triager says act', async () => {
  const { engine, state } = harness({ level: 'L1', script: { decisions: ['act'] } });
  const r = await engine.tick();
  assert.equal(r.decision, 'report');
  assert.ok(state.state.includes('report-only'));
});

test('noop tick spends minimal tokens and writes a run-log entry', async () => {
  const { engine, state } = harness({ script: { decisions: ['noop'] } });
  const r = await engine.tick();
  assert.equal(r.decision, 'noop');
  assert.equal(state.runLog.length, 1);
});

test('full act path: implement -> verify accept -> commit', async () => {
  let committed = false;
  const plan = buildPlan(pattern(), { level: 'L2' });
  const state = new MemoryStateWriter();
  const budget = new BudgetBreaker(plan.dailyTokenCap);
  const backend = new MockBackend({
    decisions: ['act'],
    verdicts: ['accept'],
    changedFiles: ['src/foo.ts'],
  });
  const engine = new LoopEngine(plan, {
    backend,
    state,
    budget,
    commit: async () => { committed = true; },
  }, '/tmp');
  const r = await engine.tick();
  assert.equal(r.decision, 'act');
  assert.equal(r.verdict, 'accept');
  assert.equal(committed, true);
});

test('verifier reject discards the change, no commit', async () => {
  let committed = false;
  const plan = buildPlan(pattern(), { level: 'L2' });
  const engine = new LoopEngine(plan, {
    backend: new MockBackend({ decisions: ['act'], verdicts: ['reject'] }),
    state: new MemoryStateWriter(),
    budget: new BudgetBreaker(plan.dailyTokenCap),
    commit: async () => { committed = true; },
  }, '/tmp');
  const r = await engine.tick();
  assert.equal(r.verdict, 'reject');
  assert.equal(committed, false);
});

test('denylisted change is escalated, not committed', async () => {
  let committed = false;
  const plan = buildPlan(pattern(), { level: 'L2' });
  const engine = new LoopEngine(plan, {
    backend: new MockBackend({
      decisions: ['act'],
      verdicts: ['accept'],
      changedFiles: ['src/payments/checkout.ts'],
    }),
    state: new MemoryStateWriter(),
    budget: new BudgetBreaker(plan.dailyTokenCap),
    commit: async () => { committed = true; },
  }, '/tmp');
  const r = await engine.tick();
  assert.equal(r.decision, 'escalated');
  assert.equal(r.escalated, true);
  assert.equal(committed, false);
});

test('budget breaker halts the tick when cap is exceeded', async () => {
  const { engine, budget } = harness({ cap: 100, script: { decisions: ['report'] } });
  const r = await engine.tick();
  assert.equal(r.decision, 'halted');
  assert.equal(r.tokensSpent, 0);
  assert.equal(budget.snapshot().spentToday, 0);
});

test('kill-switch halts subsequent ticks', async () => {
  const { engine, budget } = harness({ script: { decisions: ['report'] } });
  budget.kill();
  const r = await engine.tick();
  assert.equal(r.decision, 'halted');
});

test('worktree is created on act and always discarded (even on reject)', async () => {
  const events: string[] = [];
  const fakeWorktree = {
    isAvailable: async () => true,
    create: async (label: string) => {
      events.push(`create:${label}`);
      return { dir: '/tmp/wt', branch: `loop/${label}-x` };
    },
    discard: async () => { events.push('discard'); },
  };
  const plan = buildPlan(pattern(), { level: 'L2' });
  const engine = new LoopEngine(plan, {
    backend: new MockBackend({ decisions: ['act'], verdicts: ['reject'] }),
    state: new MemoryStateWriter(),
    budget: new BudgetBreaker(plan.dailyTokenCap),
    worktree: fakeWorktree,
  }, '/tmp');
  const r = await engine.tick();
  assert.equal(r.verdict, 'reject');
  assert.deepEqual(events, ['create:test-loop', 'discard']);
});

test('report tick never creates a worktree', async () => {
  let created = false;
  const fakeWorktree = {
    isAvailable: async () => true,
    create: async () => { created = true; return { dir: '/tmp/wt', branch: 'b' }; },
    discard: async () => {},
  };
  const plan = buildPlan(pattern(), { level: 'L2' });
  const engine = new LoopEngine(plan, {
    backend: new MockBackend({ decisions: ['report'] }),
    state: new MemoryStateWriter(),
    budget: new BudgetBreaker(plan.dailyTokenCap),
    worktree: fakeWorktree,
  }, '/tmp');
  await engine.tick();
  assert.equal(created, false);
});
