import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan, cadenceToMs, parseRegistry } from '../src/planner.ts';

const REGISTRY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'registry.yaml');

test('cadenceToMs handles units and ranges', () => {
  assert.equal(cadenceToMs('5m'), 300_000);
  assert.equal(cadenceToMs('1d'), 86_400_000);
  assert.equal(cadenceToMs('6h'), 21_600_000);
  // range: fastest by default, slowest when conservative
  assert.equal(cadenceToMs('5m-15m'), 300_000);
  assert.equal(cadenceToMs('5m-15m', true), 900_000);
});

test('parses the bundled upstream registry shape', async () => {
  const patterns = parseRegistry(await readFile(REGISTRY, 'utf8'));
  assert.ok(patterns.length >= 5);
  const triage = patterns.find((p) => p.id === 'daily-triage');
  assert.ok(triage, 'daily-triage present');
  assert.ok(triage!.cost, 'cost metadata parsed');
});

test('buildPlan derives autonomy + action policy', async () => {
  const patterns = parseRegistry(await readFile(REGISTRY, 'utf8'));
  const triage = patterns.find((p) => p.id === 'daily-triage')!;
  const l1 = buildPlan(triage, { level: 'L1' });
  assert.equal(l1.allowActions, false, 'L1 is report-only');
  const l2 = buildPlan(triage, { level: 'L2' });
  assert.equal(l2.allowActions, true, 'L2 may act');
  assert.ok(l1.dailyTokenCap > 0);
});
