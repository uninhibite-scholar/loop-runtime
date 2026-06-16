import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYaml } from '../src/yaml.ts';

test('parses nested maps, sequences, and flow arrays', () => {
  const src = `patterns:
  - id: pr-babysitter
    name: PR Babysitter
    cadence: 5m-15m
    risk: medium
    tools: [grok, claude-code, codex]
    cost:
      tokens_noop: 3000
      early_exit_required: true
  - id: daily-triage
    cadence: 1d-2h
    tools: [grok]
`;
  const doc = parseYaml(src) as any;
  assert.equal(doc.patterns.length, 2);
  assert.equal(doc.patterns[0].id, 'pr-babysitter');
  assert.deepEqual(doc.patterns[0].tools, ['grok', 'claude-code', 'codex']);
  assert.equal(doc.patterns[0].cost.tokens_noop, 3000);
  assert.equal(doc.patterns[0].cost.early_exit_required, true);
  assert.equal(doc.patterns[1].id, 'daily-triage');
});

test('coerces scalar types', () => {
  const doc = parseYaml('a: 1\nb: true\nc: hello\nd: 1.5') as any;
  assert.equal(doc.a, 1);
  assert.equal(doc.b, true);
  assert.equal(doc.c, 'hello');
  assert.equal(doc.d, 1.5);
});

test('strips comments and blank lines', () => {
  const doc = parseYaml('# header\n\na: 1  # trailing\n') as any;
  assert.equal(doc.a, 1);
});
