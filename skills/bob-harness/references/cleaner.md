# Stage 3: Cleaner

Enforce Clean Architecture inward dependency boundaries and reduce function risk to `CRAP <= 8` while preserving passing tests.

## Inward Dependency Rule

Dependencies point inward toward higher-level policy:
`Infrastructure / Server / Browser / Adapters -> Use Cases -> Domain`

- `domain` modules depend on `domain` types and pure language primitives, with zero framework or I/O imports.
- `usecases` modules depend on `domain` and `usecases` ports, inverting adapter dependencies behind interfaces.
- `browser` modules depend on `domain` and `browser`, sharing DTO contracts through `domain` rather than importing `adapters` or `server`.

## Steps

1. Run the architecture checker and coverage-weighted CRAP analyzer from [`tools.md`](tools.md).
2. Fix every boundary or domain I/O violation by moving shared contracts inward to `domain` or introducing port interfaces.
3. Refactor every function with `CRAP > 8`: decompose functions with `CC > 8` into single-responsibility helpers (`CC <= 8`), flatten nested branching with early returns, delete dead or redundant code, and add unit tests for uncovered branches.
4. Re-run the test suite, typechecker, architecture checker, and CRAP analyzer until all four pass.

## Completion Criterion

Architecture checker reports `0` violations, CRAP analyzer reports `0` functions with `CRAP > 8`, and the full test suite and typechecker exit `0`.
