---
name: bob-harness
description: Umbrella engineering harness orchestrating Uncle Bob Martin's 5-stage software pipeline (Specifier -> Coder -> Cleaner -> Hardener -> QA) with deterministic verification.
---

# Bob Harness Orchestrator

This skill orchestrates Uncle Bob Martin's 5-agent software engineering harness. It enforces ephemeral agent lifecycles ("born, do task, die") to avoid context pollution, relying on deterministic tooling (AST cyclomatic complexity, test coverage, CRAP score <= 8, mutation testing with 100% kill rate, and Clean Architecture boundary verification) rather than prompt steering.

## Architecture

The harness coordinates 5 sequential stages, each checkpointed with atomic git commits:

```
[Story / Requirement]
          │
          ▼
┌──────────────────┐
│ 1. bob-specifier │  --> Writes failing unit/acceptance tests (RED)
└─────────┬────────┘      Commit: [stage:specifier]
          │
          ▼
┌──────────────────┐
│   2. bob-coder   │  --> Writes minimal code to pass tests (GREEN)
└─────────┬────────┘      Commit: [stage:coder]
          │
          ▼
┌──────────────────┐
│  3. bob-cleaner  │  --> Enforces Clean Architecture & inward dependencies
└─────────┬────────┘      Commit: [stage:cleaner]
          │
          ▼
┌──────────────────┐
│ 4. bob-hardener  │  --> CRAP <= 8 & 100% mutation test kill rate
└─────────┬────────┘      Commit: [stage:hardener]
          │
          ▼
┌──────────────────┐
│    5. bob-qa     │  --> Semantic review, diff audit & final release gate
└─────────┬────────┘      Commit: [stage:qa]
          │
          ▼
[Signed Manifest & Verified Code]
```

## Two Modes of Execution

### Mode 1: Fully Autonomous Pipeline (CLI Engine)
Run the automated pipeline engine via the project CLI. Each stage runs in an isolated sub-process with independent context:

```bash
# Run the complete 5-stage pipeline for a given story
bun run src/cli.ts run --story <story-id> --spec <path/to/spec.md>

# Inspect results in the interactive 3-level architecture visualizer
bun run src/cli.ts view --port 3000
```

The CLI manages isolated branch creation (`run/<story-id>`), commits stage milestones, runs deterministic tools, and generates a `stage-manifest.json` report.

### Mode 2: Interactive Staged Execution
If guiding the development process interactively, invoke each sub-skill sequentially:

1. `bob-specifier`: Formulate tests from requirements without touching production code.
2. `bob-coder`: Implement minimal production logic until `bun test` passes.
3. `bob-cleaner`: Reorganize modules along Clean Architecture layers using `bun run src/cli.ts check-arch`.
4. `bob-hardener`: Audit CRAP scores with `bun run src/cli.ts check-crap` and eliminate survived mutants.
5. `bob-qa`: Review the complete diff and sign off the release manifest.

## Direct Tool Commands

- **Architecture Check**: `bun run src/cli.ts check-arch [srcDir]`
- **CRAP Audit**: `bun run src/cli.ts check-crap [srcDir]`
- **Interactive Visualizer**: `bun run src/cli.ts view [--port 3000]`
