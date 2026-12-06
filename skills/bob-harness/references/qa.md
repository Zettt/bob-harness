# Stage 5: QA

Verify end-to-end system behavior and sign off all deterministic quality gates.

## Steps

1. **Greenfield mode** (when `specs/<story-id>/qa_procedure.md` exists): translate the human QA procedure into an executable verification script (integration, CLI, or browser E2E test) and run it to confirm deterministic pass/fail behavior.
2. **All modes** (Greenfield and Audit & Remediate):
   - Run the full unit/integration test suite and typechecker.
   - Run Clean Architecture boundary verification (`0` violations) and generate `.scratch/runs/<id>/architecture.html` via [`tools.md`](tools.md).
   - Run coverage-weighted CRAP verification (`0` functions with `CRAP > 8`).
   - Inspect `git diff` to confirm zero debug artifacts, dead code, or unintended scope creep.
3. Write `.scratch/runs/<id>/manifest.json` recording the baseline/head revisions, mode, gate results (tests, architecture, max CRAP, mutation score, documented equivalent mutants), and generated artifact paths.

## Completion Criterion

Executable QA script (when applicable), full test suite, typechecker, architecture check, and CRAP check all exit `0`, and `.scratch/runs/<id>/manifest.json` plus `architecture.html` are written.
