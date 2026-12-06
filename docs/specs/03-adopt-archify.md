# Adopt Archify for Architecture Graphs (Wayfinder Plan)

Replace the hand-rolled SVG viewer and ad-hoc graph format in `bob-harness` with **Archify** (`@tt-a1i/archify`), producing self-contained, interactive HTML architecture diagrams and stage diffs (Clean Architecture refactoring receipts) while preserving deterministic boundary verification.

Wayfinder Map created at: [map.md](file:///Users/zettt/Code/tmp/bob-harness/.scratch/adopt-archify/map.md)

---

## User Review Required

> [!IMPORTANT]
> **Separation of Concerns**: Archify is a diagram compiler and interactive renderer, *not* an AST parser or import boundary linter. `bob-harness` will continue to own AST import parsing and rule evaluation (`checkArchitecture` in TypeScript and `Grimp` in Python). Archify will replace the visualization pipeline: the 221-line custom SVG server, layout coordinate math, and JSON schema.

> [!TIP]
> **Architecture Delta Diffing**: Archify includes a native `compare` command (`archify compare architecture base.json head.json delta.html`). We propose running this between Stage 2 (**Coder**) and Stage 3 (**Cleaner**) so developers can see an animated visual diff proving how the Cleaner resolved architectural violations.

---

## Frontier Decision Questions (Grilling)

Before implementing, please review and settle the open decisions on the Wayfinder frontier:

❓ **Q1** - **Archify Packaging & Execution**: How should Archify be distributed in `bob-harness`?
- **Option A (Recommended)**: Add `@tt-a1i/archify` as a devDependency in `package.json` and invoke its CLI script via Bun/Node.
- **Option B**: Vendor the Archify compiler into `tools/archify/` to keep `bob-harness` zero-install and fully self-contained.
- **Option C**: Rely on a globally installed agent skill or `npx -y @tt-a1i/archify`.
➡️ **Recommended: Option A** (standard npm devDependency managed cleanly via `bun install`).

---

❓ **Q2** - **Developer View Experience (`bob-harness view`)**: How should developers inspect the architecture diagram?
- **Option A (Recommended)**: Standalone file delivery. `bob-harness view` delivers the self-contained `.scratch/runs/<story-id>/architecture.html` and opens it in the default browser (`open <path>` on macOS). Requires no long-running port or daemon.
- **Option B**: Keep an embedded `Bun.serve` static server on port 3000 to serve the artifact.
- **Option C**: Invoke `archify preview architecture <json> <html-path> --open` for live hot-reloading.
➡️ **Recommended: Option A** (simplest, zero runtime footprint, leverages Archify's 100% portable HTML export).

---

❓ **Q3** - **Coder vs Cleaner Delta Comparison**: Should Stage 3 (`bob-cleaner`) generate an interactive Before/After architecture diff?
- **Option A (Recommended)**: Yes. Save `coder-arch.json` and `cleaner-arch.json` and compile `architecture-delta.html` on every run.
- **Option B**: No. Only compile the final `architecture.html`.
➡️ **Recommended: Option A** (provides visual proof of Clean Architecture compliance, fulfilling the core harness vision).

---

## Proposed Changes

### 1. Project Dependencies & Configuration

#### [MODIFY] [package.json](file:///Users/zettt/Code/tmp/bob-harness/package.json)
- Add `@tt-a1i/archify` to `devDependencies`.
- Add script entry `"archify": "archify"`.

---

### 2. Architecture Types & AST Serializer

#### [MODIFY] [src/types.ts](file:///Users/zettt/Code/tmp/bob-harness/src/types.ts)
- Define `ArchifyArchitectureSpec` interface conforming to Archify's `diagram_type: "architecture"` schema:
  - `meta`: title, subtitle, animation, quality_profile, views.
  - `components`: id, type, label, sublabel, sources.
  - `connections`: source, target, label, style.

#### [MODIFY] [src/tools/arch.ts](file:///Users/zettt/Code/tmp/bob-harness/src/tools/arch.ts)
- Add `exportToArchifySpec(report: ArchitectureReport, title?: string): ArchifyArchitectureSpec`:
  - Maps `domain` $\rightarrow$ `type: "backend"`, sublabel: "DOMAIN ENTITY"
  - Maps `usecases` $\rightarrow$ `type: "backend"`, sublabel: "USE CASE"
  - Maps `adapters` $\rightarrow$ `type: "frontend"` / `"external"`, sublabel: "GATEWAY"
  - Maps `infrastructure` $\rightarrow$ `type: "database"` / `"external"`, sublabel: "INFRASTRUCTURE"
  - Attaches `sources: [{ path, line: 1, label: name }]` for source code drill-down.
  - Highlights Clean Architecture violations as styled warning/error connections.
- Add helper `compileArchifyHtml(jsonPath: string, htmlPath: string): Promise<boolean>` calling Archify's `deliver` CLI.

---

### 3. Viewer & CLI Refactoring

#### [MODIFY] [src/viewer/server.ts](file:///Users/zettt/Code/tmp/bob-harness/src/viewer/server.ts)
- Delete 200+ lines of hand-rolled SVG canvas coordinate layout and custom modal styling.
- Replace with a lightweight launcher that either serves or opens the precompiled Archify HTML artifact.

#### [MODIFY] [src/cli.ts](file:///Users/zettt/Code/tmp/bob-harness/src/cli.ts)
- Update `bob-harness view [--story <id>]`:
  - Compiles the Archify JSON to HTML (if not already compiled).
  - Opens the self-contained HTML directly or launches the viewer.

---

### 4. Harness Orchestrator & Multi-Stage Delta

#### [MODIFY] [src/orchestrator.ts](file:///Users/zettt/Code/tmp/bob-harness/src/orchestrator.ts)
- In Stage 2 (`coder`): Snapshot post-coder architecture `coder-arch.json`.
- In Stage 3 (`cleaner`): Verify Clean Architecture gate, snapshot `cleaner-arch.json`.
- If violations were present and fixed, run `archify compare architecture coder-arch.json cleaner-arch.json architecture-delta.html`.
- In `writeManifestAndGraph`: Write `architecture.json` in Archify IR and compile `architecture.html`.

---

### 5. Python Reference Template

#### [MODIFY] [templates/python/export_arch_graph.py](file:///Users/zettt/Code/tmp/bob-harness/templates/python/export_arch_graph.py)
- Update Python script to serialize Grimp graph nodes and dependencies into Archify's `architecture` JSON format.

---

### 6. Tests & Documentation

#### [MODIFY] [test/arch.test.ts](file:///Users/zettt/Code/tmp/bob-harness/test/arch.test.ts)
- Add unit tests verifying `exportToArchifySpec` generates schema-compliant Archify JSON with correct layer classifications and source line mappings.

#### [MODIFY] [test/viewer.test.ts](file:///Users/zettt/Code/tmp/bob-harness/test/viewer.test.ts)
- Update viewer tests to verify HTML artifact generation and Archify CLI delivery.

---

## Verification Plan

### Automated Tests
- Run full test suite with Bun:
  ```bash
  bun test
  ```
- Run architecture check on sample project:
  ```bash
  bun run src/cli.ts check-arch
  ```
- Verify Archify validation on sample output:
  ```bash
  npx archify validate architecture .scratch/runs/test-story/architecture.json --quality showcase --json
  ```

### Manual Verification
- Execute test story run:
  ```bash
  bun run src/cli.ts run --story story-01
  ```
- Open `.scratch/runs/story-01/architecture.html` in browser and test:
  1. Component cards expand with source citations.
  2. Dark/Light mode toggle functions properly.
  3. Upstream and Downstream trace reach works when clicking a node.
  4. Export to PNG/SVG buttons generate valid images.
