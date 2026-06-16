import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BudgetBreaker } from '../src/budget.ts';

test('allows spend under cap, blocks over cap', () => {
  const b = new BudgetBreaker(1000);
  assert.equal(b.canSpend(500).ok, true);
  b.record(500);
  assert.equal(b.canSpend(400).ok, true);
  assert.equal(b.canSpend(600).ok, false);
});

test('rolls the daily window after 24h', () => {
  let now = 0;
  const b = new BudgetBreaker(1000, () => now);
  b.record(1000);
  assert.equal(b.canSpend(1).ok, false);
  now += 86_400_001;
  assert.equal(b.canSpend(1000).ok, true);
  assert.equal(b.snapshot().spentToday, 0);
});

test('kill-switch blocks all spend', () => {
  const b = new BudgetBreaker(1_000_000);
  b.kill();
  assert.equal(b.canSpend(1).ok, false);
});
