# loop-runtime — Design Doc

> An open, file-driven **execution engine** for AI agent loops.
> Loop Engineering tells you *how to design* loops. `loop-runtime` actually *runs* them — with budget circuit-breakers, worktree isolation, maker/checker sub-agents, and human gates.

- **Stack:** TypeScript / Node (ESM), pnpm monorepo
- **First backend:** Claude Code (Agent SDK + CLI)
- **Horizon:** 3-month product build (engine → dashboard → plugins)
- **License:** MIT (match upstream, maximize adoption)

---

## 1. Why this exists (the gap)

`loop-engineering` ships **methodology + static tools** (`loop-audit`, `loop-init`, `loop-cost`). All three are read-only/scaffolding. **Nothing actually executes a loop.** `loop-runtime` fills that hole:

| upstream provides | loop-runtime adds |
|---|---|
| `LOOP.md` (cadence/gates, prose) | parses it into an executable plan |
| `registry.yaml` (cost/phases metadata) | drives the scheduler + budget from it |
| `STATE.md` / `loop-run-log.md` (templates) | writes them as real runtime artifacts |
| L0–L3 readiness *score* | enforces the level as a *runtime guardrail* |

Positioning: **complementary, not competitive.** It consumes upstream's single source of truth (`registry.yaml`), so it's easy for that community to adopt and link back → reverse star inflow.

## 2. Resume-grade keywords this earns you

AI agent orchestration · multi-agent maker/checker · LLM cost governance · git worktree isolation · cron/event scheduling · plugin architecture · TypeScript monorepo · observability dashboard.

---

## 3. Architecture (modules)

```
loop-runtime/
├─ packages/
│  ├─ core/          # the engine — no I/O side effects, pure orchestration
│  │   ├─ planner    # LOOP.md + registry.yaml -> ExecutionPlan
│  │   ├─ scheduler  # cron / interval / event triggers
│  │   ├─ state      # STATE.md + run-log read/write (durable spine)
│  │   ├─ budget     # token accounting + circuit breaker + kill-switch
│  │   ├─ gates      # human-gate policy engine (denylist/allowlist)
│  │   └─ phases     # discover→triage→fix→verify→notify state machine
│  ├─ backend-claude # Claude Code adapter (first backend)
│  ├─ backend-api    # AgentBackend interface + mock backend for tests
│  ├─ worktree/      # git worktree create/run/discard isolation
│  ├─ cli/           # `loop run|plan|status|cost|stop`
│  └─ dashboard/     # local web UI (loops, cost, history) — phase 2
├─ plugins/          # phase 3: extra backends, notifiers, MCP connectors
└─ examples/         # mirror upstream patterns, runnable end-to-end
```

### Key abstraction — `AgentBackend`

The whole multi-backend story hangs on one interface. Get this right early even though you ship Claude first:

```ts
interface AgentBackend {
  name: string;
  // run a sub-agent role (implementer | verifier | triager) with a prompt + tools
  invoke(role: LoopRole, ctx: AgentContext): Promise<AgentResult>;
  // report token/cost usage so budget engine can meter it
  usage(): TokenUsage;
  capabilities(): { worktrees: boolean; subagents: boolean; mcp: boolean };
}
```

`backend-claude` implements it over the Claude Agent SDK (sub-agents = real sub-agents; skills/worktree native). The `mock` backend lets you test the whole engine deterministically with zero token spend — critical for CI dogfooding.

### Execution flow (one loop tick)

```
scheduler fires
  → planner loads ExecutionPlan (cadence, phases, gates, budget cap)
  → budget.checkCircuit()  ── over cap / kill-switch? → halt + log
  → phase: discover  (triager backend, read-only)
  → phase: triage    (decide: noop | report | act)
  → if act:  worktree.create() → implementer → verifier(tests+gates)
  → gates.evaluate(change)  ── risky/ambiguous? → escalate to human w/ context
  → safe+allowlisted? → commit / PR / action
  → state.write(STATE.md) + runlog.append() + budget.record()
  → worktree.discard()
```

This is literally the upstream Mermaid "Anatomy of a Loop" turned into code — strong narrative for README + blog.

---

## 4. Tech choices

| concern | choice | why |
|---|---|---|
| language | TypeScript (strict, ESM) | matches upstream tools, npm distribution |
| monorepo | pnpm workspaces + turbo | clean package boundaries, fast CI |
| config parse | `yaml` + a `LOOP.md` front-matter/section parser | reuse upstream `registry.yaml` directly |
| scheduler | `croner` (in-proc) + optional GH Actions mode | works locally and in CI without a daemon |
| backend | `@anthropic-ai/claude-agent-sdk` | native sub-agents/skills/worktree |
| dashboard | Vite + React + a tiny WS event stream | phase 2; renders run-log/state/cost |
| tests | vitest + the mock backend | deterministic, no token cost |
| schema | ajv (reuse upstream `registry.schema.json`) | validate plans before run |

---

## 5. Phased roadmap (3 months)

### Phase 1 — Engine MVP (weeks 1–4) → first release, first stars
- `AgentBackend` interface + `mock` backend
- planner (registry.yaml + LOOP.md → ExecutionPlan)
- scheduler (interval/cron), state + run-log writers
- budget circuit-breaker + kill-switch (read `loop-budget.md`)
- `backend-claude` minimal: run triage + implementer, no worktree yet
- `loop run <pattern>` / `loop plan` / `loop status` CLI
- **Ship:** `npx loop-runtime run daily-triage --dry-run` works end-to-end
- Dogfood: run it on its own repo (the upstream dogfooding trick = great README story)

### Phase 2 — Safety + isolation + visibility (weeks 5–8)
- worktree isolation (create/verify/discard per attempt)
- maker/checker split with real verifier sub-agent (tests + gates)
- gate policy engine (denylist/allowlist, max-fix-attempts, human escalation)
- local web **dashboard**: live loops, cost burn-down, run history, kill button
- **Ship:** the "watch your loop fix a real CI failure in an isolated worktree" demo (GIF in README = star magnet)

### Phase 3 — Ecosystem + adoption (weeks 9–12)
- plugin system: extra backends (Codex/Grok adapters), notifiers (Slack/Discord), MCP connectors
- GitHub Action distribution (`loop-runtime` as a CI step)
- docs site (mirror upstream's GH Pages style for consistency)
- submit to upstream as the "runtime" link in their Quick Links table → community endorsement

---

## 6. Differentiation vs. existing agent frameworks

You'll be asked "why not LangGraph / CrewAI / AutoGen?". Sharp answer:
- those are **build-an-agent-app** frameworks; loop-runtime is a **long-running, file-driven, ops-focused loop operator** — config is `LOOP.md`/`registry.yaml`, not Python graphs.
- first-class **cost governance + human gates + worktree safety** as runtime primitives, not afterthoughts.
- **maker/checker** and **L0–L3 phased autonomy** are built-in operating model, not DIY.

Lead the README with that table — it preempts the top issue/HN comment.

---

## 7. Star strategy (concrete)

1. Don't compete with upstream — **PR yourself into their Quick Links** as the missing runtime. Earned endorsement > cold launch.
2. README hero = a 15-second GIF of a loop fixing a CI failure autonomously, then a clean cost burn-down chart.
3. One blog post: *"I turned the Loop Engineering Mermaid diagram into a real engine"* — narrative + diagram already exist upstream.
4. Ship `npx loop-runtime` with **zero-config dry-run on any repo** (like upstream's `loop-audit .`) — instant try-it value, no API key needed for the mock path.
5. CI badge that runs the engine on its own repo (visible dogfooding = trust).

---

## 8. First commits checklist

- [ ] pnpm monorepo skeleton + turbo + vitest + strict tsconfig
- [ ] `packages/core` types: `ExecutionPlan`, `LoopRole`, `AgentBackend`, `TokenUsage`
- [ ] `mock` backend + a passing end-to-end engine test (no tokens)
- [ ] planner reads upstream `registry.yaml` shape
- [ ] `loop plan daily-triage` prints a resolved plan
- [ ] MIT LICENSE + README with the differentiation table
