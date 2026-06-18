# loop-runtime

> **An open execution engine for AI agent loops.**
> [Loop Engineering](https://github.com/cobusgreyling/loop-engineering) teaches you how to *design* loops that prompt your agents. `loop-runtime` actually **runs** them — with a budget circuit-breaker, maker/checker sub-agents, worktree isolation, and human gates as first-class runtime primitives.

> 🧩 **Part of the Agent Control Plane** — three small, zero-dependency, framework-agnostic libraries for keeping a human in control across an agent's whole lifecycle. Each works standalone; together they cover **plan → run → intervene**.
>
> | Stage | Library | What it does |
> | --- | --- | --- |
> | **Before** a step runs | [precheck-guardian](https://github.com/uninhibited-scholar/precheck-guardian) | Preview the plan, see per-step risk, approve / reject / edit |
> | **During** the run | [something-else](https://github.com/uninhibited-scholar/something-else) | Interject, pause, or guard a live loop without restarting |
> | **The loop engine** ← *you are here* | **loop-runtime** | Budget circuit-breakers, maker/checker, worktree isolation, human gates |

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT">
  <img src="https://img.shields.io/badge/node-%3E%3D23.6-3ee8c5" alt="node">
  <img src="https://img.shields.io/badge/deps-zero-success" alt="zero deps">
  <img src="https://img.shields.io/badge/backend-Claude%20Code-7c5cff" alt="claude code">
</p>

```bash
# zero install, no API key — runs the engine end-to-end with a mock backend
npx loop-runtime run daily-triage --level L2 --dry-run
```

```
Ran 1 tick(s) of Daily Triage [L2] via mock backend (dry-run):

  tick 1: act (accept) — 5000 tokens
           · triage decision: act
           · proposed change touching src/example.ts
           · verifier verdict: accept
           · committed: safe + allowlisted

Budget: 5,000 / 100,000 tokens spent today.
```

## Why this exists

The loop-engineering ecosystem gives you the *methodology* and *static tooling* (`loop-audit`, `loop-init`, `loop-cost`) — all read-only or scaffolding. **Nothing actually executes a loop.** `loop-runtime` is that missing runtime. It consumes the same `registry.yaml` single source of truth, so it drops into an existing loop-engineering project with no new config.

```mermaid
flowchart LR
    A[Scheduler] --> B[Triage]
    B --> C{decision}
    C -->|noop / report| S[Write STATE + run-log]
    C -->|act| D[Worktree]
    D --> E[Implementer sub-agent]
    E --> F[Verifier sub-agent<br/>tests + gates]
    F -->|reject| X[Discard worktree]
    F -->|accept| G{Human gate}
    G -->|safe / allowlisted| I[Commit / PR]
    G -->|risky / denylisted| J[Escalate to human]
    I --> S
    J --> S
    S --> A
    B -.budget circuit-breaker.-> K[(Halt if over cap<br/>or kill-switch)]
```

Every box above is a real module — this is the loop-engineering "Anatomy of a Loop" diagram turned into running code.

## How it's different from LangGraph / CrewAI / AutoGen

| | Those frameworks | **loop-runtime** |
|---|---|---|
| Goal | build an agent *app* | operate a long-running, file-driven *loop* |
| Config | Python graphs / code | `LOOP.md` + `registry.yaml` (declarative) |
| Cost control | DIY | **budget circuit-breaker + kill-switch built in** |
| Safety | DIY | **denylist/allowlist human gates + worktree isolation** |
| Autonomy | all-or-nothing | **phased L0→L3** enforced as a runtime guardrail |
| Verification | DIY | **maker/checker split** is the default execution shape |

## Install & use

```bash
# CLI
npx loop-runtime list                          # show patterns from registry.yaml
npx loop-runtime plan daily-triage --level L1  # resolve a runnable execution plan
npx loop-runtime run  ci-sweeper  --dry-run    # run tick(s) with the mock backend
```

As a library:

```ts
import { LoopEngine, buildPlan, BudgetBreaker, MemoryStateWriter, MockBackend } from 'loop-runtime';

const plan = buildPlan(pattern, { level: 'L2' });
const engine = new LoopEngine(plan, {
  backend: new MockBackend(),           // swap for the Claude Code backend
  state: new MemoryStateWriter(),
  budget: new BudgetBreaker(plan.dailyTokenCap),
});
const result = await engine.tick();     // structured, loggable TickResult
```

## Architecture

| Module | Responsibility |
|--------|----------------|
| `src/planner.ts` | `registry.yaml` + level → `ExecutionPlan` (cadence, cap, action policy) |
| `src/engine.ts` | one loop tick: discover → triage → implement → verify → gate → commit/escalate |
| `src/budget.ts` | token circuit-breaker, daily roll-over, kill-switch |
| `src/gates.ts` | denylist/allowlist human-gate policy, max-attempt limits |
| `src/state.ts` | durable spine — writes `STATE.md` + appends `loop-run-log.md` |
| `src/worktree.ts` | git worktree isolation — throwaway branch per act-attempt, discarded on reject/escalate |
| `src/backends/` | pluggable `AgentBackend` — `mock` (deterministic) + `claude` (headless `claude` CLI) |
| `src/yaml.ts` | dependency-free registry reader (keeps `npx` install-free) |

The engine layer is **I/O-free**: it operates on plain types and delegates all side effects (LLM calls, git, fs) to injected collaborators. That's why the whole loop is testable end-to-end with the deterministic mock backend and **zero token spend**.

## Roadmap

- [x] **Phase 1 — Engine MVP**: planner, scheduler-ready ticks, budget breaker, gates, mock backend, CLI
- [x] **Phase 2 — Isolation & real backend**: git worktree isolation, Claude Code backend (`--backend claude`), `--worktree` flag
- [ ] **Phase 2b — Visibility**: local dashboard (cost burn-down, live loops, kill button)
- [ ] **Phase 3 — Ecosystem**: Codex/Grok backends, Slack/Discord notifiers, MCP connectors, GitHub Action distribution

See [DESIGN.md](DESIGN.md) for the full design.

## Development

```bash
node --test test/*.test.ts   # zero-install: Node >= 23.6 runs TypeScript natively
npm test
npm run demo
```

## License

MIT
