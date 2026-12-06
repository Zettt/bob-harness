---
name: bob-harness
description: "Run Uncle Bob's 5-stage engineering gauntlet on a new story or audit and remediate an existing codebase via isolated subagents and deterministic quality gates."
disable-model-invocation: true
---

# Bob Harness

Coordinate ephemeral single-purpose subagents (`born, do task, die`) backed by deterministic verification gates: Clean Architecture inward dependencies, CRAP `<= 8`, AST mutation testing, and executable QA verification.

## Select Workflow

Choose the mode matching the user's request:

- **Existing codebase / quality check / cleanup** -> run **Audit & Remediate**.
- **New feature or user story** -> run **Full 5-Stage Gauntlet**.

Pass each subagent two references: its single stage file below and [`references/tools.md`](references/tools.md). Start a fresh subagent per stage so implementation context trajectories stay isolated; if the host environment lacks subagents, execute one stage per session. Git checkpoints remain optional and require user approval.

## Mode 1: Audit & Remediate (Existing Codebases)

1. **Baseline Audit** — follow [`references/audit.md`](references/audit.md) in read-only mode. Measure test coverage, CRAP scores, and Clean Architecture boundaries, write `.scratch/bob-audit/baseline-<rev>/BASELINE.md`, and **stop** so the user can triage (remediate, rewrite, or accept).
2. **Cleaner** (on user approval) — dispatch a fresh subagent with [`references/cleaner.md`](references/cleaner.md) and [`references/tools.md`](references/tools.md) to eliminate architecture violations and bring every targeted function to `CRAP <= 8`.
3. **Hardener** — dispatch a fresh subagent with [`references/hardener.md`](references/hardener.md) and [`references/tools.md`](references/tools.md) to kill surviving mutants on modified or risky code.
4. **QA** — dispatch a fresh subagent with [`references/qa.md`](references/qa.md) and [`references/tools.md`](references/tools.md) to verify all deterministic gates and write the run manifest.

## Mode 2: Full 5-Stage Gauntlet (New Stories)

Dispatch five sequential fresh subagents, handing artifact paths forward at each boundary:

1. **Specifier** ([`references/specifier.md`](references/specifier.md)) — write `specs/<story-id>/acceptance.feature` (Gherkin) and `specs/<story-id>/qa_procedure.md` (human-perspective system steps).
2. **Coder** ([`references/coder.md`](references/coder.md)) — write production code alongside unit tests until unit tests and Gherkin scenarios pass green.
3. **Cleaner** ([`references/cleaner.md`](references/cleaner.md)) — enforce Clean Architecture inward dependencies, isolate domain I/O, and refactor functions to `CRAP <= 8`.
4. **Hardener** ([`references/hardener.md`](references/hardener.md)) — run diff-scoped AST mutation testing and add assertions to kill surviving mutants.
5. **QA** ([`references/qa.md`](references/qa.md)) — translate `qa_procedure.md` into an executable system/E2E verification script, run all deterministic gates, and write `.scratch/runs/<story-id>/manifest.json`.
