import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { Orchestrator, type StageExecutor } from "../src/orchestrator";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

describe("Orchestrator Engine", () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), "bob-orchestrator-test-"));
    spawnSync("git", ["init", "-b", "main"], { cwd: projectDir });
    spawnSync("git", ["config", "user.email", "agent@bob.local"], { cwd: projectDir });
    spawnSync("git", ["config", "user.name", "BobAgent"], { cwd: projectDir });

    // Initial commit
    writeFileSync(join(projectDir, "README.md"), "# Bob Test");
    spawnSync("git", ["add", "."], { cwd: projectDir });
    spawnSync("git", ["commit", "-m", "init"], { cwd: projectDir });

    mkdirSync(join(projectDir, "specs", "stories"), { recursive: true });
    writeFileSync(
      join(projectDir, "specs", "stories", "story-01.md"),
      "# Story: Add Numbers\nAs a user I want to add numbers."
    );
  });

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true });
  });

  it("runs the full 5-stage pipeline with ephemeral context and creates git milestones", async () => {
    // Mock stage executor simulating agent file creation
    const mockExecutor: StageExecutor = async (stage, payload, cwd) => {
      if (stage === "specifier") {
        mkdirSync(join(cwd, "specs", "story-01"), { recursive: true });
        writeFileSync(
          join(cwd, "specs", "story-01", "acceptance.feature"),
          "Feature: Math\nScenario: Addition\nGiven 2 and 2\nThen result 4"
        );
        writeFileSync(
          join(cwd, "specs", "story-01", "qa_procedure.md"),
          "# QA Procedure\n1. Run add(2, 2)\n2. Expect 4"
        );
        return { success: true, summary: "created feature and qa procedure" };
      }

      if (stage === "coder") {
        mkdirSync(join(cwd, "src", "domain"), { recursive: true });
        writeFileSync(join(cwd, "src", "domain", "math.ts"), "export function add(a: number, b: number) { return a + b; }");
        mkdirSync(join(cwd, "test"), { recursive: true });
        writeFileSync(join(cwd, "test", "math.test.ts"), "export function test() {}");
        return { success: true, summary: "implemented add function" };
      }

      if (stage === "cleaner") {
        return { success: true, summary: "code satisfies CRAP 8 and clean architecture" };
      }

      if (stage === "hardener") {
        return { success: true, summary: "all mutants killed" };
      }

      if (stage === "qa") {
        mkdirSync(join(cwd, "e2e"), { recursive: true });
        writeFileSync(join(cwd, "e2e", "story-01.test.ts"), "// e2e test");
        return { success: true, summary: "verified e2e script" };
      }

      return { success: true };
    };

    const orchestrator = new Orchestrator({
      projectDir,
      executor: mockExecutor,
      maxRetries: 2,
    });

    const manifest = await orchestrator.runStory("story-01");

    expect(manifest.status).toBe("passed");
    expect(manifest.branch).toBe("run/story-01");
    expect(manifest.stages.specifier?.passed).toBe(true);
    expect(manifest.stages.coder?.passed).toBe(true);
    expect(manifest.stages.cleaner?.passed).toBe(true);
    expect(manifest.stages.hardener?.passed).toBe(true);
    expect(manifest.stages.qa?.passed).toBe(true);

    // Verify manifest written to disk
    const manifestPath = join(projectDir, ".scratch", "runs", "story-01", "manifest.json");
    expect(existsSync(manifestPath)).toBe(true);
  });
});
