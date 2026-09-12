# Python Toolchain for Bob Harness

This directory contains native Python tooling templates to support Uncle Bob Martin's 5-stage harness (`Specifier` -> `Coder` -> `Cleaner` -> `Hardener` -> `QA`) in Python projects managed via `uv`.

## 1. Quickstart: Install Dev Dependencies

In the target Python repository:
```bash
uv add --dev import-linter radon coverage grimp pytest-bdd
```

## 2. Copy Scripts into Target Project

Copy the scripts into the target project's `scripts/` directory:
```bash
mkdir -p scripts/
cp <bob-harness>/templates/python/*.py scripts/
```

## 3. Setup Clean Architecture Contracts

Create `.importlinter` in the project root:
```ini
[importlinter]
root_package = <your_root_package>

[importlinter:contract:domain-isolation]
name = Clean Architecture - Domain Layer Isolation
type = forbidden
source_modules =
    <your_root_package>.domain
forbidden_modules =
    <your_root_package>.adapters
    <your_root_package>.infrastructure
```

Verify:
```bash
uv run lint-imports
```

## 4. Run Stage Checkers

- **Stage 3 / 4 (CRAP Score <= 8.0)**:
  ```bash
  uv run python scripts/check_crap.py --file src/path/to/file.py
  ```

- **Stage 4 (Diff-Scoped Mutation Testing: 100% Kill Rate)**:
  ```bash
  uv run python scripts/run_mutation.py --file src/path/to/file.py --range <START_LINE> <END_LINE>
  ```

- **Stage Gate Auditor & Manifest Writer**:
  ```bash
  uv run python scripts/bob_gate.py --stage <specifier|coder|cleaner|hardener|qa> --story <story-id> --file src/path/to/file.py
  ```

- **Architecture Visualizer Graph Export**:
  ```bash
  uv run python scripts/export_arch_graph.py --package <your_package> --story <story-id>
  ```
