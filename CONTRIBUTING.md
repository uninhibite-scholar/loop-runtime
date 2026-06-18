# Contributing to loop-runtime

Thanks for helping build an open execution engine for AI agent loops.

## Principles

1. **Zero runtime dependencies.** The engine must keep running via `npx` with no install. If you reach for a dependency, first check whether a small dependency-free module (like `src/yaml.ts`) is enough.
2. **The engine layer stays I/O-free.** All side effects (LLM calls, git, fs) live behind injected collaborators (`AgentBackend`, `WorktreeManager`, `StateWriter`). This is what keeps the whole loop testable end-to-end with the mock backend and zero token spend.
3. **Safety is not optional.** New action paths must respect the budget breaker, human gates, and worktree isolation.

## Dev loop

Requires Node >= 23.6 (native TypeScript execution — no build step).

```bash
node --test test/*.test.ts     # run the suite
npm test                       # same
npm run demo                   # see a loop run end-to-end (dry-run)
node src/cli.ts run daily-triage --level L2 --dry-run
```

## Adding a backend

Implement `AgentBackend` (see `src/backends/mock.ts` for the contract) and export it from `src/index.ts`. A backend must:

- return real `TokenUsage` so the budget breaker stays honest;
- map the `triager` role to a `decision` (`noop` / `report` / `act`);
- map the `verifier` role to a `verdict` (`accept` / `reject`).

Add a test that drives a full tick through the engine with your backend.

## PRs

- Keep changes focused; add or update tests for behavior changes.
- Run `npm test` and the CLI smoke check before pushing.
- Describe the safety implications of any new action path.

## License

By contributing you agree your contributions are licensed under the MIT License.
