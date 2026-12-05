# Bob Harness

A standalone AI agent skill pack and deterministic verification CLI implementing a 5-stage software engineering pipeline (`Specifier -> Coder -> Cleaner -> Hardener -> QA`).

## Overview & Origin

Bob Harness is a skill pack and deterministic verification CLI designed to produce maintainable, verified code from AI coding agents without bottlenecking on manual human code review.

It is inspired by Robert C. ("Uncle Bob") Martin's approach discussed with Matt Pocock in [LIVE: Uncle Bob on Software Fundamentals in the Age of AI](https://www.youtube.com/watch?v=zcLPGC-tvgk) (August 19, 2026), grounded in TDD (Red-Green-Refactor), Clean Architecture's Inward Dependency Rule, and strict separation of concerns:

- **Automated Straightjackets over Manual Review**: Because AI agents generate code faster than humans can review it, the harness enforces deterministic static and dynamic gates (Clean Architecture boundary checks, CRAP complexity/coverage limits, and AST mutation testing) instead of prompt-only guardrails.
- **Ephemeral Agents ("Born, Do Task, Die")**: Each stage runs with a single responsibility and a clean context to prevent context contamination and lost-in-the-middle degradation.
- **Agile Iteration over Plan-Maxing**: Small iterative stories with continuous verification and atomic stage commits replace heavy upfront specification loops.

Because you've seen many of the same kinds of skill packs, here's a little story about how I use it in my own work:

Often, for existing codebases, I realize that I've been going at this for too long already, and the agent produced a lot of code. No one ever checked it against objective criteria to measure "good software quality". This is when I run an *audit* using the bob-harness skill. I tell the agent to record the current state, and then use its tools to calculate the CRAP score, check for Clean Architecture violations. The agent then produces a report of what it found, and I can use that to decide whether to refactor, rewrite, or accept the code as-is. Often I can just tell it to clean up the mess, and it will improve the scores. This can take longer in large codebases, but it is worth the wait, especially because I'd rather run this step in those instances, before shipping anything.

## Pipeline Stages & Deterministic Gates

```md
[Story / Requirement]
          │
          ▼
┌──────────────────┐
│ 1. bob-specifier │  Failing unit & acceptance tests (RED)
└─────────┬────────┘  Commit: [stage:specifier]
          │
          ▼
┌──────────────────┐
│   2. bob-coder   │  Minimal passing implementation (GREEN)
└─────────┬────────┘  Commit: [stage:coder]
          │
          ▼
┌──────────────────┐
│  3. bob-cleaner  │  Clean Architecture layers & complexity refactor
└─────────┬────────┘  Commit: [stage:cleaner]
          │
          ▼
┌──────────────────┐
│ 4. bob-hardener  │  CRAP <= 8 & 100% diff-scoped mutation kill rate
└─────────┬────────┘  Commit: [stage:hardener]
          │
          ▼
┌──────────────────┐
│    5. bob-qa     │  Diff audit against spec & release gate signoff
└─────────┬────────┘  Commit: [stage:qa]
          │
          ▼
[Signed Manifest & Architecture Artifacts]
```

| Stage | Skill | Responsibility | Commit Tag | Deterministic Gate |
| --- | --- | --- | --- | --- |
| 1 | `bob-specifier` | Convert requirements into failing tests without touching `src/` | `[stage:specifier]` | `specs/<story-id>/acceptance.feature` and `qa_procedure.md` exist; tests fail as expected |
| 2 | `bob-coder` | Write minimal production code without altering tests | `[stage:coder]` | `src/` implemented; test suite passes green |
| 3 | `bob-cleaner` | Enforce Clean Architecture inward dependencies and decouple I/O | `[stage:cleaner]` | `check-arch` / `lint-imports` reports 0 violations; tests remain green |
| 4 | `bob-hardener` | Eliminate hidden complexity and weak assertions | `[stage:hardener]` | All functions `CRAP <= 8`; 100% mutation kill rate on modified code |
| 5 | `bob-qa` | Audit full git diff against requirements and sign off | `[stage:qa]` | All milestone commits present; all checks green; manifest signed |

## Prerequisites

- **Git**: Required for stage branch creation, milestone commits, and diff-scoped mutation analysis.
- **Bun**: Required for the TypeScript/JavaScript CLI, orchestrator, and test runner (`bun test`).
- **Python + `uv`** (optional, for Python target repositories): Used with `templates/python/` (`import-linter`, `radon`, `coverage`, `grimp`, `pytest`).
- **Archify CLI** (optional): Used by `view` and `check-arch --html` to render standalone interactive HTML architecture and delta diagrams. Resolved from `ARCHIFY_PATH`, `~/.agents/skills/archify/bin/archify.mjs`, `~/.skills-manager/skills/archify/bin/archify.mjs`, `~/.gemini/config/skills/archify/bin/archify.mjs`, local `node_modules`, or `PATH`.

## Installation

### 1. As an Agent Skill Pack

The `skills/` directory contains six skills: the umbrella `bob-harness` skill and the five stage sub-skills (`bob-specifier`, `bob-coder`, `bob-cleaner`, `bob-hardener`, `bob-qa`).

**Via Skills Manager (`skills-manager-cli`):**

```bash
# Install each skill from a local clone or GitHub tree URL
for s in bob-harness bob-specifier bob-coder bob-cleaner bob-hardener bob-qa; do
  skills-manager-cli skills install /path/to/bob-harness/skills/$s
done

# Deploy to your agents (e.g., claude_code, codex, antigravity, gemini_cli, opencode)
for s in bob-harness bob-specifier bob-coder bob-cleaner bob-hardener bob-qa; do
  skills-manager-cli skills deploy $s --agent claude_code --agent codex
done
```

**Via `npx skills add`:**

```bash
npx skills add /path/to/bob-harness
```

**Manual copy:**

Copy `skills/bob-*` into your agent's skills directory (for example `~/.claude/skills/`, `~/.codex/skills/`, `~/.gemini/config/skills/`, or `~/.agents/skills/`).

### 2. CLI Tooling (TypeScript / Bun)

```bash
git clone <repo-url> bob-harness
cd bob-harness
bun install
bun link   # exposes `bob-harness` globally on PATH
```

If you skip `bun link`, run commands via `bun run src/cli.ts <command>` from the repository root.

### 3. Python Project Setup

For Python repositories managed with `uv`, install the verification dependencies and copy the scripts from `templates/python/`:

```bash
uv add --dev import-linter radon coverage grimp pytest
mkdir -p scripts/
cp /path/to/bob-harness/templates/python/*.py scripts/
```

See [templates/python/README.md](templates/python/README.md) for `.importlinter` configuration and script usage.

## Usage

### Mode 1: Autonomous CLI Pipeline

Run the 5-stage pipeline against a story in the current project directory:

```bash
# Execute the 5-stage pipeline on branch run/<story-id>
bob-harness run --story <story-id>

# Open the generated Archify architecture diagram in your browser
bob-harness view --story <story-id>
```

### Mode 2: Interactive Agent Skills

Invoke the umbrella `bob-harness` skill or run individual stage skills sequentially in your coding agent:

1. `bob-specifier` — author failing tests from the requirement.
2. `bob-coder` — write minimal code to make tests pass.
3. `bob-cleaner` — refactor into Clean Architecture layers.
4. `bob-hardener` — audit CRAP scores and kill surviving mutants.
5. `bob-qa` — audit the full diff and sign off the release.

### Direct Verification Commands

**TypeScript / Bun:**

```bash
# Verify Clean Architecture inward dependency boundaries (optionally export HTML)
bob-harness check-arch [srcDir] [--html architecture.html]

# Audit cyclomatic complexity and CRAP score (threshold <= 8)
bob-harness check-crap [--file <path> | <srcDir>]

# Run AST mutation testing on modified code (requires 100% kill rate)
bob-harness check-mutation --file <path> [--diff] [--range <start> <end>]
```

**Python / `uv`:**

```bash
uv run lint-imports
uv run python scripts/check_crap.py --file src/path/to/file.py
uv run python scripts/run_mutation.py --file src/path/to/file.py --diff
uv run python scripts/bob_gate.py --stage <specifier|coder|cleaner|hardener|qa> --story <story-id> --file src/path/to/file.py --diff
uv run python scripts/export_arch_graph.py --package <your_package> --story <story-id>
```

## Artifacts & Output

Pipeline runs write outputs under `.scratch/runs/<story-id>/` in the target project:

- `manifest.json` — stage statuses, commit hashes, durations, and attempt counts.
- `architecture-graph.json` — raw Clean Architecture dependency graph and violations.
- `architecture.json` / `architecture.html` — Archify specification and standalone HTML viewer.
- `architecture-delta.html` — visual comparison between post-Coder and post-Cleaner architecture.

## Repository Structure & Development

```
bob-harness/
├── package.json
├── README.md
├── skills/
│   ├── bob-harness/SKILL.md     # Umbrella orchestrator skill
│   ├── bob-specifier/SKILL.md   # Stage 1: Red tests
│   ├── bob-coder/SKILL.md       # Stage 2: Green implementation
│   ├── bob-cleaner/SKILL.md     # Stage 3: Clean Architecture refactor
│   ├── bob-hardener/SKILL.md    # Stage 4: CRAP & mutation hardening
│   └── bob-qa/SKILL.md          # Stage 5: Diff audit & release gate
├── src/
│   ├── cli.ts                   # CLI entrypoint
│   ├── git.ts                   # Stage branch, milestone commit, rollback
│   ├── index.ts                 # Public library exports
│   ├── orchestrator.ts          # 5-stage pipeline engine
│   ├── types.ts                 # Shared types
│   ├── prompts/index.ts         # Stage prompt assembly
│   └── tools/
│       ├── arch.ts              # Clean Architecture checker & Archify integration
│       ├── crap.ts              # AST cyclomatic complexity & CRAP analyzer
│       └── mutation.ts          # Diff-scoped AST mutation testing engine
├── templates/python/            # Native Python (uv) verification scripts
└── test/                        # Bun unit & integration tests
```

Run the test suite:

```bash
bun test
```
