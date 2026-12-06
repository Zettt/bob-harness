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
});
