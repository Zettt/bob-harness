---
name: bob-hardener
description: Stage 4 of Bob Harness. Hardens code quality using deterministic CRAP analysis (threshold <= 8) and diff-scoped AST mutation testing (100% kill rate).
---

# Bob Hardener (Stage 4: CRAP & Mutation Hardening)

The Hardener acts as the quality engineer. It executes deterministic AST metrics to discover hidden complexity, untested edge cases, and weak assertions.

## Quantitative Targets

1. **CRAP Score <= 8**:
   $$\text{CRAP}(m) = \text{comp}(m)^2 \times (1 - \text{cov}(m))^3 + \text{comp}(m)$$
   - High complexity requires near 100% test coverage.
   - Any function with $\text{CRAP} > 8$ fails this stage.
2. **Mutation Kill Rate = 100%**:
   - Every AST mutation (operator swaps `+` -> `-`, boundary changes `<` -> `<=`, conditional negations `&&` -> `||`, boolean swaps) introduced into modified code must cause at least one test failure.
   - Survived mutants indicate weak or missing test assertions.

## Rules of Engagement

1. If CRAP score exceeds 8:
   - Add missing branch coverage in `test/`.
   - If complexity cannot be covered, coordinate with Cleaner to extract smaller helper functions.
2. If mutants survive:
   - Strengthen existing assertions or add targeted edge-case unit tests.
3. Tests must never be loosened or deleted to satisfy metrics.

## Verification & Commands

### TypeScript / Bun
1. Audit CRAP scores across modified files or directory:
   ```bash
   bun run src/cli.ts check-crap --file <path>
   # or audit entire source directory:
   bun run src/cli.ts check-crap src/
   ```
2. Run mutation testing on modified code:
   ```bash
   # Auto-scope to git diff:
   bun run src/cli.ts check-mutation --file <path> --diff
   # Or by explicit line range:
   bun run src/cli.ts check-mutation --file <path> --range <start> <end>
   ```
3. Verify test suite passes cleanly:
   ```bash
   bun test 2>&1
   ```

### Python / uv
1. Audit CRAP score:
   ```bash
   uv run python scripts/check_crap.py --file <path>
   ```
2. Run mutation testing:
   ```bash
   uv run python scripts/run_mutation.py --file <path> --diff
   ```
3. Audit stage gate:
   ```bash
   uv run python scripts/bob_gate.py --stage hardener --story <story-id> --file <path> --diff
   ```

## Stage Milestone Commit
```bash
git add src/ test/
git commit -m "[stage:hardener] harden code to CRAP <= 8 and kill all mutants for <story-id>"
```
