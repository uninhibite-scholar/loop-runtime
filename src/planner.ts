// Planner: turns the upstream registry.yaml + an autonomy level into a
// concrete, runnable ExecutionPlan. This is the bridge between
// loop-engineering's declarative metadata and the runtime engine.

import { readFile } from 'node:fs/promises';
import { parseYaml } from './yaml.ts';
import type { AutonomyLevel, ExecutionPlan, Pattern, PatternCost } from './types.ts';

interface RawPattern {
  [k: string]: unknown;
}

/** Parse a cadence string like "5m", "15m", "1d", "6h", or a range "5m-15m". */
export function cadenceToMs(cadence: string, conservative = false): number {
  const parts = cadence.split('-').map((s) => s.trim());
  const pick = conservative ? parts[parts.length - 1] : parts[0];
  const m = /^(\d+)(s|m|h|d)$/.exec(pick);
  if (!m) throw new Error(`planner: unrecognized cadence "${cadence}"`);
  const n = Number(m[1]);
  const unit = m[2];
  const mult = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit]!;
  return n * mult;
}

function toCost(raw: Record<string, unknown> | undefined): PatternCost | undefined {
  if (!raw) return undefined;
  return {
    tokensNoop: Number(raw.tokens_noop ?? 0),
    tokensReport: Number(raw.tokens_report ?? 0),
    tokensAction: Number(raw.tokens_action ?? 0),
    suggestedDailyCap: Number(raw.suggested_daily_cap ?? 0),
    earlyExitRequired: Boolean(raw.early_exit_required ?? false),
  };
}

function toPattern(raw: RawPattern): Pattern {
  return {
    id: String(raw.id),
    name: String(raw.name ?? raw.id),
    goal: String(raw.goal ?? ''),
    cadence: String(raw.cadence ?? '1d'),
    risk: (raw.risk as Pattern['risk']) ?? 'low',
    tools: (raw.tools as string[]) ?? [],
    skills: (raw.skills as string[]) ?? [],
    state: String(raw.state ?? 'STATE.md'),
    phases: (raw.phases as string[]) ?? [],
    humanGates: (raw.human_gates as string[]) ?? [],
    starter: raw.starter ? String(raw.starter) : undefined,
    weekOneMode: raw.week_one_mode as AutonomyLevel | undefined,
    tokenCost: raw.token_cost ? String(raw.token_cost) : undefined,
    cost: toCost(raw.cost as Record<string, unknown> | undefined),
  };
}

export function parseRegistry(src: string): Pattern[] {
  const doc = parseYaml(src) as { patterns?: RawPattern[] };
  if (!doc.patterns || !Array.isArray(doc.patterns)) {
    throw new Error('planner: registry has no "patterns" list');
  }
  return doc.patterns.map(toPattern);
}

export async function loadRegistry(path: string): Promise<Pattern[]> {
  return parseRegistry(await readFile(path, 'utf8'));
}

export interface PlanOptions {
  level?: AutonomyLevel;
  conservative?: boolean;
  /** Override the daily token cap; defaults to the pattern's suggested cap. */
  dailyTokenCap?: number;
}

export function buildPlan(pattern: Pattern, opts: PlanOptions = {}): ExecutionPlan {
  const level = opts.level ?? pattern.weekOneMode ?? 'L1';
  // L1 = report only; L2/L3 may take allowlisted actions.
  const allowActions = level === 'L2' || level === 'L3';
  const dailyTokenCap =
    opts.dailyTokenCap ?? pattern.cost?.suggestedDailyCap ?? 100_000;
  return {
    pattern,
    level,
    cadenceMs: cadenceToMs(pattern.cadence, opts.conservative),
    dailyTokenCap,
    stateFile: pattern.state,
    allowActions,
  };
}

export async function planFor(
  registryPath: string,
  patternId: string,
  opts: PlanOptions = {},
): Promise<ExecutionPlan> {
  const patterns = await loadRegistry(registryPath);
  const pattern = patterns.find((p) => p.id === patternId);
  if (!pattern) {
    const ids = patterns.map((p) => p.id).join(', ');
    throw new Error(`planner: unknown pattern "${patternId}". Available: ${ids}`);
  }
  return buildPlan(pattern, opts);
}
