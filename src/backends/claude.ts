// Claude Code backend. Drives the `claude` CLI in headless mode
// (`claude -p <prompt> --output-format json`) to run each loop role, parsing
// real token usage out of the JSON envelope. Dependency-free (child_process).
//
// This is the production counterpart to MockBackend: same AgentBackend
// contract, real model calls. The engine cannot tell them apart.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AgentBackend, AgentContext, AgentResult, TokenUsage } from '../types.ts';

const exec = promisify(execFile);

export interface ClaudeBackendOptions {
  /** CLI binary name/path. Default: "claude". */
  bin?: string;
  /** Model id override (passed via --model). */
  model?: string;
  /** Extra args appended to every invocation. */
  extraArgs?: string[];
  /** Per-call timeout in ms. Default: 5 min. */
  timeoutMs?: number;
}

interface ClaudeJson {
  result?: string;
  total_cost_usd?: number;
  usage?: { input_tokens?: number; output_tokens?: number };
}

function rolePrompt(ctx: AgentContext): string {
  const goal = ctx.plan.pattern.goal;
  if (ctx.role === 'triager') {
    return (
      `You are the TRIAGE agent for the "${ctx.plan.pattern.name}" loop. Goal: ${goal}.\n` +
      `Inspect the repository at ${ctx.cwd} and decide the single next action.\n` +
      `Respond with EXACTLY one word on the first line: noop, report, or act.\n` +
      `Then a one-line justification.`
    );
  }
  if (ctx.role === 'verifier') {
    return (
      `You are the VERIFIER agent (checker). Run the project's tests and gates for the change in ${ctx.cwd}.\n` +
      `Respond with EXACTLY one word on the first line: accept or reject.\n` +
      `Then a one-line reason.`
    );
  }
  return (
    `You are the IMPLEMENTER agent (maker) for the "${ctx.plan.pattern.name}" loop.\n` +
    `Make the smallest correct change to advance: ${goal}. Working dir: ${ctx.cwd}.\n` +
    `End with a line "touching <comma-separated files>".`
  );
}

function parseUsage(json: ClaudeJson): TokenUsage {
  const inputTokens = json.usage?.input_tokens ?? 0;
  const outputTokens = json.usage?.output_tokens ?? 0;
  return { inputTokens, outputTokens, total: inputTokens + outputTokens };
}

function firstWord(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
}

export class ClaudeBackend implements AgentBackend {
  readonly name = 'claude';
  private readonly opts: Required<Pick<ClaudeBackendOptions, 'bin' | 'timeoutMs'>> &
    ClaudeBackendOptions;

  constructor(opts: ClaudeBackendOptions = {}) {
    this.opts = { bin: opts.bin ?? 'claude', timeoutMs: opts.timeoutMs ?? 300_000, ...opts };
  }

  capabilities() {
    return { worktrees: true, subagents: true, mcp: true };
  }

  /** True if the `claude` CLI is on PATH. */
  async isAvailable(): Promise<boolean> {
    try {
      await exec(this.opts.bin, ['--version'], { timeout: 10_000 });
      return true;
    } catch {
      return false;
    }
  }

  async invoke(ctx: AgentContext): Promise<AgentResult> {
    const args = ['-p', rolePrompt(ctx), '--output-format', 'json'];
    if (this.opts.model) args.push('--model', this.opts.model);
    if (this.opts.extraArgs) args.push(...this.opts.extraArgs);

    const { stdout } = await exec(this.opts.bin, args, {
      cwd: ctx.cwd,
      timeout: this.opts.timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      encoding: 'utf8',
    });

    let json: ClaudeJson;
    try {
      json = JSON.parse(stdout) as ClaudeJson;
    } catch {
      // Some versions stream; fall back to treating stdout as the result text.
      json = { result: stdout };
    }
    const text = json.result ?? '';
    const usage = parseUsage(json);

    if (ctx.role === 'triager') {
      const w = firstWord(text);
      const decision = w === 'noop' || w === 'act' ? (w as 'noop' | 'act') : 'report';
      return { role: 'triager', decision, summary: text.split('\n').slice(0, 2).join(' ').trim() || `triage: ${decision}`, usage };
    }
    if (ctx.role === 'verifier') {
      const verdict = firstWord(text) === 'accept' ? 'accept' : 'reject';
      return { role: 'verifier', verdict, summary: text.split('\n').slice(0, 2).join(' ').trim() || `verifier: ${verdict}`, usage };
    }
    return { role: 'implementer', summary: text.trim() || 'implementer made a change', usage };
  }
}
