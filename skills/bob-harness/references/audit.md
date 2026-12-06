# Baseline Audit (Read-Only)

Measure objective software quality across an existing codebase without modifying tracked files.

## Steps

1. Record the baseline revision (`git rev-parse --short HEAD` and working tree state).
2. Run the project's test suite with line coverage enabled (`lcov.info` or language equivalent) using [`tools.md`](tools.md).
3. Run Clean Architecture boundary verification (`check-arch`, `lint-imports` / `export_arch_graph.py`, or a synthesized `.scratch/bob-audit/` checker following the contracts in [`tools.md`](tools.md)).
4. Run coverage-weighted CRAP analysis (`CRAP <= 8`) across source modules; record functions with `CRAP > 8`, functions with `CC > 8`, and source files with `0%` test coverage.
5. Write `.scratch/bob-audit/baseline-<rev>/BASELINE.md` containing:
   - Summary table (test pass/fail count, architecture violations, domain I/O imports, `CRAP > 8` count, `0%`-covered files, and optional baseline mutation score).
   - Ranked hotspot list by layer and CRAP score.
   - Recommended remediation scope (layer boundary fixes, pure-controller extractions for DOM-less UI modules, complexity splits, and test gaps).

## Completion Criterion

`.scratch/bob-audit/baseline-<rev>/BASELINE.md` exists with reproducible metrics, zero tracked files were modified, and execution halts for the user's triage decision.
