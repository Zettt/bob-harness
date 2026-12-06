import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { checkArchitecture, parseImports, exportToArchifySpec } from "../src/tools/arch";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("Architecture Boundary Checker", () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), "bob-test-arch-"));
  });

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("parses ES imports, re-exports, dynamic imports, and require calls", () => {
    const code = `
import { User } from "../domain/user";
import { Logger } from "pino";
import type { Config } from "../domain/config";
export { Repo } from "../adapters/repo";
const dyn = await import("../infrastructure/http");
const legacy = require("../adapters/legacy");
`;
    const imports = parseImports(code);
    expect(imports.map((i) => i.specifier)).toEqual([
      "../domain/user",
      "pino",
      "../domain/config",
      "../adapters/repo",
      "../infrastructure/http",
      "../adapters/legacy",
    ]);
  });

  it("scans the same modules whether passed project root or src/ directory directly", () => {
    mkdirSync(join(projectDir, "src", "domain"), { recursive: true });
    mkdirSync(join(projectDir, "src", "usecases"), { recursive: true });
    writeFileSync(join(projectDir, "src", "domain", "user.ts"), "export interface User { id: string; }");
    writeFileSync(
      join(projectDir, "src", "usecases", "login.ts"),
      'import { User } from "../domain/user";\nexport function login(): User { return { id: "1" }; }'
    );

    const fromRoot = checkArchitecture(projectDir);
    const fromSrc = checkArchitecture(join(projectDir, "src"));

    expect(fromRoot.passed).toBe(true);
    expect(fromRoot.graph.nodes.length).toBe(2);
    expect(fromSrc.passed).toBe(true);
    expect(fromSrc.graph.nodes.length).toBe(2);
  });

  it("fails when zero source modules are found in target directory", () => {
    const emptyDir = join(projectDir, "empty");
    mkdirSync(emptyDir, { recursive: true });

    const report = checkArchitecture(emptyDir);
    expect(report.passed).toBe(false);
    expect(report.graph.nodes.length).toBe(0);
    expect(report.zeroModulesScanned).toBe(true);
  });

  it("resolves relative paths across app/ layouts even when specifiers omit layer names", () => {
    mkdirSync(join(projectDir, "app", "domain", "nested"), { recursive: true });
    mkdirSync(join(projectDir, "app", "adapters", "sqlite"), { recursive: true });
    mkdirSync(join(projectDir, "app", "browser"), { recursive: true });

    writeFileSync(join(projectDir, "app", "adapters", "sqlite", "backups.ts"), "export interface Backup {}");
    // Specifier '../../adapters/sqlite/backups' has layer, while browser imports '../adapters/sqlite/backups'
    // Also test a domain nested file importing a relative path resolved through parent directories
    writeFileSync(
      join(projectDir, "app", "domain", "nested", "model.ts"),
      'import { Backup } from "../../adapters/sqlite/backups";\nexport type M = Backup;'
    );
    writeFileSync(
      join(projectDir, "app", "browser", "panel.tsx"),
      'import { Backup } from "../adapters/sqlite/backups";\nexport const p: Backup = {};'
    );

    const report = checkArchitecture(projectDir);
    expect(report.passed).toBe(false);
    expect(report.violations.length).toBe(2);
  });

  it("resolves sibling/parent relative imports whose specifier text omits any layer name", () => {
    // Custom rules map src/core -> domain and src/store -> adapters; specifier is '../store/client' (no 'adapters' word!)
    mkdirSync(join(projectDir, "src", "core"), { recursive: true });
    mkdirSync(join(projectDir, "src", "store"), { recursive: true });
    writeFileSync(join(projectDir, "src", "store", "client.ts"), "export const db = 1;");
    writeFileSync(
      join(projectDir, "src", "core", "entity.ts"),
      'import { db } from "../store/client";\nexport const x = db;'
    );
    writeFileSync(
      join(projectDir, "architecture_rules.json"),
      JSON.stringify({
        layers: {
          domain: ["src/core/"],
          adapters: ["src/store/"],
        },
      })
    );

    const report = checkArchitecture(projectDir);
    expect(report.passed).toBe(false);
    expect(report.violations.length).toBe(1);
    expect(report.violations[0].from).toContain("src/core/entity.ts");
  });

  it("flags domain modules importing direct framework or I/O packages", () => {
    mkdirSync(join(projectDir, "src", "domain"), { recursive: true });
    writeFileSync(
      join(projectDir, "src", "domain", "order.ts"),
      'import { readFileSync } from "node:fs";\nexport const data = readFileSync("a", "utf8");'
    );

    const report = checkArchitecture(projectDir);
    expect(report.passed).toBe(false);
    expect(report.violations.length).toBe(1);
    expect(report.violations[0].to).toBe("node:fs");
  });

  it("converts ArchitectureReport into valid Archify architecture specification", () => {
    mkdirSync(join(projectDir, "src", "domain"), { recursive: true });
    mkdirSync(join(projectDir, "src", "usecases"), { recursive: true });
    writeFileSync(join(projectDir, "src", "domain", "order.ts"), "export interface Order {}");
    writeFileSync(
      join(projectDir, "src", "usecases", "create-order.ts"),
      'import { Order } from "../domain/order";\nexport function create() {}'
    );

    const report = checkArchitecture(projectDir);
    const spec = exportToArchifySpec(report, { title: "Order Service Architecture", includeSources: true });

    expect(spec.schema_version).toBe(1);
    expect(spec.diagram_type).toBe("architecture");
    expect(spec.meta.title).toBe("Order Service Architecture");
    expect(spec.meta.output).toBe("architecture.html");
    expect(spec.components.length).toBe(2);
    const orderComp = spec.components.find((c) => c.label.includes("order.ts"));
    expect(orderComp?.sublabel).toBe("DOMAIN");
    expect(orderComp?.sources?.[0].path).toContain("order.ts");
  });

  it("scans sibling layers under src/ even when src/app/ exists and loads parent architecture_rules.json", () => {
    mkdirSync(join(projectDir, "src", "domain"), { recursive: true });
    mkdirSync(join(projectDir, "src", "app"), { recursive: true });
    writeFileSync(
      join(projectDir, "architecture_rules.json"),
      JSON.stringify({
        layers: { domain: ["/domain/"], usecases: ["/app/"] },
        allowedImports: { domain: ["domain"], usecases: ["domain", "usecases"] },
      })
    );
    writeFileSync(join(projectDir, "src", "domain", "core.ts"), "export const x = 1;\n");
    writeFileSync(join(projectDir, "src", "app", "entry.ts"), 'import { x } from "../domain/core";\nexport const y = x;\n');

    const report = checkArchitecture(join(projectDir, "src"));
    expect(report.passed).toBe(true);
    expect(report.graph.nodes.length).toBe(2);
    expect(report.graph.nodes.some((n) => n.path.includes("domain/core.ts"))).toBe(true);
    expect(report.graph.nodes.some((n) => n.path.includes("app/entry.ts"))).toBe(true);
  });
});
