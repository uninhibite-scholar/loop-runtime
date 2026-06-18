## What & why

<!-- What does this change and what problem does it solve? -->

## Checklist

- [ ] Tests pass: `node --test test/*.test.ts`
- [ ] No new runtime dependencies (engine stays `npx`-runnable with zero install)
- [ ] Engine layer stays I/O-free (side effects behind injected collaborators)
- [ ] If this adds an action path: it respects the budget breaker, human gates, and worktree isolation
- [ ] Added/updated tests for the behavior change

## Safety notes

<!-- Any new action path the loop can take unattended? Describe the gates. -->
