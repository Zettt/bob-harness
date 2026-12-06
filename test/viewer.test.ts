import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  renderStandaloneArchitectureHtml,
  detectArchifyInstallation,
} from "../src/tools/viewer";
import type { ArchitectureReport } from "../src/types";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("Standalone HTML Architecture Viewer & Optional Archify Probe", () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "bob-test-viewer-"));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("renders a zero-dependency standalone HTML artifact with SVG diagram, layers, source paths, and violations", () => {
    const report: ArchitectureReport = {
      passed: false,
      violations: [
        {
          from: "src/domain/user.ts",
          to: "src/adapters/db.ts",
          rule: "Domain layer cannot import outer layers",
          line: 1,
        },
      ],
      graph: {
        nodes: [
          { id: "src/domain/user.ts", name: "user.ts", layer: "domain", path: "src/domain/user.ts" },
          { id: "src/adapters/db.ts", name: "db.ts", layer: "adapters", path: "src/adapters/db.ts" },
        ],
        edges: [
          {
            from: "src/domain/user.ts",
            to: "src/adapters/db.ts",
            isViolation: true,
            ruleViolated: "Domain layer cannot import outer layers",
          },
        ],
      },
    };

    const htmlPath = join(workDir, "runs", "s1", "architecture.html");
    const res = renderStandaloneArchitectureHtml(report, htmlPath, { title: "Billing Architecture" });

    expect(res.success).toBe(true);
    expect(existsSync(htmlPath)).toBe(true);

    const html = readFileSync(htmlPath, "utf-8");
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Billing Architecture");
    expect(html).toContain("<svg");
    expect(html).toContain("src/domain/user.ts");
    expect(html).toContain("src/adapters/db.ts");
    expect(html).toContain("Domain layer cannot import outer layers");
    expect(html).toContain('class="arch-layer"');
    expect(html).toContain('class="arch-edge"');
    expect(html).toContain("is-highlighted");
    expect(html).not.toContain("https://cdn.");

    const extReport: ArchitectureReport = {
      passed: false,
      violations: [{ from: "src/domain/user.ts", to: "node:fs", rule: "Forbidden domain import", line: 1 }],
      graph: {
        nodes: [{ id: "src/domain/user.ts", name: "user.ts", layer: "domain", path: "src/domain/user.ts" }],
        edges: [{ from: "src/domain/user.ts", to: "node:fs", isViolation: true, ruleViolated: "Forbidden domain import" }],
      },
    };
    const extHtmlPath = join(workDir, "ext.html");
    renderStandaloneArchitectureHtml(extReport, extHtmlPath);
    const extHtml = readFileSync(extHtmlPath, "utf-8");
    expect(extHtml).toContain('data-to="node:fs"');
    expect(extHtml).toContain('data-node-id="node:fs"');
  });

  it("detects Archify presence and absence deterministically via injected candidate paths", () => {
    const absent = detectArchifyInstallation({
      envPath: undefined,
      candidatePaths: [join(workDir, "missing", "archify.mjs")],
      checkPathCmd: () => false,
    });
    expect(absent.installed).toBe(false);
    expect(absent.message).toContain("optional dependency");

    const mockBinDir = join(workDir, "mock-archify");
    mkdirSync(mockBinDir, { recursive: true });
    const mockBin = join(mockBinDir, "archify.mjs");
    writeFileSync(mockBin, "// mock archify");

    const present = detectArchifyInstallation({
      envPath: undefined,
      candidatePaths: [mockBin],
      checkPathCmd: () => false,
    });
    expect(present.installed).toBe(true);
    expect(present.location).toBe(mockBin);
    expect(present.message).toContain("Archify detected");
    expect(present.message).toContain("optional");

    const viaEnv = detectArchifyInstallation({ envPath: mockBin });
    expect(viaEnv.installed).toBe(true);

    const viaPath = detectArchifyInstallation({
      envPath: undefined,
      candidatePaths: [],
      checkPathCmd: () => true,
    });
    expect(viaPath.installed).toBe(true);

    const defaultProbe = detectArchifyInstallation({ candidatePaths: [] });
    expect(typeof defaultProbe.installed).toBe("boolean");
  });
});
