// Deterministic mock backend. Lets the entire engine run end-to-end with
// zero token spend and predictable outcomes — the backbone of CI dogfooding
// and `--dry-run`. No API key required.

import type { AgentBackend, AgentContext, AgentResult, TokenUsage } from '../types.ts';

export interface MockScript {
  /** What the triager decides each tick (cycled). */
  decisions?: Array<'noop' | 'report' | 'act'>;
  /** What the verifier returns each tick (cycled). */
  verdicts?: Array<'accept' | 'reject'>;
  /** Files an "act" change claims to touch (for gate testing). */
  changedFiles?: string[];
  /** Fixed token usage per role invocation. */
  tokensPerCall?: number;
}

function usage(total: number): TokenUsage {
  const inputTokens = Math.round(total * 0.7);
  return { inputTokens, outputTokens: total - inputTokens, total };
}

export class MockBackend implements AgentBackend {
  readonly name = 'mock';
  private triageIdx = 0;
  private verifyIdx = 0;
  private readonly script: MockScript;

  constructor(script: MockScript = {}) {
    this.script = script;
  }

  capabilities() {
    return { worktrees: true, subagents: true, mcp: false };
  }

  async invoke(ctx: AgentContext): Promise<AgentResult> {
    const tokens = this.script.tokensPerCall ?? 1000;
    if (ctx.role === 'triager') {
      const list = this.script.decisions ?? ['report'];
      const decision = list[this.triageIdx++ % list.length];
      return {
        role: 'triager',
        decision,
        summary: `triage decision: ${decision}`,
        usage: usage(tokens),
      };
    }
    if (ctx.role === 'verifier') {
      const list = this.script.verdicts ?? ['accept'];
      const verdict = list[this.verifyIdx++ % list.length];
      return {
        role: 'verifier',
        verdict,
        summary: `verifier verdict: ${verdict}`,
        usage: usage(tokens),
      };
    }
    // implementer
    const files = this.script.changedFiles ?? ['src/example.ts'];
    return {
      role: 'implementer',
      summary: `proposed change touching ${files.join(', ')}`,
      usage: usage(tokens * 3),
    };
  }
}
