import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { checkArchitecture, parseImports } from "../src/tools/arch";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("Architecture Boundary Checker", () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), "bob-arch-test-"));
    mkdirSync(join(projectDir, "src", "domain"), { recursive: true });
    mkdirSync(join(projectDir, "src", "usecases"), { recursive: true });
    mkdirSync(join(projectDir, "src", "adapters"), { recursive: true });
  });

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("parses ES import statements and extracts dependency paths", () => {
    const code = `
import { User } from "../domain/user";
import { Logger } from "pino";
import type { Config } from "../domain/config";
`;
    const imports = parseImports(code);
    expect(imports.length).toBe(3);
    expect(imports[0].specifier).toBe("../domain/user");
    expect(imports[1].specifier).toBe("pino");
    expect(imports[2].specifier).toBe("../domain/config");
  });

  it("passes when dependencies point strictly inward toward domain", () => {
    // domain/user.ts imports nothing external
    writeFileSync(join(projectDir, "src", "domain", "user.ts"), "export interface User { id: string; }");

    // usecases/login.ts imports domain/user.ts
    writeFileSync(
      join(projectDir, "src", "usecases", "login.ts"),
      'import { User } from "../domain/user";\nexport function login(): User { return { id: "1" }; }'
    );

    // adapters/db.ts imports domain/user.ts
    writeFileSync(
      join(projectDir, "src", "adapters", "db.ts"),
      'import { User } from "../domain/user";\nexport function saveUser(u: User) {}'
    );

    const report = checkArchitecture(projectDir);
    expect(report.passed).toBe(true);
    expect(report.violations.length).toBe(0);
    expect(report.graph.nodes.length).toBeGreaterThanOrEqual(3);
  });

  it("fails and detects violation when domain depends outward on an adapter", () => {
    // adapters/db.ts
    writeFileSync(join(projectDir, "src", "adapters", "db.ts"), "export class DatabaseClient {}");

    // VIOLATION: domain/user.ts imports adapters/db.ts!
    writeFileSync(
      join(projectDir, "src", "domain", "user.ts"),
      'import { DatabaseClient } from "../adapters/db";\nexport class User {}'
    );

    const report = checkArchitecture(projectDir);
    expect(report.passed).toBe(false);
    expect(report.violations.length).toBe(1);
    expect(report.violations[0].from).toContain("domain/user.ts");
    expect(report.violations[0].to).toContain("adapters/db");
    expect(report.violations[0].rule).toContain("Domain layer cannot import outer layers");
  });
});
