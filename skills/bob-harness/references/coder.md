# Stage 2: Coder

Implement production code and unit tests to satisfy `specs/<story-id>/acceptance.feature` and turn the test suite green.

## Steps

1. Read `specs/<story-id>/acceptance.feature` and inspect the public module boundaries to touch.
2. Write focused production code alongside unit and acceptance tests (implementing a function and its unit test together is encouraged; line-by-line Red-first choreography is unnecessary).
3. Run the project's test runner and typechecker (see [`tools.md`](tools.md)) and iterate until every unit test and Gherkin scenario passes.

## Completion Criterion

Production modules and unit tests exist for every scenario in `acceptance.feature`, and the test suite and typechecker exit `0`.
