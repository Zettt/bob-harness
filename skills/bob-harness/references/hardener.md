# Stage 4: Hardener

Eliminate weak test assertions and untested boundary conditions via diff-scoped AST mutation testing.

## Steps

1. Run the mutation engine from [`tools.md`](tools.md) scoped to modified files/lines (or audited hotspot modules) with a targeted `--test-cmd` and `lcov.info` coverage data.
2. For each `no-coverage` mutant:
   - Add unit tests exercising the uncovered branch.
   - In DOM-less UI or framework callback code where unit tests run without a live browser DOM, extract branching, validation, formatting, and state transitions into pure exported controller/view-model functions tested directly at `100%` coverage (`CC <= 8`), keeping thin DOM wiring callbacks branch-free (`CC <= 2`).
3. For each `survived` mutant on tested lines:
   - Add exact boundary or branch assertions that fail when the operator or boolean flips.
   - When a surviving mutant is a genuine **equivalent mutant** (a mathematical identity or redundant guard enforced by an upstream caller where no input can alter observable behavior), simplify the expression if redundant, or record the file, line, mutant, and equivalence proof for the QA manifest while keeping test assertions strict.
4. Re-run mutation testing, CRAP (`<= 8`), and the full test suite.

## Completion Criterion

Zero unaddressed `survived` or `no-coverage` mutants remain on modified logic (with any proven equivalent mutants documented), `CRAP <= 8` holds, and the test suite exits `0`.
