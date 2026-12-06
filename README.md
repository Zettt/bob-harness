# Bob Harness

A single-skill AI engineering harness and deterministic verification CLI implementing Robert C. ("Uncle Bob") Martin's quality straightjacket for both **brownfield codebase audits** and **greenfield 5-stage story delivery**.

## Overview & Origin

Bob Harness wraps fast AI coding agents in deterministic static and dynamic quality gates so developers do not bottleneck on manual line-by-line code review.

It is modeled after Robert C. ("Uncle Bob") Martin's discussion with Matt Pocock in [LIVE: Uncle Bob on Software Fundamentals in the Age of AI](https://www.youtube.com/watch?v=zcLPGC-tvgk) (August 19, 2026):

- **Automated Straightjackets over Manual Review**: Enforce deterministic checks—Clean Architecture inward dependency boundaries, coverage-weighted AST CRAP limits (`CRAP <= 8`), and AST token-span mutation testing—rather than piling long prose rules into prompts.
- **Ephemeral Subagents ("Born, Do Task, Die")**: Dispatch each stage to a fresh subagent with minimal stage-focused instructions (`skills/bob-harness/references/`) so context trajectories never contaminate subsequent stages.
- **Human Values, Not Human Disciplines**: Agents write production functions alongside unit tests without rigid line-by-line Red-first choreography, then face strict post-implementation verification gates.

### Personal Usage: Brownfield Codebase Audits

Often, on existing codebases where an agent has generated substantial code without objective quality checks, I invoke `/bob-harness` in **Audit & Remediate** mode. The agent records a read-only baseline snapshot (`.scratch/bob-audit/baseline-<rev>/BASELINE.md`) covering test coverage, CRAP scores, and Clean Architecture violations, then stops so I can decide whether to refactor, rewrite, or ship as-is. When I approve cleanup, isolated `Cleaner`, `Hardener`, and `QA` subagents bring the codebase into compliance.

## Two Workflows

### Workflow 1: Audit & Remediate (Existing Codebases)

```text
[Existing Codebase]
         │
         ▼
┌─────────────────────┐
│ 1. Baseline Audit   │  Read-only test + LCOV + CRAP + Architecture report
└────────┬────────────┘  Output: .scratch/bob-audit/baseline-<rev>/BASELINE.md
         │
    [Human Triage]       Decide: remediate, rewrite, or accept
         │
         ▼
┌─────────────────────┐
│ 2. Cleaner Subagent │  0 Clean Architecture violations & all functions CRAP <= 8
└────────┬────────────┘
         ▼
┌─────────────────────┐
│ 3. Hardener Subagent│  Diff/hotspot AST mutation testing & pure UI controller extraction
└────────┬────────────┘
         ▼
┌─────────────────────┐
│ 4. QA Subagent      │  Full gate verification, standalone HTML graph & manifest.json
└─────────────────────┘
```

### Workflow 2: Full 5-Stage Gauntlet (New Stories)

| Stage | Reference | Responsibility | Deterministic Gate |
| --- | --- | --- | --- |
| 1. Specifier | `references/specifier.md` | Author `specs/<story-id>/acceptance.feature` (Gherkin) and `qa_procedure.md` | Both spec artifacts exist; zero production files touched |
| 2. Coder | `references/coder.md` | Write production code alongside unit tests | Test suite and typechecker pass green |
| 3. Cleaner | `references/cleaner.md` | Enforce inward dependencies, isolate domain I/O, decompose `CRAP > 8` | `check-arch` reports 0 violations; `check-crap` reports `CRAP <= 8` |
| 4. Hardener | `references/hardener.md` | Kill surviving mutants on modified code; account for equivalent mutants | Zero unaddressed `survived` or `no-coverage` mutants |
| 5. QA | `references/qa.md` | Convert `qa_procedure.md` into an executable E2E script & sign off gates | E2E + unit tests, `check-arch`, and `check-crap` exit 0; `manifest.json` written |

## Prerequisites

- **Bun**: Required for the TypeScript/JavaScript CLI and test suite (`bun test`).
- **Git** (optional): Used when scoping `check-mutation` via `--diff` or `--base <ref>`.
- **Python 3** (optional, for Python target repositories): `templates/python/` works out of the box with Python's standard-library `ast` module and optionally integrates with `uv`, `grimp`, `radon`, `coverage`, `import-linter`, and `pytest`.
- **Archify** (optional): `bob-harness` includes a built-in zero-dependency standalone HTML architecture viewer. When the Archify skill or CLI is installed, `bob-harness` detects it at runtime and lets you pass `--archify` to export Archify IR for showcase or delta diagrams.

## Installation

### 1. Single Agent Skill (`/bob-harness`)

`bob-harness` ships as one user-invoked skill (`disable-model-invocation: true`) under `skills/bob-harness/`, keeping system prompt overhead at zero until invoked.

**Via Skills Manager (`skills-manager-cli`):**

```bash
skills-manager-cli skills install /path/to/bob-harness/skills/bob-harness
skills-manager-cli skills deploy bob-harness --agent antigravity --agent claude_code --agent codex
```

**Manual copy:**

Copy `skills/bob-harness/` (including `references/`) into `~/.claude/skills/`, `~/.codex/skills/`, `~/.gemini/config/skills/`, or `~/.agents/skills/`.

### 2. CLI Tooling (TypeScript / Bun)

```bash
git clone https://github.com/Zettt/bob-harness.git
cd bob-harness
bun install
bun link   # exposes `bob-harness` globally on PATH
```

### 3. Python Project Templates

```bash
mkdir -p scripts/
cp /path/to/bob-harness/templates/python/*.py scripts/
```

See [templates/python/README.md](templates/python/README.md) for optional `uv` package setup (`import-linter`, `radon`, `coverage`, `grimp`, `pytest`).

## CLI Commands

```bash
# Clean Architecture boundary & domain I/O check (supports src/, app/, and custom rules)
bob-harness check-arch [dir] [--rules architecture_rules.json] [--html architecture.html] [--archify architecture.json]

# Coverage-weighted TypeScript AST CRAP check (threshold <= 8)
bob-harness check-crap [dir | --file <path>] --lcov .scratch/coverage/lcov.info [--threshold 8]
bob-harness check-crap [dir] --coverage [--test-cmd "<cmd>"]

# Single-site TypeScript AST mutation testing
bob-harness check-mutation --file <path> [--test-cmd "bun test <test-file>"] [--diff | --base <ref> | --range <start> <end>] [--lcov .scratch/coverage/lcov.info]

# Render and open standalone zero-dependency HTML architecture viewer
bob-harness view [--story <id>] [--project <dir>] [--no-open]
```

## Repository Structure & Self-Verification

```text
bob-harness/
├── docs/specs/                      # Historical architecture & design specifications
├── scripts/lint.ts                  # Repository syntax & suppression linter
├── skills/bob-harness/
│   ├── SKILL.md                     # User-invoked orchestrator skill
│   └── references/                  # Disclosed per-stage & tool contract references
├── src/
│   ├── cli.ts                       # CLI entrypoint
│   ├── git.ts                       # Programmatic Git helper
│   ├── index.ts                     # Public library exports
│   ├── orchestrator.ts              # Programmatic pipeline orchestrator
│   ├── types.ts                     # Shared TypeScript interfaces
│   ├── prompts/index.ts             # Programmatic stage prompt templates
│   └── tools/
│       ├── arch.ts                  # AST import resolver, boundary checker & Archify IR exporter
│       ├── crap.ts                  # TypeScript AST complexity & LCOV CRAP analyzer
│       ├── mutation.ts              # AST token-span mutation engine
│       └── viewer.ts                # Zero-dependency standalone HTML viewer & Archify detector
├── templates/python/                # Python verification scripts (stdlib ast + optional grimp/radon)
└── test/                            # Sandbox-deterministic unit & CLI test suites
```

Run the full self-verification gate (`typecheck`, `lint`, `test`, `check:arch`, and coverage-weighted `check:crap`):

```bash
bun run check
```
