import { describe, it, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Orchestrator } from "../src/index";

const CLI_PATH = join(process.cwd(), "src", "cli.ts");

function runCli(args: string[], cwd: string = process.cwd()) {
  const res = spawnSync("bun", ["run", CLI_PATH, ...args], {
    cwd,
    encoding: "utf-8",
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

describe("CLI Surface & Guardrails", () => {
  it("prints working commands on --help and omits placeholder run subcommand", () => {
    const res = runCli(["--help"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("view");
    expect(res.stdout).toContain("check-arch");
    expect(res.stdout).toContain("check-crap");
    expect(res.stdout).toContain("check-mutation");
    expect(res.stdout).not.toContain("run --story");
  });

  it("exits non-zero with usage error when invoked with removed run command", () => {
    const res = runCli(["run", "--story", "story-01"]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("Unknown command: run");
  });

  it("preserves programmatic Orchestrator export in public library API", () => {
    expect(typeof Orchestrator).toBe("function");
  });

  it("check-arch exits non-zero when zero source modules exist and succeeds when passed src/ directly", () => {
    const dir = mkdtempSync(join(tmpdir(), "bob-cli-arch-"));
    try {
      const emptyRes = runCli(["check-arch", dir]);
      expect(emptyRes.status).toBe(1);
      expect(emptyRes.stderr).toContain("Zero source modules");

      mkdirSync(join(dir, "src", "domain"), { recursive: true });
      writeFileSync(join(dir, "src", "domain", "item.ts"), "export interface Item { id: string; }");

      const srcRes = runCli(["check-arch", join(dir, "src")]);
      expect(srcRes.status).toBe(0);
      expect(srcRes.stdout).toContain("across 1 modules");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("check-crap prints static mode notice without --lcov and enforces lcov coverage when --lcov is passed", () => {
    const dir = mkdtempSync(join(tmpdir(), "bob-cli-crap-"));
    try {
      mkdirSync(join(dir, "src"), { recursive: true });
      const target = join(dir, "src", "logic.ts");
      writeFileSync(
        target,
        [
          "export function evaluate(x: number): number {",
          "  if (x > 10) return 1;",
          "  if (x < 0) return -1;",
          "  return 0;",
          "}",
          "",
        ].join("\n")
      );

      // Static mode: CC=3 <= 8 -> PASS + explicit static mode banner
      const staticRes = runCli(["check-crap", target]);
      expect(staticRes.status).toBe(0);
      expect(staticRes.stdout).toContain("static complexity-only mode");

      // Coverage mode with empty lcov (unloaded file => 0% coverage => CRAP=12 > 8 -> FAIL)
      const lcovPath = join(dir, "lcov.info");
      writeFileSync(lcovPath, "");
      const covRes = runCli(["check-crap", target, "--lcov", lcovPath], dir);
      expect(covRes.status).toBe(1);
      expect(covRes.stderr).toContain("CRAP=12");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("check-mutation supports --test-cmd and reports 0 mutants cleanly on empty --diff", () => {
    const dir = mkdtempSync(join(tmpdir(), "bob-cli-mut-"));
    try {
      spawnSync("git", ["init", "-b", "main"], { cwd: dir });
      spawnSync("git", ["config", "user.email", "test@bob.local"], { cwd: dir });
      spawnSync("git", ["config", "user.name", "BobTest"], { cwd: dir });

      const srcFile = join(dir, "val.ts");
      const testFile = join(dir, "val.test.ts");
      writeFileSync(srcFile, "export const ok = (n: number) => n >= 5;\n");
      writeFileSync(
        testFile,
        'import { expect, test } from "bun:test";\nimport { ok } from "./val";\ntest("ok", () => { expect(ok(5)).toBe(true); expect(ok(4)).toBe(false); });\n'
      );
      spawnSync("git", ["add", "."], { cwd: dir });
      spawnSync("git", ["commit", "-m", "init"], { cwd: dir });

      const cleanDiffRes = runCli(["check-mutation", "--file", srcFile, "--diff", "--test-cmd", `bun test ${testFile}`], dir);
      expect(cleanDiffRes.status).toBe(0);
      expect(cleanDiffRes.stdout).toContain("0/0");

      const fullRes = runCli(["check-mutation", "--file", srcFile, "--test-cmd", `bun test ${testFile}`], dir);
      expect(fullRes.status).toBe(0);
      expect(fullRes.stdout).toContain("1/1 killed");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("check-arch --html, --archify, and view --no-open render standalone HTML and emit optional Archify notice", () => {
    const dir = mkdtempSync(join(tmpdir(), "bob-cli-viewer-"));
    try {
      mkdirSync(join(dir, "src", "domain"), { recursive: true });
      writeFileSync(join(dir, "src", "domain", "account.ts"), "export interface Account { id: string; }\n");

      const htmlOut = join(dir, "arch.html");
      const archifyOut = join(dir, "arch.json");
      const res = runCli(["check-arch", dir, "--html", htmlOut, "--archify", archifyOut], dir);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("Archify");
      expect(res.stdout).toContain("optional");

      const viewRes = runCli(["view", "--project", dir, "--story", "demo", "--no-open"], dir);
      expect(viewRes.status).toBe(0);
      expect(viewRes.stdout).toContain("Archify");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
