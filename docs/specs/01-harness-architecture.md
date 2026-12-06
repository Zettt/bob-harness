# Uncle Bob Martin's Multi-Agent Software Development System

Implementation plan for the multi-agent software engineering gauntlet and deterministic quality harness described by Robert C. Martin ("Uncle Bob") in conversation with Matt.

## Executive Analysis of the Uncle Bob & Matt Conversation

### 1. Core Philosophy: The Scaffolding & Straightjacket
- **Asymmetric Speed**: AI agents write code rapidly; human code review is slow and creates an efficiency bottleneck. Imposing manual review negates AI speed advantages.
- **Automated Straightjackets over Manual Review**: Instead of reading raw code, wrap agents in strict, deterministic quality gates (CRAP analysis, mutation testing, architectural dependency linting).
- **Agile over Plan-Maxing**: Heavy upfront planning and multi-agent specification loops fail similarly to 1970s waterfall. With the marginal cost of code changes near zero, small iterative stories with continuous verification outperform upfront big design.
- **Context Window Trajectory**: Agents suffer from context contamination ("coffee and soap opera" interference) and lost-in-the-middle degradation. Solve this by keeping agents single-purpose, ephemeral ("born, do task, die"), and operating with clean contexts.

### 2. The Agent Pipeline (The Gauntlet)
Uncle Bob defines five discrete, sequential agent roles:
1. **Specifier Agent**: Converts user requirements/stories into formal Gherkin acceptance criteria (`Given/When/Then`) and a human-perspective manual QA procedure.
2. **Coder Agent**: Writes unit tests and production code to satisfy the Gherkin specifications and story. Focuses strictly on green functionality without premature polish.
3. **Cleaner Agent**: Consumes Coder output and diffs. Executes CRAP analysis (Cyclomatic Complexity + Coverage), refactors high-risk code, and removes AI slop.
4. **Hardener Agent**: Runs mutation testing against the test suite, injecting AST mutations (operator swaps, condition inversions). Adds tests to eliminate surviving mutants.
5. **QA Agent**: Translates the written QA procedure into an executable automation script (Playwright/CLI/integration runner) and validates end-to-end system behavior.

### 3. Supporting Deterministic Tooling
- **CRAP Engine**: Quantifies Change Risk Anti-Patterns via cyclomatic complexity and branch/line test coverage:
  $$\text{CRAP}(m) = \text{comp}(m)^2 \times (1 - \text{cov}(m))^3 + \text{comp}(m)$$
  Enforces strict threshold limits (target score $< 4$ for human code; relaxed to $8\text{--}10$ for agents when test coverage is $100\%$).
- **Mutation Testing Harness**: Mutates AST nodes, runs the test suite against each mutant, and computes the mutation kill score.
- **Architectural Dependency Enforcer**: Validates imports against an explicit dependency rule file (enforcing Clean Architecture / Dependency Inversion Principle, preventing cyclical dependencies).
- **Interactive Architecture Viewer**: Generates modular dependency visualizations (UML/module graphs) with drill-down capability into submodules and source code.

---

## User Review Required

> [!IMPORTANT]
> **Agent Execution Backend**: The agent pipeline will use an LLM provider adapter (configurable for Google Gemini via API key or local/mock testing). Please confirm preferred model defaults (e.g., `gemini-2.5-pro`, `gemini-2.5-flash`).

> [!IMPORTANT]
> **Primary Target Language for Scaffolding**: We propose building the harness in Python using `uv`. The harness will initially support Python projects (analyzing Python AST for CRAP, mutation testing via AST mutator or `mutmut`, architecture rules via `import-linter` or custom AST import graph). It can be extended to target languages such as Go, Java, or Clojure.

---

## Open Questions

None. The system design strictly mirrors Uncle Bob's blueprint from the interview.

---

## Proposed Changes

```
uncle-bob-harness/
├── pyproject.toml
├── README.md
├── src/
│   └── ub_harness/
│       ├── __init__.py
│       ├── cli.py                        # Unified CLI runner
│       ├── config.py                     # Pipeline configuration & thresholds
│       ├── pipeline/
│       │   ├── __init__.py
│       │   ├── runner.py                 # Gauntlet orchestrator (state machine)
│       │   └── context.py                # Ephemeral context lifecycle manager
│       ├── agents/
│       │   ├── __init__.py
│       │   ├── base.py                   # Base agent class & prompt management
│       │   ├── specifier.py              # Specifier (Gherkin + QA procedure)
│       │   ├── coder.py                  # Coder (TDD implementation)
│       │   ├── cleaner.py                # Cleaner (CRAP refactor & code quality)
│       │   ├── hardener.py               # Hardener (Mutation testing & test suite hardening)
│       │   └── qa.py                     # QA (Executable E2E script generator & runner)
│       ├── tools/
│       │   ├── __init__.py
│       │   ├── crap_analyzer.py          # CRAP metric calculator (complexity + coverage)
│       │   ├── mutation_tester.py        # Mutation testing engine
│       │   ├── dependency_checker.py     # Architectural dependency rules validator
│       │   └── architecture_viewer.py    # UML / interactive dependency graph generator
│       └── llm/
│           ├── __init__.py
│           └── client.py                 # LLM client abstraction
└── tests/
    ├── test_crap_analyzer.py
    ├── test_mutation_tester.py
    ├── test_dependency_checker.py
    └── test_pipeline_runner.py
```

### Deterministic Quality Gates & Analysis Tools

#### [NEW] [crap_analyzer.py](file:///Users/zettt/Code/tmp/src/ub_harness/tools/crap_analyzer.py)
- Computes cyclomatic complexity per function using AST traversal.
- Parses `coverage.py` execution data to calculate per-function branch and line coverage.
- Computes CRAP score: $\text{CRAP}(m) = \text{CC}(m)^2 \times (1 - \text{cov}(m))^3 + \text{CC}(m)$.
- Emits structured reports with passing/failing status based on configured threshold.

#### [NEW] [mutation_tester.py](file:///Users/zettt/Code/tmp/src/ub_harness/tools/mutation_tester.py)
- Performs AST-based code mutations:
  - Binary operator swaps (`+` $\leftrightarrow$ `-`, `*` $\leftrightarrow$ `/`)
  - Comparison swaps (`<` $\leftrightarrow$ `>`, `==` $\leftrightarrow$ `!=`, `<=`, `>=`)
  - Logical swaps (`and` $\leftrightarrow$ `or`)
  - Constant swaps (`True` $\leftrightarrow$ `False`, integer shifts)
  - Return value mutations (`None`, empty list/dict, zero)
- Runs test suites against mutated versions in isolated processes.
- Identifies surviving mutants and formats actionable feedback for the Hardener agent.

#### [NEW] [dependency_checker.py](file:///Users/zettt/Code/tmp/src/ub_harness/tools/dependency_checker.py)
- Reads `architecture_rules.json` specifying allowed module boundaries and import hierarchies.
- Parses AST import statements across the codebase.
- Flags forbidden dependency inversions and circular module references.

#### [NEW] [architecture_viewer.py](file:///Users/zettt/Code/tmp/src/ub_harness/tools/architecture_viewer.py)
- Generates interactive HTML/SVG visualization showing module topology, dependency arrows, and CRAP hotspot overlays.
- Provides drill-down capabilities from module level to source file inspection.

---

### Agent Definitions & Gauntlet Pipeline

#### [NEW] [base.py](file:///Users/zettt/Code/tmp/src/ub_harness/agents/base.py)
- Abstract base agent class.
- Manages single-turn and multi-turn execution with clean ephemeral contexts.
- Enforces strict input/output contracts per agent role.

#### [NEW] [specifier.py](file:///Users/zettt/Code/tmp/src/ub_harness/agents/specifier.py)
- System instructions tailored for behavior specification.
- Generates standard Gherkin `.feature` acceptance scenarios.
- Generates human-perspective QA procedure markdown document.

#### [NEW] [coder.py](file:///Users/zettt/Code/tmp/src/ub_harness/agents/coder.py)
- Consumes specification and writes TDD test suite plus initial implementation.
- Executes tests in sandbox until all unit and Gherkin tests pass.

#### [NEW] [cleaner.py](file:///Users/zettt/Code/tmp/src/ub_harness/agents/cleaner.py)
- Consumes implementation diff and CRAP analysis report.
- Rewrites high-complexity/low-coverage functions to reduce CRAP scores below the threshold.
- Eliminates AI hallucinations and redundant code slop.

#### [NEW] [hardener.py](file:///Users/zettt/Code/tmp/src/ub_harness/agents/hardener.py)
- Consumes mutation test results detailing surviving mutants.
- Generates targeted edge-case unit tests to kill surviving mutants.
- Iterates until mutation kill target is met.

#### [NEW] [qa.py](file:///Users/zettt/Code/tmp/src/ub_harness/agents/qa.py)
- Consumes the QA procedure document.
- Converts steps into automated verification scripts (e.g. Playwright or subprocess test runner).
- Executes verification and produces deterministic pass/fail verdict.

#### [NEW] [runner.py](file:///Users/zettt/Code/tmp/src/ub_harness/pipeline/runner.py)
- Orchestrates the full Gauntlet:
  `Specifier -> Coder -> Cleaner (CRAP gate) -> Hardener (Mutation gate) -> QA (E2E gate)`.
- Handles agent context destruction after each stage to prevent trajectory contamination.
- Enforces architectural boundary checks before finalizing.

---

## Verification Plan

### Automated Tests
- Unit tests for CRAP score calculation:
  ```bash
  uv run pytest tests/test_crap_analyzer.py
  ```
- Unit tests for mutation engine (verifying mutant generation, test execution, and kill detection):
  ```bash
  uv run pytest tests/test_mutation_tester.py
  ```
- Unit tests for dependency checker (verifying detection of banned imports and cycles):
  ```bash
  uv run pytest tests/test_dependency_checker.py
  ```
- End-to-end pipeline test with a mock project and mocked LLM:
  ```bash
  uv run pytest tests/test_pipeline_runner.py
  ```

### Manual Verification
- Run the harness CLI against an example story on a sample codebase:
  ```bash
  uv run ub-harness run --story "Calculate shipping fees based on weight and country tier"
  ```
- Verify that Gherkin files, QA procedures, CRAP reports, and mutation metrics are generated in the output workspace.
- Open the generated architecture viewer HTML file in a browser to inspect the module graph.
