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
│ 1. bob-specifier │  --> Writes failing specifications / unit & acceptance tests (RED)
└─────────┬────────┘      Commit: [stage:specifier]
          │
          ▼
┌──────────────────┐
│   2. bob-coder   │  --> Writes minimal passing code (GREEN)
└─────────┬────────┘      Commit: [stage:coder]
          │
          ▼
┌──────────────────┐
│  3. bob-cleaner  │  --> Enforces Clean Architecture & reduces cyclomatic complexity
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
Run the automated pipeline engine via the harness CLI. Each stage runs in an isolated sub-process with independent context:

```bash
# Run the complete 5-stage pipeline for a given story (or `bun run src/cli.ts ...`)
bob-harness run --story <story-id>

# Inspect results in the interactive Archify architecture visualizer
bob-harness view --story <story-id>
```

The CLI manages isolated branch creation (`run/<story-id>`), commits stage milestones, runs deterministic tools, and generates a `manifest.json` report along with self-contained Archify architecture artifacts (`architecture.html` and `architecture-delta.html`).

### Mode 2: Interactive Staged Execution
If guiding the development process interactively, invoke each sub-skill sequentially:

1. `bob-specifier`: Formulate tests from requirements without touching production code.
2. `bob-coder`: Implement minimal production logic until test suite passes green.
3. `bob-cleaner`: Reorganize modules along Clean Architecture layers using `bun run src/cli.ts check-arch` and reduce complexity.
4. `bob-hardener`: Audit CRAP scores with `check-crap` and eliminate survived mutants with `check-mutation`.
5. `bob-qa`: Review the complete diff and sign off the release manifest.

## Direct Tool Commands

### TypeScript / Bun Tooling
Execute using `bob-harness` (when linked via `bun link`) or `bun run src/cli.ts` from the harness repository:
- **Architecture Check**: `bob-harness check-arch [srcDir] [--html <out.html>]`
- **CRAP Audit**: `bob-harness check-crap [--file <path> | <srcDir>]`
- **Mutation Testing (100% Kill Rate)**: `bob-harness check-mutation --file <path> [--diff] [--range <start> <end>]`
- **Archify Architecture Viewer**: `bob-harness view [--story <id>]`

### Python Native Tooling (`templates/python/`)
For Python projects (`uv`), copy scripts from `templates/python/` into the target project's `scripts/` directory:
- **Dev Dependencies**: `uv add --dev import-linter radon coverage grimp pytest`
- **Clean Architecture Boundary Check**: `uv run lint-imports` (configured via `.importlinter`)
- **CRAP Audit (CC^2 * (1 - cov)^3 + CC <= 8.0)**: `uv run python scripts/check_crap.py --file <path>`
- **Diff-Scoped Mutation Testing (100% Kill Rate)**: `uv run python scripts/run_mutation.py --file <path> [--diff] [--range <start> <end>]`
- **Stage Gate Auditor & Manifest Generator**: `uv run python scripts/bob_gate.py --stage <stage> --story <id> [--file <path>] [--diff]`
- **Visualizer Graph Exporter**: `uv run python scripts/export_arch_graph.py --package <name> --story <id>`
