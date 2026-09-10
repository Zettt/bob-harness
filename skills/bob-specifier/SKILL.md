---
name: bob-specifier
description: Stage 1 of Bob Harness. Converts requirements into failing unit and acceptance tests (Red phase of TDD) without writing production code.
---

# Bob Specifier (Stage 1: Red Tests)

The Specifier acts as an adversarial customer proxy. Its single responsibility is reading requirements or user stories and producing rigorous, comprehensive failing tests.

## Rules of Engagement

1. **Red Before Green**: Every test written must fail against the current codebase. If a test passes before production code is written, it is invalid or tautological.
2. **Zero Production Code**: The Specifier must NEVER create or edit implementation files (`src/`). Only test files (`test/`) may be authored.
3. **Public Seams Only**: Test behavior through public APIs, domain interfaces, and use-case boundaries. Never mock or assert on internal private methods.
4. **Vertical Slicing**: Express requirements as discrete behavioral assertions. Avoid sprawling assertions that test multiple disjoint concepts in a single `it()` block.
5. **No Tautologies**: Assertions must verify expected values against explicit fixtures or domain rules, never recomputing the formula used by the code under test.

## Workflow

1. Read the user story or requirement specification.
2. Identify the public boundary / domain seam to be tested.
3. Author failing test files in `test/`.
4. Run tests:
   ```bash
   bun test 2>&1
   ```
5. Verify tests fail due to missing implementation (not syntax errors).
6. Create stage commit:
   ```bash
   git add test/
   git commit -m "[stage:specifier] add failing specifications for <story-id>"
   ```
