# Deterministic Tooling & Language-Agnostic Contracts

Single reference for running Bob Harness verification tools across TypeScript/JavaScript, Python, and other languages.

## 1. Resolving Bob Harness CLI & Templates

Check `command -v bob-harness` first; if unlinked, invoke `bun run <bob-harness-repo>/src/cli.ts`. Python reference scripts live in `<bob-harness-repo>/templates/python/`.

## 2. TypeScript / JavaScript (Bun)

```bash
# 1. Collect LCOV line coverage
bun test --coverage --coverage-reporter=lcov --coverage-dir=.scratch/coverage

# 2. Clean Architecture boundary & domain I/O check (+ standalone HTML viewer)
bob-harness check-arch [dir] [--rules architecture_rules.json] [--html .scratch/runs/<id>/architecture.html] [--archify .scratch/runs/<id>/architecture.json]

# 3. Coverage-weighted AST CRAP check (threshold <= 8)
bob-harness check-crap [dir | --file <path>] --lcov .scratch/coverage/lcov.info [--threshold 8]
# Or run tests + coverage + CRAP in one step:
bob-harness check-crap [dir] --coverage [--test-cmd "<cmd>"]

# 4. AST-span scoped mutation testing
bob-harness check-mutation --file <path> [--test-cmd "bun test <test-file>"] [--diff | --base <ref> | --range <start> <end>] [--lcov .scratch/coverage/lcov.info]

# 5. Open standalone HTML architecture diagram
bob-harness view [--story <id>] [--project <dir>] [--no-open]
```

**Optional Archify enhancement:** `check-arch --html` and `view` render a built-in zero-dependency standalone HTML diagram out of the box. When the Archify skill or CLI is installed, pass `--archify` to export Archify IR JSON for showcase rendering or stage-to-stage delta comparisons; Bob Harness detects Archify at runtime and notes its availability as an optional upgrade.

### Optional `architecture_rules.json` (Project Root)

```json
{
  "sourceDirs": ["src", "app"],
  "layers": {
    "domain": ["/domain/"],
    "usecases": ["/usecases/", "/application/"],
    "adapters": ["/adapters/", "/gateways/"],
    "browser": ["/browser/"],
    "server": ["/server/"],
    "infrastructure": ["/infrastructure/"]
  },
  "allowedImports": {
    "domain": ["domain"],
    "usecases": ["domain", "usecases"],
    "adapters": ["domain", "usecases", "adapters"],
    "browser": ["domain", "usecases", "browser"],
    "server": ["domain", "usecases", "adapters", "server", "infrastructure"]
  },
  "forbiddenDomainPackages": ["node:", "bun", "bun:", "fs", "http", "hono", "react"]
}
```

## 3. Python (`uv` or `python3`)

Python templates use `grimp` and `radon` when installed and fall back to Python's standard-library `ast` module when absent:

```bash
# Clean Architecture check (via import-linter or AST graph exporter)
uv run lint-imports
python3 scripts/export_arch_graph.py --package <pkg> [--root-dir .] [--rules architecture_rules.json] --story <id>

# Coverage-weighted CRAP check (<= 8.0)
python3 scripts/check_crap.py --file <path> [--cov-file coverage.json] [--range <start> <end>] [--json]

# Diff-scoped mutation testing
python3 scripts/run_mutation.py --file <path> [--test-cmd "uv run pytest -q <test-file>"] [--diff | --range <start> <end>] [--json]

# Unified gate & manifest writer
python3 scripts/bob_gate.py --stage <specifier|coder|cleaner|hardener|qa> --story <id> [--file <path>] [--diff]
```

## 4. Language-Agnostic Contracts (Go, Rust, Java, Clojure, C#, etc.)

When auditing or hardening a repository in another language, write lightweight project-local checkers into `.scratch/bob-audit/` enforcing these exact invariants:

1. **CRAP Score (`<= 8.0`):**
   $$\text{CRAP}(m) = \text{CC}(m)^2 \times (1 - \text{cov}(m))^3 + \text{CC}(m)$$
   - `CC(m)` starts at `1` per function/method (excluding nested closures from outer counts) and adds `+1` per `if`/`else if`, loop, `case`/`match` arm, `catch`, ternary, and short-circuit boolean operator (`&&`, `||`, `??`).
   - `cov(m)` is the fraction of instrumented lines in `m` executed by tests; files never loaded by tests receive `cov = 0.0`.
2. **Inward Dependency Rule:**
   - Classify modules into concentric policy layers (`domain` <- `usecases` <- `adapters` <- `infrastructure`/`server`/`browser`).
   - Flag any import from an inner layer to an outer layer, and flag direct I/O, database, HTTP, or UI framework imports inside `domain`.
   - Fail if `0` modules are scanned.
3. **Single-Site AST Mutation:**
   - Mutate one runtime operator or boolean literal at a time (`>=` <-> `>`, `<=` <-> `<`, `==` <-> `!=`, `+` <-> `-` on numbers, `&&` <-> `||`, `true` <-> `false`) outside strings, comments, and type signatures, restoring the original file in a `finally` block.
