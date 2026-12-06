import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { GitManager } from "../src/git";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

describe("GitManager (Git Commit Milestones)", () => {
  let testRepoDir: string;

  beforeEach(() => {
    testRepoDir = mkdtempSync(join(tmpdir(), "bob-harness-git-test-"));
    spawnSync("git", ["init", "-b", "main"], { cwd: testRepoDir });
    spawnSync("git", ["config", "user.email", "agent@bob-harness.local"], { cwd: testRepoDir });
    spawnSync("git", ["config", "user.name", "BobHarnessAgent"], { cwd: testRepoDir });
    
    // Initial commit
    writeFileSync(join(testRepoDir, "README.md"), "# Test Repo");
    spawnSync("git", ["add", "."], { cwd: testRepoDir });
    spawnSync("git", ["commit", "-m", "initial commit"], { cwd: testRepoDir });
  });

  afterEach(() => {
    rmSync(testRepoDir, { recursive: true, force: true });
  });

  it("creates a run branch for a user story", () => {
    const git = new GitManager(testRepoDir);
    const branch = git.createRunBranch("story-01");
    expect(branch).toBe("run/story-01");

    const currentBranch = git.getCurrentBranch();
    expect(currentBranch).toBe("run/story-01");
  });

  it("commits stage milestones with structured messages", () => {
    const git = new GitManager(testRepoDir);
    git.createRunBranch("story-01");

    writeFileSync(join(testRepoDir, "spec.feature"), "Feature: Auth");
    const commitHash = git.commitStageMilestone("specifier", "add gherkin feature spec");
    expect(commitHash).toBeDefined();
    expect(commitHash.length).toBeGreaterThan(0);

    const log = git.getLatestCommitMessage();
    expect(log).toContain("[stage:specifier]");
    expect(log).toContain("add gherkin feature spec");
  });

  it("rolls back to previous stage commit on failure", () => {
    const git = new GitManager(testRepoDir);
    git.createRunBranch("story-01");

    // Stage 1 commit
    writeFileSync(join(testRepoDir, "spec.feature"), "Feature: Auth");
    git.commitStageMilestone("specifier", "valid spec");
    const stableHash = git.getLatestCommitHash();

    // Stage 2 fails and leaves bad file
    writeFileSync(join(testRepoDir, "broken.ts"), "syntax error !!!");
    git.commitStageMilestone("coder", "broken attempt");

    // Rollback
    git.rollbackStage();
    expect(git.getLatestCommitHash()).toBe(stableHash);
  });

  it("lists modified files relative to base branch", () => {
    const git = new GitManager(testRepoDir);
    git.createRunBranch("story-02");
    writeFileSync(join(testRepoDir, "added.ts"), "export const x = 1;\n");
    git.commitStageMilestone("coder", "add file");

    expect(git.getDiffFiles("main")).toEqual(["added.ts"]);
  });
});
