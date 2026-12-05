import { describe, it, expect, afterAll } from "bun:test";
import { renderArchifyHtml, compareArchifyHtml, exportToArchifySpec, type ArchitectureReport } from "../src/tools/arch";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

describe("Archify Architecture Delivery & Delta", () => {
  const scratchDir = join(process.cwd(), ".scratch");
  mkdirSync(scratchDir, { recursive: true });
  const projectDir = mkdtempSync(join(scratchDir, "test-delivery-"));
  const runsDir = join(projectDir, ".scratch", "runs", "test-story");
  mkdirSync(runsDir, { recursive: true });

  afterAll(() => {
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("compiles standalone self-contained architecture.html from report spec", () => {
    const mockReport: ArchitectureReport = {
      passed: true,
      violations: [],
      graph: {
        nodes: [
          { id: "src/domain/user.ts", name: "user.ts", layer: "domain", path: "src/domain/user.ts" },
          { id: "src/adapters/db.ts", name: "db.ts", layer: "adapters", path: "src/adapters/db.ts" },
        ],
        edges: [
          { from: "src/adapters/db.ts", to: "src/domain/user.ts", isViolation: false },
        ],
      },
    };

    const spec = exportToArchifySpec(mockReport, "Uncle Bob Architecture Viewer");
    const htmlPath = join(runsDir, "architecture.html");

    const res = renderArchifyHtml(spec, htmlPath);
    expect(res.success).toBe(true);
    expect(existsSync(htmlPath)).toBe(true);

    const htmlContent = readFileSync(htmlPath, "utf-8");
    expect(htmlContent).toContain("Uncle Bob Architecture Viewer");
    expect(htmlContent).toContain("<svg");
  });

  it("generates architecture delta comparison between two states without HTTP server", () => {
    const baseSpec = {
      schema_version: 1,
      diagram_type: "architecture",
      meta: { title: "Base Arch", output: "base.html", quality_profile: "standard" },
      components: [
        { id: "comp_a", type: "backend", label: "A", pos: [100, 100], size: [140, 50] },
      ],
      connections: [],
    };
    const headSpec = {
      schema_version: 1,
      diagram_type: "architecture",
      meta: { title: "Head Arch", output: "head.html", quality_profile: "standard" },
      components: [
        { id: "comp_a", type: "backend", label: "A", pos: [100, 100], size: [140, 50] },
        { id: "comp_b", type: "backend", label: "B", pos: [300, 100], size: [140, 50] },
      ],
      connections: [
        { id: "conn_a_b", from: "comp_a", to: "comp_b", label: "calls" },
      ],
    };
    const basePath = join(runsDir, "base.json");
    const headPath = join(runsDir, "head.json");
    const deltaPath = join(runsDir, "delta.html");
    writeFileSync(basePath, JSON.stringify(baseSpec));
    writeFileSync(headPath, JSON.stringify(headSpec));

    const res = compareArchifyHtml(basePath, headPath, deltaPath);
    expect(res.success).toBe(true);
    expect(existsSync(deltaPath)).toBe(true);

    const deltaContent = readFileSync(deltaPath, "utf-8");
    expect(deltaContent).toContain("<svg");
  });
});
