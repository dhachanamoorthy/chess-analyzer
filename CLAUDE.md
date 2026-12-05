@AGENTS.md

## Claude Code notes

- Verify changes with `npm test` (fast). Run `npm run test:e2e` when you touch the UI or the engine.
- The `sample` capability (the coach) can't be exercised locally. Test the coach logic through `buildPrompt` and `normalizeCoach` in `tests/analysis.test.mjs`.
