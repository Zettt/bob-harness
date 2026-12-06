# Stage 1: Specifier

Translate a user story or requirement into behavioral acceptance specifications and a human-perspective QA procedure while leaving production source code untouched.

## Steps

1. Read the target story or requirement.
2. Author `specs/<story-id>/acceptance.feature` using concrete Gherkin (`Feature`, `Scenario`, `Given`, `When`, `Then`) covering happy paths, boundary conditions, and error cases through public interfaces.
3. Author `specs/<story-id>/qa_procedure.md` from a human operator's perspective: exact inputs, UI or CLI actions, and observable outputs proving the system works end-to-end.

## Completion Criterion

`specs/<story-id>/acceptance.feature` and `specs/<story-id>/qa_procedure.md` exist, every requirement maps to a concrete scenario and reproducible QA step, and zero production source files were modified.
