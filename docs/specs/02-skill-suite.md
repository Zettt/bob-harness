# Implementation Plan: Bob Harness Skill Suite

Create a modular skill suite inside the repository at `skills/` modeled after Matt Pocock's skill pattern (`~/.gemini/config/skills/matt-pocock/`), keeping skills localized for review without global installation.

## Proposed Architecture

```
bob-harness/skills/
├── bob-harness/           <-- Umbrella orchestrator (charts pipeline, runs CLI, coordinates stages)
│   └── SKILL.md
├── bob-specifier/         <-- Stage 1: Red test generation against requirements
│   └── SKILL.md
├── bob-coder/             <-- Stage 2: Minimal implementation to turn tests green
│   └── SKILL.md
├── bob-cleaner/           <-- Stage 3: Clean Architecture refactoring & inward dependency validation
│   └── SKILL.md
├── bob-hardener/          <-- Stage 4: CRAP threshold enforcement (<=8) & mutation testing (100% kill)
│   └── SKILL.md
└── bob-qa/                <-- Stage 5: Semantic boundary verification, diff review, git milestone signing
    └── SKILL.md
```

## Skills Specification

### 1. `bob-harness/SKILL.md` (Umbrella Orchestrator)
- **Role**: Coordinates the overall 5-stage pipeline.
- **Modes**:
  - Autonomous: invokes `bun run src/cli.ts run --story <id> --spec <path>` to run all 5 ephemeral stages in sub-processes.
  - Interactive: guides the user stage-by-stage through the 5 sub-skills, checking milestones between each stage.
- **Commands**: Links to viewer (`bun run src/cli.ts view`) and reports.

### 2. `bob-specifier/SKILL.md` (Stage 1: Tests First)
- **Role**: Takes user requirements / acceptance criteria and produces failing test suites.
- **Rules**: Red before green. Test public seams only (no internal method assertions). Vertically sliced. Never writes production code.
- **Verification**: `bun test` fails as expected. Git milestone: `[stage:specifier]`.

### 3. `bob-coder/SKILL.md` (Stage 2: Green Minimal Implementation)
- **Role**: Implements the minimum code required to make the specifier's tests pass.
- **Rules**: No premature optimization. No speculative architecture. Do not alter tests written by the specifier.
- **Verification**: `bun test` passes. Git milestone: `[stage:coder]`.

### 4. `bob-cleaner/SKILL.md` (Stage 3: Clean Architecture)
- **Role**: Restructures code along Uncle Bob's Clean Architecture boundaries.
- **Rules**: Inward dependency rule (`entities` -> `use-cases` -> `adapters` -> `infrastructure`). No outward imports.
- **Verification**: `bun run src/cli.ts check-arch`. Git milestone: `[stage:cleaner]`.

### 5. `bob-hardener/SKILL.md` (Stage 4: CRAP & Mutation Hardening)
- **Role**: Reduces cyclomatic complexity, increases edge-case coverage, eliminates survived mutants.
- **Rules**: CRAP score must be $\le 8$. Mutation kill rate must reach $100\%$ on changed AST nodes.
- **Verification**: `bun run src/cli.ts check-crap`. AST mutation engine kill verification. Git milestone: `[stage:hardener]`.

### 6. `bob-qa/SKILL.md` (Stage 5: Final Review & Sign-Off)
- **Role**: Independent reviewer acting as release gatekeeper.
- **Rules**: Validates all stage milestones exist. Audits git diff against original spec. Produces `stage-manifest.json`.
- **Verification**: Full test suite passes, zero unresolved boundary/CRAP regressions. Git milestone: `[stage:qa]`.

---

## User Review Required

> [!IMPORTANT]
> The skills will be placed directly in `/Users/zettt/Code/tmp/bob-harness/skills/` so you can inspect, edit, and review them in git without polluting your global `~/.gemini/config/skills` or `~/.agents/skills`.

## Verification Plan

### Automated Checks
- Verify standard `SKILL.md` YAML frontmatter (`name`, `description`).
- Verify relative file references and CLI invocation flags match `src/cli.ts`.
- Ensure tests still pass: `bun test 2>&1`.
